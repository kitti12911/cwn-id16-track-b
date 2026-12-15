"""run_eval / loadgen / failover end to end against a fake NGINX (stdlib HTTP server, no GPU).

The fake checks the Bearer key, adds X-Request-Id (32 hex) and X-Upstream, answers track A /v1/detect and
track B /v1/chat/completions (plain or SSE stream). Inputs containing `poison` -> 500, `broken` -> the stream
stops before [DONE].
"""
import csv
import hashlib
import json
import re
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from ai.common import jsonl
from ai.eval import run_eval
from ai.loadgen import failover, loadgen

KEY = "test-key"
NONCE = "k7m2qx9d4tza"
ISO = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
TOKENS = ['{"', "label", '":', ' "', "neg", '"}']
LP_NEG = -0.1567                      # exp(-0.1567) = 0.8550 -> conf_pct 85
TOKENS06 = ['{"', "label", '":', ' "', "damaged", '", "summary_th": "', "บ้าน", "ถูกน้ำท่วม", '"}']   # p06 replies
BOXES09 = [{"cls": "RBC", "conf": 0.9, "xyxy": [1, 2, 3, 4]}] * 9 + [
    {"cls": "RBC", "conf": 0.2, "xyxy": [1, 2, 3, 4]}, {"cls": "WBC", "conf": 0.8, "xyxy": [1, 2, 3, 4]},
    {"cls": "WBC", "conf": 0.25, "xyxy": [1, 2, 3, 4]}, {"cls": "Platelets", "conf": 0.5, "xyxy": [1, 2, 3, 4]}]


class Fake(BaseHTTPRequestHandler):
    counter = [0]
    lock = threading.Lock()

    def log_message(self, *a):
        pass

    def _head(self, status, ctype):
        with self.lock:
            self.counter[0] += 1
            up = "127.0.0.1:8101" if self.counter[0] % 2 else "127.0.0.1:8201"
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("X-Request-Id", uuid.uuid4().hex)
        self.send_header("X-Upstream", up)
        self.end_headers()

    def _json(self, status, obj):
        b = json.dumps(obj).encode()
        self._head(status, "application/json")
        self.wfile.write(b)

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if self.headers.get("Authorization") != f"Bearer {KEY}":
            return self._json(401, {"error": "key"})
        if b"poison" in body:
            return self._json(500, {"error": "poison"})
        if self.path == "/v1/detect":
            assert b'name="file"; filename="' in body
            if b"notjson" in body:                          # HTTP 200 with a body that is not JSON
                self._head(200, "application/json")
                return self.wfile.write(b"<html>oops")
            if b"bccd" in body:                             # p09 smear: rbc 9 · wbc 2 · plt 1 at 0.25
                return self._json(200, {"boxes": BOXES09, "conf_threshold": 0.25, "imgsz": 640})
            return self._json(200, {"boxes": [{"cls": "Person", "conf": 0.9, "xyxy": [1, 2, 3, 4]},
                                               {"cls": "Person", "conf": 0.12, "xyxy": [1, 2, 3, 4]},
                                               {"cls": "NO-Hardhat", "conf": 0.3, "xyxy": [1, 2, 3, 4]}],
                                     "conf_threshold": 0.25, "imgsz": 640})
        req = json.loads(body)
        assert req["temperature"] == 0 and req["logprobs"] is True and req["top_logprobs"] == 1
        lps = [{"token": t, "logprob": LP_NEG if t == "neg" else -0.001} for t in TOKENS]
        if b"summary_th" in body and not req.get("stream"):   # p06 system prompt
            lps = [{"token": t, "logprob": LP_NEG if t == "damaged" else -0.3} for t in TOKENS06]
            return self._json(200, {"choices": [{"message": {"content": "".join(TOKENS06)},
                                                 "logprobs": {"content": lps}}],
                                    "usage": {"completion_tokens": len(TOKENS06)}})
        if not req.get("stream"):
            return self._json(200, {"choices": [{"message": {"content": "".join(TOKENS)},
                                                 "logprobs": {"content": lps}}],
                                    "usage": {"completion_tokens": len(TOKENS)}})
        assert req["stream_options"] == {"include_usage": True}
        self._head(200, "text/event-stream")
        if b"slowfirst" in body:                            # opening chunk (no text) at +0.4 s, text line ends at +1.0 s
            self.wfile.flush()
            time.sleep(0.4)
            self.wfile.write(b'data: {"choices":[{"delta":{"role":"assistant","content":""}}]}\n\n')
            self.wfile.write(b'data: {"choices":[{"delta":')
            self.wfile.flush()
            time.sleep(0.6)
            self.wfile.write(b'{"content":"{\\"label\\": \\"neg\\"}"}}]}\n\n')
            self.wfile.write(b'data: {"choices":[],"usage":{"completion_tokens":6}}\n\ndata: [DONE]')
            return                                          # last line without a newline
        if b"emptybody" in body:                            # 200 headers, then the connection closes: no body
            self.wfile.flush()
            return
        if b"hangfirst" in body:                            # 200 headers, then nothing until after the deadline
            self.wfile.flush()
            time.sleep(1.5)
            return
        self.wfile.write(b'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n')
        if b"hangmid" in body:                              # the stream started, then stalls past the deadline
            self.wfile.flush()
            time.sleep(1.5)
            return
        for i, t in enumerate(TOKENS):
            if b"broken" in body and i == 3:
                self.wfile.flush()
                return                                      # connection closes before [DONE]
            self.wfile.write(b"data: " + json.dumps({"choices": [{"delta": {"content": t}}]}).encode() + b"\n\n")
        if b"nousage" not in body:
            self.wfile.write(b'data: {"choices":[],"usage":{"completion_tokens":6}}\n\n')
        self.wfile.write(b"data: [DONE]\n\n")


