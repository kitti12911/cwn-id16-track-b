"""Helpers of gap rows 8, 9, 18, 19, 20: manifest copy, E2E.md, teardown evidence, DATA-CARD / COMPARE / SERVING /
cost generators, the M4b picker. Real rehearsal files (track A p07 + track B p02, 11 Dec, real GPU) are in
fixtures/rehearsal/ (copies; the originals stay untouched)."""
import csv
import hashlib
import json
import random
from pathlib import Path

import pytest

from ai.common import nonce as noncemod
from ai.eval import e2e_report, run_eval
from ai.report import common, compare_md, cost_md, data_card, pick_wrong, serving_md, teardown

FIX = Path(__file__).parent / "fixtures" / "rehearsal"


# ------------------------------------------------------------------ row 8: manifest.csv copy
def test_copy_manifest_once_same_bytes_and_refuses_another(tmp_path):
    src = tmp_path / "hidden" / "manifest.csv"
    src.parent.mkdir()
    src.write_bytes(b"id,sha256\r\na1,00\r\n")                        # CRLF kept byte for byte
    q = tmp_path / "quality"
    dest, new = run_eval.copy_manifest(src, q)
    assert new and dest.read_bytes() == src.read_bytes()
    assert run_eval.copy_manifest(src, q) == (dest, False)          # same bytes: nothing to do
    other = tmp_path / "other.csv"
    other.write_bytes(b"id,sha256\na2,11\n")
    with pytest.raises(SystemExit):
        run_eval.copy_manifest(other, q)


def test_run_eval_hidden_copies_manifest_next_to_predictions(tmp_path, monkeypatch):
    monkeypatch.setenv("NONCE", "k7m2qxabcdef")
    monkeypatch.setenv("AI_API_KEY", "test-key")
    h = tmp_path / "hidden"
    h.mkdir()
    (h / "x1.jpg").write_bytes(b"\xff\xd8\xff")
    (h / "manifest.csv").write_text("id,sha256\nx1," + hashlib.sha256(b"\xff\xd8\xff").hexdigest() + "\n")
    out = tmp_path / "quality" / "predictions.jsonl"
    run_eval.main(["--problem", "09", "--model", "trained", "--hidden", str(h), "--out", str(out),
                   "--url", "http://127.0.0.1:9", "--tag", "hw-16a-k7m2qx"])
    assert (tmp_path / "quality" / "manifest.csv").read_bytes() == (h / "manifest.csv").read_bytes()
    out2 = tmp_path / "q2" / "predictions.jsonl"
    run_eval.main(["--problem", "09", "--model", "trained", "--hidden", str(h), "--out", str(out2),
                   "--url", "http://127.0.0.1:9", "--tag", "hw-16a-k7m2qx", "--no-manifest-copy"])
    assert not (tmp_path / "q2" / "manifest.csv").exists()


# ------------------------------------------------------------------ common
def test_guard_refuses_box_results(tmp_path, monkeypatch):
    monkeypatch.setattr(common, "BOX_RESULTS", tmp_path / "hw" / "results")
    monkeypatch.setattr(common, "BOX_PHASE", tmp_path / "hw" / "PHASE")
    target = tmp_path / "hw" / "results" / "train" / "COMPARE.md"
    common.write_out(target, "x")                                   # no PHASE file: not the box
    (tmp_path / "hw" / "PHASE").write_text("eval\n")
    with pytest.raises(SystemExit):
        common.write_out(target, "y")
    common.write_out(target, "z", allow_box=True)
    assert target.read_text() == "z\n"


def test_gpu_group_and_formatting():
    assert [common.gpu_group(a) for a in ("127.0.0.1:8103", "127.0.0.1:8204", "127.0.0.1:8001", "127.0.0.1:8002",
                                          "127.0.0.1:8201, 127.0.0.1:8101", None, "x")] == [0, 1, 0, 1, 0, None, None]
    assert common.fixed(0.72, 3) == "0.720" and common.fixed(50, 1) == "50.0"
    assert common.diff(0.828, 0.598, 3) == "+0.230" and common.diff(7.1, 20.0, 1) == "-12.9"
    assert common.num(63.35) == "63.35" and common.num(93.33333333333333) == "93.33333333333333"


