"""M4b helper: rank the hidden-set ids the trained model PROBABLY answered wrong, pick 3-10, draw a contact sheet.

Rubric M4b (brief 15 Dec): COMPARE.md names at most 10 hidden ids (at least 3) that the trained model got wrong,
with a cause, and >= 80% of the named ids must really be wrong by the hidden truth (teacher only). The tool picks the
k in [--min-n, --n] with the highest chance that >= 80% of the top k are wrong (each pick = an independent coin
with its p_wrong); a tie keeps the larger k. "Wrong" = the problem's own measure: 09 status from the answer
!= status from the truth (§6) · 06 answer.label != truth label (§6) · a null answer is always wrong.

How it ranks (no hidden truth needed):
- null answer / error line -> certainly wrong (p = 1)
- track A: does the status change when conf_threshold moves by ±0.05 / ±0.10 (boxes near the threshold)? is a
  count outside what the dataset has (09: WBC > 2, Platelets > 5, RBC > 25 per image, or no box at all)?
- track B: confidence of the main field (conf_pct): low confidence = likely wrong
- the chance of each signal group is MEASURED on validation (val_predictions.jsonl, trained rows, with truth) when
  given (Laplace-smoothed wrong rate per group), else a fixed prior; baseline disagreement only breaks ties.
Then LOOK at the contact sheet and swap any pick that looks right: the tool only ranks, the eye decides.

    python -m ai.report.pick_wrong --problem 09 --pred hw/results/quality/predictions.jsonl \
        --baseline hw/results/quality/baseline_predictions.jsonl --val hw/results/train/val_predictions.jsonl \
        --hidden ~/hidden_eval --out-json m4b.json --sheet m4b_sheet.png
-> m4b.json (ranked picks, read by ai.report.compare_md --picks) + a contact sheet PNG (top --sheet-n, default 20).
"""
import argparse
import json
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.problems import get_problem  # noqa: E402
from ai.report.common import read_jsonl, warn  # noqa: E402

# 09 §2: per image in Validation + Test Set at most RBC 25 · WBC 2 · Platelets 5
PLAUSIBLE_MAX = {"09": {"rbc": 25, "wbc": 2, "plt": 5}}
NEVER_EMPTY = {"09"}            # every blood smear has cells: no counted box at all is suspicious
PRIOR_A = {"flip+odd": 0.85, "flip": 0.6, "odd": 0.75, "stable": 0.15}
CONF_BINS = ((0, 60), (60, 80), (80, 95), (95, 99), (99, 101))
CAUSE_TH = {
    "error": "ระบบตอบไม่สำเร็จหรือแปลงคำตอบไม่ได้ (answer = null นับเป็นผิด)",
    "flip": "กรอบ conf ใกล้ threshold (±0.05 แล้วสถานะเปลี่ยน)",
    "odd": "จำนวนที่นับได้ผิดปกติเทียบกับ Dataset",
    "stable": "จำแนกคลาสผิดหรือวัตถุซ้อนทับ (ไม่ไวต่อ threshold)",
    "lowconf": "ความมั่นใจต่ำ ภาพกำกวม",
    "highconf": "มั่นใจสูงแต่ภาพคล้ายอีกคลาส",
}


def is_wrong(prob, answer, truth):
    """The problem's own 'answered wrong' (null answer = wrong)."""
    if answer is None:
        return True
    if prob.TRACK == "A":
        return prob.status(answer) != prob.status(truth)
    field = getattr(prob, "MAIN_FIELD", "label")
    return answer.get(field) != truth.get(field)


# ------------------------------------------------------------------ track A
def _status_at(prob, raw, thr):
    a = prob.to_answer({**raw, "conf_threshold": round(thr, 4)})
    return prob.status(a) if a is not None else None


