"""Quality metrics exactly as ref/problems/*.md section 6 (rounding rules included).

Counts and ratios use exact fractions; every value is rounded once, half up, at the end.

    python -m ai.eval.metrics --problem 02 results/train/val_predictions.jsonl          # one block per model
    python -m ai.eval.metrics --problem 02 results/train/val_predictions.jsonl --model trained
    python -m ai.eval.metrics --problem 07 predictions.jsonl --truth truth.jsonl   # lines {"id","truth"}

val_predictions.jsonl holds both baseline and trained rows, so every model is measured on its own rows
(never mixed). Rows without truth (hidden set) only get the completeness counts.
"""
import argparse
import json
import sys
from decimal import ROUND_HALF_UP, Decimal
from fractions import Fraction
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import jsonl  # noqa: E402
from ai.problems import get_problem, p02, p07, p09  # noqa: E402


def half_up(x, digits):
    """Exact Fraction (or int) -> float rounded half up to `digits` decimals."""
    x = Fraction(x)
    q = Decimal(x.numerator) / Decimal(x.denominator) if x.denominator != 1 else Decimal(x.numerator)
    # Decimal division keeps 28 significant digits: enough to decide a half at 3 decimals for any N here
    return float(q.quantize(Decimal(1).scaleb(-digits), rounding=ROUND_HALF_UP))


def ratio(a, b):
    return Fraction(a, b) if b else Fraction(0)


# ------------------------------------------------------------------ 07 SiteGate
def metrics_07(rows):
    """rows: [{"answer": dict|None, "truth": dict}] · positive = NH >= 1 · null answer = predicted negative."""
    tp = fp = fn = agree = 0
    for r in rows:
        ans, truth = r.get("answer"), r["truth"]
        pos = int(truth.get("NH", 0)) >= 1
        pred = ans is not None and int(ans.get("NH", 0)) >= 1
        tp += pos and pred
        fp += (not pos) and pred
        fn += pos and not pred
        if ans is not None and p07.status(ans) == p07.status(truth):
            agree += 1
    n = len(rows)
    return {
        "n": n, "tp": tp, "fp": fp, "fn": fn,
        "recall_no_hardhat": half_up(ratio(tp, tp + fn), 3),
        "precision_no_hardhat": half_up(ratio(tp, tp + fp), 3),
        "f1_no_hardhat": half_up(ratio(2 * tp, 2 * tp + fp + fn), 3),
        "status_agreement": half_up(ratio(agree * 100, n), 1),
    }


# ------------------------------------------------------------------ 02 VoiceOfCustomer
def metrics_02(rows):
    """macro_f1 over the classes present in the truth of the measured set.

    A null answer or a label outside pos/neu/neg/q is wrong: FN of the true class, FP of no class.
    """
    labels = p02.LABELS
    truths = [r["truth"]["label"] for r in rows]
    preds = []
    for r in rows:
        a = r.get("answer")
        lab = a.get("label") if a else None
        preds.append(lab if lab in labels else None)
    per = {}
    f1s = []
    for c in labels:
        if c not in truths:
            continue
        tp = sum(1 for t, p in zip(truths, preds) if t == c and p == c)
        fp = sum(1 for t, p in zip(truths, preds) if t != c and p == c)
        fn = sum(1 for t, p in zip(truths, preds) if t == c and p != c)
        f1 = ratio(2 * tp, 2 * tp + fp + fn)
        f1s.append(f1)
        per[c] = {"tp": tp, "fp": fp, "fn": fn, "f1": half_up(f1, 3)}
    m = len(rows)
    n_neg = truths.count("neg")
    tp_neg = per.get("neg", {}).get("tp", 0)
    correct = sum(1 for t, p in zip(truths, preds) if p == t)
    return {
        "n": m, "per_class": per,
        "macro_f1": half_up(sum(f1s, Fraction(0)) / len(f1s), 3) if f1s else 0.0,
        "recall_neg": half_up(ratio(tp_neg, n_neg), 3),
        "accuracy_pct": half_up(ratio(correct * 100, m), 1),
    }


# ------------------------------------------------------------------ 04 ShopSnap
def _norm(v):
    return "" if v is None else str(v).strip().casefold()


def metrics_04(rows):
    """Case-insensitive match after trim · a null answer is wrong in every field · acc_mean from unrounded values."""
    m = len(rows)
    hits = {"category": 0, "gender": 0, "colour": 0}
    for r in rows:
        a, t = r.get("answer"), r["truth"]
        if a is None:
            continue
        for k in hits:
            if _norm(a.get(k)) == _norm(t.get(k)):
                hits[k] += 1
    acc = {k: ratio(v * 100, m) for k, v in hits.items()}
    return {
        "n": m, "hits": hits,
        "acc_category": half_up(acc["category"], 1),
        "acc_gender": half_up(acc["gender"], 1),
        "acc_colour": half_up(acc["colour"], 1),
        "acc_mean": half_up((acc["category"] + acc["gender"] + acc["colour"]) / 3, 1),
    }


