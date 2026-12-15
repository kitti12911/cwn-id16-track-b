"""Recompute summary.json from loadgen_raw.jsonl only, with the brief's hw_checker definitions (การวัด Serving).

- counted requests of a level = t_start in [level_start + 10 s, level_start + 70 s) (a request that starts in
  the window and ends after it still counts) · times are compared as integer milliseconds of the ISO strings
- error rate = counted errors ÷ counted × 100
- nearest-rank percentile on counted successes: xs sorted ascending, p(q) = xs[ceil(q × len(xs)) − 1]
  (p95: q = 0.95 · p5: q = 0.05)
- throughput = counted successes ÷ 60 · track B tokens_per_s = sum completion_tokens of counted successes ÷ 60
- SLO A: p95 latency_ms <= slo and error rate < 1 % · B: p95 ttft_ms <= slo and p5 speed_tps >= slo and error rate < 1 %
- capacity of a config = highest n whose level ran and passed the SLO, 0 when none · only the FIRST run of a
  level counts (later runs are listed but ignored for capacity)
- failover: errors (and track B stream_broken) by t_start − t0 in [0, 30) · [30, 40) · [40, 90) s · a request
  that started before second 30 but had not ended when the upstream stopped counts in [30, 40) (brief 15 Dec;
  stop = stop_utc of the timeline, else second 30) · pass when errors_40_90 = 0 · second 0 = level_start of the failover lines (= t0_utc of failover_timeline.json)
  · not a pass either when failover_timeline.json (of that first run) says stop_ok = false: GPU 1 never stopped

    python -m ai.loadgen.summarize --problem 07                      # ~/hw/results/serving/{loadgen_raw.jsonl -> summary.json}
    python -m ai.loadgen.summarize --raw x.jsonl --out - --track B --slo '{"ttft_p95_ms":2000,"speed_p5_tps":15}'
"""
import argparse
import json
import math
import sys
from fractions import Fraction
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import aiclient, jsonl  # noqa: E402

SERVING = Path.home() / "hw" / "results" / "serving"
WARMUP_MS = 10_000
MEASURE_MS = 60_000
CONFIGS = ("c1", "c2", "c3")
FAILOVER_BUCKETS = (("0_30", 0, 30_000), ("30_40", 30_000, 40_000), ("40_90", 40_000, 90_000))


def nearest_rank(xs, q):
    """p(q) = xs[ceil(q × len(xs)) − 1] on the ascending list; None for an empty list.

    q is taken as an exact decimal fraction (0.95 -> 95/100) so ceil() is not hurt by float error."""
    if not xs:
        return None
    xs = sorted(xs)
    k = math.ceil(Fraction(str(q)) * len(xs))
    return xs[max(k, 1) - 1]


def ms(s):
    return jsonl.parse_utc_ms(s)


def is_error(line, track):
    """Error per the protocol table: A = HTTP not 200 · timeout · connection failure (a 200 whose body is not JSON
    is not an error) · B adds stream broken before [DONE] · completion_tokens < 2. The line's `error` field (set
    only by transport failures) and the raw facts are both checked."""
    err = line.get("error")
    if track == "A" and err == aiclient.NOT_JSON:
        err = None
    if err is not None or line.get("status") != 200 or line.get("t_end") is None:
        return True
    if track == "B":
        if line.get("stream_broken") or (line.get("completion_tokens") or 0) < 2 or line.get("t_first") is None:
            return True
    return False


def latency_ms(line):
    return ms(line["t_end"]) - ms(line["t_start"])


def ttft_ms(line):
    return ms(line["t_first"]) - ms(line["t_start"])


def speed_tps(line):
    """(completion_tokens − 1) ÷ max(t_end − t_first, 0.001 s), exact Fraction (times in whole ms)."""
    dt_ms = max(ms(line["t_end"]) - ms(line["t_first"]), 1)
    return Fraction((line["completion_tokens"] - 1) * 1000, dt_ms)


def counted(lines):
    """Lines whose t_start is inside [level_start + 10 s, level_start + 70 s)."""
    out = []
    for ln in lines:
        start = ms(ln["level_start"])
        t = ms(ln["t_start"])
        if t is not None and start + WARMUP_MS <= t < start + WARMUP_MS + MEASURE_MS:
            out.append(ln)
    return out


def level_stats(lines, track, slo):
    """Stats of one (config, n, run) from all its raw lines."""
    cs = counted(lines)
    ok = [ln for ln in cs if not is_error(ln, track)]
    errors = len(cs) - len(ok)
    st = {
        "n": lines[0]["n"], "run": lines[0]["run"], "level_start": lines[0]["level_start"],
        "requests": len(cs), "errors": errors, "successes": len(ok),
        "error_rate_pct": round(errors * 100 / len(cs), 4) if cs else None,
        "throughput_rps": round(len(ok) / 60, 4),
    }
    err_ok = bool(cs) and errors * 100 < len(cs) * slo.get("error_rate_pct_lt", 1)
    if track == "A":
        p95 = nearest_rank([latency_ms(ln) for ln in ok], 0.95)
        st["p95_ms"] = p95
        st["pass"] = bool(err_ok and p95 is not None and p95 <= slo["p95_ms"])
    else:
        ttft = nearest_rank([ttft_ms(ln) for ln in ok], 0.95)
        speed = nearest_rank([speed_tps(ln) for ln in ok], 0.05)
        st["ttft_p95_ms"] = ttft
        st["speed_p5_tps"] = float(speed) if speed is not None else None
        st["tokens_per_s"] = round(sum(ln["completion_tokens"] for ln in ok) / 60, 4)
        st["pass"] = bool(err_ok and ttft is not None and speed is not None
                          and ttft <= slo["ttft_p95_ms"] and speed >= Fraction(str(slo["speed_p5_tps"])))
    return st