def features_a(prob, line):
    ans, raw = line.get("answer"), line.get("raw") or {}
    if ans is None or not isinstance(raw.get("boxes"), list):
        return {"group": "error", "flips": 0, "near": 0, "odd": [], "status": None}
    thr = float(raw.get("conf_threshold", 0.25))
    st = prob.status(ans)
    flips = 0
    for d in (0.05, 0.10):
        for t in (thr - d, thr + d):
            if 0.10 <= t <= 0.90 and _status_at(prob, raw, t) != st:
                flips += 1
    near = sum(1 for b in raw["boxes"] if abs(float(b.get("conf", 0)) - thr) <= 0.05)
    odd = []
    for k, mx in PLAUSIBLE_MAX.get(prob.ID, {}).items():
        if int(ans.get(k, 0)) > mx:
            odd.append(f"{k}>{mx}")
    if prob.ID in NEVER_EMPTY and sum(int(v) for v in ans.values() if isinstance(v, (int, float))) == 0:
        odd.append("no box")
    group = "flip+odd" if flips and odd else "flip" if flips else "odd" if odd else "stable"
    return {"group": group, "flips": flips, "near": near, "odd": odd, "status": st}


# ------------------------------------------------------------------ track B
def conf_of(prob, line):
    from ai.problems import trackb
    ans = line.get("answer")
    if ans is None:
        return None
    if "p_pct" in ans and ans.get("label") in ("damaged", "undamaged"):        # 06: p_pct -> conf_pct
        return int(ans["p_pct"]) if ans["label"] == "damaged" else 100 - int(ans["p_pct"])
    if "conf_pct" in ans:
        return int(ans["conf_pct"])
    return trackb.conf_pct(line.get("raw") or {}, prob.MAIN_FIELD)


def features_b(prob, line):
    c = conf_of(prob, line)
    if c is None:
        return {"group": "error", "conf": None}
    for lo, hi in CONF_BINS:
        if lo <= c < hi:
            return {"group": f"conf{lo}-{hi - 1 if hi <= 100 else 100}", "conf": c}
    return {"group": "conf99-100", "conf": c}


def prior_b(feat):
    if feat["group"] == "error":
        return 1.0
    return min(0.95, (100 - feat["conf"]) / 100 + 0.05)


# ------------------------------------------------------------------ ranking
def features(prob, line):
    return features_a(prob, line) if prob.TRACK == "A" else features_b(prob, line)


def calibrate(prob, val_rows):
    """{group: (wrong, n)} on validation rows of the trained model that carry truth."""
    stats = {}
    for r in val_rows:
        if r.get("model") not in (None, "trained") or r.get("truth") is None:
            continue
        g = features(prob, r)["group"]
        w, n = stats.get(g, (0, 0))
        stats[g] = (w + is_wrong(prob, r.get("answer"), r["truth"]), n + 1)
    return stats


def p_wrong(prob, feat, cal):
    if feat["group"] == "error":
        return 1.0
    prior = PRIOR_A.get(feat["group"], 0.15) if prob.TRACK == "A" else prior_b(feat)
    if cal and feat["group"] in cal:
        w, n = cal[feat["group"]]
        return (w + 2 * prior) / (n + 2)       # smoothed toward the prior (2 pseudo rows)
    return prior


def label_of_answer(prob, ans):
    if ans is None:
        return "null"
    if prob.TRACK == "A":
        counts = " ".join(f"{k}{ans.get(k)}" for k in prob.COUNT_MAP)
        return f"{counts} {prob.status(ans)}"
    return " ".join(f"{k}={ans[k]}" for k in ans if k in ("label", "p_pct", "category", "conf_pct"))


def cause_hint(prob, feat, base_differs):
    if feat["group"] == "error":
        keys = ["error"]
    elif prob.TRACK == "A":
        keys = [k for k in ("flip", "odd") if k in feat["group"]] or ["stable"]
    else:
        keys = ["lowconf" if feat["conf"] < 80 else "highconf"]
    text = " · ".join(CAUSE_TH[k] for k in keys)
    return text


