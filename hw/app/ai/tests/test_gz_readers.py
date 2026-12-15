"""Readers of the serving logs still work after ai.report.gz_big replaced a log by <name>.gz (B11 F2 · F3)."""
import gzip
import os

from ai.eval.e2e_report import read_access_log
from ai.report.serving_md import error_log_hits

ACCESS = ("rid-1|1765800000.123|127.0.0.1:8001|-|-|200|-|-|hw-16b-r4hadj\n"
          "rid-2|1765800001.500|127.0.0.1:8002|-|-|200|-|-|hw-16b-r4hadj\n")
ERROR = ('2026/12/15 10:00:31 [error] 1#1: *5 connect() failed (111: Connection refused) while connecting to upstream, '
         'upstream: "http://127.0.0.1:8002/v1/chat/completions"\n')
STOP = "2026-12-15T10:00:30.000Z"


def _gzip(path):
    with open(path, "rb") as i, gzip.open(str(path) + ".gz", "wb") as o:
        o.write(i.read())
    os.remove(path)


def test_access_log_plain_and_gz(tmp_path):
    p = tmp_path / "nginx_access.log"
    p.write_text(ACCESS)
    plain = read_access_log(p)
    assert sorted(plain) == ["rid-1", "rid-2"] and plain["rid-2"]["upstream"] == "127.0.0.1:8002"
    _gzip(p)
    assert read_access_log(p) == plain                                  # raw name, only .gz left
    assert read_access_log(str(p) + ".gz") == plain                     # .gz passed directly


def test_error_log_plain_and_gz(tmp_path):
    p = tmp_path / "nginx_error.log"
    p.write_text(ERROR)
    plain = error_log_hits(p, STOP, [8002])
    assert plain == {"lines": 1, "first": "2026/12/15 10:00:31"}
    _gzip(p)
    assert error_log_hits(p, STOP, [8002]) == plain
    assert error_log_hits(str(p) + ".gz", STOP, [8002]) == plain
    assert error_log_hits(tmp_path / "missing.log", STOP, [8002]) is None