# ------------------------------------------------------------------ row 19: DATA-CARD.md
def fake_bccd(tmp_path):
    """YOLO folder in the order of bccd-ouzjz's data.yaml (0 Platelets, 1 RBC, 2 WBC)."""
    ds = tmp_path / "bccd"
    (ds / "train" / "labels").mkdir(parents=True)
    (ds / "data.yaml").write_text("names: ['Platelets', 'RBC', 'WBC']\nnc: 3\n")
    train = []
    for i in range(255):
        lines = ["1 0.5 0.5 0.1 0.1"] * 10 + ["2 0.5 0.5 0.1 0.1"] + (["0 0.5 0.5 0.1 0.1"] if i % 2 else [])
        (ds / "train" / "labels" / f"t{i}.txt").write_text("\n".join(lines) + "\n")
        train.append({"id": f"t{i}", "sha256": "0" * 64})
    val = [{"id": f"v{i}", "sha256": "1" * 64, "truth": {"rbc": 12, "wbc": 1 + (i == 0), "plt": 1}} for i in range(73)]
    return ds, {"problem": "09", "train": train, "val": val}


def test_data_card_09_counts_per_class_and_total(tmp_path):
    ds, split = fake_bccd(tmp_path)
    md = data_card.build("09", split, {"tag": "hw-16a-k7m2qx", "seed": 1}, ds)
    assert "train 255 · validation 73" in md and "**ตรง**" in md
    assert "| train | 255 | 2550 (255) | 255 (255) | 127 (127) |" in md      # rbc · wbc · plt boxes (images)
    assert "| validation | 73 | 876 (73) | 74 (73) | 73 (73) |" in md
    assert "| images | 72 | 1 |" in md                                      # OK 72 · WARN 1 (wbc 2)


def test_data_card_06_labels_ranks_templates():
    def entries(lo, hi, split):
        out = []
        for lab in ("damaged", "undamaged"):
            for k in range(lo, hi + 1):
                e = {"id": str(len(out)), "sha256": "0" * 64, "rank": k}
                e.update({"label": lab} if split == "train" else {"truth": {"label": lab}})
                out.append(e)
        return out
    split = {"train": entries(401, 2400, "train"), "val": entries(2401, 2650, "val")}
    md = data_card.build("06", split)
    assert "| train | 4000 | 2000 | 2000 |" in md and "| validation | 500 | 250 | 250 |" in md
    assert "**ตรง**" in md and "อาคารในภาพอยู่ในสภาพปกติ ไม่พบความเสียหาย" in md and "r mod 4" in md
    assert "หมายเหตุจากเครื่องมือ" not in md
    split["train"][0]["rank"] = 400                                     # a forbidden rank shows up
    assert "ranks are not exactly 401–2400" in data_card.build("06", split)


# ------------------------------------------------------------------ row 19: COMPARE.md
def write_train_dir(d, val_rows, src=FIX / "trackA" / "train"):
    d.mkdir(parents=True, exist_ok=True)
    for f in ("train-log.csv", "val-log.csv", "train-config.json"):
        (d / f).write_bytes((src / f).read_bytes())
    with open(d / "val_predictions.jsonl", "w") as f:
        for r in val_rows:
            f.write(json.dumps(r) + "\n")


