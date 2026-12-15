"""Problem 07 · SiteGate (track A, image): count PPE violations per image (ref/problems/07_sitegate.md).

answer = {"P", "NH", "NM", "NV"}: number of boxes with conf >= raw.conf_threshold of Person, NO-Hardhat,
NO-Mask, NO-Safety Vest. Same as web/problems/p07.ts toAnswer. Truth uses the same format.
"""
import math
from decimal import Decimal

ID = "07"
NAME = "SiteGate"
TRACK = "A"
ITEM_KIND = "image"
HIDDEN_COUNT = 150
RED_BELOW_TENTHS = 900
COUNT_MAP = {"P": "Person", "NH": "NO-Hardhat", "NM": "NO-Mask", "NV": "NO-Safety Vest"}
SLO = {"p95_ms": 500, "error_rate_pct_lt": 1}
MAIN_METRIC = "f1_no_hardhat"


def load_item(path):
    with open(path, "rb") as f:
        return f.read()


def _js_round4(x):
    """Math.round(x * 10000) of the web (half rounds up): box conf has 4 decimals."""
    return math.floor(x * 10000 + 0.5)


def _threshold4(x):
    """ceil(x × 10000) exactly, on the shortest decimal digits of x (web ceilScaled(x, 4)): the threshold is NOT
    rounded and has no epsilon, so 0.57 -> 5700, 0.25001 -> 2501, 0.25000000001 -> 2501 (0.2500 not counted)."""
    return math.ceil(Decimal(repr(float(x))) * 10000)


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def to_answer(raw):
    """raw = {"boxes": [{"cls","conf","xyxy"}], "conf_threshold", "imgsz"} -> counts, or None.

    Same as web countBoxesAnswer: round(conf×10000) >= ceil(conf_threshold×10000) (exact decimal); a malformed box -> None."""
    if not isinstance(raw, dict) or not isinstance(raw.get("boxes"), list) or not _num(raw.get("conf_threshold")):
        return None
    thr = _threshold4(raw["conf_threshold"])
    counts = {k: 0 for k in COUNT_MAP}
    for b in raw["boxes"]:
        if not isinstance(b, dict) or not isinstance(b.get("cls"), str) or not _num(b.get("conf")):
            return None
        if _js_round4(b["conf"]) < thr:
            continue
        for k, name in COUNT_MAP.items():
            if name == b["cls"]:
                counts[k] += 1
    return counts


def status(answer):
    """R1–R4 + G7 on an answer (or truth) -> OK | WARN | ALERT | INVALID; None answer -> None."""
    if answer is None:
        return None
    p, nh, nm, nv = (int(answer.get(k, 0)) for k in ("P", "NH", "NM", "NV"))
    found = {"OK"}
    if nh >= 1:
        found.add("ALERT")                       # R1
    if nm == 1:
        found.add("WARN")                        # R2
    elif nm >= 2:
        found.add("ALERT")
    if nv >= 1:                                  # R3, compared as integers
        found.add("WARN" if nv * 100 <= 50 * p else "ALERT")
    if p == 0 or p >= 16:
        found.add("INVALID")                     # R4
    for s in ("INVALID", "ALERT", "WARN", "OK"):  # G7
        if s in found:
            return s


# ------------------------------------------------------------------ data prep (training harness, ai/train/train_yolo.py)
# §2–§3 of the problem file: Roboflow construction-site-safety v28 (YOLO format) · Training Set 2,605 · Validation
# Set 114 · the Test Set (82) is never used (not even listed in data.yaml) · yolo11s.pt fine-tuned on all 10 classes ·
# baseline = checkpoint at the end of epoch 3 of the same run (baseline.pt) · >= 10 epochs.
BASE_MODEL = "yolo11s.pt"
DATASET = {"source": "roboflow", "workspace": "roboflow-universe-projects", "project": "construction-site-safety",
           "version": 28, "format": "yolov8", "license": "CC BY 4.0"}
DATASET_DIRNAME = "construction-site-safety-28"
TRAIN_SIZE, VAL_SIZE = 2605, 114
BASELINE_EPOCH = 3
MIN_EPOCHS = 10