@pytest.fixture(scope="module")
def nginx():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
    srv.daemon_threads = True
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(autouse=True)
def env(monkeypatch, tmp_path):
    monkeypatch.setenv("AI_API_KEY", KEY)
    monkeypatch.setenv("NONCE", NONCE)
    monkeypatch.setenv("HOME", str(tmp_path))


def make_hidden(folder, names, ext, content):
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / "manifest.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "sha256"])
        for n in names:
            data = content(n)
            (folder / f"{n}.{ext}").write_bytes(data)
            w.writerow([n, hashlib.sha256(data).hexdigest()])


KEYS = ["tag", "id", "model", "request_id", "x_upstream", "t_send", "t_recv", "status", "raw", "answer", "error"]


def test_run_eval_track_a(nginx, tmp_path):
    ids = ["a1", "b2", "c3poison", "d4", "e5", "f6"]
    make_hidden(tmp_path / "hidden", ids, "jpg", lambda n: b"\xff\xd8\xff" + n.encode() * 50)
    out = tmp_path / "predictions.jsonl"
    run_eval.main(["--problem", "07", "--model", "trained", "--hidden", str(tmp_path / "hidden"),
                   "--out", str(out), "--url", nginx, "--tag", "hw-3a-k7m2qx"])
    rows = jsonl.read(out)
    assert sorted(r["id"] for r in rows) == sorted(ids)            # every manifest id, once
    for r in rows:
        assert list(r) == KEYS
        assert r["tag"] == "hw-3a-k7m2qx" and r["model"] == "trained"
        assert re.fullmatch(r"[0-9a-f]{32}", r["request_id"]) and r["x_upstream"].startswith("127.0.0.1:")
        assert ISO.match(r["t_send"]) and ISO.match(r["t_recv"])
        if r["id"] == "c3poison":
            assert (r["status"], r["answer"], r["error"]) == (500, None, "http 500")   # kept, not resent
        else:
            assert r["status"] == 200 and r["error"] is None
            assert r["answer"] == {"P": 1, "NH": 1, "NM": 0, "NV": 0}
            assert r["raw"]["conf_threshold"] == 0.25 and len(r["raw"]["boxes"]) == 3
    with pytest.raises(SystemExit):                                # never resent
        run_eval.main(["--problem", "07", "--model", "trained", "--hidden", str(tmp_path / "hidden"),
                       "--out", str(out), "--url", nginx, "--tag", "hw-3a-k7m2qx"])
    run_eval.main(["--problem", "07", "--model", "trained", "--hidden", str(tmp_path / "hidden"),
                   "--out", str(out), "--url", nginx, "--tag", "hw-3a-k7m2qx", "--resume"])
    assert len(jsonl.read(out)) == len(ids)


