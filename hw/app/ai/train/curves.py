"""curves.png from train-log.csv + val-log.csv (two panels, one y-axis each).

Top: train loss per optimizer step (thin) + moving average, val loss per epoch (dots at the epoch's last step).
Bottom: val_metric per epoch (problem main metric, or mAP50 for track A while training).

    python -m ai.train.curves                         # ~/hw/results/train/{train-log,val-log}.csv -> curves.png
    python -m ai.train.curves --dir results/train --metric-name f1_no_hardhat --title "..."
"""
import argparse
import csv
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.train.logging_cb import results_train_dir  # noqa: E402

BLUE, BLUE_LIGHT, ORANGE = "#2a78d6", "#9ec5f4", "#eb6834"   # dataviz palette slots 1 · 2 (light surface)
INK, MUTED, GRID, SURFACE = "#2b2b29", "#6b6a63", "#e6e5e0", "#fcfcfb"


def _read(path):
    if not Path(path).exists():
        return []
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def _num(v):
    try:
        x = float(v)
        return x if x == x else None
    except (TypeError, ValueError):
        return None


def moving_avg(ys, w):
    out, s = [], 0.0
    for i, y in enumerate(ys):
        s += y
        if i >= w:
            s -= ys[i - w]
        out.append(s / min(i + 1, w))
    return out


def plot(train_csv, val_csv, out_png, title="Training curves", metric_name="val_metric"):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    tr = [(int(r["step"]), _num(r["train_loss"])) for r in _read(train_csv) if _num(r["train_loss"]) is not None]
    va = _read(val_csv)
    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(10, 7), sharex=True, gridspec_kw={"height_ratios": [3, 2]})
    fig.patch.set_facecolor(SURFACE)
    if tr:
        xs, ys = [s for s, _ in tr], [y for _, y in tr]
        w = max(1, min(50, len(ys) // 20 or 1))
        ax1.plot(xs, ys, color=BLUE_LIGHT if w > 1 else BLUE, lw=0.8 if w > 1 else 2,
                 label="Train loss (per optimizer step)")
        if w > 1:
            ax1.plot(xs, moving_avg(ys, w), color=BLUE, lw=2, label=f"Train loss (moving avg, {w} steps)")
    vl = [(int(r["step"]), _num(r["val_loss"]), int(r["epoch"])) for r in va if _num(r["val_loss"]) is not None]
    if vl:
        ax1.plot([s for s, _, _ in vl], [y for _, y, _ in vl], "o-", color=ORANGE, lw=2, ms=8,
                 markeredgecolor=SURFACE, markeredgewidth=2, label="Validation loss (per epoch)")
        s, y, e = vl[-1]
        ax1.annotate(f"epoch {e}: {y:.4f}", (s, y), textcoords="offset points", xytext=(0, 10), ha="right",
                     color=INK, fontsize=9)
    vm = [(int(r["step"]), _num(r["val_metric"]), int(r["epoch"])) for r in va if _num(r["val_metric"]) is not None]
    if vm:
        ax2.plot([s for s, _, _ in vm], [y for _, y, _ in vm], "o-", color=BLUE, lw=2, ms=8,
                 markeredgecolor=SURFACE, markeredgewidth=2)
        best = max(vm, key=lambda t: t[1])
        ax2.annotate(f"best {best[1]:.4f} (epoch {best[2]})", (best[0], best[1]), textcoords="offset points",
                     xytext=(0, 10), ha="center", color=INK, fontsize=9)
    ax1.set_title(title, color=INK, loc="left")
    ax1.set_ylabel("Loss", color=MUTED)
    ax2.set_ylabel(f"Validation {metric_name}", color=MUTED)
    ax2.set_xlabel("Optimizer step", color=MUTED)
    for ax in (ax1, ax2):
        ax.set_facecolor(SURFACE)
        ax.grid(color=GRID, lw=0.8)
        ax.tick_params(colors=MUTED)
        for sp in ("top", "right"):
            ax.spines[sp].set_visible(False)
        for sp in ("left", "bottom"):
            ax.spines[sp].set_color(GRID)
    if tr or vl:
        ax1.legend(frameon=False, labelcolor=INK)
        ax1.set_ylim(bottom=0)
    fig.tight_layout()
    Path(out_png).parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_png, dpi=120, facecolor=SURFACE)
    plt.close(fig)
    return out_png


def plot_dir(d, title="Training curves", metric_name="val_metric"):
    d = Path(d)
    return plot(d / "train-log.csv", d / "val-log.csv", d / "curves.png", title, metric_name)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", default=str(results_train_dir()))
    ap.add_argument("--title", default="Training curves")
    ap.add_argument("--metric-name", default="val_metric")
    a = ap.parse_args(argv)
    print(plot_dir(a.dir, a.title, a.metric_name))


if __name__ == "__main__":
    main()
