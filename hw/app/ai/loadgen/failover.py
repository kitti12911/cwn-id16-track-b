"""Failover test on config c3 (brief "การวัด Serving" → Failover), phase `failover`.

N_f = max(1, floor(capacity_c3 × 0.5)) closed-loop users for 90 s, no warm-up, second 0 = start of sending.
At second 30 the whole GPU 1 group is stopped (`cluster.sh stop-gpu1`: track A ports 82xx · track B 8002) and
stays down until second 90; then it is started again (`cluster.sh start-gpu1`, else `cluster.sh c3`).
Lines go to loadgen_raw.jsonl with config "failover"; failover_timeline.json and summary.json are written while
running. Errors are counted by t_start in [0, 30) · [30, 40) · [40, 90); pass when errors_40_90 = 0.

The stop is checked, not assumed: before sending anything the GPU 1 ports must accept connections; at second 30
the timeline takes stop_utc / stopped_upstreams from the `stop_utc=… done_utc=… stopped=…` line of
cluster.sh stop-gpu1, and the stop must exit 0, stop something, happen at 30 ± 2 s and leave every GPU 1 port
(the whole group from nginx.conf / --gpu1, plus any address it reports) closed within 5 s. `run` counts every
failover run whatever its N_f, so the first run (the one hw_checker uses) is always run 1. Otherwise stop_ok = false, the users stop at once, summary failover gets stop_ok = false (pass stays errors_40_90 == 0) and the exit is non-zero.

    python -m ai.loadgen.failover --problem 07 --hidden ~/hidden_eval
"""
import argparse
import json
import math
import re
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import jsonl, phase  # noqa: E402
from ai.loadgen import loadgen  # noqa: E402

DURATION_S = 90
STOP_AT_S = 30
AI_DIR = Path(__file__).resolve().parents[1]
GPU1_RE = re.compile(r"127\.0\.0\.1:(82\d\d|8002)\b")
STOP_LINE_RE = re.compile(r"stop_utc=(\S+)\s+done_utc=(\S+)\s+stopped=(\S*)")
STOP_TOLERANCE_S = 2.0          # brief: stop at second 30 ± 2 s
PORTS_CLOSED_WITHIN_S = 5.0


def n_users(capacity_c3):
    return max(1, math.floor(capacity_c3 * 0.5))


def capacity_from_summary(path):
    s = json.loads(Path(path).read_text())
    if "c3" not in s:
        raise SystemExit(f"{path} has no c3 yet: run loadgen --config c3 first (or pass --capacity-c3)")
    return int(s["c3"]["capacity"])


def gpu1_upstreams(nginx_conf, track):
    """GPU 1 group upstreams from the c3 nginx.conf (fallback: every GPU 1 port of the track)."""
    p = Path(nginx_conf)
    if p.exists():
        found = sorted(set(m.group(0) for m in GPU1_RE.finditer(p.read_text())))
        if found:
            return found
    return [f"127.0.0.1:{p}" for p in (range(8201, 8205) if track == "A" else [8002])]


def cluster_script(track):
    return AI_DIR / "serve" / ("track_a" if track == "A" else "track_b") / "cluster.sh"


def run_cmd(cmd):
    """-> (exit code, stdout). stderr goes to our stderr."""
    print(f"$ {cmd}", file=sys.stderr)
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    if r.stderr:
        print(r.stderr.rstrip()[-2000:], file=sys.stderr)
    if r.returncode != 0:
        print(f"  exit {r.returncode}: {(r.stderr or r.stdout).strip()[-500:]}", file=sys.stderr)
    return r.returncode, r.stdout or ""


def parse_stop_line(out):
    """cluster.sh stop-gpu1 prints `stop_utc=<ISO> done_utc=<ISO> stopped=<addr>,<addr>` -> dict, or None."""
    for line in reversed(out.splitlines()):
        m = STOP_LINE_RE.search(line)
        if m:
            return {"stop_utc": m.group(1), "done_utc": m.group(2),
                    "stopped": [a for a in m.group(3).split(",") if a]}
    return None


def accepts(addr, timeout=1.0):
    """True when something accepts a TCP connection at host:port."""
    host, port = addr.rsplit(":", 1)
    try:
        with socket.create_connection((host, int(port)), timeout=timeout):
            return True
    except OSError:
        return False