def test_run_eval_keeps_request_record_when_conversion_raises(nginx, tmp_path, monkeypatch):
    """the answer could not be converted: the line still carries request_id / x_upstream / times of the call."""
    from ai.problems import p07

    def boom(raw):
        raise RuntimeError("bad raw")
    monkeypatch.setattr(p07, "to_answer", boom)
    make_hidden(tmp_path / "hidden", ["k1"], "jpg", lambda n: b"\xff\xd8\xff" + n.encode())
    out = tmp_path / "p.jsonl"
    run_eval.main(["--problem", "07", "--model", "trained", "--hidden", str(tmp_path / "hidden"),
                   "--out", str(out), "--url", nginx, "--tag", "hw-3a-k7m2qx"])
    (r,) = jsonl.read(out)
    assert list(r) == KEYS and r["status"] == 200 and r["answer"] is None
    assert re.fullmatch(r"[0-9a-f]{32}", r["request_id"]) and r["x_upstream"].startswith("127.0.0.1:")
    assert ISO.match(r["t_send"]) and ISO.match(r["t_recv"]) and r["t_send"] <= r["t_recv"]
    assert r["error"].startswith("answer conversion failed: RuntimeError")


def test_stream_t_first_is_the_first_chunk_with_text(nginx):
    """brief 15 Dec: track B t_first = the first chunk that carries answer text, not the opening role chunk."""
    from ai.common import aiclient
    payload = aiclient.chat_payload("trained", [{"role": "user", "content": "slowfirst"}], 32, stream=True)
    res = aiclient.chat_stream(nginx, KEY, payload)
    assert res.error is None and res.done and not res.stream_broken
    assert res.text == '{"label": "neg"}' and res.completion_tokens == 6
    ttft = res.t_first - res.t_start
    assert 0.95 <= ttft < 1.5, ttft                     # not the headers (0) and not the empty opening chunk (0.4)
    assert res.t_end - res.t_start >= 0.95


def test_stream_without_usage_is_an_error_not_a_guess(nginx):
    from ai.common import aiclient
    payload = aiclient.chat_payload("trained", [{"role": "user", "content": "nousage"}], 32, stream=True)
    res = aiclient.chat_stream(nginx, KEY, payload)
    assert res.done and res.text == '{"label": "neg"}'
    assert res.completion_tokens is None and res.error.startswith("no usage.completion_tokens")


def _stream(nginx, content, timeout=60.0):
    from ai.common import aiclient
    payload = aiclient.chat_payload("trained", [{"role": "user", "content": content}], 32, stream=True)
    return aiclient.chat_stream(nginx, KEY, payload, timeout=timeout)


def test_stream_timeout_is_status_0_and_broken_only_once_started(nginx):
    """timeout -> status 0 (predictions schema); stream_broken = the body had started and ended before [DONE]."""
    res = _stream(nginx, "hangmid", timeout=0.5)
    assert res.status == 0 and res.error == "timeout" and res.stream_broken is True and res.t_first is None  # no text yet
    res = _stream(nginx, "hangfirst", timeout=0.5)
    assert res.status == 0 and res.error == "timeout" and res.stream_broken is False and res.t_first is None


def test_stream_eof_before_first_body_byte_is_an_error_but_not_broken(nginx):
    res = _stream(nginx, "emptybody")
    assert res.status == 200 and res.error and not res.done
    assert res.stream_broken is False and res.t_first is None
    res = _stream(nginx, "broken stream")                # started, then closed before [DONE]
    assert res.status == 200 and res.error and res.stream_broken is True


def test_stream_deadline_between_reads_is_a_broken_timeout():
    """The deadline passes while a chunk is handled (not inside read1): still status 0, timeout, stream_broken."""
    import socket as socketlib
    from ai.common import aiclient

    class Resp:
        status = 200
        calls = 0

        def read1(self, n):
            Resp.calls += 1
            if Resp.calls > 1:
                raise AssertionError("read after the deadline")
            time.sleep(0.15)
            return b'data: {"choices":[{"delta":{"content":"{"}}]}\n\n'

    res = aiclient.Result()
    res.status = 200
    sock = socketlib.socket()
    try:
        aiclient._read_stream(Resp(), res, sock, time.time() + 0.1)
    finally:
        sock.close()
    assert Resp.calls == 1
    assert res.status == 0 and res.error == "timeout" and res.stream_broken is True and res.t_first is not None


def test_run_eval_unreachable_gives_status_0(tmp_path):
    make_hidden(tmp_path / "hidden", ["x1"], "jpg", lambda n: b"\xff\xd8\xff")
    out = tmp_path / "p.jsonl"
    run_eval.main(["--problem", "07", "--model", "baseline", "--hidden", str(tmp_path / "hidden"),
                   "--out", str(out), "--url", "http://127.0.0.1:9", "--tag", "hw-3a-k7m2qx"])
    (r,) = jsonl.read(out)
    assert r["status"] == 0 and r["answer"] is None and r["error"] and r["request_id"] is None
    assert r["raw"] == {} and r["model"] == "baseline"


