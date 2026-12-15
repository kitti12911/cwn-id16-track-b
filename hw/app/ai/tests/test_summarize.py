"""summarize.py on a synthetic loadgen_raw.jsonl with answers worked out by hand (brief: นิยามที่ hw_checker ใช้).

Hand check for the reviewer (track A, SLO p95 <= 500 ms, error rate < 1 %):
  c1 n=1  21 counted (20 with latency 10..200 ms + one that starts at +69.999 s and ends late, 5001 ms)
          p95 = xs[ceil(0.95 × 21) − 1] = xs[20 − 1] = 20th smallest = 200 ms -> pass
  c1 n=2  100 counted, 1 error -> 1 × 100 / 100 = 1.0 % (not < 1) -> fail
  c1 n=4  200 counted, 1 error (0.5 %); 199 successes: 189 × 100 ms, 1 × 500 ms, 9 × 900 ms
          p95 = xs[ceil(0.95 × 199) − 1] = xs[ceil(189.05) − 1] = xs[189] = 500 ms <= 500 -> pass
  c1 n=8  run 1: 18 × 100, 501, 600 -> p95 = xs[18] = 501 -> fail · run 2 passes but only run 1 counts
  c1 n=16 every counted request is an error -> fail
  capacity c1 = highest passing n (first runs) = 4
"""
import json

from ai.common.jsonl import parse_utc_ms, utc_iso
from ai.loadgen import summarize as S

T0 = parse_utc_ms("2026-12-20T08:00:00.000Z") / 1000
SLO_A = {"p95_ms": 500, "error_rate_pct_lt": 1}
SLO_B = {"ttft_p95_ms": 2000, "speed_p5_tps": 15.0, "error_rate_pct_lt": 1}


def iso(t):
    return utc_iso(round(t, 3) + 0.0001)       # +0.1 ms so the float never truncates to the ms below


def line_a(config, n, run, ls, start_off, latency_ms, status=200, error=None):
    t_start = ls + start_off
    return {"tag": "hw-3a-k7m2qx", "config": config, "n": n, "run": run, "user": 0, "item_id": "x",
            "level_start": iso(ls), "t_start": iso(t_start), "t_first": iso(t_start + latency_ms / 2000),
            "t_end": iso(t_start + latency_ms / 1000), "request_id": "0" * 32, "x_upstream": "127.0.0.1:8101",
            "status": status, "error": error}


def line_b(config, n, run, ls, start_off, ttft_ms, dt_ms, tokens=16, status=200, error=None, broken=False):
    t_start = ls + start_off
    t_first = t_start + ttft_ms / 1000
    return {"tag": "hw-3b-k7m2qx", "config": config, "n": n, "run": run, "user": 0, "item_id": "x",
            "level_start": iso(ls), "t_start": iso(t_start), "t_first": iso(t_first),
            "t_end": iso(t_first + dt_ms / 1000), "request_id": "0" * 32, "x_upstream": "127.0.0.1:8001",
            "status": status, "error": error, "completion_tokens": tokens, "stream_broken": broken}


def track_a_lines():
    L = []
    ls = T0                                                     # c1 n=1
    L.append(line_a("c1", 1, 1, ls, 5.0, 9999))                 # warm-up: not counted
    L.append(line_a("c1", 1, 1, ls, 9.999, 9999))               # just before the window: not counted
    for i in range(20):
        L.append(line_a("c1", 1, 1, ls, 10.0 + i, 10 * (i + 1)))  # first one exactly at +10.000: counted
    L.append(line_a("c1", 1, 1, ls, 69.999, 5001))              # starts inside, ends after: counted
    L.append(line_a("c1", 1, 1, ls, 70.0, 10, 500, "http 500"))  # exactly at +70.000: not counted
    ls = T0 + 100                                               # c1 n=2
    for i in range(99):
        L.append(line_a("c1", 2, 1, ls, 10 + i * 0.5, 100))
    L.append(line_a("c1", 2, 1, ls, 60, 100, 0, "timeout"))
    ls = T0 + 200                                               # c1 n=4
    lat = [100] * 189 + [500] + [900] * 9
    for i, v in enumerate(lat):
        L.append(line_a("c1", 4, 1, ls, 10 + i * 0.25, v))
    L.append(line_a("c1", 4, 1, ls, 69.9, 100, 502, "http 502"))
    ls = T0 + 300                                               # c1 n=8 run 1
    for i, v in enumerate([100] * 18 + [501, 600]):
        L.append(line_a("c1", 8, 1, ls, 10 + i, v))
    ls = T0 + 400                                               # c1 n=8 run 2 (ignored for capacity)
    for i in range(20):
        L.append(line_a("c1", 8, 2, ls, 10 + i, 100))
    ls = T0 + 500                                               # c1 n=16
    for i in range(5):
        L.append(line_a("c1", 16, 1, ls, 10 + i, 100, 0, "ConnectionRefusedError: refused"))
    return L


