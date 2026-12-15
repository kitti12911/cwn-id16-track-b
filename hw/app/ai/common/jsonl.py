"""JSON Lines + UTC time helpers shared by eval, loadgen and failover.

Every result line is appended and flushed at once (results are written while running, never later).
Times are UTC ISO 8601 with milliseconds and `Z`, e.g. 2026-12-20T08:15:30.123Z.
"""
import calendar
import json
import os
import threading
import time
from datetime import datetime, timezone
from pathlib import Path


def utc_iso(t=None):
    """Epoch seconds (default now) -> '2026-12-20T08:15:30.123Z' (milliseconds truncated)."""
    if t is None:
        t = time.time()
    ms = int(t * 1000)
    return datetime.fromtimestamp(ms // 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S") + f".{ms % 1000:03d}Z"


def parse_utc_ms(s):
    """'2026-12-20T08:15:30.123Z' -> integer milliseconds since the epoch (exact, no float)."""
    if s is None:
        return None
    s = s.strip()
    if s.endswith("Z"):
        s = s[:-1]
    main, _, frac = s.partition(".")
    tm = time.strptime(main, "%Y-%m-%dT%H:%M:%S")
    ms = int((frac + "000")[:3]) if frac else 0
    return calendar.timegm(tm) * 1000 + ms


def dumps(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(", ", ": "))


def append(path, obj):
    """Append one JSON line and flush to disk."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a", encoding="utf-8") as f:
        f.write(dumps(obj) + "\n")
        f.flush()
        os.fsync(f.fileno())


class JsonlWriter:
    """Thread-safe appender that keeps the file open; every line is flushed at once."""

    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._f = open(self.path, "a", encoding="utf-8")
        self._lock = threading.Lock()
        self.count = 0

    def write(self, obj):
        line = dumps(obj) + "\n"
        with self._lock:
            self._f.write(line)
            self._f.flush()
            self.count += 1

    def close(self):
        with self._lock:
            self._f.flush()
            os.fsync(self._f.fileno())
            self._f.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def read(path):
    """All JSON objects of a .jsonl file (blank lines skipped)."""
    out = []
    p = os.path.expanduser(str(path))
    if not os.path.exists(p) and os.path.exists(p + ".gz"):    # big logs are committed as .gz (brief 15 Dec)
        import gzip
        f = gzip.open(p + ".gz", "rt", encoding="utf-8")
    else:
        f = open(p, encoding="utf-8")
    with f:
        for n, line in enumerate(f, 1):
            line = line.strip()
            if line:
                try:
                    out.append(json.loads(line))
                except json.JSONDecodeError as e:
                    raise ValueError(f"{path}:{n}: not JSON ({e})") from None
    return out
