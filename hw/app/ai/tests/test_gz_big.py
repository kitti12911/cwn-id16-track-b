"""gz_big: logs over the limit become .gz + raw sha256, raw moved out; readers still open them."""
import gzip
import hashlib
import json

from ai.common import jsonl
from ai.report import common, gz_big


def test_compress_big_only_and_readers_follow(tmp_path):
    serving = tmp_path / "serving"
    serving.mkdir()
    big = serving / "loadgen_raw.jsonl"
    big.write_text("".join(json.dumps({"i": i, "pad": "x" * 200}) + "\n" for i in range(3000)))
    small = serving / "nginx_error.log"
    small.write_text("tiny\n")
    raw_sha = hashlib.sha256(big.read_bytes()).hexdigest()
    assert gz_big.main([str(serving), "--limit-mb", "0.1"]) == [] and big.exists()      # dry run changes nothing
    out = gz_big.main([str(serving), "--apply", "--limit-mb", "0.1", "--keep-dir", str(tmp_path / "keep")])
    gz = serving / "loadgen_raw.jsonl.gz"
    assert out == [str(gz)] and not big.exists() and small.exists()
    assert (tmp_path / "keep" / "loadgen_raw.jsonl").exists()
    assert hashlib.sha256(gzip.open(gz).read()).hexdigest() == raw_sha
    assert (serving / "loadgen_raw.jsonl.gz.sha256").read_text().split()[0] == raw_sha
    assert len(jsonl.read(big)) == 3000 and common.read_jsonl(big)[-1]["i"] == 2999