def test_compare_09_hand_example_and_real_logs(tmp_path):
    # problem 09 §6 hand example (trained) · baseline answers 12,1,1 everywhere
    truth = [(12, 1, 1), (9, 2, 0), (6, 1, 4), (15, 1, 2)]
    ans = [(11, 1, 1), (8, 1, 0), (7, 1, 3), (15, 1, 4)]
    rows = []
    for model, src in (("baseline", [(12, 1, 1)] * 4), ("trained", ans)):
        for i, (t, a) in enumerate(zip(truth, src)):
            rows.append({"id": f"v{i}", "model": model, "answer": dict(zip(("rbc", "wbc", "plt"), a)),
                         "truth": dict(zip(("rbc", "wbc", "plt"), t))})
    write_train_dir(tmp_path / "train", rows)
    md = compare_md.build("09", tmp_path / "train")
    assert "| **`status_agreement`** (ตัวชี้วัดหลัก) | **50.0** | **50.0** | 0.0 |" in md
    assert "| `wape_rbc` | " in md and "| 7.1 |" in md.split("`wape_rbc`")[1].split("\n")[0]
    assert "| `wape_plt` | " in md and "42.9" in md.split("`wape_plt`")[1].split("\n")[0]
    # M4c from the real rehearsal logs (10 epochs, val_loss still falling)
    assert "**ยังไม่พบ Overfitting**" in md and "6.0924" in md and "3.8023" in md and "4.8775" in md
    assert "สิ่งที่ควรทำต่อ" in md and "<!-- TODO: run python -m ai.report.pick_wrong" in md


def test_compare_06_hand_example_three_decimals(tmp_path):
    t = ["damaged"] * 5 + ["undamaged"] * 5
    p = ["damaged"] * 4 + ["undamaged"] + ["damaged"] * 2 + ["undamaged"] * 3   # TP 4 FN 1 FP 2 TN 3
    rows = [{"id": str(i), "model": "trained", "answer": {"label": pl, "p_pct": 90, "summary_len": 10},
             "truth": {"label": tl}} for i, (tl, pl) in enumerate(zip(t, p))]
    rows += [{"id": str(i), "model": "baseline", "answer": None, "truth": {"label": tl}} for i, tl in enumerate(t)]
    write_train_dir(tmp_path / "train", rows)
    md = compare_md.build("06", tmp_path / "train")
    assert "| **`f1_damaged`** (ตัวชี้วัดหลัก) | **0.000** | **0.727** | +0.727 |" in md
    assert "| `recall_damaged` | 0.000 | 0.800 | +0.800 |" in md                # 3 decimals, never 0.8
    assert "| `precision_damaged` | 0.000 | 0.667 | +0.667 |" in md


def test_compare_overfitting_found(tmp_path):
    d = tmp_path / "train"
    write_train_dir(d, [{"id": "a", "model": m, "answer": {"rbc": 12, "wbc": 1, "plt": 1},
                         "truth": {"rbc": 12, "wbc": 1, "plt": 1}} for m in ("baseline", "trained")])
    tl = ["tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb"]
    vl = ["tag,ts_utc,epoch,step,val_loss,val_metric"]
    for e, (tr, va) in enumerate([(3.0, 3.1), (2.0, 2.2), (1.5, 2.0), (1.0, 2.3), (0.6, 2.6)], 1):
        tl += [f"t,2026-12-20T08:00:0{e}.000Z,{e * 2 - 1},{e},{tr + 0.1},0,1", f"t,2026-12-20T08:00:0{e}.500Z,{e * 2},{e},{tr - 0.1},0,1"]
        vl.append(f"t,2026-12-20T08:00:0{e}.900Z,{e},{e * 2},{va},0.5")
    (d / "train-log.csv").write_text("\n".join(tl) + "\n")
    (d / "val-log.csv").write_text("\n".join(vl) + "\n")
    md = compare_md.build("09", d)
    assert "**พบ Overfitting หลัง epoch 3**" in md and "1.5000" in md and "2.6000" in md and "early stopping" in md


def test_compare_hidden_completeness_real_predictions(tmp_path):
    q = tmp_path / "quality"
    q.mkdir()
    for f in ("predictions.jsonl", "baseline_predictions.jsonl"):
        (q / f).write_bytes((FIX / "trackA" / "quality" / f).read_bytes())
    ids = [json.loads(x)["id"] for x in (q / "predictions.jsonl").read_text().splitlines()]
    (q / "manifest.csv").write_text("id,sha256\n" + "".join(f"{i},0\n" for i in ids[:-1] + ["zzzz"]))
    out = "\n".join(compare_md.section_hidden(compare_md.get_problem("07"), q))
    assert "| `predictions.jsonl` | 100 | 100 | 1 | 0 | 0 | 51.0% / 49.0% |" in out


