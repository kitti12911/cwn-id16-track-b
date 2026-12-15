"""Data-prep helpers shared by the problem modules (download, hashes, JSONL, split.json).

Secrets: ROBOFLOW_API_KEY and HF_TOKEN are read from the environment only and never printed or written.

split.json (brief): {"train": [{"id","sha256"}...], "val": [...]} · images: sha256 of the image file · texts: sha256
of the UTF-8 text after trimming. Extra fields kept for run_eval --val and for the reader: `row` (dataset row
number), and in "val" `truth` (answer format) and `text` (text problems).
"""
import hashlib
import json
import os
from pathlib import Path

IMAGE_EXT = (".jpg", ".jpeg", ".png")


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def sha256_text(text):
    return hashlib.sha256(str(text).strip().encode("utf-8")).hexdigest()


def write_jsonl(path, rows):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    tmp.replace(path)


def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def hf_token():
    return os.environ.get("HF_TOKEN") or os.environ.get("HUGGING_FACE_HUB_TOKEN") or None


def load_hf(name, split, expect_rows=None):
    """One split of a Hugging Face dataset; falls back to the Hub's parquet conversion for script datasets."""
    from datasets import load_dataset
    try:
        ds = load_dataset(name, split=split, token=hf_token())
    except Exception as e:                                   # e.g. "Dataset scripts are no longer supported"
        print(f"load_dataset({name}) failed ({type(e).__name__}); trying refs/convert/parquet", flush=True)
        ds = load_dataset(name, split=split, token=hf_token(), revision="refs/convert/parquet")
    if expect_rows is not None and len(ds) != expect_rows:
        raise SystemExit(f"{name} split {split} has {len(ds)} rows, the problem file says {expect_rows}: "
                         "the row-number formula would pick other rows - stop and check the dataset version")
    return ds


def write_split(path, problem_id, seed, train, val, extra=None):
    """results/train/split.json; counts are checked by the caller against the problem file."""
    from ai.train.logging_cb import write_json
    obj = {"problem": problem_id, "seed": seed, "train_count": len(train), "val_count": len(val)}
    obj.update(extra or {})
    obj["train"], obj["val"] = train, val
    write_json(path, obj)
    return path


def check_sizes(name, train_n, val_n, want_train, want_val, limited):
    if limited:
        print(f"[{name}] subset run: train {train_n} · val {val_n} (problem file: {want_train} · {want_val})",
              flush=True)
        return
    if (train_n, val_n) != (want_train, want_val):
        raise SystemExit(f"[{name}] train {train_n} · val {val_n} but the problem file says "
                         f"{want_train} · {want_val}")