def rank(prob, pred_rows, base_rows=None, val_rows=None):
    cal = calibrate(prob, val_rows) if val_rows else {}
    base = {r["id"]: r for r in (base_rows or []) if r.get("model", "baseline") == "baseline"}
    out = []
    for r in pred_rows:
        if r.get("model") not in (None, "trained"):
            continue
        feat = features(prob, r)
        b = base.get(r["id"])
        base_label = label_of_answer(prob, b.get("answer")) if b else None
        mine = label_of_answer(prob, r.get("answer"))
        if prob.TRACK == "A":
            differs = b is not None and (b.get("answer") is None or r.get("answer") is None
                                         or prob.status(b["answer"]) != prob.status(r["answer"]))
        else:
            f = prob.MAIN_FIELD
            differs = b is not None and ((b.get("answer") or {}).get(f) != (r.get("answer") or {}).get(f))
        p = p_wrong(prob, feat, cal)
        tie = (0.01 * feat.get("flips", 0) + 0.005 * feat.get("near", 0) + 0.02 * differs
               + (0.01 * (100 - feat["conf"]) / 100 if feat.get("conf") is not None else 0))
        sig = [feat["group"]] + feat.get("odd", []) + (["baseline differs"] if differs else [])
        score = 2.0 if feat["group"] == "error" else min(p + tie, 1.99)   # a null answer is certainly wrong: first
        out.append({"id": r["id"], "p_wrong": round(p, 4), "score": round(score, 6), "group": feat["group"],
                    "answer": r.get("answer"), "answer_text": mine, "baseline_text": base_label,
                    "error": r.get("error"), "signals": sig, "cause_hint": cause_hint(prob, feat, differs),
                    "conf": feat.get("conf"), "flips": feat.get("flips"), "near": feat.get("near")})
    out.sort(key=lambda d: (-d["score"], d["id"]))
    for i, d in enumerate(out, 1):
        d["rank"] = i
    return out, cal