def test_run_eval_track_b_val_with_truth(nginx, tmp_path):
    val = tmp_path / "val"
    val.mkdir()
    texts = {"v1": "ส่งของช้ามาก", "v2": "ดีมาก", "v3": "poison ข้อความ"}
    for k, t in texts.items():
        (val / f"{k}.txt").write_text(t + "\n", encoding="utf-8")
    (val / "truth.jsonl").write_text("".join(json.dumps({"id": k, "truth": {"label": "neg"}}) + "\n" for k in texts))
    split = tmp_path / "split.json"
    split.write_text(json.dumps({"train": [], "val": [{"id": k, "sha256": "x"} for k in texts]}))
    out = tmp_path / "val_predictions.jsonl"
    for model in ("baseline", "trained"):
        run_eval.main(["--problem", "02", "--model", model, "--val", "--split", str(split), "--val-dir", str(val),
                       "--out", str(out), "--url", nginx, "--tag", "hw-3b-k7m2qx"])
    rows = jsonl.read(out)
    assert len(rows) == 6 and {r["model"] for r in rows} == {"baseline", "trained"}
    for r in rows:
        assert list(r) == KEYS[:-1] + ["truth", "error"] and r["truth"] == {"label": "neg"}
        if r["id"] == "v3":
            assert r["answer"] is None and r["status"] == 500
        else:
            assert r["answer"] == {"label": "neg", "conf_pct": 85}
            # brief schema: raw.logprobs = only the tokens of the main-field value
            assert r["raw"] == {"text": '{"label": "neg"}', "logprobs": [{"token": "neg", "logprob": LP_NEG}],
                                "completion_tokens": 6}
    from ai.eval import metrics
    by = metrics.main(["--problem", "02", str(out)])["by_model"]
    for model in ("baseline", "trained"):
        m = by[model]["metrics"]
        assert m["n"] == 3 and m["recall_neg"] == 0.667


def _val_split(tmp_path, truths, ext, content):
    val = tmp_path / "val"
    val.mkdir()
    for k in truths:
        (val / f"{k}.{ext}").write_bytes(content(k))
    split = tmp_path / "split.json"
    split.write_text(json.dumps({"train": [], "val": [{"id": k, "sha256": "x", "truth": t} for k, t in truths.items()]}))
    return split, val


def test_run_eval_09_val_and_metrics(nginx, tmp_path):
    truths = {"bccd_1": {"rbc": 9, "wbc": 2, "plt": 1}, "bccd_2": {"rbc": 12, "wbc": 1, "plt": 1}}
    split, val = _val_split(tmp_path, truths, "jpg", lambda k: b"\xff\xd8\xff" + k.encode() * 40)
    out = tmp_path / "val_predictions.jsonl"
    run_eval.main(["--problem", "09", "--model", "trained", "--val", "--split", str(split), "--val-dir", str(val),
                   "--out", str(out), "--url", nginx, "--tag", "hw-9a-k7m2qx"])
    rows = jsonl.read(out)
    assert [r["answer"] for r in rows] == [{"rbc": 9, "wbc": 2, "plt": 1}] * 2
    from ai.eval import metrics
    m = metrics.main(["--problem", "09", str(out)])["by_model"]["trained"]["metrics"]
    assert (m["status_agreement"], m["wape_rbc"], m["wape_wbc"], m["acc_wbc"]) == (50.0, 14.3, 33.3, 50.0)


def test_run_eval_06_val_and_metrics(nginx, tmp_path):
    import io
    from PIL import Image

    def jpg(k):
        b = io.BytesIO()
        Image.new("RGB", (128, 128), (int(k) % 255, 90, 40)).save(b, format="JPEG")
        return b.getvalue()
    truths = {"10": {"label": "damaged"}, "11": {"label": "undamaged"}, "12": {"label": "damaged"}}
    split, val = _val_split(tmp_path, truths, "jpg", jpg)
    out = tmp_path / "val_predictions.jsonl"
    run_eval.main(["--problem", "06", "--model", "baseline", "--val", "--split", str(split), "--val-dir", str(val),
                   "--out", str(out), "--url", nginx, "--tag", "hw-6b-k7m2qx"])
    rows = jsonl.read(out)
    for r in rows:
        assert r["answer"] == {"label": "damaged", "p_pct": 85, "summary_len": 14}
        assert r["raw"]["logprobs"] == [{"token": "damaged", "logprob": LP_NEG}]      # main-field tokens only
    from ai.eval import metrics
    m = metrics.main(["--problem", "06", str(out)])["by_model"]["baseline"]["metrics"]
    assert (m["tp"], m["fp"], m["fn"], m["f1_damaged"]) == (2, 1, 0, 0.8)
    with pytest.raises(SystemExit):                                  # one image size for 06: the original
        run_eval.main(["--problem", "06", "--model", "trained", "--val", "--split", str(split), "--val-dir",
                       str(val), "--out", str(tmp_path / "x.jsonl"), "--url", nginx, "--tag", "hw-6b-k7m2qx",
                       "--image-size", "448"])


