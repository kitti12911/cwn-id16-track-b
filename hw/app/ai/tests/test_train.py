"""B10 training harness: log contract, deadline, model card, curves, problem data prep, YOLO CPU dry run."""
import csv
import hashlib
import json
import random
import shutil
import sys
import tarfile
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from ai.problems import get_problem, p02, p04, p06, p07, p09  # noqa: E402
from ai.problems.data import sha256_text, write_split  # noqa: E402
from ai.train import curves, model_card  # noqa: E402
from ai.train.logging_cb import TRAIN_COLS, VAL_COLS, Deadline, TrainLogger  # noqa: E402

NAMES07 = ["Hardhat", "Mask", "NO-Hardhat", "NO-Mask", "NO-Safety Vest", "Person", "Safety Cone", "Safety Vest",
           "machinery", "vehicle"]


def _csv(path):
    with open(path, newline="") as f:
        return list(csv.reader(f))


def test_train_logger_rows_and_resume(tmp_path):
    lg = TrainLogger("hw-7a-abc123", tmp_path)
    for i in range(3):
        lg.log_step(1, 1.0 / (i + 1), 1e-3, 512)
    assert lg.log_val(1, 0.5, 0.25) and not lg.log_val(1, 0.4, 0.3)      # one row per epoch
    rows = _csv(tmp_path / "train-log.csv")
    assert rows[0] == TRAIN_COLS and [r[2] for r in rows[1:]] == ["1", "2", "3"]
    assert all(r[0] == "hw-7a-abc123" and r[1].endswith("Z") and len(r[1]) == 24 for r in rows[1:])
    v = _csv(tmp_path / "val-log.csv")
    assert v[0] == VAL_COLS and v[1][2:] == ["1", "3", "0.5", "0.25"]
    lg2 = TrainLogger("hw-7a-abc123", tmp_path)                          # resume continues the step count
    assert lg2.step == 3 and lg2.log_step(2, 0.1, 1e-4, 0) == 4 and not lg2.log_val(1, 0.1, 0.1)


def test_deadline():
    with pytest.raises(SystemExit):
        Deadline(time.time(), 61)
    d = Deadline(time.time() - 59 * 60, 60, reserve_s=30)
    assert not d.expired() and d.fits(10) and not d.fits(60)
    assert Deadline(time.time() - 3600, 60).expired()


def test_model_card_and_tar(tmp_path):
    (tmp_path / "a").mkdir()
    (tmp_path / "a" / "adapter_config.json").write_text('{"r": 8}')
    (tmp_path / "a" / "w.bin").write_bytes(b"\x00" * 100)
    t1 = model_card.deterministic_tar_gz(tmp_path / "a", tmp_path / "x1.tar.gz")
    time.sleep(1.1)
    (tmp_path / "a" / "w.bin").touch()
    t2 = model_card.deterministic_tar_gz(tmp_path / "a", tmp_path / "x2.tar.gz")
    assert t1.read_bytes() == t2.read_bytes()
    with tarfile.open(t1) as tar:
        assert sorted(tar.getnames()) == ["adapter", "adapter/adapter_config.json", "adapter/w.bin"]
    card = model_card.write_card(tmp_path / "model-card.json", "hw-2b-abc123", "Qwen/X", 12.34, 2, [t1])
    f = card["files"][0]
    assert f["name"] == "x1.tar.gz" and f["bytes"] == t1.stat().st_size
    assert f["sha256"] == hashlib.sha256(t1.read_bytes()).hexdigest() and card["train_seconds"] == 12.3


def test_curves(tmp_path):
    pytest.importorskip("matplotlib")
    lg = TrainLogger("hw-7a-abc123", tmp_path)
    for e in (1, 2):
        for i in range(5):
            lg.log_step(e, 2.0 - 0.1 * (lg.step + 1), 1e-3, 0)
        lg.log_val(e, 1.5 - 0.2 * e, 0.3 * e)
    out = curves.plot_dir(tmp_path, "t", "mAP50")
    assert Path(out).read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"


