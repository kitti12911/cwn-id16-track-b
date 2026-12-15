"""Problem 09 · BloodCount (track A, image): count blood cells per smear image (ref/problems/09_bloodcount.md).

answer = {"rbc", "wbc", "plt"}: number of boxes with conf >= raw.conf_threshold of RBC, WBC, Platelets (class NAMES,
§2). Same as web/problems/p09.ts toAnswer. Truth uses the same format. status() = R1–R4 + G7 of §5 (T = rbc+wbc+plt).
"""
from .p07 import _js_round4, _num, _threshold4

ID = "09"
NAME = "BloodCount"
TRACK = "A"
ITEM_KIND = "image"
HIDDEN_COUNT = 100
RED_BELOW_TENTHS = 700
COUNT_MAP = {"rbc": "RBC", "wbc": "WBC", "plt": "Platelets"}
SLO = {"p95_ms": 500, "error_rate_pct_lt": 1}
MAIN_METRIC = "status_agreement"


def load_item(path):
    with open(path, "rb") as f:
        return f.read()


def to_answer(raw):
    """raw = {"boxes": [{"cls","conf","xyxy"}], "conf_threshold", "imgsz"} -> counts, or None.

    Same as web countBoxesAnswer: round(conf×10000) >= ceil(conf_threshold×10000) (exact decimal); a malformed box -> None."""
    if not isinstance(raw, dict) or not isinstance(raw.get("boxes"), list) or not _num(raw.get("conf_threshold")):
        return None
    thr = _threshold4(raw["conf_threshold"])
    counts = {k: 0 for k in COUNT_MAP}
    for b in raw["boxes"]:
        if not isinstance(b, dict) or not isinstance(b.get("cls"), str) or not _num(b.get("conf")):
            return None
        if _js_round4(b["conf"]) < thr:
            continue
        for k, name in COUNT_MAP.items():
            if name == b["cls"]:
                counts[k] += 1
    return counts


def status(answer):
    """R1–R4 + G7 on an answer (or truth) -> OK | WARN | ALERT | INVALID; None answer -> None."""
    if answer is None:
        return None
    rbc, wbc, plt = (int(answer.get(k, 0)) for k in ("rbc", "wbc", "plt"))
    t = rbc + wbc + plt
    found = {"OK"}
    if wbc == 2:
        found.add("WARN")                        # R1
    elif wbc >= 3:
        found.add("ALERT")
    if plt >= 4:
        found.add("WARN")                        # R2 (at least WARN)
    if 5 <= rbc <= 7:
        found.add("WARN")                        # R3
    elif rbc < 5:
        found.add("ALERT")
    if t == 0 or t > 40:
        found.add("INVALID")                     # R4
    for s in ("INVALID", "ALERT", "WARN", "OK"):  # G7
        if s in found:
            return s


# ------------------------------------------------------------------ data prep (training harness, ai/train/train_yolo.py)
# §2–§3 of the problem file: Roboflow 100 bccd-ouzjz v2 (YOLO format) · Training Set 255 · Validation Set 73 · the
# Test Set (36) is never used (not even listed in data.yaml) · yolo11s.pt fine-tuned on the 3 classes · baseline =
# checkpoint at the end of epoch 3 of the same run (baseline.pt) · >= 10 epochs · results/train/data.yaml (§10).
BASE_MODEL = "yolo11s.pt"
DATASET = {"source": "roboflow", "workspace": "roboflow-100", "project": "bccd-ouzjz",
           "version": 2, "format": "yolov8", "license": "CC BY 4.0"}
DATASET_DIRNAME = "bccd-ouzjz-2"
TRAIN_SIZE, VAL_SIZE = 255, 73
BASELINE_EPOCH = 3
MIN_EPOCHS = 10


