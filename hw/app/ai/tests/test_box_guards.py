"""B11 guards of run_16b.sh: K6 fails closed (ai.box.k6), K8 shares on raw counts over ALL requests (ai.box.k8),
gz_big never on the box, and the box script itself never gzips or moves raw logs."""
import csv
import gzip
import hashlib
import json
import re
from pathlib import Path

import pytest

from ai.box import k6, k8, train_k6
from ai.problems import p06
from ai.report import common, gz_big

APP = Path(__file__).resolve().parents[2]


# ---------------------------------------------------------------- K6
def _img(d, name, data):
    d.mkdir(parents=True, exist_ok=True)
    (d / name).write_bytes(data)
    return hashlib.sha256(data).hexdigest()


def _world(tmp_path, train_rank=401, val_rank=2401):
    hidden, forb = tmp_path / "hidden_eval", tmp_path / "data" / "forbidden"
    hs = _img(hidden, "h1.jpg", b"hidden-1")
    with open(hidden / "manifest.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "sha256"])
        w.writerow(["h1.jpg", hs])
    _img(forb, "7.jpg", b"forbidden-7")
    split = tmp_path / "split.json"
    split.write_text(json.dumps({
        "train": [{"id": "500", "sha256": hashlib.sha256(b"t500").hexdigest(), "rank": train_rank}],
        "val": [{"id": "3000", "sha256": hashlib.sha256(b"v3000").hexdigest(), "rank": val_rank}]}))
    return split, hidden, forb


def test_k6_ranks_match_problem_06():
    assert (k6.TRAIN_RANKS, k6.VAL_RANKS) == (p06.TRAIN_RANKS, p06.VAL_RANKS)


def test_k6_ok(tmp_path):
    split, hidden, forb = _world(tmp_path)
    r = k6.check(split, hidden, forb)
    assert r["ok"], r["fail"]
    assert k6.main(["check", "--split", str(split), "--hidden", str(hidden), "--forbidden", str(forb)]) == 0


@pytest.mark.parametrize("breaks", ["no_split", "empty_split", "bad_json", "empty_train", "no_hidden_dir",
                                    "hidden_no_images", "no_manifest", "no_forbidden_dir", "empty_forbidden"])
def test_k6_fails_closed(tmp_path, breaks):
    split, hidden, forb = _world(tmp_path)
    if breaks == "no_split":
        split.unlink()
    elif breaks == "empty_split":
        split.write_text("")
    elif breaks == "bad_json":
        split.write_text("{")
    elif breaks == "empty_train":
        s = json.loads(split.read_text()); s["train"] = []; split.write_text(json.dumps(s))
    elif breaks == "no_hidden_dir":
        hidden = tmp_path / "nope"
    elif breaks == "hidden_no_images":
        (hidden / "h1.jpg").unlink()
    elif breaks == "no_manifest":
        (hidden / "manifest.csv").unlink()
    elif breaks == "no_forbidden_dir":
        forb = tmp_path / "nope2"
    elif breaks == "empty_forbidden":
        (forb / "7.jpg").unlink()
    r = k6.check(split, hidden, forb)
    assert not r["ok"] and r["fail"]


def test_k6_overlaps_and_ranks(tmp_path):
    split, hidden, forb = _world(tmp_path)
    s = json.loads(split.read_text())
    s["train"].append({"id": "600", "sha256": hashlib.sha256(b"hidden-1").hexdigest(), "rank": 402})
    split.write_text(json.dumps(s))
    assert k6.check(split, hidden, forb)["overlap_hidden"] == ["600=h1.jpg"]
    s["train"][-1] = {"id": "601", "sha256": hashlib.sha256(b"forbidden-7").hexdigest(), "rank": 403}
    split.write_text(json.dumps(s))
    assert k6.check(split, hidden, forb)["overlap_forbidden"] == ["601=7.jpg"]
    s["train"][-1] = {"id": "7", "sha256": hashlib.sha256(b"other").hexdigest(), "rank": 404}   # same row id
    split.write_text(json.dumps(s))
    assert k6.check(split, hidden, forb)["overlap_forbidden_id"] == ["7"]
    s["train"][-1] = {"id": "602", "sha256": None, "rank": 405}
    split.write_text(json.dumps(s))
    assert not k6.check(split, hidden, forb)["ok"]
    for tr, va in ((400, 2401), (2401, 2401), (401, 2400), (401, 2651), (401, None)):
        split2, h2, f2 = _world(tmp_path / f"r{tr}_{va}", tr, va)
        assert not k6.check(split2, h2, f2)["ok"], (tr, va)
    split3, h3, f3 = _world(tmp_path / "edge", 2400, 2650)
    assert k6.check(split3, h3, f3)["ok"]


@pytest.mark.parametrize("bad", ["a-string", 42, None, ["list"], True])
def test_k6_rejects_non_object_entries(tmp_path, bad):
    split, hidden, forb = _world(tmp_path)
    s = json.loads(split.read_text())
    s["train"].append(bad)                                   # valid object stays, extra entry cannot be checked
    split.write_text(json.dumps(s))
    r = k6.check(split, hidden, forb)
    assert not r["ok"] and r["not_object"] == ["train[1]"]


@pytest.mark.parametrize("sha", ["", "abc", 123, ["x" * 64], "g" * 64])
def test_k6_rejects_bad_sha256(tmp_path, sha):
    split, hidden, forb = _world(tmp_path)
    s = json.loads(split.read_text())
    s["val"][0]["sha256"] = sha
    split.write_text(json.dumps(s))
    assert not k6.check(split, hidden, forb)["ok"]


def test_k6_hidden_overlap_case_insensitive(tmp_path):
    split, hidden, forb = _world(tmp_path)
    s = json.loads(split.read_text())
    s["train"][0]["sha256"] = hashlib.sha256(b"hidden-1").hexdigest().upper()
    split.write_text(json.dumps(s))
    assert k6.check(split, hidden, forb)["overlap_hidden"]


def _fake_train_lora(monkeypatch, split_obj):
    """train_lora.main stand-in: writes split.json through the module's write_split, then 'trains' (records it)."""
    from ai.train import train_lora
    steps = []

    def fake_write_split(path, *a, **kw):
        Path(path).write_text(json.dumps(split_obj))

    def fake_main(argv):
        steps.append(("argv", argv))
        train_lora.write_split(Path(argv[argv.index("--results") + 1]) / "split.json")
        steps.append("trained")
        return 0
    monkeypatch.setattr(train_lora, "write_split", fake_write_split)
    monkeypatch.setattr(train_lora, "main", fake_main)
    return steps


def test_train_k6_gate_runs_after_write_before_training(tmp_path, monkeypatch):
    split, hidden, forb = _world(tmp_path)
    res = tmp_path / "res"; res.mkdir()
    steps = _fake_train_lora(monkeypatch, json.loads(split.read_text()))
    log = tmp_path / "logs" / "k6_gate.txt"
    rc = train_k6.main(["--hidden", str(hidden), "--forbidden", str(forb), "--k6-log", str(log),
                        "--", "--problem", "06", "--results", str(res)])
    assert rc == 0 and steps[-1] == "trained" and steps[0] == ("argv", ["--problem", "06", "--results", str(res)])
    assert log.read_text().splitlines()[-1] == "K6 OK"


@pytest.mark.parametrize("bad", ["hidden_overlap", "non_object", "forbidden_missing"])
def test_train_k6_gate_stops_before_training(tmp_path, monkeypatch, bad):
    split, hidden, forb = _world(tmp_path)
    s = json.loads(split.read_text())
    if bad == "hidden_overlap":
        s["train"][0]["sha256"] = hashlib.sha256(b"hidden-1").hexdigest()
    elif bad == "non_object":
        s["train"].append("x")
    else:
        forb = tmp_path / "nope"
    res = tmp_path / "res"; res.mkdir()
    steps = _fake_train_lora(monkeypatch, s)
    with pytest.raises(SystemExit) as e:
        train_k6.main(["--hidden", str(hidden), "--forbidden", str(forb), "--", "--results", str(res)])
    assert e.value.code == train_k6.K6_FAIL_RC and "trained" not in steps


def test_train_k6_wraps_the_real_write_split_call():
    """The gate patches the name train_lora.main calls, and that call comes before the model loads."""
    src = (APP / "ai/train/train_lora.py").read_text()
    assert "from ai.problems.data import write_split" in src
    body = src[src.index("def main("):]
    assert body.index("write_split(results / \"split.json\"") < body.index("load_model(")


def test_k6_forbidden_rows_written(tmp_path):
    labels = [0] * 2700 + [1] * 2700
    ds = [{"label": lab, "image": {"bytes": b"\xff\xd8" + str(i).encode()}} for i, lab in enumerate(labels)]
    n = k6.write_forbidden(tmp_path, ds=ds)
    assert n == 2 * (400 + 50)                           # ranks 1-400 and 2,651-2,700 of each label
    listing = [json.loads(line) for line in (tmp_path / "forbidden.jsonl").read_text().splitlines()]
    ranks = {r["rank"] for r in listing}
    assert ranks == set(range(1, 401)) | set(range(2651, 2701))
    tr, va = p06.select_rows(labels)
    assert not {str(r[0]) for r in tr + va} & {r["id"] for r in listing}
    assert len(list((tmp_path / "forbidden").iterdir())) == n


# ---------------------------------------------------------------- K8
def _rows(a, b, none=0, other=None):
    return ([{"x_upstream": "127.0.0.1:8001"}] * a + [{"x_upstream": "127.0.0.1:8002"}] * b
            + [{"x_upstream": None}] * none + ([{"x_upstream": other}] if other else []))


def test_k8_raw_counts_denominator_all_requests():
    assert k8.shares(_rows(50, 50))["ok"]
    assert k8.shares(_rows(80, 20))["ok"]                # exactly 20 % (5 * 20 == 100)
    assert not k8.shares(_rows(81, 19))["ok"]
    # 30 answered by GPU 1, but 75 no-upstream rows: 30/175 < 20 % -> FAIL (run 2 counted 30/100 and passed)
    s = k8.shares(_rows(70, 30, none=75))
    assert not s["ok"] and s["below_20pct"] == ["gpu1"] and s["requests"] == 175
    assert k8.shares(_rows(40, 20, none=40))["ok"]       # 20/100 exactly, no rounding
    assert not k8.shares(_rows(40, 20, none=41))["ok"]   # 20/101
    assert not k8.shares([])["ok"]


def test_k8_last_address_and_external():
    rows = [{"x_upstream": "127.0.0.1:8002, 127.0.0.1:8001"}] * 5 + [{"x_upstream": "127.0.0.1:8002"}] * 5
    assert k8.shares(rows)["by_group"] == {"gpu0": 5, "gpu1": 5}
    s = k8.shares(_rows(50, 50, other="10.0.0.5:8002"))
    assert not s["ok"] and s["external"] == ["10.0.0.5:8002"]
    assert not k8.shares(_rows(50, 50, other="127.0.0.1:8101"))["ok"]     # a track A port is not allowed here


def test_k8_cli_config_and_gz(tmp_path):
    p = tmp_path / "loadgen_raw.jsonl"
    rows = [dict(r, config="c3") for r in _rows(60, 40)] + [dict(r, config="c1") for r in _rows(100, 0)]
    p.write_text("".join(json.dumps(r) + "\n" for r in rows))
    assert k8.main(["--config", "c3", str(p)]) == 0
    assert k8.main([str(p)]) == 0                         # 160/40 over all 200 rows = 20 %
    assert k8.main(["--config", "c1", str(p)]) == 1
    with open(p, "rb") as i, gzip.open(str(p) + ".gz", "wb") as o:
        o.write(i.read())
    p.unlink()
    assert k8.main(["--config", "c3", str(p)]) == 0
    assert k8.main([str(tmp_path / "missing.jsonl")]) == 1


# ---------------------------------------------------------------- logs > 50 MB: Mac copy only
def test_gz_big_refuses_box_results(tmp_path, monkeypatch):
    res = tmp_path / "hw" / "results"
    (res / "serving").mkdir(parents=True)
    (res / "serving" / "nginx_access.log").write_text("x" * 2000)
    monkeypatch.setattr(common, "BOX_RESULTS", res)
    monkeypatch.setattr(common, "BOX_PHASE", tmp_path / "hw" / "PHASE")
    (tmp_path / "hw" / "PHASE").write_text("teardown\n")
    with pytest.raises(SystemExit):
        gz_big.main([str(res / "serving"), "--apply", "--limit-mb", "0.001", "--keep-dir", str(tmp_path / "k")])
    assert (res / "serving" / "nginx_access.log").exists()
    assert gz_big.main([str(res / "serving"), "--limit-mb", "0.001"]) == []          # dry run still allowed
    (tmp_path / "hw" / "PHASE").unlink()                                            # Mac (no ~/hw/PHASE)
    assert gz_big.main([str(res / "serving"), "--apply", "--limit-mb", "0.001", "--keep-dir", str(tmp_path / "k")])


def test_box_script_never_gzips_or_moves_raw_logs():
    code = "\n".join(line.split("#", 1)[0] if not line.lstrip().startswith("#") else ""
                     for line in (APP / "ai/box/run_16b.sh").read_text().splitlines())
    banner = re.compile(r'banner "BOX DONE.*?"', re.S)
    code = banner.sub("", code)
    assert "-m ai.report.gz_big" not in code                                 # only named in the Mac banner
    assert not re.search(r"(^|[;|&(]|then|do)\s*(gzip|pigz|xz|zstd)\b", code, re.M)
    assert not re.search(r"\b(mv|rm)\b[^\n]*(nginx_access|nginx_error|loadgen_raw|results/serving)", code)
    assert "ai.box.k6 check" in code and "ai.box.k8" in code


def test_box_script_trains_only_through_the_k6_gate():
    code = (APP / "ai/box/run_16b.sh").read_text()
    runs = re.findall(r"py -u -m (ai\.\S+)", code)
    assert runs and set(runs) == {"ai.box.train_k6"}                       # never train_lora directly
    assert code.count('"${K6_ARGS[@]}" --') == 2 and '[ "$rc" = 6 ] && die' in code
    assert re.search(r"TRAIN_PAT=.*box\\.train_k6", code)
