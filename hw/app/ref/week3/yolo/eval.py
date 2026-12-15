"""Step 4: before (YOLO11s COCO) vs after (fine-tuned) on the Test Set, same pipeline for both.

Pipeline: predict every test image (conf 0.001, NMS IoU 0.7, imgsz 640) -> map classes to the dataset ->
match to ground truth at IoU 0.50..0.95 -> AP per class (ultralytics ap_per_class).
COCO has no PPE classes: only person->Person and car/bus/truck->vehicle count; other classes get AP 0.

Outputs in /workspace/out: metrics.json · images/before_after_{1..5}.jpg · images/ap50_per_class.png ·
images/curves.png · samples/ (3 with NO-Hardhat, 3 where everyone wears a hardhat, chosen by the AFTER model)
"""
import csv
import json
import shutil
import time
from pathlib import Path

import cv2
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import torch  # noqa: E402
import yaml  # noqa: E402
from ultralytics import YOLO  # noqa: E402
from ultralytics.utils.metrics import ap_per_class, box_iou  # noqa: E402

DS = Path("/workspace/datasets/construction-site-safety-28")
RUN = Path("/workspace/runs/ppe_yolo11s")
OUT = Path("/workspace/out")
NAMES = yaml.safe_load((DS / "data.yaml").read_text())["names"]
CID = {n: i for i, n in enumerate(NAMES)}
COCO_MAP = {"person": CID["Person"], "car": CID["vehicle"], "bus": CID["vehicle"], "truck": CID["vehicle"]}
IOUV = torch.linspace(0.5, 0.95, 10)
IMAGES = sorted((DS / "test" / "images").glob("*.jpg"))
(OUT / "images").mkdir(parents=True, exist_ok=True)


def gt(img, w, h):
    f = DS / "test" / "labels" / (img.stem + ".txt")
    a = np.loadtxt(f, ndmin=2) if f.exists() and f.stat().st_size else np.zeros((0, 5))
    cx, cy, bw, bh = a[:, 1] * w, a[:, 2] * h, a[:, 3] * w, a[:, 4] * h
    return a[:, 0].astype(int), np.stack([cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2], 1)


def predict(weights, cmap):
    m = YOLO(weights)
    for _ in range(5):  # warm-up
        m.predict(str(IMAGES[0]), imgsz=640, verbose=False)
    preds, ms = {}, []
    for p in IMAGES:
        t = time.perf_counter()
        r = m.predict(str(p), imgsz=640, conf=0.001, iou=0.7, verbose=False)[0]
        torch.cuda.synchronize()
        ms.append((time.perf_counter() - t) * 1000)
        cls = [cmap(m.names[int(c)]) for c in r.boxes.cls.tolist()]
        keep = [i for i, c in enumerate(cls) if c is not None]
        preds[p.name] = (np.array([cls[i] for i in keep], int), r.boxes.xyxy.cpu().numpy()[keep],
                         r.boxes.conf.cpu().numpy()[keep], r.orig_shape)
    return preds, float(np.median(ms))


def score(preds):
    tp, conf, pcls, tcls = [], [], [], []
    for p in IMAGES:
        c, b, s, (h, w) = preds[p.name]
        gc, gb = gt(p, w, h)
        tcls.append(gc)
        correct = np.zeros((len(c), 10), bool)
        if len(c) and len(gc):
            iou = box_iou(torch.tensor(gb, dtype=torch.float32), torch.tensor(b, dtype=torch.float32)).numpy()
            same = gc[:, None] == c[None, :]
            for j, th in enumerate(IOUV.numpy()):
                g, d = np.nonzero((iou >= th) & same)
                if len(g):
                    order = np.argsort(-iou[g, d])
                    g, d = g[order], d[order]
                    _, ui = np.unique(d, return_index=True)
                    g, d = g[ui], d[ui]
                    _, ui = np.unique(g, return_index=True)
                    correct[d[ui], j] = True
        tp.append(correct); conf.append(s); pcls.append(c)
    tp, conf, pcls, tcls = map(np.concatenate, (tp, conf, pcls, tcls))
    res = ap_per_class(tp, conf, pcls, tcls)
    ap, cls_ids = res[5], res[6]  # ap: (nc, 10) for classes present in GT
    per = {n: 0.0 for n in NAMES}
    per95 = {n: 0.0 for n in NAMES}
    for k, ci in enumerate(cls_ids):
        per[NAMES[int(ci)]] = float(ap[k, 0])
        per95[NAMES[int(ci)]] = float(ap[k].mean())
    present = [NAMES[int(c)] for c in np.unique(tcls)]
    return {"mAP50": float(np.mean([per[n] for n in present])),
            "mAP50-95": float(np.mean([per95[n] for n in present])), "AP50": per}


