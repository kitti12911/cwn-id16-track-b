"""K8 guard for track B (brief K8): every upstream address is 127.0.0.1:8001 (GPU 0) or 127.0.0.1:8002 (GPU 1), and in
`eval` and config c3 each GPU group answers >= 20 % of the requests.

Owner decision after run 1: the share compares RAW counts (5 * count >= all, no rounding), and the denominator is ALL
requests of the file (or of the --config rows), including requests with no upstream (errors, no header). The group of
a request is the LAST address of its x_upstream (the one that answered after NGINX retries). No rows = FAIL.

    python -m ai.box.k8 ~/hw/results/quality/predictions.jsonl ...      # eval: each file on its own
    python -m ai.box.k8 --config c3 ~/hw/results/serving/loadgen_raw.jsonl
"""
import argparse
import re
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import jsonl  # noqa: E402

GROUPS = {"127.0.0.1:8001": "gpu0", "127.0.0.1:8002": "gpu1"}
MIN_NUM, MIN_DEN = 1, 5                                   # 20 % as a fraction: count * 5 >= total


def addrs(x_upstream):
    """NGINX $upstream_addr: retries are ', ' separated, internal redirects ' : ' separated."""
    return [a.strip() for a in re.split(r",|\s:\s", x_upstream or "") if a.strip()]


def shares(rows):
    n = len(rows)
    count = {g: 0 for g in GROUPS.values()}
    external, no_upstream = set(), 0
    for r in rows:
        parts = addrs(r.get("x_upstream"))
        external.update(a for a in parts if a not in GROUPS)
        if parts and parts[-1] in GROUPS:
            count[GROUPS[parts[-1]]] += 1
        elif not parts:
            no_upstream += 1
    low = [g for g, c in count.items() if c * MIN_DEN < n * MIN_NUM]
    return {"requests": n, "by_group": count, "no_upstream": no_upstream, "external": sorted(external),
            "below_20pct": low, "ok": n > 0 and not external and not low}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+")
    ap.add_argument("--config", help="only rows with this config (c3 for the load step)")
    a = ap.parse_args(argv)
    bad = False
    for f in a.files:
        p = Path(f).expanduser()
        rows = jsonl.read(p) if p.exists() or p.with_name(p.name + ".gz").exists() else []
        if a.config:
            rows = [r for r in rows if r.get("config") == a.config]
        s = shares(rows)
        n = s["requests"]
        frac = " ".join(f"{g}={c}/{n}" for g, c in s["by_group"].items())
        print(f"K8 {p.name}{' ' + a.config if a.config else ''}: {frac} no_upstream={s['no_upstream']} "
              f"external={s['external']} -> {'OK' if s['ok'] else 'FAIL'} (need 5 * count >= {n} per group)")
        bad |= not s["ok"]
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