def test_loadgen_track_b_lines_and_stop_rule(nginx, tmp_path, monkeypatch):
    texts = {"t1": "สวัสดี", "t2": "broken stream", "t3": "ช้า"}
    folder = tmp_path / "hidden"
    make_hidden(folder, list(texts), "txt", lambda n: texts[n].encode())
    monkeypatch.setattr(loadgen, "WARMUP_S", 0.3)
    monkeypatch.setattr(loadgen, "MEASURE_S", 0.7)
    raw = tmp_path / "serving" / "loadgen_raw.jsonl"
    summ = tmp_path / "serving" / "summary.json"
    s = loadgen.main(["--problem", "02", "--config", "c2", "--hidden", str(folder), "--url", nginx,
                      "--levels", "1,2,4", "--raw", str(raw), "--summary", str(summ), "--tag", "hw-3b-k7m2qx"])
    lines = jsonl.read(raw)
    # the counted window of the brief is 10–70 s, so these short levels count nothing -> fail, fail -> stop
    assert sorted({ln["n"] for ln in lines}) == [1, 2]
    assert s["c2"]["capacity"] == 0 and json.loads(summ.read_text())["c2"]["capacity"] == 0
    order = sorted(texts, key=lambda i: hashlib.sha256(f"{NONCE}:{i}".encode()).hexdigest())
    for ln in lines:
        for k in ("tag", "config", "n", "run", "user", "item_id", "level_start", "t_start", "t_first", "t_end",
                  "request_id", "x_upstream", "status", "error", "completion_tokens", "stream_broken"):
            assert k in ln
        assert ln["config"] == "c2" and ln["run"] == 1 and ISO.match(ln["t_start"]) and ISO.match(ln["level_start"])
        if ln["item_id"] == "t2":
            assert ln["stream_broken"] is True and ln["error"] and ln["status"] == 200
        else:
            assert ln["error"] is None and ln["completion_tokens"] == 6 and ln["stream_broken"] is False
            assert ln["ttft_ms"] == jsonl.parse_utc_ms(ln["t_first"]) - jsonl.parse_utc_ms(ln["t_start"])
    # closed loop + item rule: user u, request j -> ORDER[(u + j) % len]
    u0 = [ln["item_id"] for ln in lines if ln["n"] == 1 and ln["user"] == 0]
    assert u0 == [order[j % 3] for j in range(len(u0))] and len(u0) >= 3
    u1 = [ln["item_id"] for ln in lines if ln["n"] == 2 and ln["user"] == 1]
    assert u1 == [order[(1 + j) % 3] for j in range(len(u1))]
    # a second run of the same level gets run = 2
    loadgen.main(["--problem", "02", "--config", "c2", "--hidden", str(folder), "--url", nginx,
                  "--levels", "1", "--raw", str(raw), "--summary", str(summ), "--tag", "hw-3b-k7m2qx"])
    assert {ln["run"] for ln in jsonl.read(raw) if ln["n"] == 1} == {1, 2}


def test_loadgen_track_a_line(nginx, tmp_path):
    folder = tmp_path / "hidden"
    make_hidden(folder, ["i1", "i2"], "jpg", lambda n: b"\xff\xd8\xff" + n.encode())
    args = ["--problem", "07", "--hidden", str(folder), "--url", nginx, "--tag", "hw-3a-k7m2qx"]
    ap = __import__("argparse").ArgumentParser()
    loadgen.common_args(ap)
    prob, tag, target = loadgen.setup(ap.parse_args(args))
    with jsonl.JsonlWriter(tmp_path / "raw.jsonl") as w:
        _, lines = loadgen.run_users(target, w, tag, "c1", 2, 1, 0.3)
    assert lines and all(ln["status"] == 200 and ln["error"] is None for ln in lines)
    assert all("completion_tokens" not in ln for ln in lines)
    assert all(ln["latency_ms"] == jsonl.parse_utc_ms(ln["t_end"]) - jsonl.parse_utc_ms(ln["t_start"]) for ln in lines)


