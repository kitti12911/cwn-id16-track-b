"""Track A AI server: FastAPI + micro-batching for one YOLO weights file on one GPU (SPEC sections 4 + 7).

POST /v1/detect  multipart field "file" -> 200
                 {"boxes":[{"cls":"Person","conf":0.9134,"xyxy":[12.0,40.0,118.0,96.0]}], "conf_threshold":0.25, "imgsz":640}
                 every box with conf >= 0.10 · conf rounded to 4 decimals · xyxy in pixels of the original image
GET  /health     {"ready": true, ...}
GET  /stats      micro-batch counters (batches, items, batch-size histogram) for SERVING.md

Env: PORT (8101) · HOST (127.0.0.1, NGINX is the only door) · WEIGHTS (~/hw/results/train/weights/best.pt) ·
     MAX_BATCH (32; 1 = one image at a time, config c1) · MAX_WAIT_MS (5) · IMGSZ (640) · CONF_THRESHOLD (0.25)
No API key here: NGINX checks it. Run:  CUDA_VISIBLE_DEVICES=0 PORT=8101 python server.py
Reuses ref/week3/yolo/serve.py (load + warm-up + predict); the queue below is the only new part.
"""
from __future__ import annotations

import asyncio
import io
import os
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from typing import Any, Callable

from fastapi import FastAPI, File, HTTPException, UploadFile
from PIL import Image

MIN_CONF = 0.10                       # raw keeps every box >= 0.10 (brief); answer uses CONF_THRESHOLD


def env_config() -> dict[str, Any]:
    return {
        "port": int(os.environ.get("PORT", "8101")),
        "host": os.environ.get("HOST", "127.0.0.1"),
        "weights": os.path.expanduser(os.environ.get("WEIGHTS", "~/hw/results/train/weights/best.pt")),
        "max_batch": max(1, int(os.environ.get("MAX_BATCH", "32"))),
        "max_wait_ms": max(0.0, float(os.environ.get("MAX_WAIT_MS", "5"))),
        "imgsz": int(os.environ.get("IMGSZ", "640")),
        "conf_threshold": float(os.environ.get("CONF_THRESHOLD", "0.25")),
    }


def load_yolo(weights: str, imgsz: int) -> Callable[[list[Image.Image]], list[list[dict]]]:
    """Return predict(images) -> boxes per image. Imports torch/ultralytics only here (tests use a fake)."""
    import torch
    from ultralytics import YOLO

    device = 0 if torch.cuda.is_available() else "cpu"
    model = YOLO(weights)
    names = model.names
    model.predict(Image.new("RGB", (imgsz, imgsz)), imgsz=imgsz, device=device, verbose=False)  # warm-up

    def predict(images: list[Image.Image]) -> list[list[dict]]:
        results = model.predict(images, imgsz=imgsz, conf=MIN_CONF, device=device, verbose=False,
                                batch=len(images))
        out = []
        for r in results:
            b = r.boxes
            out.append([{"cls": names[int(c)], "conf": round(float(s), 4), "xyxy": [round(float(v), 1) for v in xy]}
                        for xy, s, c in zip(b.xyxy.tolist(), b.conf.tolist(), b.cls.tolist())
                        if round(float(s), 4) >= MIN_CONF])
        return out

    predict.classes = [names[i] for i in sorted(names)]  # type: ignore[attr-defined]
    return predict


