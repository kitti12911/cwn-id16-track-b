"""Track A training harness: fine-tune Ultralytics yolo11s.pt with the brief's log contract (SPEC section 7).

Reuses ref/week3/yolo/{download_dataset,train}.py (Roboflow download, absolute-path data.yaml, resumable
Ultralytics run, per-epoch progress line). Added: the log contract, seed from the nonce, the hard --max-minutes stop,
baseline.pt at the end of the problem's baseline epoch (p07 / p09: epoch 3) and conf_threshold chosen on validation only.

Writes into ~/hw/results/train/ (HW_HOME, --results) while it runs:
  split.json · data.yaml (copy of the dataset's) · train-config.json (at start, completed at the end)
  train-log.csv (one row per optimizer step) · val-log.csv (one row per epoch: val_loss = box+cls+dfl, val_metric =
  mAP50) · curves.png (redrawn every epoch) · conf_sweep.json · model-card.json · weights/best.pt · weights/baseline.pt
The Ultralytics run folder (last.pt for resume, results.csv, plots) stays in ~/hw/work/yolo/<run>.

    echo train > ~/hw/PHASE
    python -m ai.train.train_yolo --problem 07 --epochs 40 --max-minutes 55          # GPU box
    python -m ai.train.train_yolo --problem 07 --dry-run --data-dir /tmp/tiny        # CPU, tiny subset, ~1 min
Re-running the same command after a crash resumes from last.pt and keeps the same deadline (train-config.json
started_utc). --fresh starts over (old logs are moved aside as *.prev-<time>).

Env: ROBOFLOW_API_KEY (download only; never printed) · NONCE (or ~/hw/NONCE) · STUDENT_TAG (or ~/hw/TAG) · HW_HOME.
"""
import argparse
import math
import shutil
import sys
import time
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import nonce as nonce_mod, phase  # noqa: E402
from ai.common.jsonl import utc_iso  # noqa: E402
from ai.common.tag import get_tag  # noqa: E402
from ai.problems import get_problem  # noqa: E402
from ai.problems.data import write_split  # noqa: E402
from ai.train import curves, model_card  # noqa: E402
from ai.train.logging_cb import (Deadline, TrainLogger, gpu_mem_mb, hw_home, read_json,  # noqa: E402
                                 results_train_dir, seed_everything, start_time, write_json)

RUN_NAME = "run"
MIN_CONF = 0.10                                    # raw keeps every box >= 0.10 (brief, same as serve/track_a)
CONF_GRID = [round(0.10 + 0.05 * k, 2) for k in range(17)]   # 0.10 … 0.90 (brief: conf_threshold 0.10–0.90)


def _loss_value(items):
    """Ultralytics loss_items (dict or tensor of box/cls/dfl) -> float sum."""
    if items is None:
        return None
    if isinstance(items, dict):
        return float(sum(float(v) for v in items.values()))
    return float(items.sum())


def _lr(optimizer):
    groups = optimizer.param_groups
    g = next((x for x in groups if x.get("param_group") in ("weight", "muon")), groups[0])
    return float(g["lr"])