GPU1_SERVER = """
import socket, sys, time
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(("127.0.0.1", 0)); s.listen(16)
open(sys.argv[1], "w").write(str(s.getsockname()[1]))
while True:
    c, _ = s.accept(); c.close()
"""

STOP_GPU1 = """
import datetime, os, signal, sys
def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
t = now()
os.kill(int(sys.argv[1]), signal.SIGTERM)
print("killed"); print(f"stop_utc={t} done_utc={now()} stopped={sys.argv[2]}")
"""


@pytest.fixture
def gpu1(tmp_path):
    """A process listening on a free port, standing in for the GPU 1 group; yields (pid, addr, stop_cmd)."""
    import subprocess
    import time as _t
    srv, stop, port_file = tmp_path / "gpu1.py", tmp_path / "stop_gpu1.py", tmp_path / "gpu1.port"
    srv.write_text(GPU1_SERVER)
    stop.write_text(STOP_GPU1)
    proc = subprocess.Popen([sys.executable, str(srv), str(port_file)])
    for _ in range(100):
        if port_file.exists() and port_file.read_text():
            break
        _t.sleep(0.05)
    addr = f"127.0.0.1:{port_file.read_text()}"
    yield proc, addr, f"{sys.executable} {stop} {proc.pid} {addr}"
    proc.kill()
    proc.wait()


def failover_args(folder, serving, nginx, stop_cmd, gpu1_addr):
    return ["--problem", "07", "--hidden", str(folder), "--url", nginx, "--tag", "hw-3a-k7m2qx",
            "--raw", str(serving / "loadgen_raw.jsonl"), "--summary", str(serving / "summary.json"),
            "--timeline", str(serving / "failover_timeline.json"), "--nginx-conf", str(serving / "nginx.conf"),
            "--stop-cmd", stop_cmd, "--restart-cmd", "true", "--gpu1", gpu1_addr,
            "--duration", "1.5", "--stop-at", "0.5", "--stop-tolerance", "0.3"]


def failover_setup(tmp_path):
    folder = tmp_path / "hidden"
    make_hidden(folder, ["i1", "i2", "i3"], "jpg", lambda n: b"\xff\xd8\xff" + n.encode())
    serving = tmp_path / "serving"
    serving.mkdir()
    (serving / "nginx.conf").write_text("upstream ai { least_conn; server 127.0.0.1:8101; server 127.0.0.1:8201;"
                                        " server 127.0.0.1:8202; }")
    (serving / "summary.json").write_text(json.dumps({"c3": {"capacity": 5, "levels": []}}))
    return folder, serving


def test_failover_timeline_and_summary(nginx, tmp_path, gpu1):
    proc, addr, stop_cmd = gpu1
    folder, serving = failover_setup(tmp_path)
    timeline, fo = failover.main(failover_args(folder, serving, nginx, stop_cmd, addr))
    assert proc.wait(timeout=5) is not None                       # GPU 1 stand-in really stopped
    tl = json.loads((serving / "failover_timeline.json").read_text())
    assert tl["n_users"] == 2                                     # max(1, floor(5 × 0.5))
    assert tl["stop_ok"] is True and tl["stop_error"] is None and tl["stop_exit"] == 0
    assert tl["stopped_upstreams"] == [addr]                      # what the stop command reported
    assert f"stop_utc={tl['stop_utc']} done_utc={tl['stop_done_utc']} stopped={addr}" in tl["stop_output"]
    for k in ("tag", "t0_utc", "stop_utc", "restart_utc"):
        assert tl[k] and (k == "tag" or ISO.match(tl[k]))
    dt = jsonl.parse_utc_ms(tl["stop_utc"]) - jsonl.parse_utc_ms(tl["t0_utc"])
    assert 450 <= dt <= 800
    lines = jsonl.read(serving / "loadgen_raw.jsonl")
    assert lines and {ln["config"] for ln in lines} == {"failover"} and {ln["n"] for ln in lines} == {2}
    assert lines[0]["level_start"] == tl["t0_utc"]
    s = json.loads((serving / "summary.json").read_text())
    assert s["failover"]["n_users"] == 2 and s["failover"]["errors_40_90"] == 0 and s["failover"]["pass"] is True


def test_failover_not_started_when_gpu1_is_down(nginx, tmp_path):
    folder, serving = failover_setup(tmp_path)
    with pytest.raises(SystemExit) as e:
        failover.main(failover_args(folder, serving, nginx, "true", "127.0.0.1:1"))
    assert e.value.code == 2
    assert not (serving / "loadgen_raw.jsonl").exists() and not (serving / "failover_timeline.json").exists()


