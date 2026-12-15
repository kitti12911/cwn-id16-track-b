"""Step 3: fine-tune YOLO11s (COCO weights) on construction-site-safety v28.

50 epochs · imgsz 640 · batch 32 · seed 0. Prints one [progress] line per epoch.
Resumable: run it again after a crash / lost connection -> continues from last.pt.
Run on the rented GPU:  python train.py
"""
import json
import os
import time
from pathlib import Path

import yaml
from ultralytics import YOLO

DS = Path("/workspace/datasets/construction-site-safety-28")
RUNS = Path("/workspace/runs")
NAME = "ppe_yolo11s"
EPOCHS = int(os.environ.get("EPOCHS", "50"))
IMGSZ, BATCH, SEED = 640, 32, 0

# Roboflow's data.yaml uses relative ../train paths: write one with absolute paths
names = yaml.safe_load((DS / "data.yaml").read_text())["names"]
RUNS.mkdir(parents=True, exist_ok=True)
data = RUNS / "data.yaml"
data.write_text(yaml.safe_dump({"path": str(DS), "train": "train/images", "val": "valid/images",
                                "test": "test/images", "names": names}))

T0 = time.time()


def progress(trainer):
    m = trainer.metrics or {}
    print(f"[progress] epoch {trainer.epoch + 1}/{trainer.epochs} "
          f"val_mAP50={m.get('metrics/mAP50(B)', 0):.4f} val_mAP50-95={m.get('metrics/mAP50-95(B)', 0):.4f} "
          f"elapsed={time.time() - T0:.0f}s", flush=True)


last = RUNS / NAME / "weights" / "last.pt"
info = RUNS / NAME / "train_info.json"
before = json.loads(info.read_text())["train_seconds"] if info.exists() else 0.0
if info.exists():                     # finished before: nothing to do
    print(f"[done] already trained ({json.loads(info.read_text())['train_seconds'] / 60:.1f} min)", flush=True)
    raise SystemExit(0)
if last.exists():
    model = YOLO(str(last))           # resume an interrupted run
    model.add_callback("on_fit_epoch_end", progress)
    model.train(resume=True)
else:
    model = YOLO("yolo11s.pt")        # COCO-pretrained start
    model.add_callback("on_fit_epoch_end", progress)
    model.train(data=str(data), epochs=EPOCHS, imgsz=IMGSZ, batch=BATCH, seed=SEED, deterministic=True,
                workers=8, project=str(RUNS), name=NAME, exist_ok=True, plots=True)

secs = before + time.time() - T0
info.write_text(json.dumps({"epochs": EPOCHS, "imgsz": IMGSZ, "batch": BATCH, "seed": SEED,
                            "train_seconds": round(secs, 1)}, indent=2))
print(f"[done] train {secs / 60:.1f} min", flush=True)
