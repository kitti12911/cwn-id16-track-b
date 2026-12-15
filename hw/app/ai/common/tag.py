"""Machine label `hw-<exam><a|b>-<nonce6>` (e.g. hw-3a-k7m2qx): last field of every log line.

get_tag() reads --tag, env STUDENT_TAG, ~/hw/TAG, then ~/evidence/evidence/live/TAG.
"""
import os
import re
from pathlib import Path

TAG_RE = re.compile(r"^hw-\d+[ab]-[a-z0-9]{6}$")
TAG_FILES = [Path.home() / "hw" / "TAG", Path.home() / "evidence" / "evidence" / "live" / "TAG"]


def make_tag(exam, track, nonce):
    track = str(track).lower()
    if track not in ("a", "b"):
        raise ValueError(f"track must be A or B, got {track!r}")
    return f"hw-{int(exam)}{track}-{nonce[:6]}"


def is_valid(tag):
    return bool(TAG_RE.match(tag or ""))


def get_tag(explicit=None):
    tag = explicit or os.environ.get("STUDENT_TAG", "").strip()
    for f in TAG_FILES:
        if tag:
            break
        if f.exists():
            tag = f.read_text().strip()
    if not tag:
        raise SystemExit("tag missing: pass --tag, set STUDENT_TAG, or write ~/hw/TAG")
    return tag
