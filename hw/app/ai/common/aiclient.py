"""Tiny stdlib HTTP client for the AI contract through NGINX (SPEC section 4), used by eval and loadgen.

One new connection per request, a hard deadline per request (60 s by default, counted to the last chunk),
times taken with time.time() at: send (t_start), first byte of the answer (t_first: the status line for plain
requests; for streams the arrival of the first chunk whose delta.content is not empty, brief 15 Dec), end (t_end).
X-Request-Id and X-Upstream are copied exactly as received (None when the answer has no such header).
"""
import http.client
import json
import socket
import time
import uuid
from urllib.parse import quote, urlsplit

TIMEOUT_S = 60.0


class Result:
    __slots__ = ("status", "request_id", "x_upstream", "t_start", "t_first", "t_end", "body", "error",
                 "text", "logprobs", "completion_tokens", "done", "stream_broken")

    def __init__(self):
        self.status = 0
        self.request_id = self.x_upstream = None
        self.t_start = self.t_first = self.t_end = None
        self.body = None
        self.error = None
        self.text = None
        self.logprobs = None
        self.completion_tokens = None
        self.done = False
        self.stream_broken = False


NOT_JSON = "answer is not JSON"     # content error of a 200 answer (eval only, never a load-test error)


def _conn(base_url, timeout):
    u = urlsplit(base_url)
    cls = http.client.HTTPSConnection if u.scheme == "https" else http.client.HTTPConnection
    return cls(u.hostname, u.port or (443 if u.scheme == "https" else 80), timeout=timeout), u.path.rstrip("/")


def _headers(key, item_name, content_type):
    h = {"Content-Type": content_type, "Connection": "close"}
    if key:
        h["Authorization"] = f"Bearer {key}"
    if item_name is not None:
        h["X-Item-Name"] = quote(str(item_name), safe="")
    return h


def _set_deadline(sock, deadline):
    if sock is not None:
        left = deadline - time.time()
        if left <= 0:
            raise socket.timeout("deadline")
        try:
            sock.settimeout(left)
        except OSError:
            # http.client closes conn.sock after a "Connection: close" reply (py3.11: fd gone -> EBADF);
            # the response stream still reads with the last timeout set, which is already <= the deadline.
            pass


def _request(base_url, path, body, headers, timeout, on_response, on_sent=None):
    """Send, then call on_response(resp, res, sock, deadline). Fills status, headers, times and error.
    on_sent() is called once the request is written (or could not be): callers use it to keep a send order."""
    res = Result()
    conn, prefix = _conn(base_url, timeout)
    res.t_start = time.time()
    deadline = res.t_start + timeout
    sock = None
    try:
        conn.connect()
        sock = conn.sock
        _set_deadline(sock, deadline)
        conn.request("POST", prefix + path, body=body, headers=headers)
        if on_sent is not None:
            on_sent()
            on_sent = None
        _set_deadline(sock, deadline)
        resp = conn.getresponse()
        res.t_first = time.time()
        res.status = resp.status
        res.request_id = resp.getheader("X-Request-Id")
        res.x_upstream = resp.getheader("X-Upstream")
        on_response(resp, res, sock, deadline)
        if res.status != 200 and res.error is None:
            res.error = f"http {res.status}"
    except (socket.timeout, TimeoutError):
        res.error = "timeout"
        res.status = 0
    except (ConnectionError, OSError, http.client.HTTPException) as e:
        res.error = f"{type(e).__name__}: {e}"[:300]
    finally:
        res.t_end = time.time()
        conn.close()
        if on_sent is not None:
            on_sent()
    return res


def _read_all(resp, res, sock, deadline):
    chunks = []
    while True:
        _set_deadline(sock, deadline)
        b = resp.read1(65536) if hasattr(resp, "read1") else resp.read(65536)
        if not b:
            break
        chunks.append(b)
    res.body = b"".join(chunks)


def multipart(field, filename, data, content_type="application/octet-stream"):
    boundary = "hw" + uuid.uuid4().hex
    head = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"{field}\"; filename=\"{filename}\"\r\n"
            f"Content-Type: {content_type}\r\n\r\n").encode()
    body = head + data + f"\r\n--{boundary}--\r\n".encode()
    return body, f"multipart/form-data; boundary={boundary}"