def test_p02_row_selection_formula():
    tr, va = p02.select_rows(123456)
    assert len(tr) == 8000 and len(va) == 800 and tr == sorted(tr) and len(set(tr)) == 8000
    assert tr == sorted(random.Random(123456).sample(range(21628), 8000))
    assert va == sorted(random.Random(123456).sample(range(2404), 800))
    assert max(tr) < 21628 and max(va) < 2404


class FakeDS:
    def __init__(self, rows):
        self.rows = rows

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, i):
        return self.rows[i]

    def cast_column(self, *a):
        return self


def test_p02_prepare_data(tmp_path, monkeypatch):
    sizes = p02.SPLIT_ROWS
    fake = {s: FakeDS([{"texts": f"  ข้อความ {s} {i} " + "ก" * (600 if i == 7 else 0), "category": i % 4}
                       for i in range(n)]) for s, n in sizes.items()}
    monkeypatch.setattr("ai.problems.data.load_hf", lambda name, split, n=None: fake[split])
    prep = p02.prepare_data(tmp_path, 42, limits=(30, 10))
    tr, va = p02.select_rows(42)
    assert [e["row"] for e in prep["train"]] == tr[:30] and [e["row"] for e in prep["val"]] == va[:10]
    rows = p02.load_rows(tmp_path, "val")
    for e, r in zip(prep["val"], rows):
        assert e["sha256"] == sha256_text(r["text"]) and len(r["text"]) <= 500 and r["text"] == r["text"].strip()
        assert e["truth"]["label"] == p02.CATEGORY_TO_LABEL[e["row"] % 4] and e["text"] == r["text"]
    msgs, target = p02.train_example(rows[0])
    assert msgs[0]["content"] == p02.SYSTEM_PROMPT and json.loads(target) == rows[0]["truth"]
    assert p02.to_answer({"text": target, "logprobs": [{"token": target, "logprob": 0.0}]})["label"] == \
        rows[0]["truth"]["label"]


def test_load_hf_checks_row_count(monkeypatch):
    datasets = pytest.importorskip("datasets")
    from ai.problems import data
    monkeypatch.setattr(datasets, "load_dataset", lambda *a, **k: list(range(5)))
    assert len(data.load_hf("x", "train", 5)) == 5
    with pytest.raises(SystemExit):                                  # wrong split size -> stop, no other rows
        data.load_hf("x", "train", 21628)


def test_p04_prepare_data(tmp_path, monkeypatch):
    pytest.importorskip("PIL")
    from PIL import Image
    import io

    def jpg(i):
        b = io.BytesIO()
        Image.new("RGB", (60, 80), (i % 255, 0, 0)).save(b, format="JPEG")
        return b.getvalue()
    cats, cols = ["Apparel", "Footwear"], ["Black", "Navy Blue", None]
    rows = [{"image": {"bytes": jpg(i), "path": None}, "masterCategory": cats[i % 2], "gender": "Men",
             "baseColour": cols[i % 3], "productDisplayName": f"Product {i} "} for i in range(10010)]
    monkeypatch.setattr("ai.problems.data.load_hf", lambda name, split, n=None: FakeDS(rows))
    res = tmp_path / "results"
    prep = p04.prepare_data(tmp_path / "d", limits=(6, 4), results_dir=res)
    assert [e["row"] for e in prep["train"]] == list(range(1000, 1006))
    assert [e["row"] for e in prep["val"]] == list(range(9000, 9004))
    lb = json.loads((res / "labels.json").read_text())
    assert lb == {"category": ["Apparel", "Footwear"], "gender": ["Men"], "colour": ["Black", "Navy Blue"]}
    r = p04.load_rows(tmp_path / "d", "train")[0]
    assert hashlib.sha256(Path(r["path"]).read_bytes()).hexdigest() == r["sha256"]
    msgs, target = p04.train_example(r, labels_path=res / "labels.json")
    assert "Navy Blue" in msgs[0]["content"] and msgs[1]["content"][0]["image_url"]["url"].startswith("data:image/")
    assert json.loads(target) == {**r["truth"], "description": "Product 1000"}