def need_wrong(k):
    """fewest really-wrong ids among k picks that still meets >= 80 % (integer math: 5 * w >= 4 * k)."""
    return -(-4 * k // 5)


def p_at_least(ps, m):
    """P(at least m of independent events with chances ps happen), exact DP."""
    dist = [1.0]
    for p in ps:
        nxt = [0.0] * (len(dist) + 1)
        for i, q in enumerate(dist):
            nxt[i] += q * (1 - p)
            nxt[i + 1] += q * p
        dist = nxt
    return sum(dist[m:])


def choose_k(ranked, min_n=3, max_n=10):
    """k in [min_n, max_n] (capped by len(ranked)) with the highest P(>= 80 % of the top k wrong); tie -> larger k."""
    hi = min(max_n, len(ranked))
    lo = min(min_n, hi)
    best = (lo, -1.0)
    for k in range(lo, hi + 1):
        p = p_at_least([min(1.0, d["p_wrong"]) for d in ranked[:k]], need_wrong(k))
        if p >= best[1] - 1e-9:
            best = (k, p)
    return best if best[1] >= 0 else (hi, 0.0)


# ------------------------------------------------------------------ contact sheet
COLORS = [(230, 80, 60), (60, 140, 230), (60, 190, 90), (240, 180, 40), (170, 90, 220), (40, 200, 200)]


def _tile(prob, item, line, path, w=320):
    from PIL import Image, ImageDraw
    cap_h = 46
    if path is None:
        img = Image.new("RGB", (w, w * 3 // 4), (90, 90, 90))
        ImageDraw.Draw(img).text((10, 10), "no image file", fill=(255, 255, 255))
        scale = w / 640                                   # boxes are in pixels of the original (640 wide here)
    else:
        img = Image.open(path).convert("RGB")
        scale = w / img.width
        img = img.resize((w, max(1, round(img.height * scale))))
    d = ImageDraw.Draw(img)
    raw = (line or {}).get("raw") or {}
    if prob.TRACK == "A" and isinstance(raw.get("boxes"), list):
        thr = float(raw.get("conf_threshold", 0.25))
        names = list(prob.COUNT_MAP.values())
        for b in raw["boxes"]:
            x1, y1, x2, y2 = [v * scale for v in b["xyxy"]]
            counted = float(b["conf"]) >= thr
            col = COLORS[names.index(b["cls"]) % len(COLORS)] if b["cls"] in names else (200, 200, 200)
            d.rectangle([x1, y1, x2, y2], outline=col if counted else (150, 150, 150), width=2 if counted else 1)
            if abs(float(b["conf"]) - thr) <= 0.05:
                d.text((x1 + 2, y1 + 1), f"{b['conf']:.2f}", fill=(255, 255, 0))
    tile = Image.new("RGB", (w, img.height + cap_h), (20, 20, 20))
    tile.paste(img, (0, 0))
    td = ImageDraw.Draw(tile)
    td.text((4, img.height + 3), f"#{item['rank']} {item['id']}  p_wrong~{item['p_wrong']:.2f}", fill=(255, 255, 255))
    td.text((4, img.height + 17), f"trained: {item['answer_text']}"[:52], fill=(255, 210, 120))
    td.text((4, img.height + 31), f"base: {item['baseline_text'] or '-'}"[:52], fill=(170, 200, 255))
    return tile


def contact_sheet(prob, items, lines_by_id, hidden_dir, out_path, cols=5):
    from PIL import Image
    from ai.eval.run_eval import find_file
    tiles = []
    for it in items:
        path = None
        if hidden_dir:
            try:
                path = find_file(hidden_dir, it["id"])
            except FileNotFoundError:
                path = None
        tiles.append(_tile(prob, it, lines_by_id.get(it["id"]), path))
    if not tiles:
        return None
    tw, th = max(t.width for t in tiles), max(t.height for t in tiles)
    rows = (len(tiles) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * tw + (cols + 1) * 4, rows * th + (rows + 1) * 4), (0, 0, 0))
    for i, t in enumerate(tiles):
        sheet.paste(t, (4 + (i % cols) * (tw + 4), 4 + (i // cols) * (th + 4)))
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    return out_path


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--problem", default=None, help="09 · 06 · 07 · 02 (default env PROBLEM)")
    ap.add_argument("--pred", required=True, help="results/quality/predictions.jsonl (trained)")
    ap.add_argument("--baseline", help="results/quality/baseline_predictions.jsonl (tie-break only)")
    ap.add_argument("--val", help="results/train/val_predictions.jsonl (with truth: measures each signal group)")
    ap.add_argument("--hidden", help="hidden_eval/ folder (images for the contact sheet)")
    ap.add_argument("--n", type=int, default=10, help="most ids to pick (rubric M4b: at most 10)")
    ap.add_argument("--min-n", type=int, default=3, help="fewest ids to pick (rubric M4b: at least 3)")
    ap.add_argument("--out-json", default="m4b.json")
    ap.add_argument("--sheet", help="contact sheet PNG (default: next to --out-json)")
    ap.add_argument("--sheet-n", type=int, default=20, help="tiles on the sheet (picks + reserves)")
    a = ap.parse_args(argv)
    prob = get_problem(a.problem)
    pred = read_jsonl(a.pred)
    ranked, cal = rank(prob, pred, read_jsonl(a.baseline) if a.baseline else None,
                       read_jsonl(a.val) if a.val else None)
    k, p_pass = choose_k(ranked, a.min_n, a.n)
    picks = ranked[:k]
    expected = round(sum(d["p_wrong"] for d in picks), 2)
    out = {"problem": prob.ID, "n": k, "p_pass_80pct": round(p_pass, 4), "source": a.pred, "calibrated_on_val": bool(cal),
           "val_groups": {g: {"wrong": w, "n": n} for g, (w, n) in sorted(cal.items())},
           "expected_wrong_in_picks": expected, "picks": picks, "reserves": ranked[k:k + 20]}
    Path(a.out_json).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out_json).write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    sheet = a.sheet or str(Path(a.out_json).with_suffix(".png"))
    by_id = {r["id"]: r for r in pred}
    try:
        contact_sheet(prob, ranked[:a.sheet_n], by_id, a.hidden, sheet)
    except ImportError:
        warn("Pillow missing: no contact sheet (pip install pillow, or run on the box / in the container)")
        sheet = None
    print(f"{a.out_json}: {len(picks)} picks · expected wrong ≈ {expected} of {len(picks)} · "
          f"P(>= 80% wrong) ≈ {p_pass:.2f} · calibrated on val: {bool(cal)} · sheet {sheet}", file=sys.stderr)
    if picks and expected < need_wrong(len(picks)):
        warn(f"expected wrong {expected} < {need_wrong(len(picks))} of {len(picks)}: look at the sheet, "
             "swap picks that look right for reserves")
    if not cal:
        warn("no --val: chances are fixed priors, not measured")
    return out


if __name__ == "__main__":
    main()