class MicroBatcher:
    """Collect requests until MAX_BATCH images or MAX_WAIT_MS after the first one, then one predict() call.

    predict() runs in a single worker thread, so the GPU sees one batch at a time per process."""

    def __init__(self, predict: Callable[[list[Any]], list[Any]], max_batch: int, max_wait_ms: float):
        self.predict, self.max_batch, self.max_wait = predict, max_batch, max_wait_ms / 1000.0
        self.queue: asyncio.Queue = asyncio.Queue()
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="predict")
        self.batches = 0
        self.items = 0
        self.hist: dict[int, int] = {}
        self._task: asyncio.Task | None = None

    def start(self) -> None:
        self._task = asyncio.get_running_loop().create_task(self._run())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
        self.pool.shutdown(wait=False, cancel_futures=True)

    async def submit(self, item: Any) -> Any:
        fut = asyncio.get_running_loop().create_future()
        await self.queue.put((item, fut))
        return await fut

    async def _collect(self) -> list[tuple[Any, asyncio.Future]]:
        batch = [await self.queue.get()]
        deadline = time.monotonic() + self.max_wait
        while len(batch) < self.max_batch:
            left = deadline - time.monotonic()
            try:
                batch.append(self.queue.get_nowait() if left <= 0 else await asyncio.wait_for(self.queue.get(), left))
            except (asyncio.QueueEmpty, asyncio.TimeoutError):
                break
        return batch

    async def _run(self) -> None:
        loop = asyncio.get_running_loop()
        while True:
            batch = await self._collect()
            batch = [(x, f) for x, f in batch if not f.done()]   # caller went away
            if not batch:
                continue
            try:
                outs = await loop.run_in_executor(self.pool, self.predict, [x for x, _ in batch])
                if len(outs) != len(batch):
                    raise RuntimeError(f"predict returned {len(outs)} results for {len(batch)} inputs")
            except Exception as e:  # one bad batch fails its requests, the loop keeps going
                for _, f in batch:
                    if not f.done():
                        f.set_exception(e)
                continue
            self.batches += 1
            self.items += len(batch)
            self.hist[len(batch)] = self.hist.get(len(batch), 0) + 1
            for (_, f), out in zip(batch, outs):
                if not f.done():
                    f.set_result(out)


def create_app(cfg: dict[str, Any] | None = None,
               predict: Callable[[list[Image.Image]], list[list[dict]]] | None = None) -> FastAPI:
    cfg = {**env_config(), **(cfg or {})}
    state: dict[str, Any] = {}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        fn = predict or load_yolo(cfg["weights"], cfg["imgsz"])
        state["classes"] = getattr(fn, "classes", None)
        state["batcher"] = MicroBatcher(fn, cfg["max_batch"], cfg["max_wait_ms"])
        state["batcher"].start()
        state["decode"] = ThreadPoolExecutor(max_workers=4, thread_name_prefix="decode")
        yield
        await state["batcher"].stop()
        state["decode"].shutdown(wait=False)

    app = FastAPI(title="hw track A detector", lifespan=lifespan)

    @app.get("/health")
    def health():
        return {"ready": "batcher" in state, "weights": os.path.basename(cfg["weights"]), "port": cfg["port"],
                "max_batch": cfg["max_batch"], "max_wait_ms": cfg["max_wait_ms"], "imgsz": cfg["imgsz"],
                "conf_threshold": cfg["conf_threshold"], "classes": state.get("classes"),
                "cuda_visible_devices": os.environ.get("CUDA_VISIBLE_DEVICES")}

    @app.get("/stats")
    def stats():
        b: MicroBatcher = state["batcher"]
        return {"batches": b.batches, "items": b.items, "avg_batch": round(b.items / b.batches, 3) if b.batches else 0,
                "max_batch_seen": max(b.hist, default=0), "hist": {str(k): v for k, v in sorted(b.hist.items())},
                "queue": b.queue.qsize(), "max_batch": cfg["max_batch"], "max_wait_ms": cfg["max_wait_ms"]}

    def decode(data: bytes) -> Image.Image:
        img = Image.open(io.BytesIO(data))
        img.load()
        return img.convert("RGB")

    @app.post("/v1/detect")
    async def detect(file: UploadFile = File(...)):
        data = await file.read()
        try:
            img = await asyncio.get_running_loop().run_in_executor(state["decode"], decode, data)
        except Exception:
            raise HTTPException(400, "file is not an image")
        try:
            boxes = await state["batcher"].submit(img)
        except Exception as e:
            raise HTTPException(500, f"inference failed: {type(e).__name__}")
        return {"boxes": boxes, "conf_threshold": cfg["conf_threshold"], "imgsz": cfg["imgsz"]}

    return app


if __name__ == "__main__":
    import uvicorn

    c = env_config()
    uvicorn.run(create_app(c), host=c["host"], port=c["port"], log_level="warning", backlog=2048)