before, ms_b = predict("yolo11s.pt", lambda n: COCO_MAP.get(n))
after, ms_a = predict(str(RUN / "weights" / "best.pt"), lambda n: CID.get(n))
mb, ma = score(before), score(after)
mb["ms_per_image"], ma["ms_per_image"] = ms_b, ms_a
metrics = {"test_images": len(IMAGES), "before": mb, "after": ma}
(OUT / "metrics.json").write_text(json.dumps(metrics, indent=2))

# AP50 per class bar chart
x = np.arange(len(NAMES))
plt.figure(figsize=(11, 4.5))
plt.bar(x - 0.2, [mb["AP50"][n] for n in NAMES], 0.4, label=f"before (COCO) mAP50 {mb['mAP50']:.3f}", color="#9aa5b1")
plt.bar(x + 0.2, [ma["AP50"][n] for n in NAMES], 0.4, label=f"after (fine-tuned) mAP50 {ma['mAP50']:.3f}",
        color="#2b7de9")
plt.xticks(x, NAMES, rotation=30, ha="right"); plt.ylabel("AP50 (Test Set)"); plt.ylim(0, 1); plt.legend()
plt.tight_layout(); plt.savefig(OUT / "images" / "ap50_per_class.png", dpi=120); plt.close()

# training curves from results.csv
rows = list(csv.DictReader(open(RUN / "results.csv")))
k = {c.strip(): c for c in rows[0]}
ep = [int(float(r[k["epoch"]])) for r in rows]
fig, ax = plt.subplots(1, 2, figsize=(11, 4))
for n in ("train/box_loss", "val/box_loss", "train/cls_loss", "val/cls_loss"):
    ax[0].plot(ep, [float(r[k[n]]) for r in rows], label=n)
ax[0].set_title("loss"); ax[0].set_xlabel("epoch"); ax[0].legend()
for n in ("metrics/mAP50(B)", "metrics/mAP50-95(B)"):
    ax[1].plot(ep, [float(r[k[n]]) for r in rows], label=n)
ax[1].set_title("validation mAP"); ax[1].set_xlabel("epoch"); ax[1].legend()
plt.tight_layout(); plt.savefig(OUT / "images" / "curves.png", dpi=120); plt.close()


def draw(img, pr, names_of):
    im = img.copy()
    c, b, s, _ = pr
    for ci, bb, sc in zip(c, b, s):
        if sc < 0.35:
            continue
        n = names_of[ci]
        col = (60, 60, 230) if n.startswith("NO-") else (60, 180, 60) if n in ("Hardhat", "Safety Vest") else (230, 160, 40)
        x1, y1, x2, y2 = map(int, bb)
        cv2.rectangle(im, (x1, y1), (x2, y2), col, 2)
        cv2.putText(im, f"{n} {sc:.2f}", (x1, max(12, y1 - 3)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, col, 1, cv2.LINE_AA)
    return im


def count(pr, name):
    c, _, s, _ = pr
    return int(((c == CID[name]) & (s >= 0.35)).sum())


# samples for the web: chosen by the AFTER model
nohat = sorted(IMAGES, key=lambda p: -count(after[p.name], "NO-Hardhat"))
allhat = [p for p in IMAGES if count(after[p.name], "NO-Hardhat") == 0 and count(after[p.name], "Hardhat") >= 1]
allhat.sort(key=lambda p: -count(after[p.name], "Hardhat"))
smp = OUT / "samples"
shutil.rmtree(smp, ignore_errors=True); smp.mkdir()
for i, p in enumerate(nohat[:3], 1):
    shutil.copy(p, smp / f"no_hardhat_{i}.jpg")
for i, p in enumerate(allhat[:3], 1):
    shutil.copy(p, smp / f"all_hardhat_{i}.jpg")

# before / after pictures: 5 images that have both hardhat and no-hardhat in the ground truth
both = [p for p in IMAGES if {CID["Hardhat"], CID["NO-Hardhat"]} <= set(gt(p, 1, 1)[0].tolist())]
both += [p for p in IMAGES if p not in both and CID["NO-Hardhat"] in gt(p, 1, 1)[0].tolist()]
both = both[:5]
for i, p in enumerate(both, 1):
    img = cv2.imread(str(p))
    a = draw(img, before[p.name], NAMES)
    b = draw(img, after[p.name], NAMES)
    cv2.putText(a, "BEFORE (COCO)", (8, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
    cv2.putText(b, "AFTER (fine-tuned)", (8, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
    cv2.imwrite(str(OUT / "images" / f"before_after_{i}.jpg"), np.hstack([a, b]), [cv2.IMWRITE_JPEG_QUALITY, 85])

shutil.copy(RUN / "weights" / "best.pt", OUT / "best.pt")
print(json.dumps({"before": {k2: mb[k2] for k2 in ("mAP50", "mAP50-95", "ms_per_image")},
                  "after": {k2: ma[k2] for k2 in ("mAP50", "mAP50-95", "ms_per_image")}}))
