"""Step 5: AI server for the fine-tuned PPE detector. Port 8080.

GET  /health     -> {"ready": true, "model": "ppe-yolo11s", "classes": [...]}       (no key)
POST /v1/detect  -> multipart field "file" + "Authorization: Bearer <key>"  (401 without a valid key)
                    {"model","width","height","inference_ms","detections":[{"class","confidence","box":[x1,y1,x2,y2]}]}
The API key is random, made on first start, saved to /workspace/serve_api_key.txt (0600), never printed.
Run on the rented GPU:  python serve.py
"""
import io
import secrets
import time
from pathlib import Path

import torch
import uvicorn
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from PIL import Image
from ultralytics import YOLO

WEIGHTS = "/workspace/runs/ppe_yolo11s/weights/best.pt"
KEY_FILE = Path("/workspace/serve_api_key.txt")
MODEL, CONF = "ppe-yolo11s", 0.35

if not KEY_FILE.exists() or not KEY_FILE.read_text().strip():
    KEY_FILE.write_text("sk-" + secrets.token_urlsafe(32))
    KEY_FILE.chmod(0o600)
KEY = KEY_FILE.read_text().strip()

DEVICE = 0 if torch.cuda.is_available() else "cpu"
model = YOLO(WEIGHTS)
model.predict(Image.new("RGB", (640, 640)), device=DEVICE, verbose=False)  # warm-up
CLASSES = [model.names[i] for i in sorted(model.names)]
app = FastAPI(title="PPE detector")


@app.get("/health")
def health():
    return {"ready": True, "model": MODEL, "classes": CLASSES}


@app.post("/v1/detect")
async def detect(file: UploadFile = File(...), authorization: str = Header(default="")):
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not secrets.compare_digest(token.strip(), KEY):
        raise HTTPException(401, "missing or invalid API key")
    try:
        img = Image.open(io.BytesIO(await file.read())).convert("RGB")
    except Exception:
        raise HTTPException(400, "file is not an image")
    t = time.perf_counter()
    r = model.predict(img, device=DEVICE, conf=CONF, verbose=False)[0]
    if torch.cuda.is_available():
        torch.cuda.synchronize()
    ms = (time.perf_counter() - t) * 1000
    dets = [{"class": model.names[int(c)], "confidence": round(float(s), 4), "box": [round(v, 1) for v in b]}
            for b, s, c in zip(r.boxes.xyxy.tolist(), r.boxes.conf.tolist(), r.boxes.cls.tolist()) if s >= CONF]
    return {"model": MODEL, "width": img.width, "height": img.height, "inference_ms": round(ms, 1), "detections": dets}


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8080, log_level="warning")
