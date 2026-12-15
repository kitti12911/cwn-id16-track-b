"""SERVING.md (C5) from summary.json + the nginx confs + failover_timeline.json (+ nginx_error.log, heartbeat).

Rubric C5: capacity of c1 · c2 · c3 · ratios c2 ÷ c1 and c3 ÷ c2 · the real settings (processes, MAX_BATCH /
--max-num-seqs, max_fails, fail_timeout) · the bottleneck with >= 2 numbers from summary.json or heartbeat. Every
number is copied from summary.json as it is (json repr), so the report matches it exactly.
--raw recomputes summary.json from loadgen_raw.jsonl first (K10 self-check: capacity / errors equal, rest <= 1 %).

    python -m ai.report.serving_md --problem 09 --serving-dir hw/results/serving --serve-logs ~/hw-run-copy/serve \
        --heartbeat evidence/live/heartbeat.jsonl --raw hw/results/serving/loadgen_raw.jsonl \
        --out hw/results/serving/SERVING.md

MAX_BATCH / --max-num-seqs: read from the box's ~/hw/run/serve/<port>.log ("start ... max_batch=N" lines; copy the
folder back before teardown), else --max-batch / --max-num-seqs, else cluster.sh defaults (marked as defaults).
"""
import argparse
import re
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import jsonl  # noqa: E402
from ai.problems import get_problem  # noqa: E402
from ai.report.common import gpu_group, num, read_json, read_jsonl, table, warn, write_out  # noqa: E402

CONF_FILES = {"c1": "nginx_c1.conf", "c2": "nginx_c2.conf", "c3": "nginx.conf"}
# cluster.sh defaults (ai/serve/track_a/cluster.sh MAX_BATCH 32 · track_b/cluster.sh MAX_NUM_SEQS 256)
DEFAULT_BATCH = {"A": {"c1": 1, "c2": 32, "c3": 32}, "B": {"c1": 1, "c2": 256, "c3": 256}}
SERVER_RE = re.compile(r"^\s*server\s+(127\.0\.0\.1:\d+)([^;]*);", re.M)
START_RE = re.compile(r"^\[(\S+)\] start (.*)$")


def parse_conf(text):
    servers = [(m.group(1), m.group(2)) for m in SERVER_RE.finditer(text)]
    mf = sorted({m.group(1) for _, opt in servers for m in [re.search(r"max_fails=(\d+)", opt)] if m})
    ft = sorted({m.group(1) for _, opt in servers for m in [re.search(r"fail_timeout=(\w+)", opt)] if m})
    nu = re.search(r"proxy_next_upstream\s+([^;]+);", text)
    return {"servers": [s for s, _ in servers], "least_conn": "least_conn" in text,
            "max_fails": ",".join(mf) or "-", "fail_timeout": ",".join(ft) or "-",
            "next_upstream": nu.group(1).strip() if nu else "-",
            "buffering_off": bool(re.search(r"proxy_buffering\s+off", text))}


def serve_specs(folder):
    """{port: [(ms, {key: value})]} from <port>.log 'start k=v ...' lines."""
    out = {}
    for p in sorted(Path(folder).glob("*.log")):
        if not p.stem.isdigit():
            continue
        for line in p.read_text(errors="replace").splitlines():
            m = START_RE.match(line.strip())
            if m:
                kv = dict(x.split("=", 1) for x in m.group(2).split() if "=" in x)
                out.setdefault(int(p.stem), []).append((jsonl.parse_utc_ms(m.group(1)), kv))
    return out


def batch_from_specs(specs, ports, at_ms, key):
    vals = set()
    for port in ports:
        before = [kv for t, kv in specs.get(port, []) if t is not None and t <= at_ms]
        if before and key in before[-1]:
            vals.add(before[-1][key])
    return ",".join(sorted(vals)) if vals else None