def make_tiny_yolo(data_dir, n_train=8, n_val=4, size=96, problem=p07, names=None, classes=(2, 4, 5)):
    """Synthetic Roboflow-like dataset: coloured rectangles as boxes (default: the 10 PPE classes of 07)."""
    import yaml
    from PIL import Image, ImageDraw
    names = names or NAMES07
    ds = Path(data_dir) / problem.DATASET_DIRNAME
    rnd = random.Random(0)
    for split, n in (("train", n_train), ("valid", n_val), ("test", 2)):
        (ds / split / "images").mkdir(parents=True, exist_ok=True)
        (ds / split / "labels").mkdir(parents=True, exist_ok=True)
        for i in range(n):
            img = Image.new("RGB", (size, size), (200, 200, 200))
            d = ImageDraw.Draw(img)
            lines = []
            for _ in range(rnd.randint(1, 3)):
                c = rnd.choice(classes)
                w, h = rnd.uniform(0.2, 0.4), rnd.uniform(0.2, 0.4)
                x, y = rnd.uniform(w / 2, 1 - w / 2), rnd.uniform(h / 2, 1 - h / 2)
                d.rectangle([(x - w / 2) * size, (y - h / 2) * size, (x + w / 2) * size, (y + h / 2) * size],
                            fill=((c * 70) % 255, (c * 40) % 255, (c * 90) % 255))
                lines.append(f"{c} {x:.4f} {y:.4f} {w:.4f} {h:.4f}")
            stem = f"img{i:03d}_jpg.rf.{i:08x}"
            img.save(ds / split / "images" / f"{stem}.jpg", quality=90)
            (ds / split / "labels" / f"{stem}.txt").write_text("\n".join(lines) + "\n")
    (ds / "data.yaml").write_text(yaml.safe_dump({"train": "../train/images", "val": "../valid/images",
                                                  "test": "../test/images", "nc": len(names), "names": names}))
    return ds


def test_p07_prepare_data(tmp_path):
    pytest.importorskip("yaml")
    ds = make_tiny_yolo(tmp_path, 5, 3)
    with pytest.raises(SystemExit):                                  # 5/3 images != 2605/114
        p07.prepare_data(tmp_path, download_ok=False)
    prep = p07.prepare_data(tmp_path, limits=(4, 2), results_dir=tmp_path / "res", download_ok=False)
    assert len(prep["train"]) == 4 and len(prep["val"]) == 2 and (tmp_path / "res" / "data.yaml").exists()
    import yaml
    y = yaml.safe_load(Path(prep["data_yaml"]).read_text())
    assert "test" not in y and y["names"][2] == "NO-Hardhat" and Path(y["path"]).is_absolute()
    e = prep["val"][0]
    lbl = (ds / "valid" / "labels" / (e["id"] + ".txt")).read_text().split()
    cls = [int(lbl[k]) for k in range(0, len(lbl), 5)]
    assert e["truth"] == {"P": cls.count(5), "NH": cls.count(2), "NM": cls.count(3), "NV": cls.count(4)}
    assert e["sha256"] == hashlib.sha256((ds / "valid" / "images" / (e["id"] + ".jpg")).read_bytes()).hexdigest()


NAMES09 = ["WBC", "Platelets", "RBC"]          # not the Roboflow order on purpose: §2 maps by class NAME


