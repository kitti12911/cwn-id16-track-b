"""Log contract of the training phase (brief "รูปแบบของไฟล์ผล", SPEC section 7), shared by train_yolo / train_lora.

results/train/train-log.csv  one row per optimizer step: tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb
results/train/val-log.csv    one row per epoch:          tag,ts_utc,epoch,step,val_loss,val_metric

Every row is appended and flushed at once (the recorder hashes the files while training runs). `step` counts
optimizer steps from 1 over the whole run, `epoch` is 1-based (the epoch the step belongs to).
Deadline: the hard stop of --max-minutes (≤ 60) counted from the run's first start (kept in train-config.json, so a
resumed run keeps the same deadline).
"""
import csv
import json
import os
import random
import time
from pathlib import Path

from ai.common.jsonl import utc_iso, parse_utc_ms

TRAIN_COLS = ["tag", "ts_utc", "step", "epoch", "train_loss", "lr", "gpu_mem_mb"]
VAL_COLS = ["tag", "ts_utc", "epoch", "step", "val_loss", "val_metric"]
MAX_MINUTES_LIMIT = 60


def hw_home():
    return Path(os.environ.get("HW_HOME", Path.home() / "hw")).expanduser()


def results_train_dir():
    return hw_home() / "results" / "train"


def fmt(x, digits=6):
    """Number -> short CSV text ('' for None / NaN)."""
    if x is None:
        return ""
    x = float(x)
    if x != x:
        return ""
    return f"{x:.{digits}g}"


class CsvLog:
    """Append-only CSV with a fixed header; each row is flushed and fsynced."""

    def __init__(self, path, cols):
        self.path, self.cols = Path(path), cols
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if not self.path.exists() or self.path.stat().st_size == 0:
            with open(self.path, "w", newline="") as f:
                csv.writer(f).writerow(cols)

    def append(self, row):
        with open(self.path, "a", newline="") as f:
            csv.writer(f).writerow([row.get(c, "") for c in self.cols])
            f.flush()
            os.fsync(f.fileno())

    def rows(self):
        with open(self.path, newline="") as f:
            return list(csv.DictReader(f))


class TrainLogger:
    """Writes train-log.csv / val-log.csv for one run (tag on every row)."""

    def __init__(self, tag, out_dir):
        self.tag = tag
        self.train = CsvLog(Path(out_dir) / "train-log.csv", TRAIN_COLS)
        self.val = CsvLog(Path(out_dir) / "val-log.csv", VAL_COLS)
        rows = self.train.rows()
        self.step = int(rows[-1]["step"]) if rows else 0          # resume: continue the step count
        self.val_epochs = {int(r["epoch"]) for r in self.val.rows()}

    def log_step(self, epoch, train_loss, lr, gpu_mem_mb, step=None):
        self.step = self.step + 1 if step is None else int(step)
        self.train.append({"tag": self.tag, "ts_utc": utc_iso(), "step": self.step, "epoch": int(epoch),
                           "train_loss": fmt(train_loss), "lr": fmt(lr), "gpu_mem_mb": int(gpu_mem_mb)})
        return self.step

    def log_val(self, epoch, val_loss, val_metric, step=None):
        """One row per epoch; an epoch already in val-log.csv is not written twice."""
        if int(epoch) in self.val_epochs:
            return False
        self.val_epochs.add(int(epoch))
        self.val.append({"tag": self.tag, "ts_utc": utc_iso(), "epoch": int(epoch),
                         "step": self.step if step is None else int(step),
                         "val_loss": fmt(val_loss), "val_metric": fmt(val_metric)})
        return True


class Deadline:
    """Hard stop: no optimizer step starts after `hard_at` = start + max_minutes − reserve_s (the reserve is for the
    last validation + saving). `fits(seconds)` tells whether another epoch of that length still ends before it."""

    def __init__(self, start_ts, max_minutes, reserve_s=120.0):
        if not 0 < max_minutes <= MAX_MINUTES_LIMIT:
            raise SystemExit(f"--max-minutes must be in (0, {MAX_MINUTES_LIMIT}] (the train phase is at most 60 min)")
        self.start = float(start_ts)
        self.end = self.start + max_minutes * 60.0
        self.hard_at = self.end - min(float(reserve_s), max_minutes * 60.0 * 0.25)

    def elapsed(self):
        return time.time() - self.start

    def expired(self):
        return time.time() >= self.hard_at

    def fits(self, seconds):
        return time.time() + seconds < self.hard_at


def gpu_mem_mb():
    """Memory the torch caching allocator holds on the current GPU (what nvidia-smi shows for this process), MiB."""
    try:
        import torch
        if torch.cuda.is_available():
            return int(torch.cuda.memory_reserved() / 2 ** 20)
    except Exception:
        pass
    return 0


def seed_everything(seed):
    """SEED from the nonce into every library used to train (brief: "ใช้เป็น seed ของทุกไลบรารีที่ใช้เทรน")."""
    seed = int(seed)
    os.environ["PYTHONHASHSEED"] = str(seed)
    random.seed(seed)
    try:
        import numpy as np
        np.random.seed(seed % 2 ** 32)
    except ImportError:
        pass
    try:
        import torch
        torch.manual_seed(seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(seed)
    except ImportError:
        pass
    try:
        import transformers
        transformers.set_seed(seed)
    except ImportError:
        pass


def write_json(path, obj):
    """Atomic JSON write (tmp + replace)."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(obj, indent=2, ensure_ascii=False) + "\n")
    tmp.replace(path)


def read_json(path, default=None):
    path = Path(path)
    return json.loads(path.read_text()) if path.exists() else default


def start_time(config_path, fresh):
    """Run start (epoch seconds): kept in train-config.json `started_utc` so a resumed run keeps its deadline."""
    cfg = read_json(config_path, {}) or {}
    if not fresh and cfg.get("started_utc"):
        return parse_utc_ms(cfg["started_utc"]) / 1000.0
    return time.time()
