"""Serving load test through NGINX (brief "การวัด Serving"), one config per run.

Closed loop, think time 0: simulated user u sends request j with item ORDER[(u + j) % len(ORDER)], waits for
the answer, then sends the next one at once. Each level = 10 s warm-up + 60 s measured; users stop sending at
level_start + 70 s and the level ends when the last request has finished (timeout 60 s, to the last chunk).
Levels run in order; stop after 2 failing levels in a row. Every request (warm-up and errors included) is one
line in ~/hw/results/serving/loadgen_raw.jsonl, appended at once; summary.json is recomputed after each level.

    cluster.sh c1 && python -m ai.loadgen.loadgen --problem 07 --config c1 --hidden ~/hidden_eval
    cluster.sh c2 && python -m ai.loadgen.loadgen --problem 07 --config c2 --hidden ~/hidden_eval
    cluster.sh c3 && python -m ai.loadgen.loadgen --problem 07 --config c3 --hidden ~/hidden_eval
    python -m ai.loadgen.loadgen --problem 07 --config failover --hidden ~/hidden_eval   # = failover.py

Track A: POST /v1/detect with the image · track B: the system's real chat request with stream: true,
temperature 0, max_tokens of the problem, stream_options.include_usage (fields completion_tokens, stream_broken).
"""
import argparse
import json
import os
import sys
import threading
import time
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import aiclient, jsonl, nonce, phase, tag as tagmod  # noqa: E402
from ai.eval.run_eval import get_key, hidden_items  # noqa: E402
from ai.loadgen import summarize  # noqa: E402
from ai.problems import get_problem  # noqa: E402

SERVING = Path.home() / "hw" / "results" / "serving"
LEVELS = {"A": [1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256],
          "B": [1, 2, 4, 8, 16, 32, 64, 128, 256, 512]}
WARMUP_S = 10
MEASURE_S = 60
TIMEOUT_S = 60.0
STOP_AFTER_FAILS = 2


class Target:
    """What one request sends: prebuilt per item so the load loop only does HTTP."""

    def __init__(self, prob, items, ordered_ids, url, key, model_name=None, image_size=None):
        self.prob, self.track, self.url, self.key = prob, prob.TRACK, url, key
        self.order = ordered_ids
        self.req = {}
        for it in items:
            p = Path(it["path"])
            if self.track == "A":
                self.req[it["id"]] = (p.name, p.read_bytes())
            else:
                item = prob.load_item(p)
                kw = {"image_size": image_size} if image_size else {}
                payload = aiclient.chat_payload(model_name or "trained", prob.build_messages(item, **kw),
                                                prob.MAX_TOKENS, stream=True)
                self.req[it["id"]] = (p.name, payload)

    def send(self, item_id, timeout=TIMEOUT_S):
        name, body = self.req[item_id]
        if self.track == "A":
            # load test error = HTTP non-200 · timeout · connection failure only: the 200 body is not parsed
            return aiclient.detect(self.url, self.key, name, body, timeout=timeout, parse_json=False)
        return aiclient.chat_stream(self.url, self.key, body, timeout=timeout, item_name=name)


def make_line(tag, config, n, run, user, item_id, level_start, res, track):
    t_start, t_first, t_end = (jsonl.utc_iso(t) if t is not None else None
                               for t in (res.t_start, res.t_first, res.t_end))
    line = {"tag": tag, "config": config, "n": n, "run": run, "user": user, "item_id": item_id,
            "level_start": level_start, "t_start": t_start, "t_first": t_first, "t_end": t_end,
            "request_id": res.request_id, "x_upstream": res.x_upstream, "status": res.status, "error": res.error}
    # convenience copies, computed from the same millisecond strings that hw_checker reads
    line["latency_ms"] = (jsonl.parse_utc_ms(t_end) - jsonl.parse_utc_ms(t_start)) if t_end else None
    if track == "B":
        line["ttft_ms"] = (jsonl.parse_utc_ms(t_first) - jsonl.parse_utc_ms(t_start)) if t_first else None
        line["completion_tokens"] = res.completion_tokens
        line["stream_broken"] = bool(res.stream_broken)
    return line


def run_users(target, writer, tag, config, n, run, duration_s, t0=None, on_tick=None, abort=None):
    """n closed-loop users from t0 (default now) until t0 + duration_s (or until the `abort` threading.Event is set:
    no new request is sent, the ones in flight still end and are written); returns (level_start, lines)."""
    t0 = time.time() if t0 is None else t0
    level_start = jsonl.utc_iso(t0)
    stop_at = t0 + duration_s
    lines, lock = [], threading.Lock()

    def user(u):
        time.sleep(max(0.0, t0 - time.time()))
        j = 0
        while time.time() < stop_at and not (abort is not None and abort.is_set()):
            item_id = nonce.loadgen_item(target.order, u, j)
            res = target.send(item_id)
            line = make_line(tag, config, n, run, u, item_id, level_start, res, target.track)
            writer.write(line)
            with lock:
                lines.append(line)
            j += 1

    threading.stack_size(512 * 1024)
    threads = [threading.Thread(target=user, args=(u,), daemon=True, name=f"user-{u}") for u in range(n)]
    for th in threads:
        th.start()
    while any(th.is_alive() for th in threads):
        if on_tick:
            on_tick(time.time() - t0)
        time.sleep(0.05)
    for th in threads:
        th.join()
    return level_start, lines