# ------------------------------------------------------------------ row 20: M4b picker
def synth_09(n, rng, prefix):
    """Rows of problem 09 where a known fraction is wrong: near-threshold boxes, a WBC > 2 or a null answer."""
    rows, truth = [], {}
    for i in range(n):
        iid = f"{prefix}{i:03d}"
        t = {"rbc": 12, "wbc": 1, "plt": 1}
        boxes = ([{"cls": "RBC", "conf": 0.9, "xyxy": [10, 10, 40, 40]}] * 12
                 + [{"cls": "WBC", "conf": 0.9, "xyxy": [50, 50, 90, 90]}, {"cls": "Platelets", "conf": 0.9, "xyxy": [1, 1, 5, 5]}])
        kind = rng.random()
        if kind < 0.12:                         # extra WBC just above the threshold: wbc 2 -> WARN (truth OK)
            boxes = boxes + [{"cls": "WBC", "conf": 0.27, "xyxy": [0, 0, 9, 9]}]
        elif kind < 0.17:                       # WBC 3 at high conf: ALERT, implausible (dataset max 2)
            boxes = boxes + [{"cls": "WBC", "conf": 0.8, "xyxy": [0, 0, 9, 9]}] * 2
        elif kind < 0.30:                       # near-threshold box that is right (truth has it)
            boxes = boxes + [{"cls": "Platelets", "conf": 0.28, "xyxy": [0, 0, 9, 9]}]
            t = {"rbc": 12, "wbc": 1, "plt": 2}
        raw = {"boxes": boxes, "conf_threshold": 0.25, "imgsz": 640}
        from ai.problems import p09
        ans = None if kind > 0.985 else p09.to_answer(raw)
        rows.append({"id": iid, "model": "trained", "raw": raw if ans else {}, "answer": ans, "truth": t,
                     "error": None if ans else "http 500"})
        truth[iid] = t
    return rows, truth


def test_pick_wrong_09_mostly_really_wrong_and_sheet(tmp_path):
    from PIL import Image
    from ai.problems import p09
    rng = random.Random(7)
    val, _ = synth_09(300, rng, "v")
    hidden, truth = synth_09(100, rng, "h")
    hd = tmp_path / "hidden"
    hd.mkdir()
    for r in hidden[:30]:
        Image.new("RGB", (640, 480), (200, 150, 160)).save(hd / f"{r['id']}.jpg")
    pred = tmp_path / "pred.jsonl"
    pred.write_text("".join(json.dumps({k: v for k, v in r.items() if k != "truth"}) + "\n" for r in hidden))
    vp = tmp_path / "val.jsonl"
    vp.write_text("".join(json.dumps(r) + "\n" for r in val))
    out = pick_wrong.main(["--problem", "09", "--pred", str(pred), "--val", str(vp), "--hidden", str(hd),
                           "--out-json", str(tmp_path / "m4b.json")])
    picks = out["picks"]
    assert 3 <= len(picks) <= 10 and out["n"] == len(picks) and out["calibrated_on_val"]
    really = sum(pick_wrong.is_wrong(p09, p["answer"], truth[p["id"]]) for p in picks)
    assert 5 * really >= 4 * len(picks)                                  # brief 15 Dec: >= 80 % really wrong
    assert picks[0]["group"] == "error"                                  # null answer first: certainly wrong
    im = Image.open(tmp_path / "m4b.png")
    assert im.width > 1000 and im.height > 400
    # COMPARE.md takes the picks
    md = "\n".join(compare_md.section_m4b(p09, json.loads((tmp_path / "m4b.json").read_text())))
    assert md.count("| `h") == len(picks) and "กลุ่มสาเหตุ" in md


def test_pick_wrong_06_low_confidence_first():
    from ai.problems import p06
    rows = [{"id": f"i{c}", "model": "trained", "answer": {"label": "damaged", "p_pct": c, "summary_len": 5},
             "raw": {}} for c in (99, 51, 97, 62, 88)]
    rows.append({"id": "inull", "model": "trained", "answer": None, "raw": {}})
    ranked, _ = pick_wrong.rank(p06, rows)
    assert [r["id"] for r in ranked] == ["inull", "i51", "i62", "i88", "i97", "i99"]
    assert pick_wrong.is_wrong(p06, None, {"label": "undamaged"})