def download(data_dir):
    """Roboflow download (YOLO format) into <data_dir>/bccd-ouzjz-2 unless already there.
    The key comes from env ROBOFLOW_API_KEY only (never printed, never written)."""
    from pathlib import Path
    import os
    out = Path(data_dir) / DATASET_DIRNAME
    if (out / "data.yaml").exists():
        return out
    key = os.environ.get("ROBOFLOW_API_KEY", "").strip()
    if not key:
        raise SystemExit("ROBOFLOW_API_KEY is not set (export it in the shell, it is never written to disk)")
    from roboflow import Roboflow
    d = DATASET
    Roboflow(api_key=key).workspace(d["workspace"]).project(d["project"]).version(d["version"]).download(
        d["format"], location=str(out))
    del key
    return out


def label_truth(label_path, names):
    """YOLO label file -> truth {rbc, wbc, plt} (count of boxes per class NAME, §2: names win over class numbers)."""
    from pathlib import Path
    counts = {k: 0 for k in COUNT_MAP}
    p = Path(label_path)
    if p.exists():
        for line in p.read_text().splitlines():
            if line.strip():
                cls = names[int(line.split()[0])]
                for k, name in COUNT_MAP.items():
                    if name == cls:
                        counts[k] += 1
    return counts


def prepare_data(data_dir, seed=None, limits=None, results_dir=None, download_ok=True):
    """Download if needed, then the split of §2 (every image of train / valid; seed not used: fixed splits).

    limits=(n_train, n_val) -> first n images of each (CPU dry run), linked into <data_dir>/subset.
    Returns {"data_yaml", "names", "dataset_dir", "val_dir", "train": [{id, sha256}], "val": [{id, sha256, truth}]}.
    data.yaml has absolute paths and no test entry; the dataset's own data.yaml is copied to results_dir (§10)."""
    import os
    import shutil
    from pathlib import Path
    import yaml
    from .data import check_sizes, sha256_file
    from .p07 import _images, class_names

    data_dir = Path(data_dir).expanduser()
    ds = data_dir / DATASET_DIRNAME
    if not (ds / "data.yaml").exists():
        if not download_ok:
            raise SystemExit(f"no dataset at {ds} (run with download allowed and ROBOFLOW_API_KEY set)")
        ds = download(data_dir)
    names = class_names(ds)
    missing = [n for n in COUNT_MAP.values() if n not in names]
    if missing:
        raise SystemExit(f"data.yaml has no class {missing} (names: {names}); §2 maps by class NAME")
    tr, va = _images(ds / "train" / "images"), _images(ds / "valid" / "images")
    root = ds
    if limits:
        tr, va = tr[:limits[0]], va[:limits[1]]
        root = data_dir / "subset"
        shutil.rmtree(root, ignore_errors=True)
        for split, imgs in (("train", tr), ("valid", va)):
            for sub in ("images", "labels"):
                (root / split / sub).mkdir(parents=True, exist_ok=True)
            for img in imgs:
                os.symlink(img.resolve(), root / split / "images" / img.name)
                lbl = ds / split / "labels" / (img.stem + ".txt")
                if lbl.exists():
                    os.symlink(lbl.resolve(), root / split / "labels" / lbl.name)
    check_sizes("09", len(tr), len(va), TRAIN_SIZE, VAL_SIZE, bool(limits))
    data_yaml = data_dir / ("data_subset.yaml" if limits else "data.yaml")
    data_yaml.write_text(yaml.safe_dump({"path": str(root.resolve()), "train": "train/images",
                                         "val": "valid/images", "names": dict(enumerate(names))},
                                        sort_keys=False, allow_unicode=True))
    if results_dir:
        Path(results_dir).mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ds / "data.yaml", Path(results_dir) / "data.yaml")
    train = [{"id": p.stem, "sha256": sha256_file(p)} for p in tr]
    val = [{"id": p.stem, "sha256": sha256_file(p),
            "truth": label_truth(ds / "valid" / "labels" / (p.stem + ".txt"), names)} for p in va]
    return {"data_yaml": str(data_yaml), "names": names, "dataset_dir": str(ds),
            "val_dir": str(ds / "valid" / "images"), "train": train, "val": val}