def test_failover_failed_stop_aborts_and_never_passes(nginx, tmp_path, gpu1):
    """The stop command exits 0 but GPU 1 keeps listening: stop_ok false, the run ends early; pass stays errors_40_90 == 0."""
    proc, addr, _ = gpu1
    folder, serving = failover_setup(tmp_path)
    args = failover_args(folder, serving, nginx, "echo nothing", addr)
    args[args.index("--duration") + 1] = "20"
    import time as _t
    t = _t.time()
    with pytest.raises(SystemExit) as e:
        failover.main(args)
    assert "invalid" in str(e.value.code) and _t.time() - t < 12      # aborted, not 20 s
    assert proc.poll() is None
    tl = json.loads((serving / "failover_timeline.json").read_text())
    assert tl["stop_ok"] is False and "still accepting connections" in tl["stop_error"]
    assert tl["stop_output"] == "nothing" and tl["stopped_upstreams"] == [addr]
    s = json.loads((serving / "summary.json").read_text())["failover"]
    assert s["errors_40_90"] == 0 and s["pass"] is True and s["stop_ok"] is False


def test_failover_stop_exit_code_and_empty_stop_list(nginx, tmp_path, gpu1):
    _, addr, _ = gpu1
    folder, serving = failover_setup(tmp_path)
    cmd = "echo 'stop_utc=2000-01-01T00:00:00.000Z done_utc=2000-01-01T00:00:00.100Z stopped='; exit 3"
    with pytest.raises(SystemExit):
        failover.main(failover_args(folder, serving, nginx, cmd, addr))
    tl = json.loads((serving / "failover_timeline.json").read_text())
    assert tl["stop_ok"] is False and tl["stop_exit"] == 3 and tl["stopped_upstreams"] == []
    assert "exit 3" in tl["stop_error"] and "stopped nothing" in tl["stop_error"] and "outside" in tl["stop_error"]


def test_n_users():
    assert [failover.n_users(c) for c in (0, 1, 2, 3, 48, 97)] == [1, 1, 1, 1, 24, 48]


# ---- round 3 review fixes ----

def test_run_eval_sends_in_order_even_when_preparation_is_slow(nginx, tmp_path, monkeypatch):
    """Preparation (file read / prompt build) is done in ORDER before the hand-off, and item k+1 is only sent
    after item k's request was written: a slow first item can no longer be overtaken."""
    from ai.common import aiclient
    from ai.problems import p02
    ids = [f"t{i}" for i in range(9)]
    order = sorted(ids, key=lambda i: hashlib.sha256(f"{NONCE}:{i}".encode()).hexdigest())
    slow = {order[0]: 0.4, order[1]: 0.2, order[4]: 0.3}
    make_hidden(tmp_path / "hidden", ids, "txt", lambda n: f"ข้อความ {n}".encode())
    real_build, real_chat, sent, lock = p02.build_messages, aiclient.chat, [], threading.Lock()

    def slow_build(item, **kw):
        time.sleep(next((d for k, d in slow.items() if item.endswith(k)), 0))
        return real_build(item, **kw)

    def chat(url, key, payload, **kw):
        with lock:
            sent.append(kw["item_name"])
        return real_chat(url, key, payload, **kw)
    monkeypatch.setattr(p02, "build_messages", slow_build)
    monkeypatch.setattr(aiclient, "chat", chat)
    out = tmp_path / "p.jsonl"
    run_eval.main(["--problem", "02", "--model", "trained", "--hidden", str(tmp_path / "hidden"),
                   "--out", str(out), "--url", nginx, "--tag", "hw-3b-k7m2qx"])
    assert sent == [f"{i}.txt" for i in order]
    rows = {r["id"]: r for r in jsonl.read(out)}
    t_send = [jsonl.parse_utc_ms(rows[i]["t_send"]) for i in order]
    assert t_send == sorted(t_send) and all(rows[i]["error"] is None for i in ids)


def test_run_eval_preparation_error_keeps_order_and_line(nginx, tmp_path, monkeypatch):
    from ai.problems import p02
    ids = ["a", "b", "c"]
    make_hidden(tmp_path / "hidden", ids, "txt", lambda n: f"text {n}".encode())
    real_build = p02.build_messages

    def build(item, **kw):
        if item.endswith("b"):
            raise ValueError("cannot build")
        return real_build(item, **kw)
    monkeypatch.setattr(p02, "build_messages", build)
    out = tmp_path / "p.jsonl"
    run_eval.main(["--problem", "02", "--model", "trained", "--hidden", str(tmp_path / "hidden"),
                   "--out", str(out), "--url", nginx, "--tag", "hw-3b-k7m2qx"])
    rows = {r["id"]: r for r in jsonl.read(out)}
    assert sorted(rows) == ids
    assert rows["b"]["status"] == 0 and rows["b"]["answer"] is None and rows["b"]["request_id"] is None
    assert rows["b"]["error"] == "ValueError: cannot build"
    assert rows["a"]["error"] is None and rows["c"]["error"] is None