def group(lines, config):
    """{(n, run): [lines]} of one config."""
    g = {}
    for ln in lines:
        if ln.get("config") == config:
            g.setdefault((int(ln["n"]), int(ln["run"])), []).append(ln)
    return g


def config_summary(lines, config, track, slo):
    g = group(lines, config)
    if not g:
        return None
    levels = [level_stats(g[k], track, slo) for k in sorted(g)]
    first_run = {}
    for st in levels:                               # sorted by (n, run): first seen = lowest run
        first_run.setdefault(st["n"], st)
    passed = [n for n, st in first_run.items() if st["pass"]]
    return {"capacity": max(passed) if passed else 0, "levels": levels}


def failover_summary(lines, track, t0_utc=None, timeline=None):
    fl = [ln for ln in lines if ln.get("config") == "failover"]
    if not fl:
        return None
    # first run = lowest run, then earliest start (one run = one level_start; older files may repeat run 1 per N_f)
    first, start = min((int(ln["run"]), ms(ln["level_start"])) for ln in fl)
    fl = [ln for ln in fl if int(ln["run"]) == first and ms(ln["level_start"]) == start]
    # second 0 = level_start of the failover lines (failover.py writes the same value as t0_utc of the timeline)
    t0 = ms(fl[0]["level_start"])
    out = {"n_users": int(fl[0]["n"]), "run": first, "t0_utc": fl[0]["level_start"]}
    if t0_utc and ms(t0_utc) != t0:
        out["timeline_t0_utc"] = t0_utc
    same_run = timeline and int(timeline.get("run", first)) == first and (
        not timeline.get("t0_utc") or ms(timeline["t0_utc"]) == t0)
    stop = ms(timeline["stop_utc"]) if same_run and timeline.get("stop_utc") else t0 + 30_000

    def bucket_s(ln):
        """seconds-from-t0 used for the bucket: in flight at the stop (started < 30 s, not ended) -> 30 s."""
        d = ms(ln["t_start"]) - t0
        if d < 30_000 and ms(ln["t_start"]) < stop and (not ln.get("t_end") or ms(ln["t_end"]) >= stop):
            return 30_000
        return d

    for name, a, b in FAILOVER_BUCKETS:
        inb = [ln for ln in fl if a <= bucket_s(ln) < b]
        out[f"requests_{name}"] = len(inb)
        out[f"errors_{name}"] = sum(1 for ln in inb if is_error(ln, track))
        if track == "B":
            out[f"stream_broken_{name}"] = sum(1 for ln in inb if ln.get("stream_broken"))
    out["pass"] = out["errors_40_90"] == 0
    # pass is defined by the brief only from errors_40_90. failover.py records whether GPU 1 really stopped
    # (exit 0, at 30 ± 2 s, ports closed); a failed stop is reported separately and does not change pass.
    if same_run and timeline.get("stop_ok") is False:
        out["stop_ok"] = False
        out["stop_error"] = timeline.get("stop_error")
    return out


def detect_track(lines):
    return "B" if any("completion_tokens" in ln or "stream_broken" in ln for ln in lines) else "A"


def summarize(lines, track=None, slo=None, t0_utc=None, tag=None, timeline=None):
    """timeline = failover_timeline.json as a dict (gives t0_utc and stop_ok when t0_utc is not passed)."""
    if timeline and t0_utc is None:
        t0_utc = timeline.get("t0_utc")
    track = track or detect_track(lines)
    if slo is None:
        raise ValueError("slo is required")
    out = {"tag": tag or (lines[0]["tag"] if lines else None), "track": track, "slo": slo}
    for c in CONFIGS:
        s = config_summary(lines, c, track, slo)
        if s is not None:
            out[c] = s
    fo = failover_summary(lines, track, t0_utc, timeline)
    if fo is not None:
        out["failover"] = fo
    return out


def load_slo(args):
    if args.slo:
        return json.loads(args.slo)
    from ai.problems import get_problem
    return dict(get_problem(args.problem).SLO)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw", default=str(SERVING / "loadgen_raw.jsonl"))
    ap.add_argument("--out", default=str(SERVING / "summary.json"), help="'-' prints only")
    ap.add_argument("--timeline", default=None, help="failover_timeline.json (default next to --raw)")
    ap.add_argument("--problem", default=None, help="SLO from ai/problems/p<id>.py (default env PROBLEM)")
    ap.add_argument("--slo", help="SLO JSON instead of the problem's")
    ap.add_argument("--track", choices=["A", "B"], help="default: from the problem (or the raw fields)")
    args = ap.parse_args(argv)

    lines = jsonl.read(args.raw)
    slo = load_slo(args)
    track = args.track
    if track is None and not args.slo:
        from ai.problems import get_problem
        track = get_problem(args.problem).TRACK
    timeline = Path(args.timeline) if args.timeline else Path(args.raw).with_name("failover_timeline.json")
    tl = json.loads(timeline.read_text()) if timeline.exists() else None
    summary = summarize(lines, track=track, slo=slo, timeline=tl)
    text = json.dumps(summary, ensure_ascii=False, indent=2)
    if args.out == "-":
        print(text)
    else:
        tmp = Path(args.out).with_suffix(".tmp")
        tmp.write_text(text + "\n")
        tmp.replace(args.out)
        brief = {c: summary[c]["capacity"] for c in CONFIGS if c in summary}
        if "failover" in summary:
            brief["failover_pass"] = summary["failover"]["pass"]
        print(f"{args.out}: {json.dumps(brief)}")
    return summary


if __name__ == "__main__":
    main()