def test_nearest_rank():
    xs = list(range(1, 21))                                     # the brief's example: 20 values
    assert S.nearest_rank(xs, 0.95) == 19 and S.nearest_rank(xs, 0.05) == 1
    assert S.nearest_rank([5], 0.95) == 5 and S.nearest_rank([], 0.95) is None
    assert S.nearest_rank(list(range(1, 101)), 0.95) == 95      # ceil(95.0) exactly, no float drift to 96
    assert S.nearest_rank(list(range(1, 201)), 0.05) == 10
    assert S.nearest_rank([3, 1, 2], 0.5) == 2                  # sorts first


def test_track_a_levels_and_capacity():
    s = S.summarize(track_a_lines(), track="A", slo=SLO_A)
    c1 = s["c1"]
    lv = {(x["n"], x["run"]): x for x in c1["levels"]}
    a = lv[(1, 1)]
    assert (a["requests"], a["errors"], a["p95_ms"], a["pass"]) == (21, 0, 200, True)
    assert a["throughput_rps"] == round(21 / 60, 4) and a["error_rate_pct"] == 0.0
    b = lv[(2, 1)]
    assert (b["requests"], b["errors"], b["error_rate_pct"], b["pass"]) == (100, 1, 1.0, False)
    c = lv[(4, 1)]
    assert (c["requests"], c["errors"], c["error_rate_pct"], c["p95_ms"], c["pass"]) == (200, 1, 0.5, 500, True)
    assert c["throughput_rps"] == round(199 / 60, 4)
    assert (lv[(8, 1)]["p95_ms"], lv[(8, 1)]["pass"]) == (501, False)
    assert lv[(8, 2)]["pass"] is True                          # listed, but not used
    assert (lv[(16, 1)]["requests"], lv[(16, 1)]["errors"], lv[(16, 1)]["p95_ms"], lv[(16, 1)]["pass"]) == \
        (5, 5, None, False)
    assert c1["capacity"] == 4
    assert s["slo"] == SLO_A and "failover" not in s


def test_capacity_zero_when_nothing_passes():
    L = [line_a("c2", 1, 1, T0, 10, 900)]
    assert S.summarize(L, track="A", slo=SLO_A)["c2"]["capacity"] == 0


def test_track_b_levels():
    """ttft p95 <= 2000 and speed p5 >= 15 token/s: speed = (16 − 1) ÷ (dt_ms / 1000)."""
    L = []
    for i in range(20):                                        # n=1: ttft 100..2000, dt 1000 ms -> speed 15.0 each
        L.append(line_b("c3", 1, 1, T0, 10 + i, 100 * (i + 1), 1000))
    ls = T0 + 100                                              # n=2: one dt 1001 ms -> p5 = 15/1.001 = 14.985 -> fail
    for i in range(19):
        L.append(line_b("c3", 2, 1, ls, 10 + i, 100, 1000))
    L.append(line_b("c3", 2, 1, ls, 40, 100, 1001))
    ls = T0 + 200                                              # n=4: 200 ok + errors of each kind
    for i in range(200):
        L.append(line_b("c3", 4, 1, ls, 10 + i * 0.25, 2000, 500))
    L.append(line_b("c3", 4, 1, ls, 65, 100, 500, tokens=1, error="completion_tokens 1 < 2"))
    L.append(line_b("c3", 4, 1, ls, 66, 100, 500, error="stream ended before [DONE]", broken=True))
    s = S.summarize(L, track="B", slo=SLO_B)
    lv = {x["n"]: x for x in s["c3"]["levels"]}
    a = lv[1]
    # 20 ttft values 100..2000: p95 = xs[18] = 1900 · p5 of speed = xs[0] = 15.0 (>= 15) · tokens 20 × 16 / 60
    assert (a["ttft_p95_ms"], a["speed_p5_tps"], a["pass"]) == (1900, 15.0, True)
    assert a["tokens_per_s"] == round(320 / 60, 4) and a["throughput_rps"] == round(20 / 60, 4)
    assert (lv[2]["speed_p5_tps"], lv[2]["pass"]) == (15000 / 1001, False)    # 14.985014..., not rounded
    # 202 counted, 2 errors -> 0.990 % < 1 -> pass, ttft p95 = 2000 <= 2000
    assert (lv[4]["requests"], lv[4]["errors"], lv[4]["ttft_p95_ms"], lv[4]["pass"]) == (202, 2, 2000, True)
    assert s["c3"]["capacity"] == 4


