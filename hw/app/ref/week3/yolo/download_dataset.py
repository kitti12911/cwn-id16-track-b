"""Step 2a: download Roboflow construction-site-safety v28 (YOLO format) to /workspace/datasets.

The key is read from stdin (one line), never from argv / env / disk, so it is not left on the rented machine.
Run:  echo "$KEY" | python download_dataset.py      (the orchestrator pipes it over ssh)
"""
import json
import sys
from pathlib import Path

from roboflow import Roboflow

OUT = Path("/workspace/datasets/construction-site-safety-28")
key = sys.stdin.readline().strip()
if not key:
    sys.exit("no Roboflow key on stdin")
if not (OUT / "data.yaml").exists():
    rf = Roboflow(api_key=key)
    rf.workspace("roboflow-universe-projects").project("construction-site-safety").version(28).download(
        "yolov8", location=str(OUT))
del key

# counts per split + boxes per class (Training Set)
import yaml  # noqa: E402  (installed with ultralytics)

names = yaml.safe_load((OUT / "data.yaml").read_text())["names"]
stats = {"names": names, "splits": {}}
for split in ("train", "valid", "test"):
    imgs = list((OUT / split / "images").glob("*"))
    per = [0] * len(names)
    for lbl in (OUT / split / "labels").glob("*.txt"):
        for line in lbl.read_text().split("\n"):
            if line.strip():
                per[int(line.split()[0])] += 1
    stats["splits"][split] = {"images": len(imgs), "boxes": sum(per), "per_class": dict(zip(names, per))}
Path("/workspace/out").mkdir(exist_ok=True)
Path("/workspace/out/dataset_stats.json").write_text(json.dumps(stats, indent=2, ensure_ascii=False))
print(json.dumps({s: (v["images"], v["boxes"]) for s, v in stats["splits"].items()}))