class LogCallbacks:
    """Ultralytics callbacks -> train-log.csv per optimizer step, val-log.csv per epoch, baseline.pt, stops."""

    def __init__(self, logger, deadline, weights_dir, results_dir, baseline_epoch=None, title="", metric="mAP50"):
        self.log, self.deadline = logger, deadline
        self.weights_dir, self.results_dir = Path(weights_dir), Path(results_dir)
        self.baseline_epoch, self.title, self.metric = baseline_epoch, title, metric
        self.window, self.stepped, self.pending = [], False, False
        self.stopped_by, self.best_epoch, self.final_metrics = None, None, {}
        self.epoch_times, self.epoch_t0, self.initial_lr = [], None, None
        self.mid_epoch_stop = False

    def register(self, model):
        for ev in ("on_train_start", "on_train_epoch_start", "on_train_batch_end", "on_train_epoch_end",
                   "on_fit_epoch_end", "on_model_save"):
            model.add_callback(ev, getattr(self, ev))

    def on_train_start(self, trainer):
        orig = trainer.optimizer_step

        def optimizer_step():                                   # mark that this batch ended an optimizer step
            orig()
            self.stepped = True
        trainer.optimizer_step = optimizer_step
        g = next((x for x in trainer.optimizer.param_groups if x.get("param_group") in ("weight", "muon")),
                 trainer.optimizer.param_groups[0])
        self.initial_lr = float(g.get("initial_lr", g["lr"]))
        self.optimizer_name = type(trainer.optimizer).__name__

    def on_train_epoch_start(self, trainer):
        self.epoch_t0 = time.time()
        self.window = []

    def on_train_batch_end(self, trainer):
        v = _loss_value(trainer.loss_items)
        if v is not None:
            self.window.append(v)
        if self.stepped:
            self.stepped = False
            loss = sum(self.window) / len(self.window) if self.window else None
            self.log.log_step(trainer.epoch + 1, loss, _lr(trainer.optimizer), gpu_mem_mb())
            self.window = []
            if self.deadline.expired() and not trainer.stop:   # hard stop: no optimizer step after the deadline
                trainer.stop, self.stopped_by, self.mid_epoch_stop = True, "max-minutes (mid-epoch)", True
                print(f"[stop] --max-minutes reached at step {self.log.step}", flush=True)

    def on_train_epoch_end(self, trainer):
        self.pending = True                                     # the next on_fit_epoch_end is this epoch's

    def on_fit_epoch_end(self, trainer):
        m = dict(trainer.metrics or {})
        if not self.pending:                                    # Ultralytics final_eval (best.pt): not an epoch
            self.final_metrics = m
            return
        self.pending = False
        epoch = trainer.epoch + 1
        losses = [m[k] for k in ("val/box_loss", "val/cls_loss", "val/dfl_loss") if k in m]
        val_loss = float(sum(losses)) if losses else None
        self.log.log_val(epoch, val_loss, m.get("metrics/mAP50(B)"))
        if trainer.fitness is not None and trainer.best_fitness == trainer.fitness:
            self.best_epoch = epoch
        if self.epoch_t0:
            self.epoch_times.append(time.time() - self.epoch_t0)
        print(f"[progress] epoch {epoch}/{trainer.epochs} step {self.log.step} val_loss={val_loss} "
              f"val_mAP50={m.get('metrics/mAP50(B)', 0):.4f} val_mAP50-95={m.get('metrics/mAP50-95(B)', 0):.4f} "
              f"elapsed={self.deadline.elapsed():.0f}s", flush=True)
        if not trainer.stop and epoch < trainer.epochs and self.epoch_times:
            if not self.deadline.fits(max(self.epoch_times[-3:])):  # next epoch would pass the deadline
                trainer.stop, self.stopped_by = True, f"max-minutes (after epoch {epoch})"
                print(f"[stop] next epoch would pass --max-minutes; stopping after epoch {epoch}", flush=True)
        try:
            curves.plot_dir(self.results_dir, self.title, self.metric)
        except Exception as e:                                  # a plot must never stop training
            print(f"[warn] curves.png: {e}", flush=True)

    def on_model_save(self, trainer):
        epoch = trainer.epoch + 1
        if self.baseline_epoch and epoch == self.baseline_epoch and not self.mid_epoch_stop:
            dst = self.weights_dir / "baseline.pt"
            if not dst.exists():
                from ultralytics.utils.torch_utils import strip_optimizer
                shutil.copyfile(trainer.last, dst)
                strip_optimizer(dst)
                print(f"[baseline] end of epoch {epoch} -> {dst}", flush=True)


# ------------------------------------------------------------------ conf_threshold on validation only
def predict_boxes(weights, paths, imgsz, device, batch=16):
    """Same raw as serve/track_a: every box with conf >= 0.10, conf rounded to 4 decimals."""
    from ultralytics import YOLO
    model = YOLO(str(weights))
    names = model.names
    out = []
    for i in range(0, len(paths), batch):
        for r in model.predict([str(p) for p in paths[i:i + batch]], imgsz=imgsz, conf=MIN_CONF, device=device,
                               verbose=False):
            bx = r.boxes
            out.append([{"cls": names[int(c)], "conf": round(float(s), 4)}
                        for c, s in zip(bx.cls.tolist(), bx.conf.tolist()) if round(float(s), 4) >= MIN_CONF])
    return out