def wait_closed(addrs, within_s=PORTS_CLOSED_WITHIN_S):
    """Addresses still accepting connections after `within_s` seconds (empty list = all stopped)."""
    end = time.time() + within_s
    while True:
        up = [a for a in addrs if accepts(a, timeout=0.5)]
        if not up or time.time() >= end:
            return up
        time.sleep(0.2)


def write_json(path, obj):
    tmp = Path(path).with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n")
    tmp.replace(path)


def first_failover_run(raw_path):
    """`run` of the first failover run in the raw file (lowest run, then earliest start), None when there is none."""
    if not Path(raw_path).exists():
        return None
    runs = [(int(d["run"]), jsonl.parse_utc_ms(d["level_start"])) for d in jsonl.read(raw_path)
            if d.get("config") == "failover"]
    return min(runs)[0] if runs else None


def preflight(stop_cmd, script, gpu1, check_ports):
    """Problems that would make the test meaningless, found before any request is sent (the first failover run
    is the one hw_checker uses, so a run that cannot stop GPU 1 must not start)."""
    errs = []
    if stop_cmd is None and not script.exists():
        errs.append(f"{script} not found (pass --stop-cmd)")
    if check_ports:
        down = [a for a in gpu1 if not accepts(a)]
        if down:
            errs.append(f"GPU 1 upstreams not running before the test: {', '.join(down)} (start config c3 first)")
    return errs


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    loadgen.common_args(ap)
    ap.add_argument("--capacity-c3", type=int, help="default: c3.capacity of summary.json")
    ap.add_argument("--timeline", default=str(loadgen.SERVING / "failover_timeline.json"))
    ap.add_argument("--nginx-conf", default=str(loadgen.SERVING / "nginx.conf"))
    ap.add_argument("--stop-cmd", help="default: bash <ai/serve/track_x/cluster.sh> stop-gpu1")
    ap.add_argument("--restart-cmd", help="default: cluster.sh start-gpu1, falling back to cluster.sh c3")
    ap.add_argument("--gpu1", help="GPU 1 upstreams host:port,... (default: from --nginx-conf)")
    ap.add_argument("--no-port-check", action="store_true", help="do not check GPU 1 ports before/after the stop")
    ap.add_argument("--duration", type=float, default=DURATION_S, help=argparse.SUPPRESS)
    ap.add_argument("--stop-at", type=float, default=STOP_AT_S, help=argparse.SUPPRESS)
    ap.add_argument("--stop-tolerance", type=float, default=STOP_TOLERANCE_S, help=argparse.SUPPRESS)
    args = ap.parse_args(argv)

    prob, tag, target = loadgen.setup(args)
    phase.warn_unless("failover")
    cap = args.capacity_c3 if args.capacity_c3 is not None else capacity_from_summary(args.summary)
    nf = n_users(cap)
    script = cluster_script(prob.TRACK)
    stop_cmd = args.stop_cmd or f"bash {script} stop-gpu1"
    gpu1 = args.gpu1.split(",") if args.gpu1 else gpu1_upstreams(args.nginx_conf, prob.TRACK)
    check_ports = not args.no_port_check
    errs = preflight(args.stop_cmd, script, gpu1, check_ports)
    if errs:
        for e in errs:
            print(f"[failover] not started: {e}", file=sys.stderr)
        raise SystemExit(2)

    run = loadgen.next_run(args.raw, "failover")      # numbered over all failover runs, whatever N_f was
    first = first_failover_run(args.raw)
    if first is not None:
        # hw_checker uses the FIRST failover run: failover_timeline.json stays the record of that run
        print(f"[failover] warning: failover run {first} already exists in {args.raw}; hw_checker and summary.json "
              f"use that first run. This run's timeline goes to a separate file.", file=sys.stderr)
        tl_path = Path(args.timeline)
        if tl_path.exists():
            args.timeline = str(tl_path.with_name(f"{tl_path.stem}_run{run}_n{nf}{tl_path.suffix}"))
    timeline = {"tag": tag, "t0_utc": None, "stop_utc": None, "restart_utc": None,
                "stopped_upstreams": [], "n_users": nf, "capacity_c3": cap, "run": run,
                "stop_cmd": stop_cmd, "stop_exit": None, "stop_output": None, "stop_done_utc": None,
                "stop_ok": None, "stop_error": None, "end_utc": None}

    t0 = time.time() + 0.2
    timeline["t0_utc"] = jsonl.utc_iso(t0)
    write_json(args.timeline, timeline)
    print(f"[failover] N_f={nf} (c3 capacity {cap}) for {args.duration:.0f}s, stop GPU 1 {gpu1} at "
          f"s{args.stop_at:.0f}", file=sys.stderr)

    abort = threading.Event()

    def stopper():
        time.sleep(max(0.0, t0 + args.stop_at - time.time()))
        called = time.time()
        rc, out = run_cmd(stop_cmd)
        returned = time.time()
        timeline["stop_exit"] = rc
        timeline["stop_output"] = out.strip()[-1000:]
        got = parse_stop_line(out)
        problems = []
        if rc != 0:
            problems.append(f"stop command exit {rc}")
        if got is not None:
            # the times and addresses the stop script itself reports
            timeline["stop_utc"], timeline["stop_done_utc"] = got["stop_utc"], got["done_utc"]
            timeline["stopped_upstreams"] = got["stopped"]
            if not got["stopped"]:
                problems.append("stop command stopped nothing (no GPU 1 process was running)")
        else:
            # a custom --stop-cmd without the stop line: measured around the command, addresses = GPU 1 group
            timeline["stop_utc"], timeline["stop_done_utc"] = jsonl.utc_iso(called), jsonl.utc_iso(returned)
            timeline["stopped_upstreams"] = list(gpu1)
        try:
            at_s = (jsonl.parse_utc_ms(timeline["stop_utc"]) - jsonl.parse_utc_ms(timeline["t0_utc"])) / 1000
        except (TypeError, ValueError):
            at_s = None
            problems.append(f"stop_utc {timeline['stop_utc']!r} is not a UTC ISO time")
        if at_s is not None and abs(at_s - args.stop_at) > args.stop_tolerance:
            problems.append(f"stop at second {at_s:.3f}, outside {args.stop_at:g} ± {args.stop_tolerance:g} s")
        if check_ports and not problems:
            # the whole GPU 1 group must be down, not only what the stop command says it stopped
            still = wait_closed(sorted(set(gpu1) | set(timeline["stopped_upstreams"])))
            if still:
                problems.append(f"still accepting connections {PORTS_CLOSED_WITHIN_S:g} s after the stop: "
                                f"{', '.join(still)}")
        timeline["stop_ok"] = not problems
        timeline["stop_error"] = "; ".join(problems) or None
        if problems:
            abort.set()     # GPU 1 was not stopped as required: end the run now, it can never be a pass
            print(f"[failover] ABORTED: {timeline['stop_error']}", file=sys.stderr)
        write_json(args.timeline, timeline)

    th = threading.Thread(target=stopper, daemon=True)
    th.start()
    with jsonl.JsonlWriter(args.raw) as w:
        loadgen.run_users(target, w, tag, "failover", nf, run, args.duration, t0=t0, abort=abort)
    th.join()

    # GPU 1 stays down until second 90 (users stop at 90; in-flight requests may end later)
    if not abort.is_set():
        time.sleep(max(0.0, t0 + args.duration - time.time()))
    timeline["end_utc"] = jsonl.utc_iso()
    if args.restart_cmd:
        rc, _ = run_cmd(args.restart_cmd)
    else:
        rc, _ = run_cmd(f"bash {script} start-gpu1")
        if rc != 0:
            rc, _ = run_cmd(f"bash {script} c3")
    timeline["restart_utc"] = jsonl.utc_iso()
    timeline["restart_exit"] = rc
    write_json(args.timeline, timeline)

    # summary.json describes the first failover run, so it reads that run's timeline
    first_tl = args.timeline if first is None else None
    s = loadgen.write_summary(args.raw, args.summary, prob.TRACK, prob.SLO, timeline=first_tl)
    fo = s.get("failover", {})
    print(json.dumps({"failover": fo}, ensure_ascii=False))
    if not timeline["stop_ok"]:
        raise SystemExit(f"failover run {run} is invalid: {timeline['stop_error']}")
    return timeline, fo


if __name__ == "__main__":
    main()