def test_is_error_from_raw_facts():
    ok = line_b("c1", 1, 1, T0, 10, 100, 100)
    assert not S.is_error(ok, "B")
    assert S.is_error(dict(ok, completion_tokens=1), "B")      # even when the error field was forgotten
    assert S.is_error(dict(ok, stream_broken=True), "B")
    assert S.is_error(dict(ok, status=500), "B")
    assert S.is_error(dict(ok, t_first=None), "B")
    assert not S.is_error(dict(ok, completion_tokens=1), "A")


def test_failover_buckets():
    ls = T0 + 1000
    L = [line_b("failover", 3, 1, ls, 0.0, 100, 500),
         line_b("failover", 3, 1, ls, 29.0, 100, 500, status=502, error="http 502"),       # ended at 29.6: [0, 30)
         line_b("failover", 3, 1, ls, 30.0, 100, 500, error="stream ended before [DONE]", broken=True),
         line_b("failover", 3, 1, ls, 39.999, 100, 500, status=0, error="timeout"),
         line_b("failover", 3, 1, ls, 40.0, 100, 500),
         line_b("failover", 3, 1, ls, 89.999, 100, 500),
         line_b("failover", 3, 1, ls, 90.0, 100, 500, status=0, error="timeout"),   # outside [0, 90)
         line_b("failover", 3, 2, ls + 500, 50, 100, 500, status=0, error="timeout")]  # run 2 ignored
    fo = S.summarize(L, track="B", slo=SLO_B, t0_utc=iso(ls))["failover"]
    assert (fo["n_users"], fo["errors_0_30"], fo["errors_30_40"], fo["errors_40_90"]) == (3, 1, 2, 0)
    assert (fo["stream_broken_0_30"], fo["stream_broken_30_40"], fo["stream_broken_40_90"]) == (0, 1, 0)
    assert fo["pass"] is True and fo["t0_utc"] == iso(ls)
    L.append(line_b("failover", 3, 1, ls, 45, 100, 500, status=502, error="http 502"))
    assert S.summarize(L, track="B", slo=SLO_B)["failover"]["pass"] is False


def test_failover_in_flight_at_stop_counts_in_30_40():
    """brief 15 Dec: started before second 30 but not ended when the upstream stopped -> bucket [30, 40)."""
    ls = T0 + 1000
    L = [line_b("failover", 3, 1, ls, 29.5, 100, 500, status=0, error="timeout"),      # ends 30.1, in flight
         line_b("failover", 3, 1, ls, 28.0, 100, 500, status=502, error="http 502"),   # ends 28.6, done before
         line_b("failover", 3, 1, ls, 31.5, 100, 500)]
    fo = S.summarize(L, track="B", slo=SLO_B, t0_utc=iso(ls))["failover"]          # no timeline: stop = second 30
    assert (fo["requests_0_30"], fo["errors_0_30"], fo["requests_30_40"], fo["errors_30_40"]) == (1, 1, 2, 1)
    # the timeline's real stop time is used when it belongs to this run: stop at 30.5 -> 29.5 + 0.6 = 30.1 ended before
    tl = {"t0_utc": iso(ls), "run": 1, "stop_utc": iso(ls + 30.5)}
    fo = S.summarize(L, track="B", slo=SLO_B, timeline=tl)["failover"]
    assert (fo["errors_0_30"], fo["errors_30_40"]) == (2, 0)
    # With an early stop, a request started afterward was not in flight at the stop.
    tl["stop_utc"] = iso(ls + 28.5)
    fo = S.summarize(L, track="B", slo=SLO_B, timeline=tl)["failover"]
    assert (fo["errors_0_30"], fo["errors_30_40"]) == (1, 1)