def sweep_conf(problem, weights, val_entries, val_dir, imgsz, device):
    """Main metric of the problem on validation for each threshold of CONF_GRID -> (best threshold, table)."""
    from ai.eval import metrics
    from ai.eval.run_eval import find_file
    paths = [find_file(val_dir, e["id"]) for e in val_entries]
    boxes = predict_boxes(weights, paths, imgsz, device)
    table = []
    for t in CONF_GRID:
        rows = [{"answer": problem.to_answer({"boxes": b, "conf_threshold": t, "imgsz": imgsz}), "truth": e["truth"]}
                for b, e in zip(boxes, val_entries)]
        m = metrics.compute(problem.ID, rows)
        table.append({"conf_threshold": t, **m})
    key = problem.MAIN_METRIC
    best = max(table, key=lambda r: (r[key], r.get("status_agreement", 0), -abs(r["conf_threshold"] - 0.25)))
    return best["conf_threshold"], table


# ------------------------------------------------------------------ main
def parse_args(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--problem", help="07 (default env PROBLEM)")
    ap.add_argument("--data-dir", help="dataset folder (default ~/hw/data/<problem>)")
    ap.add_argument("--results", default=None, help="results/train folder (default ~/hw/results/train)")
    ap.add_argument("--work", default=None, help="Ultralytics run folder (default ~/hw/work/yolo)")
    ap.add_argument("--model", help="start weights (default problem BASE_MODEL, yolo11s.pt)")
    ap.add_argument("--epochs", type=int, default=40)
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--batch", type=int, default=32)
    ap.add_argument("--lr0", type=float, default=None, help="Ultralytics lr0 (default: optimizer auto)")
    ap.add_argument("--optimizer", default="auto")
    ap.add_argument("--patience", type=int, default=100)
    ap.add_argument("--nbs", type=int, default=64, help="Ultralytics nominal batch: accumulate = nbs / batch")
    ap.add_argument("--conf-threshold", default="auto", help="float 0.10-0.90, or auto = best main metric on val")
    ap.add_argument("--max-minutes", type=float, default=55.0, help="hard stop, <= 60")
    ap.add_argument("--reserve-s", type=float, default=120.0, help="kept before --max-minutes for last val + save")
    ap.add_argument("--device", default="0")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--limit-train", type=int, help="first N training images only (test runs)")
    ap.add_argument("--limit-val", type=int, help="first N validation images only (test runs)")
    ap.add_argument("--dry-run", action="store_true",
                    help="CPU smoke test: 4 epochs, imgsz 160, batch 4, 16/8 images, no plots, min epochs not checked")
    ap.add_argument("--fresh", action="store_true", help="start over even if a resumable run exists")
    ap.add_argument("--no-download", action="store_true")
    ap.add_argument("--nonce")
    ap.add_argument("--tag")
    a = ap.parse_args(argv)
    if a.dry_run:
        given = set(x.split("=")[0] for x in (argv if argv is not None else sys.argv[1:]))
        for flag, attr, val in (("--epochs", "epochs", 4), ("--imgsz", "imgsz", 160), ("--batch", "batch", 4),
                                ("--device", "device", "cpu"), ("--workers", "workers", 0),
                                ("--limit-train", "limit_train", 16), ("--limit-val", "limit_val", 8),
                                ("--max-minutes", "max_minutes", 10.0), ("--reserve-s", "reserve_s", 15.0),
                                ("--nbs", "nbs", None)):
            if flag not in given:
                setattr(a, attr, val)
        if a.nbs is None:
            a.nbs = a.batch                              # one optimizer step per batch: several steps per epoch
    return a


def move_aside(paths):
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for p in paths:
        if Path(p).exists():
            Path(p).rename(Path(f"{p}.prev-{stamp}"))


def main(argv=None):
    a = parse_args(argv)
    problem = get_problem(a.problem)
    if problem.TRACK != "A":
        raise SystemExit(f"problem {problem.ID} is track {problem.TRACK}: use ai/train/train_lora.py")
    baseline_epoch = getattr(problem, "BASELINE_EPOCH", None)
    min_epochs = getattr(problem, "MIN_EPOCHS", 1)
    if not a.dry_run and a.epochs < min_epochs:
        raise SystemExit(f"problem {problem.ID} needs >= {min_epochs} epochs")
    if baseline_epoch and a.epochs <= baseline_epoch:
        raise SystemExit(f"--epochs must be > {baseline_epoch} (baseline.pt is saved at the end of epoch "
                         f"{baseline_epoch})")
    conf_fixed = None if str(a.conf_threshold).lower() == "auto" else float(a.conf_threshold)
    if conf_fixed is not None and not 0.10 <= conf_fixed <= 0.90:
        raise SystemExit("--conf-threshold must be 0.10-0.90 (brief)")

    tag = get_tag(a.tag)
    nonce = nonce_mod.get_nonce(a.nonce)
    seed = nonce_mod.seed(nonce)
    if not a.dry_run:
        phase.warn_unless("train")
    results = Path(a.results).expanduser() if a.results else results_train_dir()
    weights_dir = results / "weights"
    work = Path(a.work).expanduser() if a.work else hw_home() / "work" / "yolo"
    data_dir = Path(a.data_dir).expanduser() if a.data_dir else hw_home() / "data" / problem.ID
    cfg_path = results / "train-config.json"
    run_dir = work / RUN_NAME
    last = run_dir / "weights" / "last.pt"

    old_cfg = read_json(cfg_path, {}) or {}
    resumable = last.exists() and old_cfg.get("finished") is False and not a.fresh
    if a.fresh:
        shutil.rmtree(run_dir, ignore_errors=True)
        move_aside([results / n for n in ("train-log.csv", "val-log.csv", "train-config.json", "model-card.json",
                                          "conf_sweep.json", "curves.png")] + [weights_dir])
    elif not resumable and (results / "train-log.csv").exists():
        raise SystemExit(f"{results}/train-log.csv exists and there is no unfinished run to resume: "
                         "pass --fresh to start over (old files are moved aside)")
    results.mkdir(parents=True, exist_ok=True)
    weights_dir.mkdir(parents=True, exist_ok=True)

    t_start = start_time(cfg_path, fresh=not resumable)
    deadline = Deadline(t_start, a.max_minutes, a.reserve_s)
    seed_everything(seed)

    limits = (a.limit_train, a.limit_val) if (a.limit_train or a.limit_val) else None
    if limits:
        limits = (limits[0] or 10 ** 9, limits[1] or 10 ** 9)
    prep = problem.prepare_data(data_dir, seed, limits=limits, results_dir=results, download_ok=not a.no_download)
    write_split(results / "split.json", problem.ID, seed, prep["train"], prep["val"], {"dataset": problem.DATASET})

    base_model = a.model or problem.BASE_MODEL
    config = {
        "tag": tag, "problem": problem.ID, "base_model": base_model, "method": "finetune", "seed": seed,
        "epochs": a.epochs, "batch_size": a.batch, "learning_rate": a.lr0, "image_size": a.imgsz, "gpus": 1,
        "conf_threshold": conf_fixed, "selected_checkpoint": None,
        "optimizer": a.optimizer, "patience": a.patience, "nbs": a.nbs, "max_minutes": a.max_minutes,
        "baseline": f"baseline.pt = end of epoch {baseline_epoch}" if baseline_epoch else None,
        "train_images": len(prep["train"]), "val_images": len(prep["val"]),
        "dataset": problem.DATASET, "device": a.device, "dry_run": a.dry_run,
        "started_utc": utc_iso(t_start), "finished": False,
    }
    if resumable:
        config.update({k: old_cfg[k] for k in ("learning_rate", "optimizer_resolved") if k in old_cfg})
    write_json(cfg_path, config)

    from ultralytics import YOLO
    logger = TrainLogger(tag, results)
    cb = LogCallbacks(logger, deadline, weights_dir, results, baseline_epoch,
                      title=f"{problem.ID} {problem.NAME} · {Path(base_model).stem} fine-tune · {tag}",
                      metric="mAP50")
    if resumable:
        print(f"[resume] {last} (step {logger.step})", flush=True)
        model = YOLO(str(last))
        cb.register(model)
        model.train(resume=True)
    else:
        model = YOLO(base_model)
        cb.register(model)
        kw = dict(data=prep["data_yaml"], epochs=a.epochs, imgsz=a.imgsz, batch=a.batch, seed=seed % 2 ** 32,
                  deterministic=True, workers=a.workers, device=a.device, project=str(work), name=RUN_NAME,
                  exist_ok=True, plots=not a.dry_run, optimizer=a.optimizer, patience=a.patience, val=True, nbs=a.nbs)
        if a.lr0 is not None:
            kw["lr0"] = a.lr0
        if a.dry_run:
            kw.update(amp=False, mosaic=0.0, close_mosaic=0)
        model.train(**kw)
    train_seconds = time.time() - t_start
    stopper = getattr(getattr(model, "trainer", None), "stopper", None)   # restored on resume: survives a crash
    if getattr(stopper, "best_epoch", None):
        cb.best_epoch = int(stopper.best_epoch)                          # 1-based, same tie rule as best.pt

    # ------------------------------------------------------------ final outputs
    best_src = run_dir / "weights" / "best.pt"
    if not best_src.exists():
        raise SystemExit("no best.pt was written (no epoch finished before the stop)")
    shutil.copyfile(best_src, weights_dir / "best.pt")
    assets = [weights_dir / "best.pt"]
    if baseline_epoch:
        if (weights_dir / "baseline.pt").exists():
            assets.append(weights_dir / "baseline.pt")
        else:
            print(f"[warn] no baseline.pt: training stopped before the end of epoch {baseline_epoch}", flush=True)

    if conf_fixed is None:
        conf, table = sweep_conf(problem, weights_dir / "best.pt", prep["val"], prep["val_dir"], a.imgsz, a.device)
        write_json(results / "conf_sweep.json", {"tag": tag, "weights": "best.pt", "split": "val",
                                                 "metric": problem.MAIN_METRIC, "selected": conf, "table": table})
        print(f"[conf] {problem.MAIN_METRIC} best at conf_threshold={conf} (validation only)", flush=True)
    else:
        conf = conf_fixed

    config.update({
        "conf_threshold": conf,
        "selected_checkpoint": f"best.pt = epoch {cb.best_epoch} (highest validation fitness "
                               f"0.1·mAP50 + 0.9·mAP50-95; Test Set never used)",
        "best_epoch": cb.best_epoch, "learning_rate": config["learning_rate"] or cb.initial_lr,
        "optimizer_resolved": getattr(cb, "optimizer_name", None),
        "epochs_done": len(logger.val_epochs), "optimizer_steps": logger.step,
        "stopped_by": cb.stopped_by, "train_seconds": round(train_seconds, 1),
        "finished_utc": utc_iso(), "finished": True,
    })
    write_json(cfg_path, config)
    curves.plot_dir(results, cb.title, "mAP50")
    card = model_card.write_card(results / "model-card.json", tag, base_model, train_seconds, cb.best_epoch, assets,
                                 {"conf_threshold": conf, "image_size": a.imgsz,
                                  "val_final": {k: round(float(v), 5) for k, v in cb.final_metrics.items()
                                                if isinstance(v, (int, float)) and math.isfinite(float(v))}})
    print(f"[done] {logger.step} steps · {len(logger.val_epochs)} epochs · {train_seconds / 60:.1f} min · "
          f"best epoch {cb.best_epoch} · conf {conf} · assets {[f['name'] for f in card['files']]}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