def test_p09_prepare_data(tmp_path):
    pytest.importorskip("yaml")
    import yaml
    ds = make_tiny_yolo(tmp_path, 5, 3, problem=p09, names=NAMES09, classes=(0, 1, 2))
    with pytest.raises(SystemExit):                                  # 5/3 images != 255/73
        p09.prepare_data(tmp_path, download_ok=False)
    prep = p09.prepare_data(tmp_path, limits=(4, 3), results_dir=tmp_path / "res", download_ok=False)
    assert len(prep["train"]) == 4 and len(prep["val"]) == 3 and prep["names"] == NAMES09
    assert yaml.safe_load((tmp_path / "res" / "data.yaml").read_text())["names"] == NAMES09   # §10 copy
    y = yaml.safe_load(Path(prep["data_yaml"]).read_text())
    assert "test" not in y and Path(y["path"]).is_absolute()
    for e in prep["val"]:
        lbl = (ds / "valid" / "labels" / (e["id"] + ".txt")).read_text().split()
        cls = [int(lbl[k]) for k in range(0, len(lbl), 5)]
        assert e["truth"] == {"rbc": cls.count(2), "wbc": cls.count(0), "plt": cls.count(1)}
    assert (p09.BASELINE_EPOCH, p09.MIN_EPOCHS, p09.TRAIN_SIZE, p09.VAL_SIZE) == (3, 10, 255, 73)


def test_p09_prepare_data_needs_the_three_class_names(tmp_path):
    pytest.importorskip("yaml")
    make_tiny_yolo(tmp_path, 2, 2, problem=p09, names=["WBC", "Platelet", "RBC"], classes=(0, 2))
    with pytest.raises(SystemExit, match="Platelets"):
        p09.prepare_data(tmp_path, limits=(2, 2), download_ok=False)


def _labels06(n_each_extra=60):
    """label per row: 2,650 + extra of each label, interleaved unevenly (damaged first, then mixed)."""
    rnd = random.Random(6)
    lab = [0] * 300 + [1] * 10
    while lab.count(0) < 2650 + n_each_extra or lab.count(1) < 2650 + n_each_extra:
        lab.append(rnd.choice([0, 1, 1]))
    return lab


def test_p06_select_rows_ranks_per_label():
    lab = _labels06()
    tr, va = p06.select_rows(lab)
    assert len(tr) == 4000 and len(va) == 500
    for name, code in (("damaged", 0), ("undamaged", 1)):
        rows = [r for r, lb in enumerate(lab) if lb == code]
        assert [e[0] for e in tr if e[1] == name] == rows[400:2400]      # ranks 401-2400
        assert [e[0] for e in va if e[1] == name] == rows[2400:2650]     # ranks 2401-2650
        assert [e[2] for e in va if e[1] == name] == list(range(2401, 2651))
    assert [e[0] for e in tr] == sorted(e[0] for e in tr)
    with pytest.raises(SystemExit):
        p06.select_rows([0] * 2650 + [1] * 2649)                         # undamaged short of rank 2650
    with pytest.raises(SystemExit):
        p06.select_rows([0, 2])