def test_loadgen_track_a_200_not_json_is_not_an_error(nginx, tmp_path):
    """Track A load-test errors are only HTTP non-200 · timeout · connection failure."""
    folder = tmp_path / "hidden"
    make_hidden(folder, ["i1", "notjson"], "jpg", lambda n: b"\xff\xd8\xff" + n.encode())
    ap = __import__("argparse").ArgumentParser()
    loadgen.common_args(ap)
    prob, tag, target = loadgen.setup(ap.parse_args(["--problem", "07", "--hidden", str(folder), "--url", nginx,
                                                     "--tag", "hw-3a-k7m2qx"]))
    with jsonl.JsonlWriter(tmp_path / "raw.jsonl") as w:
        _, lines = loadgen.run_users(target, w, tag, "c1", 2, 1, 0.3)
    bad = [ln for ln in lines if ln["item_id"] == "notjson"]
    assert bad and all(ln["status"] == 200 and ln["error"] is None for ln in bad)
    from ai.loadgen import summarize
    assert not any(summarize.is_error(ln, "A") for ln in lines)


def _listener(tmp_path, name):
    import subprocess
    srv, port_file = tmp_path / "gpu1.py", tmp_path / f"{name}.port"
    srv.write_text(GPU1_SERVER)
    proc = subprocess.Popen([sys.executable, str(srv), str(port_file)])
    for _ in range(100):
        if port_file.exists() and port_file.read_text():
            break
        time.sleep(0.05)
    return proc, f"127.0.0.1:{port_file.read_text()}"


def test_failover_partial_stop_of_gpu1_group_is_not_ok(nginx, tmp_path):
    """The stop command stops (and reports) only one of two GPU 1 upstreams: the whole group is checked."""
    (p1, a1), (p2, a2) = _listener(tmp_path, "g1"), _listener(tmp_path, "g2")
    try:
        stop = tmp_path / "stop_gpu1.py"
        stop.write_text(STOP_GPU1)
        folder, serving = failover_setup(tmp_path)
        args = failover_args(folder, serving, nginx, f"{sys.executable} {stop} {p1.pid} {a1}", f"{a1},{a2}")
        with pytest.raises(SystemExit) as e:
            failover.main(args)
        assert "invalid" in str(e.value.code)
        assert p1.wait(timeout=5) is not None and p2.poll() is None
        tl = json.loads((serving / "failover_timeline.json").read_text())
        assert tl["stopped_upstreams"] == [a1]
        assert tl["stop_ok"] is False and "still accepting connections" in tl["stop_error"] and a2 in tl["stop_error"]
        assert a1 not in tl["stop_error"].split(":", 1)[-1]
        fo = json.loads((serving / "summary.json").read_text())["failover"]
        assert fo["stop_ok"] is False and fo["pass"] is (fo["errors_40_90"] == 0)
    finally:
        for p in (p1, p2):
            p.kill()
            p.wait()


def test_failover_run_numbers_ignore_n_f(nginx, tmp_path):
    """A second failover run with another N_f is run 2, so the first run (n=2) stays the one summary.json uses."""
    folder, serving = failover_setup(tmp_path)
    base = failover_args(folder, serving, nginx, "true", "127.0.0.1:1") + ["--no-port-check"]
    failover.main(base + ["--capacity-c3", "5"])            # N_f = 2
    failover.main(base + ["--capacity-c3", "9"])            # N_f = 4
    lines = jsonl.read(serving / "loadgen_raw.jsonl")
    assert {(ln["run"], ln["n"]) for ln in lines} == {(1, 2), (2, 4)}
    assert json.loads((serving / "failover_timeline.json").read_text())["run"] == 1
    assert json.loads((serving / "failover_timeline_run2_n4.json").read_text())["run"] == 2
    fo = json.loads((serving / "summary.json").read_text())["failover"]
    assert fo["run"] == 1 and fo["n_users"] == 2
    assert failover.first_failover_run(serving / "loadgen_raw.jsonl") == 1
    assert loadgen.next_run(serving / "loadgen_raw.jsonl", "failover") == 3