def test_pick_wrong_real_rehearsal_predictions_run(tmp_path):
    out = pick_wrong.main(["--problem", "07", "--pred", str(FIX / "trackA" / "quality" / "predictions.jsonl"),
                           "--baseline", str(FIX / "trackA" / "quality" / "baseline_predictions.jsonl"),
                           "--out-json", str(tmp_path / "m.json")])
    k = len(out["picks"])
    assert 3 <= k <= 10 and len({p["id"] for p in out["picks"]}) == k
    assert (tmp_path / "m.png").exists()                               # tiles say "no image file"


def test_choose_k_prefers_fewer_sure_picks():
    sure, weak = {"p_wrong": 0.97}, {"p_wrong": 0.4}
    k, p = pick_wrong.choose_k([sure] * 4 + [weak] * 8)
    assert k == 5 and p > 0.9                     # 4 sure + 1 weak still meets 4 of 5; more weak ones would not
    assert pick_wrong.choose_k([sure] * 12)[0] == 10
    assert pick_wrong.choose_k([weak] * 2)[0] == 2                    # fewer rows than 3: take what there is
    assert [pick_wrong.need_wrong(k) for k in (3, 4, 5, 9, 10)] == [3, 4, 4, 8, 8]


# ------------------------------------------------------------------ row 19: SERVING.md
def test_serving_real_rehearsal_track_a():
    md = serving_md.build("07", FIX / "trackA" / "serving")
    assert "| `c1` | **4** | 91.6667 (n=4) |" in md and "| `c3` | **64** | 848.1333 (n=64) |" in md
    assert "`c2 ÷ c1` = 32 ÷ 4 = **8.00×**" in md and "`c3 ÷ c2` = 64 ÷ 32 = **2.00×**" in md
    assert "| `c3` | 8 (4 บน GPU 0 · 4 บน GPU 1) | 32 (cluster.sh default) | 1 | 10s |" in md
    assert "| 2 | 1 | 5296 | 0 | 0.0 | 88.2667 | 26 | PASS |" in md          # copied as in summary.json
    assert "26 บรรทัดเรื่อง upstream ของกลุ่ม GPU 1" in md                  # K11 evidence in nginx_error.log
    assert "WARNING C3a: c2 ran levels [1, 8, 32]" in md                   # the rehearsal trimmed the levels


def test_serving_real_rehearsal_track_b_and_overrides():
    md = serving_md.build("02", FIX / "trackB" / "serving", overrides={"c2": 64, "c3": 64})
    assert "| `c2` | 1 (1 บน GPU 0 · 0 บน GPU 1) | 64 (given) | 1 | 30s |" in md
    assert "| [30, 40) | 2118 | 42 | 0 |" in md and "proxy_buffering off" in md
    assert "93.33333333333333" in md                                       # speed_p5_tps exactly as in the JSON


def test_serving_specs_from_serve_logs(tmp_path):
    (tmp_path / "8101.log").write_text("[2026-12-11T09:00:00.000Z] start weights=x max_batch=1 gpu=0\nlog\n"
                                       "[2026-12-11T10:05:00.000Z] start weights=x max_batch=16 gpu=0\n")
    specs = serving_md.serve_specs(tmp_path)
    assert serving_md.batch_from_specs(specs, [8101], common_ms("2026-12-11T10:03:00.000Z"), "max_batch") == "1"
    assert serving_md.batch_from_specs(specs, [8101], common_ms("2026-12-11T10:06:00.000Z"), "max_batch") == "16"


def common_ms(s):
    from ai.common.jsonl import parse_utc_ms
    return parse_utc_ms(s)