def test_p06_prepare_data(tmp_path, monkeypatch):
    pytest.importorskip("PIL")
    from PIL import Image
    import io

    def jpg(i):
        b = io.BytesIO()
        Image.new("RGB", (128, 128), (i % 255, 90, 40)).save(b, format="JPEG")
        return b.getvalue()
    lab = _labels06(0)
    cache = {}

    class DS(FakeDS):
        def __getitem__(self, i):
            if i not in cache:
                cache[i] = {"image": {"bytes": jpg(i), "path": None}, "label": lab[i]}
            return cache[i]
    monkeypatch.setattr("ai.problems.data.load_hf", lambda name, split, n=None: DS([None] * len(lab)))
    monkeypatch.setattr(p06, "_labels", lambda ds: lab)
    res = tmp_path / "results"
    prep = p06.prepare_data(tmp_path / "d", limits=(6, 4), results_dir=res)
    tr, va = p06.select_rows(lab)
    assert [e["id"] for e in prep["train"]] == [str(e[0]) for e in tr[:6]]      # ids = dataset row numbers
    assert [(e["row"], e["rank"]) for e in prep["val"]] == [(e[0], e[2]) for e in va[:4]]
    assert all(e["truth"] == {"label": n} for e, (_, n, _) in zip(prep["val"], va[:4]))
    md = (res / "prompt.md").read_text()
    assert p06.SYSTEM_PROMPT in md and p06.USER_TEXT in md and "max_tokens = 128" in md
    assert hashlib.sha256(p06.SYSTEM_PROMPT.encode()).hexdigest() in md
    r = p06.load_rows(tmp_path / "d", "val")[0]
    assert Path(r["path"]).name == f"{r['row']}.jpg" and r["sha256"] == prep["val"][0]["sha256"]
    assert hashlib.sha256(Path(r["path"]).read_bytes()).hexdigest() == r["sha256"]   # original bytes kept
    msgs, target = p06.train_example(r)
    assert msgs[0]["content"] == p06.SYSTEM_PROMPT and msgs[1]["content"][1]["text"] == p06.USER_TEXT
    t = json.loads(target)
    assert list(t) == ["label", "summary_th"] and t["label"] == r["truth"]["label"]
    assert t["summary_th"] in p06.SUMMARY_TEMPLATES[t["label"]]
    assert p06.to_answer({"text": target, "logprobs": [{"token": t["label"], "logprob": 0.0}]})["p_pct"] == \
        (100 if t["label"] == "damaged" else 0)
    with pytest.raises(SystemExit):                                     # one image size: the original
        p06.train_example(r, image_size=448)


def test_p06_summary_templates():
    for label in p06.LABELS:
        t = p06.SUMMARY_TEMPLATES[label]
        assert 3 <= len(t) <= 5 and len(set(t)) == len(t) and all(s.strip() == s and s for s in t)


def test_problem_modules_keep_to_answer():
    assert p07.to_answer({"boxes": [{"cls": "NO-Hardhat", "conf": 0.5}], "conf_threshold": 0.25}) == \
        {"P": 0, "NH": 1, "NM": 0, "NV": 0}
    for pid in ("07", "02", "04", "09", "06"):
        m = get_problem(pid)
        assert callable(m.prepare_data) and m.TRAIN_SIZE and m.VAL_SIZE and m.BASE_MODEL