def next_run(raw_path, config, n=None):
    """Next `run` of a level (config, n). n=None: count every run of the config whatever its n (failover is one
    level, so a second failover run with another N_f is still run 2 and the first run stays unambiguous)."""
    if not Path(raw_path).exists():
        return 1
    runs = [int(d["run"]) for d in jsonl.read(raw_path)
            if d.get("config") == config and (n is None or int(d.get("n", -1)) == n)]
    return max(runs, default=0) + 1


def write_summary(raw_path, out_path, track, slo, timeline=None):
    lines = jsonl.read(raw_path)
    timeline = Path(timeline) if timeline else Path(raw_path).with_name("failover_timeline.json")
    tl = json.loads(timeline.read_text()) if timeline.exists() else None
    s = summarize.summarize(lines, track=track, slo=slo, timeline=tl)
    tmp = Path(out_path).with_suffix(".tmp")
    tmp.write_text(json.dumps(s, ensure_ascii=False, indent=2) + "\n")
    tmp.replace(out_path)
    return s


def common_args(ap):
    ap.add_argument("--problem", default=None, help="07 · 02 · 04 (default env PROBLEM)")
    ap.add_argument("--track", choices=["A", "B"], help="must match the problem (default: the problem's)")
    ap.add_argument("--hidden", required=True, help="hidden_eval/ folder (files named by id + manifest.csv)")
    ap.add_argument("--manifest")
    ap.add_argument("--url", default=os.environ.get("LOADGEN_URL", "http://127.0.0.1:8080"))
    ap.add_argument("--key-file", help="file with the API key (default env AI_API_KEY)")
    ap.add_argument("--model-name", default="trained", help="track B: vLLM model (default trained)")
    ap.add_argument("--image-size", type=int, default=None, help="track B images: same as in the quality run")
    ap.add_argument("--raw", default=str(SERVING / "loadgen_raw.jsonl"))
    ap.add_argument("--summary", default=str(SERVING / "summary.json"))
    ap.add_argument("--nonce")
    ap.add_argument("--tag")


def setup(args):
    prob = get_problem(args.problem)
    if args.track and args.track != prob.TRACK:
        raise SystemExit(f"problem {prob.ID} is track {prob.TRACK}, not {args.track}")
    tag = tagmod.get_tag(args.tag)
    nc = nonce.get_nonce(args.nonce)
    items = hidden_items(args.hidden, args.manifest)
    order = nonce.order(nc, [it["id"] for it in items])
    target = Target(prob, items, order, args.url, get_key(args), args.model_name, args.image_size)
    return prob, tag, target


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", required=True, choices=["c1", "c2", "c3", "failover"])
    common_args(ap)
    ap.add_argument("--levels", help="comma list to run only some levels (default: the brief's list)")
    ap.add_argument("--capacity-c3", type=int, help="failover: capacity of c3 (default from summary.json)")
    args, rest = ap.parse_known_args(argv)
    if args.config == "failover":
        from ai.loadgen import failover
        return failover.main([a for a in (argv if argv is not None else sys.argv[1:])
                              if a not in ("--config", "failover")])
    if rest:
        ap.error(f"unknown arguments {rest}")

    prob, tag, target = setup(args)
    phase.warn_unless("load")
    levels = [int(x) for x in args.levels.split(",")] if args.levels else LEVELS[prob.TRACK]
    fails = 0
    with jsonl.JsonlWriter(args.raw) as w:
        for n in levels:
            run = next_run(args.raw, args.config, n)
            print(f"[{args.config}] n={n} run={run}: {WARMUP_S}s warm-up + {MEASURE_S}s", file=sys.stderr)
            level_start, lines = run_users(target, w, tag, args.config, n, run, WARMUP_S + MEASURE_S)
            st = summarize.level_stats(lines, prob.TRACK, prob.SLO) if lines else {"pass": False}
            print(f"[{args.config}] n={n} -> {json.dumps(st)}", file=sys.stderr)
            fails = 0 if st["pass"] else fails + 1
            write_summary(args.raw, args.summary, prob.TRACK, prob.SLO)
            if fails >= STOP_AFTER_FAILS:
                print(f"[{args.config}] stop: {STOP_AFTER_FAILS} failing levels in a row", file=sys.stderr)
                break
    s = write_summary(args.raw, args.summary, prob.TRACK, prob.SLO)
    print(json.dumps({"config": args.config, "capacity": s.get(args.config, {}).get("capacity")}))
    return s


if __name__ == "__main__":
    main()