def download(data_dir):
    """Roboflow download (YOLO format) into <data_dir>/construction-site-safety-28 unless already there.
    The key comes from env ROBOFLOW_API_KEY only (never printed, never written)."""
    from pathlib import Path
    import os
    out = Path(data_dir) / DATASET_DIRNAME
    if (out / "data.yaml").exists():
        return out
    key = os.environ.get("ROBOFLOW_API_KEY", "").strip()
    if not key:
        raise SystemExit("ROBOFLOW_API_KEY is not set (export it in the shell, it is never written to disk)")
    from roboflow import Roboflow
    d = DATASET
    Roboflow(api_key=key).workspace(d["workspace"]).project(d["project"]).version(d["version"]).download(
        d["format"], location=str(out))
    del key
    return out


def class_names(ds_dir):
    import yaml
    from pathlib import Path
    names = yaml.safe_load((Path(ds_dir) / "data.yaml").read_text())["names"]
    return list(names.values()) if isinstance(names, dict) else list(names)


def label_truth(label_path, names):
    """YOLO label file -> truth in the answer format {P, NH, NM, NV} (count of boxes per class NAME, §2)."""
    from pathlib import Path
    counts = {k: 0 for k in COUNT_MAP}
    p = Path(label_path)
    if p.exists():
        for line in p.read_text().splitlines():
            if line.strip():
                cls = names[int(line.split()[0])]
                for k, name in COUNT_MAP.items():
                    if name == cls:
                        counts[k] += 1
    return counts


def _images(folder):
    from pathlib import Path
    from .data import IMAGE_EXT
    return sorted(p for p in Path(folder).glob("*") if p.suffix.lower() in IMAGE_EXT)


def prepare_data(data_dir, seed=None, limits=None, results_dir=None, download_ok=True):
    """Download if needed, then the split of §2 (every image of train / valid; seed not used: fixed splits).

    limits=(n_train, n_val) -> first n images of each (CPU dry run), linked into <data_dir>/subset.
    Returns {"data_yaml", "names", "dataset_dir", "val_dir", "train": [{id, sha256}], "val": [{id, sha256, truth}]}.
    data.yaml has absolute paths and no test entry; it is also copied to results_dir/data.yaml (§10)."""
    import os
    import shutil
    from pathlib import Path
    import yaml
    from .data import check_sizes, sha256_file

    data_dir = Path(data_dir).expanduser()
    ds = data_dir / DATASET_DIRNAME
    if not (ds / "data.yaml").exists():
        if not download_ok:
            raise SystemExit(f"no dataset at {ds} (run with download allowed and ROBOFLOW_API_KEY set)")
        ds = download(data_dir)
    names = class_names(ds)
    tr, va = _images(ds / "train" / "images"), _images(ds / "valid" / "images")
    root = ds
    if limits:
        tr, va = tr[:limits[0]], va[:limits[1]]
        root = data_dir / "subset"
        shutil.rmtree(root, ignore_errors=True)
        for split, imgs in (("train", tr), ("valid", va)):
            for sub in ("images", "labels"):
                (root / split / sub).mkdir(parents=True, exist_ok=True)
            for img in imgs:
                os.symlink(img.resolve(), root / split / "images" / img.name)
                lbl = ds / split / "labels" / (img.stem + ".txt")
                if lbl.exists():
                    os.symlink(lbl.resolve(), root / split / "labels" / lbl.name)
    check_sizes("07", len(tr), len(va), TRAIN_SIZE, VAL_SIZE, bool(limits))
    data_yaml = data_dir / ("data_subset.yaml" if limits else "data.yaml")
    data_yaml.write_text(yaml.safe_dump({"path": str(root.resolve()), "train": "train/images",
                                         "val": "valid/images", "names": dict(enumerate(names))},
                                        sort_keys=False, allow_unicode=True))
    if results_dir:
        Path(results_dir).mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ds / "data.yaml", Path(results_dir) / "data.yaml")
    train = [{"id": p.stem, "sha256": sha256_file(p)} for p in tr]
    val = [{"id": p.stem, "sha256": sha256_file(p),
            "truth": label_truth(ds / "valid" / "labels" / (p.stem + ".txt"), names)} for p in va]
    return {"data_yaml": str(data_yaml), "names": names, "dataset_dir": str(ds),
            "val_dir": str(ds / "valid" / "images"), "train": train, "val": val}