def test_failover_pass_is_only_errors_40_90_and_stop_failure_is_separate():
    """The brief defines pass = (errors_40_90 == 0); a failed GPU 1 stop is reported as stop_ok/stop_error only."""
    ls = T0 + 1000
    L = [line_b("failover", 3, 1, ls, t, 100, 500) for t in (0.0, 10.0, 31.0)]
    bad = {"t0_utc": iso(ls), "run": 1, "stop_ok": False, "stop_error": "stop command exit 1"}
    fo = S.summarize(L, track="B", slo=SLO_B, timeline=bad)["failover"]
    assert fo["errors_40_90"] == 0 and fo["pass"] is True
    assert fo["stop_ok"] is False and fo["stop_error"] == "stop command exit 1"
    ok = S.summarize(L, track="B", slo=SLO_B, timeline=dict(bad, stop_ok=True))["failover"]
    assert ok["pass"] is True and "stop_ok" not in ok
    # a timeline of another run does not describe the first run, which is the one that counts
    assert "stop_ok" not in S.summarize(L, track="B", slo=SLO_B, timeline=dict(bad, run=2))["failover"]
    # an error in [40, 90) fails the run whatever the stop result
    L.append(line_b("failover", 3, 1, ls, 45, 100, 500, status=502, error="http 502"))
    fo = S.summarize(L, track="B", slo=SLO_B, timeline=bad)["failover"]
    assert fo["pass"] is False and fo["stop_ok"] is False


def test_speed_p5_is_not_rounded_away():
    """2 tokens with 59.998 s between first byte and end: speed = 1 / 59.998 = 0.0166672, not 0.017 (2 % off)."""
    L = [line_b("c1", 1, 1, T0, 10 + i, 100, 59998, tokens=2) for i in range(20)]
    sp = {x["n"]: x for x in S.summarize(L, track="B", slo=SLO_B)["c1"]["levels"]}[1]["speed_p5_tps"]
    assert sp == 1000 / 59998 and abs(sp - 0.016667) / 0.016667 < 1e-4


def test_cli_writes_summary(tmp_path):
    raw = tmp_path / "loadgen_raw.jsonl"
    raw.write_text("".join(json.dumps(x) + "\n" for x in track_a_lines()))
    out = tmp_path / "summary.json"
    S.main(["--raw", str(raw), "--out", str(out), "--problem", "07"])
    s = json.loads(out.read_text())
    assert s["c1"]["capacity"] == 4 and s["slo"] == {"p95_ms": 500, "error_rate_pct_lt": 1} and s["track"] == "A"
    S.main(["--raw", str(raw), "--out", str(out), "--problem", "09"])             # 09 §8: the same track A SLO
    s = json.loads(out.read_text())
    assert s["c1"]["capacity"] == 4 and s["slo"] == {"p95_ms": 500, "error_rate_pct_lt": 1}


def test_problem_slo_06_is_track_b():
    from ai.problems import p06
    assert p06.TRACK == "B" and p06.SLO == SLO_B                                    # 06 §8


def test_track_a_error_is_only_http_timeout_or_connection():
    """Track A protocol table: error = HTTP not 200 · timeout · connection failure. A 200 whose body is not JSON
    (an older line may carry error "answer is not JSON") is a success for the load test."""
    ok = line_a("c1", 1, 1, T0, 11.0, 100)
    assert not S.is_error(dict(ok, error="answer is not JSON"), "A")
    assert S.is_error(dict(ok, status=502, error="http 502"), "A")
    assert S.is_error(dict(ok, status=0, error="timeout"), "A")
    assert S.is_error(dict(ok, status=None, error="ConnectionRefusedError: [Errno 111]"), "A")
    assert S.is_error(dict(ok, error="ConnectionResetError: reset mid-body"), "A")     # 200 then the link broke


def test_failover_first_run_is_the_earliest_even_with_repeated_run_numbers():
    """Older raw files numbered failover runs per N_f, so two runs can both be run 1: the earliest start counts."""
    ls1, ls2 = T0 + 1000, T0 + 2000
    L = [line_b("failover", 4, 1, ls2, 45.0, 100, 500, status=502, error="http 502"),    # later run, N_f = 4
         line_b("failover", 2, 1, ls1, 45.0, 100, 500)]                                  # first run, N_f = 2
    fo = S.summarize(L, track="B", slo=SLO_B)["failover"]
    assert (fo["n_users"], fo["run"], fo["t0_utc"], fo["errors_40_90"], fo["pass"]) == (2, 1, iso(ls1), 0, True)
    # a stop_ok = false timeline of the later run (same run number, other t0) does not describe the first run
    tl_later = {"t0_utc": iso(ls2), "run": 1, "stop_ok": False, "stop_error": "x"}
    assert "stop_ok" not in S.summarize(L, track="B", slo=SLO_B, timeline=tl_later)["failover"]
    fo = S.summarize(L, track="B", slo=SLO_B, timeline=dict(tl_later, t0_utc=iso(ls1)))["failover"]
    assert fo["stop_ok"] is False and fo["pass"] is True