def settings(track, summary, confs, specs, overrides):
    key = "max_batch" if track == "A" else "max_num_seqs"
    rows = {}
    for c in ("c1", "c2", "c3"):
        conf = confs.get(c)
        if conf is None or c not in summary:
            continue
        ports = [int(s.rsplit(":", 1)[1]) for s in conf["servers"]]
        g0 = sum(1 for s in conf["servers"] if gpu_group(s) == 0)
        g1 = sum(1 for s in conf["servers"] if gpu_group(s) == 1)
        first = min((lv for lv in summary[c]["levels"]), key=lambda lv: lv["level_start"], default=None)
        src = None
        val = batch_from_specs(specs, ports, jsonl.parse_utc_ms(first["level_start"]), key) if specs and first else None
        if val is not None:
            src = "serve log"
        elif overrides.get(c) is not None:
            val, src = str(overrides[c]), "given"
        else:
            val, src = str(DEFAULT_BATCH[track][c]), "cluster.sh default"
        rows[c] = {"servers": conf["servers"], "gpu0": g0, "gpu1": g1, "batch": val, "batch_src": src, **conf}
    return rows


def parse_overrides(s):
    out = {}
    for part in (s or "").split(","):
        if "=" in part:
            k, v = part.split("=", 1)
            out[k.strip()] = int(v)
    return out