def image_type(data):
    return "image/png" if data[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg"


def detect(base_url, key, filename, data, timeout=TIMEOUT_S, item_name=None, on_sent=None, parse_json=True):
    """Track A · POST /v1/detect, multipart field `file`. res.body = parsed JSON on 200 (parse_json=False: raw bytes,
    and a 200 body that is not JSON is no error: the load test counts only HTTP non-200 · timeout · connection)."""
    body, ctype = multipart("file", filename, data, image_type(data))
    res = _request(base_url, "/v1/detect", body, _headers(key, item_name if item_name is not None else filename, ctype),
                   timeout, _read_all, on_sent)
    if parse_json and res.status == 200 and res.error is None:
        try:
            res.body = json.loads(res.body)
        except ValueError:
            res.error = NOT_JSON
    return res


def chat_payload(model, messages, max_tokens, stream=False):
    p = {"model": model, "messages": messages, "temperature": 0, "max_tokens": max_tokens,
         "logprobs": True, "top_logprobs": 1}
    if stream:
        p["stream"] = True
        p["stream_options"] = {"include_usage": True}
    return p


def chat(base_url, key, payload, timeout=TIMEOUT_S, item_name=None, on_sent=None):
    """Track B · POST /v1/chat/completions without streaming. res.text, res.logprobs, res.completion_tokens."""
    body = json.dumps(payload, ensure_ascii=False).encode()
    res = _request(base_url, "/v1/chat/completions", body, _headers(key, item_name, "application/json"),
                   timeout, _read_all, on_sent)
    if res.status == 200 and res.error is None:
        try:
            d = json.loads(res.body)
            ch = d["choices"][0]
            res.text = ch["message"]["content"]
            lp = ch.get("logprobs") or {}
            res.logprobs = [{"token": t["token"], "logprob": t["logprob"]} for t in (lp.get("content") or [])]
            res.completion_tokens = (d.get("usage") or {}).get("completion_tokens")
            res.done = True
        except (ValueError, KeyError, IndexError, TypeError) as e:
            res.error = f"bad completion: {type(e).__name__}"
    return res


def _read_stream(resp, res, sock, deadline):
    if resp.status != 200:
        _read_all(resp, res, sock, deadline)
        return
    # for streams t_first = arrival of the first chunk with answer text (delta.content not empty), brief 15 Dec:
    # the opening chunk (role only, empty content) does not count. Taken at the read that completed that chunk.
    res.t_first = None
    parts, buf = [], b""
    started = None          # arrival of the first body byte: a stream that started and broke = stream_broken
    arrived = None          # arrival time of the read being parsed

    def handle(line):
        line = line.strip()
        if not line.startswith(b"data:"):
            return False
        data = line[5:].strip()
        if data == b"[DONE]":
            return True
        try:
            d = json.loads(data)
        except ValueError:
            return False
        if not isinstance(d, dict):
            return False
        for ch in d.get("choices") or []:
            c = (ch.get("delta") or {}).get("content")
            if c:
                if res.t_first is None:
                    res.t_first = arrived
                parts.append(c)
        u = d.get("usage")
        if isinstance(u, dict) and u.get("completion_tokens") is not None:
            res.completion_tokens = u["completion_tokens"]   # only the server's count, never a stand-in
        return False

    # stream_broken = a stream that STARTED (first body byte came) and ended before [DONE] (brief failover table);
    # a timeout is status 0 (predictions schema) wherever the deadline hits, also between two reads
    while not res.done:
        try:
            _set_deadline(sock, deadline)
            b = resp.read1(65536) if hasattr(resp, "read1") else resp.read(1)
        except (socket.timeout, TimeoutError):
            res.error = "timeout"
            res.status = 0
            break
        except (ConnectionError, OSError, http.client.HTTPException) as e:
            res.error = f"stream broken: {type(e).__name__}"
            break
        if not b:
            break
        arrived = time.time()
        if started is None:
            started = arrived
        buf += b
        while b"\n" in buf and not res.done:
            line, buf = buf.split(b"\n", 1)
            res.done = handle(line)
    if not res.done and buf:
        res.done = handle(buf)          # last line without a newline
    res.text = "".join(parts)
    if res.done and res.t_first is None:
        res.t_first = started   # finished with no answer text at all (rare): fall back to the first body byte
    if not res.done:
        res.stream_broken = started is not None
        if res.error is None:
            res.error = "stream ended before [DONE]" if started is not None else "empty stream body"


def chat_stream(base_url, key, payload, timeout=TIMEOUT_S, item_name=None):
    """Track B · streaming chat (SSE). Error when not 200, timeout (status 0), ended before [DONE] (stream_broken only
    when the body had started), completion_tokens < 2
    (also when the server sent no usage: the count is unknown, so it cannot be shown to be >= 2)."""
    body = json.dumps(payload, ensure_ascii=False).encode()
    res = _request(base_url, "/v1/chat/completions", body, _headers(key, item_name, "application/json"),
                   timeout, _read_stream)
    if res.error is None and res.completion_tokens is None:
        res.error = "no usage.completion_tokens in the stream (stream_options.include_usage)"
    elif res.error is None and res.completion_tokens < 2:
        res.error = f"completion_tokens {res.completion_tokens} < 2"
    return res