def test_serving_k10_self_check(tmp_path):
    from ai.loadgen import summarize
    from ai.tests.test_summarize import SLO_A, track_a_lines
    lines = track_a_lines()
    raw = tmp_path / "loadgen_raw.jsonl"
    raw.write_text("".join(json.dumps(x) + "\n" for x in lines))
    s = summarize.summarize(lines, track="A", slo=SLO_A)
    assert serving_md.k10_check(raw, "A", SLO_A, None, s) == []
    s["c1"]["capacity"] += 1
    s["c1"]["levels"][0]["p95_ms"] *= 1.05
    bad = serving_md.k10_check(raw, "A", SLO_A, None, s)
    assert any("capacity" in b for b in bad) and any("p95_ms" in b for b in bad)


# ------------------------------------------------------------------ row 18 + 19: teardown + cost.md
SECRET_INSTANCE = {
    "id": 65186183, "label": "hw-16a-k7m2qx", "gpu_name": "RTX 4090", "num_gpus": 2, "dph_total": 0.75,
    "dph_base": 0.7, "storage_total_cost": 0.05, "start_date": 1796947778.9, "duration": 7200.0,
    "extra_env": [["HF_TOKEN", "hf_abcdefghijklmnopqrstuvwxyz123456"]], "jupyter_token": "deadbeef" * 8,
    "onstart": "export GH_EVIDENCE_TOKEN=github_pat_11AAAAAAA0123456789_abcdefghij", "ssh_key": "ssh-ed25519 AAAAC3 me",
    "nested": {"instance_api_key": "k" * 40, "note": "password=SuperSecretValue12345678"},
    "ports": {"22/tcp": [{"HostPort": "40635"}]}, "machine_dir_ssh_port": 40000,
}


def test_scrub_instance_json(tmp_path, capsys):
    src = tmp_path / "raw.json"
    src.write_text(json.dumps(SECRET_INSTANCE))
    clean, found = teardown.main(["scrub", str(src), "--out", str(tmp_path / "vast_instance_end.json"),
                                  "--captured-utc", "2026-12-20T10:00:00Z"])
    text = (tmp_path / "vast_instance_end.json").read_text()
    for secret in ("hf_abc", "deadbeef", "github_pat_", "ssh-ed25519", "kkkkkkkk", "SuperSecret"):
        assert secret not in text
    for k in teardown.REQUIRED_KEYS:
        assert k in clean and clean[k] is None
    assert clean["id"] == 65186183 and clean["machine_dir_ssh_port"] == 40000 and clean["ports"]
    assert clean["captured_utc"] == "2026-12-20T10:00:00Z"
    err = capsys.readouterr().err
    assert "extra_env" in err and "hf_abc" not in err                    # names only, never values


def test_instances_empty(tmp_path):
    saved = tmp_path / "show.txt"
    saved.write_text("\x1b[97mID  Status  Label\x1b[0m\n(no instances)\n")
    out = tmp_path / "instances_empty.txt"
    teardown.main(["empty", str(saved), "--label", "hw-16a-k7m2qx", "--instance-id", "65186183",
                   "--out", str(out), "--captured-utc", "2026-12-20T10:05:00Z"])
    lines = out.read_text().splitlines()
    assert lines[0] == "# captured_utc: 2026-12-20T10:05:00Z" and "\x1b" not in out.read_text()
    saved.write_text("65186183  running  hw-16a-k7m2qx\n")
    out.unlink()
    with pytest.raises(SystemExit) as e:
        teardown.main(["empty", str(saved), "--label", "hw-16a-k7m2qx", "--instance-id", "65186183",
                       "--out", str(out)])
    assert e.value.code == 3 and not out.exists()
    saved.write_text(json.dumps([{"id": 1, "label": "other"}]))
    teardown.main(["empty", str(saved), "--label", "hw-16a-k7m2qx", "--instance-id", "65186183", "--out", str(out)])


