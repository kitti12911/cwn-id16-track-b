"""nonce / ORDER / loadgen item rule, tag, phase, jsonl times."""
import hashlib
import json

import pytest

from ai.common import jsonl, nonce, phase, tag

NONCE = "k7m2qx9d4tza"   # the brief's example nonce


def test_seed_matches_brief_formula():
    assert nonce.seed(NONCE) == int(hashlib.sha256(NONCE.encode()).hexdigest()[:8], 16)
    assert nonce.seed(NONCE) == int(hashlib.sha256(b"k7m2qx9d4tza").hexdigest()[:8], 16)
    assert 0 <= nonce.seed(NONCE) < 2 ** 32


def test_order_matches_brief_formula():
    ids = [f"id{i:03d}" for i in range(50)]
    want = sorted(ids, key=lambda i: hashlib.sha256(f"{NONCE}:{i}".encode()).hexdigest())
    assert nonce.order(NONCE, ids) == want
    assert nonce.order(NONCE, list(reversed(ids))) == want        # input order does not matter
    assert nonce.order("other0000000", ids) != want


def test_loadgen_item_rule():
    order = ["a", "b", "c"]
    # user u, request j -> ORDER[(u + j) % len(ORDER)]
    assert [nonce.loadgen_item(order, 0, j) for j in range(4)] == ["a", "b", "c", "a"]
    assert [nonce.loadgen_item(order, 2, j) for j in range(3)] == ["c", "a", "b"]
    assert nonce.loadgen_item(order, 7, 5) == order[12 % 3]


def test_get_nonce(monkeypatch, tmp_path):
    monkeypatch.setenv("NONCE", "abc123def456")
    assert nonce.get_nonce() == "abc123def456"
    assert nonce.get_nonce("zzz") == "zzz"
    monkeypatch.delenv("NONCE")
    monkeypatch.setattr(nonce, "NONCE_FILE", tmp_path / "NONCE")
    with pytest.raises(SystemExit):
        nonce.get_nonce()
    (tmp_path / "NONCE").write_text("fromfile1234\n")
    assert nonce.get_nonce() == "fromfile1234"


def test_tag():
    assert tag.make_tag(3, "A", NONCE) == "hw-3a-k7m2qx"
    assert tag.make_tag("16", "b", NONCE) == "hw-16b-k7m2qx"
    assert tag.is_valid("hw-3a-k7m2qx") and not tag.is_valid("hw-3c-k7m2qx")
    with pytest.raises(ValueError):
        tag.make_tag(3, "C", NONCE)


def test_phase(tmp_path):
    f = tmp_path / "PHASE"
    assert phase.read_phase(f) is None
    phase.write_phase("eval", f)
    assert phase.read_phase(f) == "eval" and f.read_text() == "eval\n"
    with pytest.raises(ValueError):
        phase.write_phase("party", f)


def test_utc_iso_and_parse():
    t = 1797754530.1239                                         # 2026-12-20T08:15:30.123Z
    s = jsonl.utc_iso(t)
    assert s == "2026-12-20T08:15:30.123Z"
    assert jsonl.parse_utc_ms(s) == 1797754530123
    assert jsonl.parse_utc_ms("2026-12-20T08:15:30Z") == 1797754530000
    assert jsonl.utc_iso(0) == "1970-01-01T00:00:00.000Z"


def test_jsonl_writer(tmp_path):
    p = tmp_path / "sub" / "x.jsonl"
    with jsonl.JsonlWriter(p) as w:
        w.write({"a": 1, "t": "ไทย"})
        assert p.read_text(encoding="utf-8").endswith("\n")     # flushed at once
    jsonl.append(p, {"b": 2})
    assert jsonl.read(p) == [{"a": 1, "t": "ไทย"}, {"b": 2}]
    assert "ไทย" in p.read_text(encoding="utf-8")
    assert json.loads(p.read_text(encoding="utf-8").splitlines()[1]) == {"b": 2}