def test_yolo_cpu_dry_run(tmp_path, monkeypatch):
    """Whole track A harness on CPU: tiny synthetic dataset, model built from yolo11n.yaml (no download)."""
    pytest.importorskip("ultralytics")
    pytest.importorskip("torch")
    from ai.train import train_yolo
    make_tiny_yolo(tmp_path / "data", 12, 6)
    monkeypatch.setenv("HW_HOME", str(tmp_path / "hw"))
    monkeypatch.setenv("NONCE", "k7m2qx9d4tza")
    monkeypatch.setenv("STUDENT_TAG", "hw-7a-k7m2qx")
    monkeypatch.setenv("YOLO_OFFLINE", "1")
    monkeypatch.chdir(tmp_path)
    res = tmp_path / "hw" / "results" / "train"
    rc = train_yolo.main(["--problem", "07", "--dry-run", "--data-dir", str(tmp_path / "data"), "--model",
                          "yolo11n.yaml", "--no-download", "--limit-train", "12", "--limit-val", "6",
                          "--imgsz", "96", "--conf-threshold", "auto"])
    assert rc == 0
    tl = _csv(res / "train-log.csv")
    assert tl[0] == TRAIN_COLS and len(tl) > 1
    assert [int(r[2]) for r in tl[1:]] == list(range(1, len(tl)))                     # one row per optimizer step
    assert {int(r[3]) for r in tl[1:]} == {1, 2, 3, 4} and all(r[0] == "hw-7a-k7m2qx" for r in tl[1:])
    vl = _csv(res / "val-log.csv")
    assert vl[0] == VAL_COLS and [int(r[2]) for r in vl[1:]] == [1, 2, 3, 4]         # one row per epoch
    cfg = json.loads((res / "train-config.json").read_text())
    seed = int(hashlib.sha256(b"k7m2qx9d4tza").hexdigest()[:8], 16)
    assert cfg["seed"] == seed and cfg["finished"] and cfg["method"] == "finetune" and cfg["gpus"] == 1
    assert 0.10 <= cfg["conf_threshold"] <= 0.90 and cfg["selected_checkpoint"].startswith("best.pt")
    split = json.loads((res / "split.json").read_text())
    assert len(split["train"]) == 12 and len(split["val"]) == 6 and all("sha256" in e for e in split["val"])
    card = json.loads((res / "model-card.json").read_text())
    assert [f["name"] for f in card["files"]] == ["best.pt", "baseline.pt"]
    for f in card["files"]:
        p = res / "weights" / f["name"]
        assert hashlib.sha256(p.read_bytes()).hexdigest() == f["sha256"] and p.stat().st_size == f["bytes"]
    assert (res / "curves.png").stat().st_size > 1000 and (res / "conf_sweep.json").exists()
    assert (res / "data.yaml").exists()
    from ultralytics import YOLO
    assert YOLO(str(res / "weights" / "baseline.pt")).names[2] == "NO-Hardhat"
    with pytest.raises(SystemExit):                     # finished run: a re-run needs --fresh
        train_yolo.main(["--problem", "07", "--dry-run", "--data-dir", str(tmp_path / "data"), "--model",
                         "yolo11n.yaml", "--no-download"])


def test_yolo_callbacks_hard_stop(tmp_path):
    """After the deadline the next optimizer step is the last one: trainer.stop is set, no more rows."""
    from types import SimpleNamespace
    from ai.train.train_yolo import LogCallbacks
    lg = TrainLogger("hw-7a-abc123", tmp_path)
    cb = LogCallbacks(lg, Deadline(time.time() - 3600, 60), tmp_path, tmp_path, 3)
    opt = SimpleNamespace(param_groups=[{"param_group": "bias", "lr": 0.09, "initial_lr": 0.01},
                                        {"param_group": "weight", "lr": 0.001, "initial_lr": 0.01}])
    tr = SimpleNamespace(stop=False, epoch=0, epochs=10, loss_items={"box": 1.0, "cls": 2.0, "dfl": 0.5},
                         optimizer=opt, optimizer_step=lambda: None)
    cb.on_train_start(tr)
    cb.on_train_epoch_start(tr)
    cb.on_train_batch_end(tr)                       # no optimizer step in this batch -> no row
    assert lg.step == 0 and not tr.stop
    tr.optimizer_step()
    cb.on_train_batch_end(tr)
    rows = _csv(tmp_path / "train-log.csv")
    assert lg.step == 1 and rows[1][4:6] == ["3.5", "0.001"] and tr.stop and cb.stopped_by.startswith("max-min")


def _cached(model_id):
    try:
        from huggingface_hub import snapshot_download
        snapshot_download(model_id, local_files_only=True)
        return True
    except Exception:
        return False


@pytest.mark.parametrize("pid,model_id", [("02", "trl-internal-testing/tiny-Qwen3ForCausalLM"),
                                          ("04", "trl-internal-testing/tiny-Qwen3VLForConditionalGeneration"),
                                          ("06", "trl-internal-testing/tiny-Qwen3VLForConditionalGeneration")])