def test_cost_md_total_from_billing_rows(tmp_path):
    inst = teardown.scrub(SECRET_INSTANCE)
    inst["captured_utc"] = "2026-12-20T10:00:00Z"
    ij = tmp_path / "vast_instance_end.json"
    ij.write_text(json.dumps(inst))
    bill = tmp_path / "vast_billing.csv"
    with open(bill, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Date", "Description", "Amount ($)"])
        w.writerow(["2026-12-20", "Instance 65186183 GPU charges", "$1.4012"])
        w.writerow(["2026-12-20", "Instance 65186183 storage", "0.1000"])
        w.writerow(["2026-12-20", "Instance 65186183 bandwidth download", "0.0021"])
        w.writerow(["2026-12-20", "Instance 99999999 GPU charges", "5.0000"])   # another machine: not counted
        w.writerow(["2026-12-19", "Credit purchase", "-20.00"])
    empty = tmp_path / "instances_empty.txt"
    empty.write_text("# captured_utc: 2026-12-20T10:01:00Z\n")
    text, total = cost_md.build(bill, [inst], empty)
    assert str(total) == "1.5033"
    assert "| `65186183` | `hw-16a-k7m2qx` | 2× RTX 4090 | 0.7500 | 2026-12-11T00:09:38Z | 2026-12-20T10:00:00Z |" in text
    assert "| 1.4012 | 0.1000 | 0.0021 | **1.5033** |" in text and "**ยอดรวมทั้งหมด: 1.5033 USD**" in text
    # a bill without a breakdown: GPU / disk become estimates from the rates, the total stays the bill's
    with open(bill, "w", newline="") as f:
        csv.writer(f).writerows([["description", "cost"], ["Instance 65186183 charges - 1 day", "1.5100"]])
    text, total = cost_md.build(bill, [inst], None)
    assert str(total) == "1.5100" and "≈ 1.4000" in text and "≈ 0.1000" in text


# ------------------------------------------------------------------ row 9: E2E.md
def test_e2e_pick_order_and_report(tmp_path):
    h = tmp_path / "hidden"
    h.mkdir()
    ids = [f"{i:08x}" for i in range(15)]
    for i in ids:
        (h / f"{i}.jpg").write_bytes(i.encode())
    (h / "manifest.csv").write_text("id,sha256\n" + "".join(f"{i},0\n" for i in ids))
    want = noncemod.order("abc123def456", ids)[:10]
    got = e2e_report.main(["pick", "--hidden", str(h), "--nonce", "abc123def456", "--out", str(tmp_path / "c1")])
    assert got == want and sorted(p.stem for p in (tmp_path / "c1").iterdir()) == sorted(want)
    rows, log = [], []
    for k, iid in enumerate(want):
        rid = f"{k:032x}"
        up = "127.0.0.1:8101" if k % 2 else "127.0.0.1:8202"
        rows.append({"item": f"{iid}.jpg", "status": "OK", "requestId": rid, "upstream": up})
        log.append(f"{rid}|1797760000.{k:03d}|{up}|0.020|0.021|200|POST|/v1/detect|hw-16a-k7m2qx")
    rows.append({"item": f"{want[0]}.jpg", "status": "ERROR", "requestId": "f" * 32, "upstream": "x:1"})  # older row
    (tmp_path / "access.log").write_text("\n".join(log) + "\n")
    (tmp_path / "results.json").write_text(json.dumps({"ok": True, "rows": rows}))
    args = ["report", "--hidden", str(h), "--nonce", "abc123def456", "--results-json", str(tmp_path / "results.json"),
            "--access-log", str(tmp_path / "access.log"), "--tag", "hw-16a-k7m2qx", "--out", str(tmp_path / "E2E.md")]
    e2e_report.main(args)
    md = (tmp_path / "E2E.md").read_text()
    assert md.count("| `127.0.0.1:") == 10 and "**ผ่าน**" in md and "GPU 0, GPU 1" in md
    # a request_id missing from the log and a single GPU group both fail (exit 2)
    (tmp_path / "access.log").write_text("\n".join(log[1:]) + "\n")
    for r in rows:
        r["upstream"] = "127.0.0.1:8101"
    (tmp_path / "results.json").write_text(json.dumps(rows))
    with pytest.raises(SystemExit) as e:
        e2e_report.main(args)
    assert e.value.code == 2
    md = (tmp_path / "E2E.md").read_text()
    assert "ไม่ผ่าน" in md and "not in nginx_access.log" in md and "C1a needs both" in md
