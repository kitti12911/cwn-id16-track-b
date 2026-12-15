"""track_a/server.py with a fake model: SPEC section 4 response, micro-batching by MAX_BATCH / MAX_WAIT_MS."""
import asyncio
import io
import sys
import threading
import time
from pathlib import Path

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("httpx")
pytest.importorskip("multipart")
from fastapi.testclient import TestClient  # noqa: E402
from PIL import Image  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "serve" / "track_a"))
import server  # noqa: E402

CFG = {"weights": "/nowhere/best.pt", "imgsz": 640, "conf_threshold": 0.25, "port": 8101}


def png(w=64, h=48):
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (10, 20, 30)).save(buf, "PNG")
    return buf.getvalue()


class FakeModel:
    """Records batch sizes; one box per image sized like the original image."""
    classes = ["Person", "Helmet"]

    def __init__(self, delay=0.0):
        self.calls, self.delay, self.lock = [], delay, threading.Lock()

    def __call__(self, images):
        with self.lock:
            self.calls.append(len(images))
        time.sleep(self.delay)
        return [[{"cls": "Person", "conf": 0.9134, "xyxy": [0.0, 0.0, float(im.width), float(im.height)]},
                 {"cls": "Helmet", "conf": 0.1, "xyxy": [1.0, 2.0, 3.0, 4.0]}] for im in images]


def client(model, **cfg):
    return TestClient(server.create_app({**CFG, **cfg}, predict=model))


def test_detect_contract_and_health():
    m = FakeModel()
    with client(m, max_batch=32, max_wait_ms=5) as c:
        r = c.post("/v1/detect", files={"file": ("a.png", png(64, 48), "image/png")})
        assert r.status_code == 200
        body = r.json()
        assert set(body) == {"boxes", "conf_threshold", "imgsz"}
        assert body["conf_threshold"] == 0.25 and body["imgsz"] == 640
        assert body["boxes"][0] == {"cls": "Person", "conf": 0.9134, "xyxy": [0.0, 0.0, 64.0, 48.0]}
        assert all(b["conf"] >= 0.10 for b in body["boxes"])
        h = c.get("/health").json()
        assert h["ready"] is True and h["max_batch"] == 32 and h["classes"] == ["Person", "Helmet"]
        assert c.post("/v1/detect", files={"file": ("x.png", b"not an image", "image/png")}).status_code == 400
        assert c.post("/v1/detect").status_code == 422


def test_model_error_is_500_and_server_keeps_going():
    calls = {"n": 0}

    def flaky(images):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("cuda oom")
        return [[] for _ in images]

    with client(flaky, max_batch=4, max_wait_ms=1) as c:
        assert c.post("/v1/detect", files={"file": ("a.png", png(), "image/png")}).status_code == 500
        r = c.post("/v1/detect", files={"file": ("a.png", png(), "image/png")})
        assert r.status_code == 200 and r.json()["boxes"] == []


def run_batcher(model, max_batch, max_wait_ms, n, gap_s=0.0):
    async def go():
        b = server.MicroBatcher(model, max_batch, max_wait_ms)
        b.start()

        async def one(i):
            await asyncio.sleep(i * gap_s)
            return await b.submit(i)

        outs = await asyncio.gather(*(one(i) for i in range(n)))
        await b.stop()
        return b, outs
    return asyncio.run(go())


def echo(items):
    return [x * 10 for x in items]


def test_batches_up_to_max_batch_in_order():
    calls = []
    b, outs = run_batcher(lambda xs: (calls.append(len(xs)), echo(xs))[1], max_batch=8, max_wait_ms=50, n=20)
    assert outs == [i * 10 for i in range(20)]           # every caller gets its own answer
    assert calls == [8, 8, 4] and max(calls) <= 8
    assert b.batches == 3 and b.items == 20 and b.hist == {8: 2, 4: 1}


def test_max_batch_1_is_one_at_a_time():
    calls = []
    _, outs = run_batcher(lambda xs: (calls.append(len(xs)), echo(xs))[1], max_batch=1, max_wait_ms=50, n=6)
    assert outs == [i * 10 for i in range(6)] and calls == [1] * 6


def test_max_wait_closes_a_partial_batch():
    calls = []
    t = time.monotonic()
    _, outs = run_batcher(lambda xs: (calls.append(len(xs)), echo(xs))[1], max_batch=32, max_wait_ms=20, n=3)
    assert calls == [3] and time.monotonic() - t < 1.0
    calls.clear()                                          # requests further apart than MAX_WAIT_MS go alone
    run_batcher(lambda xs: (calls.append(len(xs)), echo(xs))[1], max_batch=32, max_wait_ms=5, n=3, gap_s=0.1)
    assert calls == [1, 1, 1]


def test_concurrent_http_requests_are_batched():
    m = FakeModel(delay=0.05)
    with client(m, max_batch=8, max_wait_ms=20) as c:
        res = [None] * 16

        def call(i):
            res[i] = c.post("/v1/detect", files={"file": (f"{i}.png", png(10 + i, 10), "image/png")})

        ts = [threading.Thread(target=call, args=(i,)) for i in range(16)]
        [t.start() for t in ts]
        [t.join() for t in ts]
        assert all(r.status_code == 200 for r in res)
        assert [r.json()["boxes"][0]["xyxy"][2] for r in res] == [10.0 + i for i in range(16)]
        assert max(m.calls) > 1 and max(m.calls) <= 8 and sum(m.calls) == 16
        s = c.get("/stats").json()
        assert s["items"] == 16 and s["max_batch_seen"] == max(m.calls)


def test_env_config(monkeypatch):
    monkeypatch.setenv("PORT", "8203")
    monkeypatch.setenv("MAX_BATCH", "1")
    monkeypatch.setenv("MAX_WAIT_MS", "7")
    monkeypatch.setenv("IMGSZ", "960")
    monkeypatch.setenv("CONF_THRESHOLD", "0.4")
    monkeypatch.setenv("WEIGHTS", "/w/baseline.pt")
    c = server.env_config()
    assert (c["port"], c["max_batch"], c["max_wait_ms"], c["imgsz"], c["conf_threshold"], c["weights"]) == \
        (8203, 1, 7.0, 960, 0.4, "/w/baseline.pt")
    assert c["host"] == "127.0.0.1"