def test_lora_cpu_dry_run(tmp_path, monkeypatch, pid, model_id):
    """Track B harness on CPU with a tiny Qwen3 (cached locally; skipped otherwise) and fake prepared data."""
    pytest.importorskip("peft")
    pytest.importorskip("transformers")
    if not _cached(model_id):
        pytest.skip(f"{model_id} not in the HF cache (huggingface-cli download {model_id})")
    from PIL import Image
    import io
    from ai.common.nonce import seed
    from ai.problems.data import sha256_bytes, write_jsonl
    from ai.train import train_lora
    monkeypatch.setenv("HF_HUB_OFFLINE", "1")
    s = seed("k7m2qx9d4tza")
    data = tmp_path / "data"
    (data / "images").mkdir(parents=True)
    if pid == "02":
        tr, va = p02.select_rows(s)

        def row(i, pre):
            t = p02.prepare_text(f"ข้อความที่ {i}")
            return {"id": f"{pre}_{i:05d}", "row": i, "text": t, "sha256": sha256_text(t),
                    "truth": {"label": p02.LABELS[i % 4]}}
    elif pid == "06":
        tr, va = list(range(400, 500)), list(range(4000, 4100))

        def row(i, pre):
            b = io.BytesIO()
            Image.new("RGB", (128, 128), (i % 255, 40, 90)).save(b, format="JPEG")
            p = data / "images" / f"{i}.jpg"
            p.write_bytes(b.getvalue())
            lab = p06.LABELS[i % 2]
            return {"id": str(i), "row": i, "rank": i, "path": str(p), "sha256": sha256_bytes(b.getvalue()),
                    "truth": {"label": lab}, "summary_th": p06.summary_target(lab, i)}
    else:
        tr, va = list(range(1000, 1100)), list(range(9000, 9100))

        def row(i, pre):
            b = io.BytesIO()
            Image.new("RGB", (60, 80), (i % 255, 40, 90)).save(b, format="JPEG")
            p = data / "images" / f"{pre}_{i:05d}.jpg"
            p.write_bytes(b.getvalue())
            return {"id": p.stem, "row": i, "path": str(p), "sha256": sha256_bytes(b.getvalue()),
                    "truth": {"category": "Apparel", "gender": "Men", "colour": "Black"}, "description": "A shirt"}
    write_jsonl(data / "train.jsonl", [row(i, "train") for i in tr[:8]])
    write_jsonl(data / "val.jsonl", [row(i, "val") for i in va[:4]])
    monkeypatch.setenv("HW_HOME", str(tmp_path / "hw"))
    monkeypatch.setenv("NONCE", "k7m2qx9d4tza")
    monkeypatch.setenv("STUDENT_TAG", f"hw-{int(pid)}b-k7m2qx")
    size = [] if pid == "06" else ["--image-size", "64"]          # 06: original image everywhere
    assert train_lora.main(["--problem", pid, "--dry-run", "--data-dir", str(data), "--no-download",
                            "--model", model_id, *size]) == 0
    res = tmp_path / "hw" / "results" / "train"
    if pid == "06":
        assert p06.USER_TEXT in (res / "prompt.md").read_text()
        assert json.loads((res / "split.json").read_text())["val"][0]["id"] == "4000"
    tl, vl = _csv(res / "train-log.csv"), _csv(res / "val-log.csv")
    assert [int(r[2]) for r in tl[1:]] == [1, 2, 3, 4] and [int(r[3]) for r in tl[1:]] == [1, 1, 2, 2]
    assert [(r[2], r[3]) for r in vl[1:]] == [("1", "2"), ("2", "4")] and all(r[5] != "" for r in vl[1:])
    cfg = json.loads((res / "train-config.json").read_text())
    assert cfg["seed"] == s and cfg["method"] == "lora" and cfg["lora_rank"] == 4 and cfg["batch_size"] == 4
    assert (res / "weights" / "adapter" / "adapter_config.json").exists()
    card = json.loads((res / "model-card.json").read_text())
    assert card["files"][0]["name"] == "adapter.tar.gz" and card["best_epoch"] in (1, 2)
    with tarfile.open(res / "weights" / "adapter.tar.gz") as tar:
        assert "adapter/adapter_config.json" in tar.getnames()
