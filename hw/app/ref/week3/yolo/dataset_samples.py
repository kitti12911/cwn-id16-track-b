"""Step 2b: one picture = 2×4 grid of Training Set images with ground-truth boxes + class names.
Picks images greedily so the 8 cover as many classes as possible.  Output: /workspace/out/dataset_samples.jpg
"""
import random
from pathlib import Path

import cv2
import numpy as np
import yaml

DS = Path("/workspace/datasets/construction-site-safety-28")
names = yaml.safe_load((DS / "data.yaml").read_text())["names"]
COLORS = [tuple(int(c) for c in np.random.default_rng(i).integers(60, 255, 3)) for i in range(len(names))]


def labels(img):
    f = DS / "train" / "labels" / (img.stem + ".txt")
    return [l.split() for l in f.read_text().splitlines() if l.strip()] if f.exists() else []


random.seed(0)
imgs = sorted((DS / "train" / "images").glob("*.jpg"))
random.shuffle(imgs)
pool = imgs[:600]
picked, seen = [], set()
for _ in range(8):  # greedy: the image that adds the most new classes (ties -> more boxes)
    best = max((p for p in pool if p not in picked),
               key=lambda p: (len({int(r[0]) for r in labels(p)} - seen), len(labels(p))))
    picked.append(best)
    seen |= {int(r[0]) for r in labels(best)}

tiles = []
for p in picked:
    im = cv2.resize(cv2.imread(str(p)), (480, 480))
    for c, cx, cy, w, h in ((int(r[0]), *map(float, r[1:5])) for r in labels(p)):
        x1, y1, x2, y2 = (int((cx - w / 2) * 480), int((cy - h / 2) * 480), int((cx + w / 2) * 480),
                          int((cy + h / 2) * 480))
        cv2.rectangle(im, (x1, y1), (x2, y2), COLORS[c], 2)
        cv2.putText(im, names[c], (x1, max(12, y1 - 3)), cv2.FONT_HERSHEY_SIMPLEX, 0.4, COLORS[c], 1, cv2.LINE_AA)
    tiles.append(im)
grid = np.vstack([np.hstack(tiles[:4]), np.hstack(tiles[4:])])
cv2.imwrite("/workspace/out/dataset_samples.jpg", grid, [cv2.IMWRITE_JPEG_QUALITY, 85])
print(f"classes shown: {len(seen)}/{len(names)}")