# ------------------------------------------------------------------ 09 BloodCount
def metrics_09(rows):
    """§6: counts per class, no IoU · a null answer = status disagrees AND counts 0 for every class (also in
    wape_* and acc_wbc, so a null answer matches a truth wbc of 0) · status by R1–R4 + G7 (p09.status).
    wape_<cls> is None when the truth total of that class is 0 (the formula divides by it)."""
    n = len(rows)
    agree = wbc_hit = 0
    err = {k: 0 for k in p09.COUNT_MAP}
    tot = {k: 0 for k in p09.COUNT_MAP}
    for r in rows:
        ans, truth = r.get("answer"), r["truth"]
        counts = {k: int(ans.get(k, 0)) for k in p09.COUNT_MAP} if ans is not None else {k: 0 for k in p09.COUNT_MAP}
        t = {k: int(truth.get(k, 0)) for k in p09.COUNT_MAP}
        if ans is not None and p09.status(ans) == p09.status(t):
            agree += 1
        for k in p09.COUNT_MAP:
            err[k] += abs(counts[k] - t[k])
            tot[k] += t[k]
        wbc_hit += counts["wbc"] == t["wbc"]
    out = {"n": n, "agree": agree, "status_agreement": half_up(ratio(agree * 100, n), 1)}
    for k in ("rbc", "wbc", "plt"):
        out[f"wape_{k}"] = half_up(Fraction(err[k] * 100, tot[k]), 1) if tot[k] else None
    out["acc_wbc"] = half_up(ratio(wbc_hit * 100, n), 1)
    return out


# ------------------------------------------------------------------ 06 StormEye
def metrics_06(rows):
    """§6: positive = damaged · prediction = answer.label · a null answer is wrong: truth damaged -> FN, truth
    undamaged -> FP · recall / precision / f1 rounded once to 3 decimals (0 when the denominator is 0)."""
    tp = fp = fn = tn = 0
    for r in rows:
        a, t = r.get("answer"), r["truth"]["label"]
        pred = a.get("label") if a else None
        if pred is None:                       # null answer: the wrong label
            pred = "undamaged" if t == "damaged" else "damaged"
        pos, ppos = t == "damaged", pred == "damaged"
        tp += pos and ppos
        fp += (not pos) and ppos
        fn += pos and not ppos
        tn += (not pos) and not ppos
    return {
        "n": len(rows), "tp": tp, "fp": fp, "fn": fn, "tn": tn,
        "recall_damaged": half_up(ratio(tp, tp + fn), 3),
        "precision_damaged": half_up(ratio(tp, tp + fp), 3),
        "f1_damaged": half_up(ratio(2 * tp, 2 * tp + fp + fn), 3),
    }


METRICS = {"07": metrics_07, "02": metrics_02, "04": metrics_04, "09": metrics_09, "06": metrics_06}


def compute(problem_id, rows):
    fn = METRICS.get(str(problem_id).zfill(2))
    if fn is None:
        raise SystemExit(f"no metrics for problem {problem_id}: add metrics_{problem_id} to ai/eval/metrics.py")
    return fn(rows)


def completeness(rows, manifest_ids=None):
    ids = [r.get("id") for r in rows]
    out = {"lines": len(rows), "unique_ids": len(set(ids)), "null_answers": sum(1 for r in rows if r.get("answer") is None),
           "errors": sum(1 for r in rows if r.get("error"))}
    if manifest_ids is not None:
        out["missing"] = sorted(set(manifest_ids) - set(ids))
        out["extra"] = sorted(set(ids) - set(manifest_ids))
    return out


def by_model(problem_id, rows, manifest_ids=None):
    """{model: {completeness..., "metrics"}}: each model on its own rows, in first-seen order."""
    groups = {}
    for r in rows:
        groups.setdefault(r.get("model"), []).append(r)
    out = {}
    for model, rs in groups.items():
        block = completeness(rs, manifest_ids)
        with_truth = [r for r in rs if r.get("truth") is not None]
        if with_truth:
            block["metrics"] = compute(problem_id, with_truth)
        out[str(model)] = block
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("predictions")
    ap.add_argument("--problem", default=None, help="07 · 02 · 04 · 09 · 06 (default env PROBLEM)")
    ap.add_argument("--truth", help='jsonl of {"id","truth"} when the predictions have no truth field')
    ap.add_argument("--manifest", help="manifest.csv to check completeness")
    ap.add_argument("--model", choices=["baseline", "trained"], help="only the rows of this model")
    args = ap.parse_args(argv)
    prob = get_problem(args.problem)
    rows = jsonl.read(args.predictions)
    if args.truth:
        tmap = {d["id"]: d["truth"] for d in jsonl.read(args.truth)}
        for r in rows:
            if r["id"] in tmap:
                r["truth"] = tmap[r["id"]]
    manifest_ids = None
    if args.manifest:
        import csv
        with open(args.manifest, newline="") as f:
            manifest_ids = [row["id"] for row in csv.DictReader(f)]
    if args.model:
        rows = [r for r in rows if r.get("model") == args.model]
    out = {"problem": prob.ID, "file": args.predictions, "by_model": by_model(prob.ID, rows, manifest_ids)}
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return out


if __name__ == "__main__":
    main()