# ------------------------------------------------------------------ evidence of the failover
def error_log_hits(path, stop_utc, gpu1_ports, within_s=10):
    """nginx_error.log lines about a GPU 1 upstream within `within_s` s after the stop (K11)."""
    p = Path(path)
    if not p.exists() and p.with_name(p.name + ".gz").exists():   # gz_big compresses logs > 50 MB at teardown
        p = p.with_name(p.name + ".gz")
    if not p.exists() or not stop_utc:
        return None
    stop = jsonl.parse_utc_ms(stop_utc)
    n, first = 0, None
    if p.suffix == ".gz":
        import gzip
        text = gzip.decompress(p.read_bytes()).decode("utf-8", errors="replace")
    else:
        text = p.read_text(errors="replace")
    for line in text.splitlines():
        m = re.match(r"(\d{4}/\d\d/\d\d \d\d:\d\d:\d\d)", line)
        if not m or not any(f"127.0.0.1:{port}" in line for port in gpu1_ports):
            continue
        t = int(datetime.strptime(m.group(1), "%Y/%m/%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp() * 1000)
        if stop - 1000 <= t <= stop + within_s * 1000:      # nginx logs whole seconds
            n += 1
            first = first if first is not None else m.group(1)
    return {"lines": n, "first": first}


def heartbeat_stats(path, phase="load"):
    rows = [r for r in read_jsonl(path) if r.get("phase") == phase and isinstance(r.get("gpus"), list)]
    out = {}
    for r in rows:
        for g in r["gpus"]:
            d = out.setdefault(int(g.get("index", 0)), {"util": [], "mem": []})
            if g.get("util_pct") is not None:
                d["util"].append(float(g["util_pct"]))
            if g.get("mem_used_mb") is not None:
                d["mem"].append(float(g["mem_used_mb"]))
    return {i: {"beats": len(d["util"]), "util_median": statistics.median(d["util"]) if d["util"] else None,
                "util_max": max(d["util"]) if d["util"] else None, "mem_max": max(d["mem"]) if d["mem"] else None}
            for i, d in sorted(out.items())}


def gpu1_mem_drop(path, stop_utc, within_s=15):
    """GPU 1 memory just before the stop and the lowest value within `within_s` s after it (K11)."""
    if not stop_utc:
        return None
    stop = jsonl.parse_utc_ms(stop_utc)
    before, after = None, []
    for r in read_jsonl(path):
        t = jsonl.parse_utc_ms(r.get("ts_utc"))
        g1 = next((g for g in r.get("gpus") or [] if int(g.get("index", -1)) == 1), None)
        if t is None or g1 is None:
            continue
        if t <= stop:
            before = g1.get("mem_used_mb")
        elif t <= stop + within_s * 1000:
            after.append(g1.get("mem_used_mb"))
    return {"before_mb": before, "after_min_mb": min(after) if after else None, "beats_after": len(after)}


# ------------------------------------------------------------------ K10 self-check
def k10_check(raw_path, track, slo, timeline, summary):
    from ai.loadgen import summarize
    re_s = summarize.summarize(jsonl.read(raw_path), track=track, slo=slo, timeline=timeline)
    bad = []

    def close(a, b):
        if a is None or b is None:
            return a == b
        return abs(float(a) - float(b)) <= 0.01 * abs(float(b)) + 1e-9
    for c in ("c1", "c2", "c3"):
        if (c in re_s) != (c in summary):
            bad.append(f"{c}: present in only one of raw / summary.json")
            continue
        if c not in re_s:
            continue
        if re_s[c]["capacity"] != summary[c]["capacity"]:
            bad.append(f"{c} capacity {summary[c]['capacity']} != recomputed {re_s[c]['capacity']}")
        mine = {(lv["n"], lv["run"]): lv for lv in summary[c]["levels"]}
        for lv in re_s[c]["levels"]:
            s = mine.get((lv["n"], lv["run"]))
            if s is None:
                bad.append(f"{c} n={lv['n']} run={lv['run']} missing in summary.json")
                continue
            for k, v in lv.items():
                if k in ("level_start", "n", "run"):
                    continue
                if k in ("errors", "requests", "pass") and s.get(k) != v:
                    bad.append(f"{c} n={lv['n']} {k} {s.get(k)} != {v}")
                elif k not in ("errors", "requests", "pass") and not close(s.get(k), v):
                    bad.append(f"{c} n={lv['n']} {k} {s.get(k)} vs {v} (> 1 %)")
    if "failover" in re_s:
        for k in ("errors_0_30", "errors_30_40", "errors_40_90", "n_users", "pass"):
            if summary.get("failover", {}).get(k) != re_s["failover"].get(k):
                bad.append(f"failover {k} {summary.get('failover', {}).get(k)} != {re_s['failover'].get(k)}")
    return bad


# ------------------------------------------------------------------ report
def level_rows(track, levels):
    rows = []
    for lv in levels:
        base = [lv["n"], lv["run"], lv["requests"], lv["errors"], num(lv["error_rate_pct"]), num(lv["throughput_rps"])]
        if track == "A":
            base += [num(lv["p95_ms"])]
        else:
            base += [num(lv["ttft_p95_ms"]), num(lv["speed_p5_tps"]), num(lv["tokens_per_s"])]
        rows.append(base + ["PASS" if lv["pass"] else "FAIL"])
    return rows


def first_fail(track, slo, levels):
    """(level, reason text) of the first failing first-run level."""
    for lv in sorted((x for x in levels if x["run"] == 1), key=lambda x: x["n"]):
        if lv["pass"]:
            continue
        why = []
        if lv["error_rate_pct"] is None or lv["error_rate_pct"] >= slo.get("error_rate_pct_lt", 1):
            why.append(f"error_rate_pct {num(lv['error_rate_pct'])} ≥ {slo.get('error_rate_pct_lt', 1)}")
        if track == "A" and lv["p95_ms"] is not None and lv["p95_ms"] > slo["p95_ms"]:
            why.append(f"p95_ms {num(lv['p95_ms'])} > {slo['p95_ms']}")
        if track == "B":
            if lv["ttft_p95_ms"] is not None and lv["ttft_p95_ms"] > slo["ttft_p95_ms"]:
                why.append(f"ttft_p95_ms {num(lv['ttft_p95_ms'])} > {slo['ttft_p95_ms']}")
            if lv["speed_p5_tps"] is not None and lv["speed_p5_tps"] < slo["speed_p5_tps"]:
                why.append(f"speed_p5_tps {num(lv['speed_p5_tps'])} < {slo['speed_p5_tps']}")
        return lv, " และ ".join(why) or "ไม่ผ่าน SLO"
    return None, None


def levels_check(level_list, levels):
    """C3a: first-run levels = the brief's list in order, from the first, until 2 failing levels in a row (or the
    end). Returns (ok, levels that ran, levels the protocol wants)."""
    ran = {lv["n"]: lv["pass"] for lv in levels if lv["run"] == 1}
    want, fails = [], 0
    for n in level_list:
        want.append(n)
        if n not in ran:                     # skipped (or stopped early): the protocol wanted this level
            return False, sorted(ran), want
        fails = 0 if ran[n] else fails + 1
        if fails == 2:
            break
    return sorted(ran) == want, sorted(ran), want


def ratio(a, b):
    if not b:
        return f"หารไม่ได้ (ตัวหาร = {b})"
    return f"{a} ÷ {b} = **{a / b:.2f}×**"


def build(problem, serving_dir, serve_logs=None, heartbeat=None, raw=None, overrides=None, instance=None):
    prob = get_problem(problem)
    sd = Path(serving_dir)
    summary = read_json(sd / "summary.json")
    if summary is None:
        raise SystemExit(f"{sd / 'summary.json'} not found")
    track = summary.get("track") or prob.TRACK
    slo = summary["slo"]
    timeline = read_json(sd / "failover_timeline.json")
    confs = {c: parse_conf((sd / f).read_text()) for c, f in CONF_FILES.items() if (sd / f).exists()}
    specs = serve_specs(serve_logs) if serve_logs else None
    st = settings(track, summary, confs, specs, overrides or {})
    key = "MAX_BATCH" if track == "A" else "--max-num-seqs"
    caps = {c: summary[c]["capacity"] for c in ("c1", "c2", "c3") if c in summary}
    tag = summary.get("tag", "-")
    L = [f"# SERVING · {prob.NAME} (โจทย์ {prob.ID}) · `{tag}`", ""]
    slo_txt = (f"p95 `latency_ms` ≤ {slo['p95_ms']} ms" if track == "A" else
               f"p95 `ttft_ms` ≤ {slo['ttft_p95_ms']} ms และ p5 `speed_tps` ≥ {slo['speed_p5_tps']}")
    L += [f"- SLO ของโจทย์: {slo_txt} และ error rate < {slo.get('error_rate_pct_lt', 1)}% · ตัวเลขทั้งหมดคัดจาก "
          "`summary.json` (คำนวณจาก `loadgen_raw.jsonl` ด้วยนิยามของ `hw_checker`)",
          "- ยิงจากเครื่องที่เช่าไปที่ `http://127.0.0.1:8080` (NGINX) · warm-up 10 วินาที + วัด 60 วินาทีต่อขั้น · "
          "think time 0 · หยุดเมื่อไม่ผ่าน SLO 2 ขั้นติดกัน"]
    if instance:
        L.append(f"- เครื่อง: instance `{instance.get('id', '-')}` · {instance.get('num_gpus', '?')} × "
                 f"{instance.get('gpu_name', '-')}")
    L += ["", "## 1. ค่าที่ตั้งจริง", ""]
    rows = []
    for c, s in st.items():
        procs = f"{len(s['servers'])} ({s['gpu0']} บน GPU 0 · {s['gpu1']} บน GPU 1)"
        rows.append([f"`{c}`", procs, f"{s['batch']} ({s['batch_src']})", s["max_fails"], s["fail_timeout"],
                     "least_conn" if s["least_conn"] else "-", f"`{CONF_FILES[c]}`"])
    L.append(table(["แบบ", "จำนวน process (upstream)", key, "max_fails", "fail_timeout", "NGINX", "ไฟล์"], rows))
    if st.get("c3"):
        L += ["", f"- `proxy_next_upstream {st['c3']['next_upstream']}`" +
              (" · `proxy_buffering off`" if st["c3"]["buffering_off"] else "") +
              " · upstream ทุกตัวเป็น `127.0.0.1` · ล็อกไฟล์เดียวต่อเนื่อง `nginx_access.log` / `nginx_error.log`"]
    if any(s["batch_src"] == "cluster.sh default" for s in st.values()):
        warn(f"{key} not read from serve logs: using cluster.sh defaults (pass --serve-logs or --max-batch)")
    L += ["", "## 2. ความจุและอัตราส่วน", ""]
    rows = []
    for c in ("c1", "c2", "c3"):
        if c not in summary:
            continue
        lv = summary[c]["levels"]
        peak = max(lv, key=lambda x: x["throughput_rps"])
        ff, why = first_fail(track, slo, lv)
        rows.append([f"`{c}`", f"**{caps[c]}**", f"{num(peak['throughput_rps'])} (n={peak['n']})",
                     f"n={ff['n']}: {why}" if ff else "ผ่านทุกขั้นที่รัน"])
    L.append(table(["แบบ", "ความจุ (N สูงสุดที่ผ่าน SLO)", "throughput_rps สูงสุด", "ขั้นแรกที่ไม่ผ่าน"], rows, "lrrl"))
    from ai.loadgen.loadgen import LEVELS
    for c in ("c1", "c2", "c3"):
        if c in summary:
            ok, got, want = levels_check(LEVELS[track], summary[c]["levels"])
            if not ok:
                warn(f"C3a: {c} ran levels {got}, the brief's order and stop rule want {want}")
                L += ["", f"<!-- WARNING C3a: {c} ran levels {got}; the protocol wants {want} -->"]
    L += ["", f"- `c2 ÷ c1` = {ratio(caps.get('c2', 0), caps.get('c1', 0))}",
          f"- `c3 ÷ c2` = {ratio(caps.get('c3', 0), caps.get('c2', 0))}", ""]
    L += ["## 3. ผลรายขั้น (ตรงกับ `summary.json`)", ""]
    head = ["n", "run", "requests", "errors", "error_rate_pct", "throughput_rps"]
    head += ["p95_ms"] if track == "A" else ["ttft_p95_ms", "speed_p5_tps", "tokens_per_s"]
    for c in ("c1", "c2", "c3"):
        if c in summary:
            L += [f"### `{c}` · ความจุ {caps[c]}", "",
                  table(head + ["SLO"], level_rows(track, summary[c]["levels"]), "r" * len(head) + "l"), ""]
    fo = summary.get("failover")
    L += ["## 4. Failover (แบบที่ 3 · หยุดกลุ่ม GPU 1 ที่วินาทีที่ 30)", ""]
    if fo:
        L.append(f"- `N_f` = max(1, ⌊{caps.get('c3', '?')} × 0.5⌋) = **{fo['n_users']}** ผู้ใช้ · 90 วินาที ไม่มี warm-up")
        if timeline:
            L.append(f"- `t0_utc` {timeline.get('t0_utc')} · `stop_utc` {timeline.get('stop_utc')} · `restart_utc` "
                     f"{timeline.get('restart_utc')} · หยุด {', '.join(timeline.get('stopped_upstreams') or [])}")
        frow = []
        for w, lab in (("0_30", "[0, 30)"), ("30_40", "[30, 40)"), ("40_90", "[40, 90)")):
            r = [lab, num(fo.get(f"requests_{w}")), num(fo.get(f"errors_{w}"))]
            if track == "B":
                r.append(num(fo.get(f"stream_broken_{w}")))
            frow.append(r)
        L += ["", table(["ช่วง (วินาที)", "requests", "errors"] + (["stream_broken"] if track == "B" else []), frow,
                        "lrr" + ("r" if track == "B" else "")),
              "", f"- ผล: error ของช่วง [40, 90) = {num(fo.get('errors_40_90'))} → **{'PASS' if fo['pass'] else 'FAIL'}**"]
        gpu1_ports = [int(s.rsplit(":", 1)[1]) for s in (timeline or {}).get("stopped_upstreams") or []]
        hits = error_log_hits(sd / "nginx_error.log", (timeline or {}).get("stop_utc"), gpu1_ports)
        if hits is not None:
            L.append(f"- `nginx_error.log`: {hits['lines']} บรรทัดเรื่อง upstream ของกลุ่ม GPU 1 ภายใน 10 วินาทีหลังหยุด"
                     + (f" (บรรทัดแรก {hits['first']})" if hits["first"] else ""))
        if heartbeat:
            drop = gpu1_mem_drop(heartbeat, (timeline or {}).get("stop_utc"))
            if drop:
                L.append(f"- `heartbeat.jsonl`: หน่วยความจำ GPU 1 ก่อนหยุด {num(drop['before_mb'])} MB → ต่ำสุดภายใน "
                         f"15 วินาที {num(drop['after_min_mb'])} MB ({drop['beats_after']} บรรทัด)")
    else:
        L.append("ยังไม่มีผล Failover ใน `summary.json`")
    L += ["", "## 5. คอขวด (อ้างตัวเลขจาก `summary.json` และ heartbeat)", ""]
    k = 0
    for c in ("c1", "c2", "c3"):
        if c not in summary:
            continue
        lv = summary[c]["levels"]
        ff, why = first_fail(track, slo, lv)
        passed = [x for x in lv if x["run"] == 1 and x["pass"]]
        last_ok = max(passed, key=lambda x: x["n"]) if passed else None
        peak = max(lv, key=lambda x: x["throughput_rps"])
        k += 1
        lat = "p95_ms" if track == "A" else "ttft_p95_ms"
        txt = f"{k}. `{c}` ({key} {st.get(c, {}).get('batch', '?')}): throughput สูงสุด {num(peak['throughput_rps'])} " \
              f"req/s ที่ n={peak['n']}"
        if last_ok and ff:
            txt += (f" · ขั้นสุดท้ายที่ผ่าน n={last_ok['n']} มี `{lat}` {num(last_ok[lat])} · ขั้น n={ff['n']} ไม่ผ่านเพราะ "
                    f"{why} → เมื่อ throughput ไม่เพิ่มตาม n คำขอจึงรอคิวที่ GPU (คอขวดคือการประมวลผลของ "
                    f"{'process เดียวบน GPU 0' if c != 'c3' else '2 GPU'})")
        elif not ff:
            txt += f" · ผ่านทุกขั้นที่รันถึง n={max(x['n'] for x in lv)} (ยังไม่ถึงคอขวดในช่วงที่วัด)"
        L.append(txt)
    if heartbeat:
        hb = heartbeat_stats(heartbeat)
        parts = [f"GPU {i}: util มัธยฐาน {num(v['util_median'])}% (สูงสุด {num(v['util_max'])}%) · หน่วยความจำสูงสุด "
                 f"{num(v['mem_max'])} MB ({v['beats']} บรรทัด)" for i, v in hb.items()]
        if parts:
            k += 1
            L.append(f"{k}. ช่วง `load` จาก `heartbeat.jsonl`: " + " · ".join(parts))
    L.append("")
    L.append("<!-- NOTE: check the bottleneck lines against what you saw (GPU util, CPU, NGINX), then delete this note -->")
    if raw:
        bad = k10_check(raw, track, slo, timeline, summary)
        L += ["", f"ตรวจซ้ำจาก `loadgen_raw.jsonl` (นิยามของ `hw_checker`): "
              + ("ตรงทุกค่า (ความจุและ error เท่ากันพอดี ค่าอื่นต่าง ≤ 1%)" if not bad else f"ไม่ตรง {len(bad)} ค่า")]
        for b in bad:
            warn(f"K10: {b}")
    return "\n".join(L) + "\n"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--problem", default=None, help="09 · 06 · 07 · 02 · 04 (default env PROBLEM)")
    ap.add_argument("--serving-dir", required=True, help="results/serving (summary.json, nginx*.conf, ...)")
    ap.add_argument("--serve-logs", help="copy of the box's ~/hw/run/serve (MAX_BATCH / max-num-seqs per port)")
    ap.add_argument("--heartbeat", help="evidence/live/heartbeat.jsonl (GPU util / memory numbers)")
    ap.add_argument("--raw", help="loadgen_raw.jsonl: recompute summary.json first (K10 self-check)")
    ap.add_argument("--instance", help="vast_instance_end.json (GPU model line)")
    ap.add_argument("--max-batch", help="override, e.g. c1=1,c2=32,c3=32 (track A)")
    ap.add_argument("--max-num-seqs", help="override, e.g. c1=1,c2=256,c3=256 (track B)")
    ap.add_argument("--out", default="-", help="SERVING.md path or '-'")
    ap.add_argument("--allow-box", action="store_true", help="allow writing inside ~/hw/results on the box")
    a = ap.parse_args(argv)
    ov = parse_overrides(a.max_batch or a.max_num_seqs)
    text = build(a.problem, a.serving_dir, a.serve_logs, a.heartbeat, a.raw, ov,
                 read_json(a.instance) if a.instance else None)
    write_out(a.out, text, a.allow_box)
    return text


if __name__ == "__main__":
    main()
