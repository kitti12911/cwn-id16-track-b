"""Shared helpers of the report generators: safe output paths, Markdown tables, numbers printed as in the raw file.

Usage: imported by ai/report/*.py (no command line).
"""
import csv
import json
import os
import sys
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

# Quality rules of each problem file §7 (target on the hidden set, minimum gain over the baseline) and the
# decimals of the main metric (§6). Used only to print the rule next to the validation numbers.
QUALITY = {
    "07": {"metric": "f1_no_hardhat", "decimals": 3, "target": "0.800", "min_gain": "0.050"},
    "02": {"metric": "macro_f1", "decimals": 3, "target": "0.450", "min_gain": "0.030"},
    "04": {"metric": "acc_mean", "decimals": 1, "target": "62.0", "min_gain": "3.0"},
    "09": {"metric": "status_agreement", "decimals": 1, "target": "70.0", "min_gain": "5.0"},
    "06": {"metric": "f1_damaged", "decimals": 3, "target": "0.820", "min_gain": "0.050"},
}

BOX_RESULTS = Path.home() / "hw" / "results"
BOX_PHASE = Path.home() / "hw" / "PHASE"


def warn(msg):
    print(f"WARNING: {msg}", file=sys.stderr)


def guard_out(path, allow_box=False):
    """Refuse to write a report into ~/hw/results on the rented box (~/hw/PHASE exists) unless allow_box: every file
    there gets its sha256 into heartbeat.jsonl, and the committed copy must match the LAST hash (brief, ขั้นที่ 3),
    so a report written there could never be edited again. Write reports into the repo copy on the Mac."""
    p = Path(path).expanduser().resolve()
    if allow_box or str(path) == "-":
        return p
    try:
        inside = p.is_relative_to(BOX_RESULTS.resolve())
    except AttributeError:  # pragma: no cover (Python < 3.9)
        inside = str(p).startswith(str(BOX_RESULTS.resolve()))
    if inside and BOX_PHASE.exists():
        raise SystemExit(f"{p} is inside ~/hw/results on the box: its hash goes into heartbeat and it could never be "
                         "edited again. Write it into the repo copy (hw/results/...) on the Mac, or pass --allow-box")
    return p


def write_out(path, text, allow_box=False):
    """Write text (UTF-8, ends with one newline) atomically; '-' prints it."""
    text = text.rstrip("\n") + "\n"
    if str(path) == "-":
        sys.stdout.write(text)
        return None
    p = guard_out(path, allow_box)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(p)
    print(f"wrote {p}", file=sys.stderr)
    return p


def num(v):
    """A number exactly as json.dumps writes it (so a report shows the raw file's value); None -> 'null'."""
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    return json.dumps(v)


def fixed(v, digits):
    """Half-up fixed decimals of a number given as int / float / str (Decimal of its repr, no float error)."""
    if v is None:
        return "null"
    return str(Decimal(str(v)).quantize(Decimal(1).scaleb(-digits), rounding=ROUND_HALF_UP))


def diff(a, b, digits):
    """a − b of two reported values (Decimal of their repr), with sign, `digits` decimals."""
    if a is None or b is None:
        return "null"
    d = (Decimal(str(a)) - Decimal(str(b))).quantize(Decimal(1).scaleb(-digits), rounding=ROUND_HALF_UP)
    return f"+{d}" if d > 0 else str(d)


def esc(s):
    """Text safe inside a Markdown table cell."""
    return str(s).replace("|", "\\|").replace("\n", " ")


def table(header, rows, align=None):
    """Markdown table. align: string of 'l' / 'r' per column (default left)."""
    align = align or "l" * len(header)
    sep = ["---:" if a == "r" else "---" for a in align]
    out = ["| " + " | ".join(esc(h) for h in header) + " |", "| " + " | ".join(sep) + " |"]
    for r in rows:
        out.append("| " + " | ".join(esc(c) for c in r) + " |")
    return "\n".join(out)


def read_json(path, default=None):
    p = Path(path).expanduser()
    if not p.exists():
        return default
    return json.loads(p.read_text(encoding="utf-8"))


def read_jsonl(path):
    out = []
    path = Path(path).expanduser()
    if not path.exists() and path.with_name(path.name + ".gz").exists():   # big logs are committed as .gz
        import gzip
        f = gzip.open(path.with_name(path.name + ".gz"), "rt", encoding="utf-8")
    else:
        f = open(path, encoding="utf-8")
    with f:
        for line in f:
            if line.strip():
                out.append(json.loads(line))
    return out


def read_csv(path):
    with open(Path(path).expanduser(), newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def env_or(name, default=None):
    v = os.environ.get(name, "").strip()
    return v or default


def gpu_group(addr):
    """GPU group of an upstream address (brief port table): track A 81xx -> 0, 82xx -> 1 · track B 8001 -> 0,
    8002 -> 1. A failover list "a, b" is judged by its LAST address (the one that answered). None when unknown."""
    if not addr:
        return None
    last = str(addr).replace(" : ", ",").split(",")[-1].strip()
    try:
        port = int(last.rsplit(":", 1)[1])
    except (IndexError, ValueError):
        return None
    if 8100 <= port <= 8199 or port == 8001:
        return 0
    if 8200 <= port <= 8299 or port == 8002:
        return 1
    return None


def metric_decimals(key):
    """Decimals of a metric of the problem files §6: percentages (status_agreement, wape_*, acc_*, *_pct) 1, ratios 3."""
    return 1 if key.startswith(("status_agreement", "wape_", "acc_")) or key.endswith("_pct") else 3
