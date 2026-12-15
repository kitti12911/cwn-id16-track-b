"""COMPARE.md (M4 · rubric M4a, M4b, M4c) from the raw files: validation metrics of baseline vs trained (recomputed
with ai/eval/metrics.py, the problem file's rounding), hidden-set completeness, the 3-10 picked wrong ids (from
ai.report.pick_wrong) and the overfitting check with numbers of >= 2 epochs from train-log.csv and val-log.csv.

    python -m ai.report.compare_md --problem 09 --train-dir hw/results/train --quality-dir hw/results/quality \
        --picks m4b.json --out hw/results/train/COMPARE.md

Goes to results/train/COMPARE.md (brief L866). Run on the Mac on the copied results. Lines in <!-- --> are notes to
you: fix the M4b causes after looking at the contact sheet (rubric: "ดูด้วยตา"), then delete the notes.
"""
import argparse
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.eval import metrics  # noqa: E402
from ai.problems import get_problem  # noqa: E402
from ai.report.common import (QUALITY, diff, fixed, gpu_group, metric_decimals, num, read_csv,  # noqa: E402
                              read_json, read_jsonl, table, warn, write_out)

SKIP_KEYS = {"n", "tp", "fp", "fn", "tn", "agree", "per_class", "hits"}


# ------------------------------------------------------------------ M4a
def section_m4a(prob, val_rows):
    rule = QUALITY.get(prob.ID, {})
    main = getattr(prob, "MAIN_METRIC", rule.get("metric"))
    res = metrics.by_model(prob.ID, val_rows)
    b, t = res.get("baseline", {}).get("metrics"), res.get("trained", {}).get("metrics")
    out = ["## 1. ตัวชี้วัดบน Validation (M4a)", ""]
    if not b or not t:
        warn("val_predictions.jsonl needs rows of both models with truth")
        out += ["<!-- TODO: val_predictions.jsonl has no baseline or no trained rows with truth -->", ""]
        return out, None
    n_b, n_t = res["baseline"]["lines"], res["trained"]["lines"]
    out += [f"คำนวณซ้ำจาก `results/train/val_predictions.jsonl` ({n_b + n_t} บรรทัด: {n_b} `baseline` + {n_t} "
            f"`trained`) ด้วยสูตรและการปัดของโจทย์ §6 (`ai/eval/metrics.py`) · `answer` เป็น `null` นับเป็นผิด", ""]
    keys = [main] + [k for k in t if k not in SKIP_KEYS and k != main]
    rows = []
    for k in keys:
        name = f"**`{k}`** (ตัวชี้วัดหลัก)" if k == main else f"`{k}`"
        bv, tv = b.get(k), t.get(k)
        bt, tt = fixed(bv, metric_decimals(k)), fixed(tv, metric_decimals(k))   # §6 decimals: 0.72 -> 0.720
        if k == main:
            bt, tt = f"**{bt}**", f"**{tt}**"
        rows.append([name, bt, tt, diff(tv, bv, metric_decimals(k))])
    out.append(table(["ตัวชี้วัด", "Baseline", "Trained", "ส่วนต่าง (Trained − Baseline)"], rows, "lrrr"))
    counts = []
    for model, m in (("baseline", b), ("trained", t)):
        c = [f"{k} {m[k]}" for k in ("n", "agree", "tp", "fp", "fn", "tn") if k in m]
        counts.append(f"`{model}`: " + " · ".join(c))
    out += ["", "- จำนวนที่ใช้คำนวณ: " + " · ".join(counts)]
    if rule:
        gain = diff(t.get(main), b.get(main), metric_decimals(main))
        out.append(f"- เกณฑ์ของโจทย์ §7 (วัดบนชุดวัดผลลับโดย `hw_checker`): `{main}` ของโมเดลที่เทรน ≥ {rule['target']} "
                   f"และมากกว่า Baseline ≥ {rule['min_gain']} · บน validation ได้ {fixed(t.get(main), metric_decimals(main))} "
                   f"และส่วนต่าง {gain}")
    return out, {"baseline": b, "trained": t, "main": main}


# ------------------------------------------------------------------ hidden set (no truth: completeness only)
def section_hidden(prob, quality_dir):
    q = Path(quality_dir)
    manifest = q / "manifest.csv"
    ids = [r["id"] for r in read_csv(manifest)] if manifest.exists() else None
    out = ["## 2. ชุดวัดผลลับ: ความครบของไฟล์ (ไม่มีเฉลย)", ""]
    if ids is None:
        warn(f"{manifest} missing (brief L458: commit manifest.csv into results/quality/)")
    rows = []
    for name in ("baseline_predictions.jsonl", "predictions.jsonl"):
        p = q / name
        if not p.exists():
            rows.append([f"`{name}`", "ไม่มีไฟล์", "", "", "", "", ""])
            continue
        lines = read_jsonl(p)
        got = [r.get("id") for r in lines]
        groups = [gpu_group(r.get("x_upstream")) for r in lines]
        g0, g1 = groups.count(0), groups.count(1)
        share = f"{g0 * 100 / len(lines):.1f}% / {g1 * 100 / len(lines):.1f}%" if lines else "-"
        missing = len(set(ids) - set(got)) if ids is not None else "?"
        rows.append([f"`{name}`", len(lines), len(set(got)), missing,
                     sum(1 for r in lines if r.get("answer") is None), sum(1 for r in lines if r.get("error")), share])
    out.append(table(["ไฟล์", "บรรทัด", "id ไม่ซ้ำ", "id ที่ขาด", "answer null", "error", "GPU 0 / GPU 1"],
                     rows, "lrrrrrr"))
    out += ["", f"- `manifest.csv`: {f'{len(ids)} รายการ' if ids is not None else 'ไม่มีไฟล์'} · ไฟล์โจทย์กำหนด "
            f"{getattr(prob, 'HIDDEN_COUNT', '?')} รายการ · คะแนนบนชุดนี้ `hw_checker` คำนวณจากเฉลยลับ (ผู้สอนแจ้งกลับ)",
            "- บรรทัดที่ `answer` เป็น `null` นับเป็นตอบผิด ไม่ตัดทิ้งและไม่ส่งซ้ำ · K8 ต้องการแต่ละกลุ่ม GPU ≥ 20%"]
    return out


# ------------------------------------------------------------------ M4b
def section_m4b(prob, picks):
    out = ["## 3. รายการของชุดวัดผลลับที่โมเดลที่เทรนตอบผิด (M4b · ไม่เกิน 10 รายการ อย่างน้อย 3)", ""]
    if not picks:
        warn("no --picks: M4b section left as TODO (run python -m ai.report.pick_wrong first)")
        return out + ["<!-- TODO: run python -m ai.report.pick_wrong, look at the contact sheet, then rerun with "
                      "--picks m4b.json -->", ""]
    items = picks["picks"][:10]
    out += ["<!-- NOTE: causes below are the picker's first guess. Look at every image on the contact sheet, fix the "
            "cause column, swap ids that look right for reserves in m4b.json, then delete this note. -->", "",
            "เลือกจาก `results/quality/predictions.jsonl` โดยดูภาพทีละรายการ · "
            "จัดกลุ่มตามสาเหตุ:", ""]
    groups = {}
    for it in items:
        groups.setdefault(it["cause_hint"], []).append(it)
    rows, k = [], 0
    for gi, (cause, its) in enumerate(groups.items(), 1):
        for it in its:
            k += 1
            rows.append([k, f"`{it['id']}`", f"{gi}. {cause}", f"`{it['answer_text']}`",
                         f"`{it['baseline_text']}`" if it.get("baseline_text") else "-", ", ".join(it["signals"])])
    out.append(table(["#", "`id`", "กลุ่มสาเหตุ", "โมเดลที่เทรนตอบ", "Baseline ตอบ", "สัญญาณที่พบ"], rows, "rlllll"))
    out += ["", "สรุปกลุ่มสาเหตุ: " + " · ".join(f"กลุ่ม {i} = {len(v)} รายการ" for i, v in
                                                enumerate(groups.values(), 1))]
    return out


# ------------------------------------------------------------------ M4c
def epoch_table(train_log, val_log):
    """[(epoch, mean train_loss, last train_loss, val_loss, val_metric)] for epochs present in val-log.csv."""
    per = {}
    for r in train_log:
        try:
            e = int(float(r["epoch"]))
            per.setdefault(e, []).append(float(r["train_loss"]))
        except (KeyError, ValueError):
            continue
    rows = []
    for r in val_log:
        try:
            e = int(float(r["epoch"]))
        except (KeyError, ValueError):
            continue
        tl = per.get(e, [])
        vl = float(r["val_loss"]) if r.get("val_loss") not in (None, "") else None
        vm = float(r["val_metric"]) if r.get("val_metric") not in (None, "") else None
        rows.append((e, sum(tl) / len(tl) if tl else None, tl[-1] if tl else None, vl, vm))
    return rows


def f4(x):
    return "-" if x is None else f"{x:.4f}"


def section_m4c(train_log, val_log, train_config):
    out = ["## 4. Overfitting (M4c) · อ้างตัวเลขจาก `train-log.csv` และ `val-log.csv`", ""]
    rows = epoch_table(train_log, val_log)
    have = [r for r in rows if r[3] is not None and r[1] is not None]
    if len(have) < 2:
        warn(f"val-log.csv has {len(have)} epoch(s) with val_loss: M4c needs train_loss and val_loss of >= 2 epochs")
        return out + [f"<!-- TODO: val-log.csv has {len(have)} epoch(s) with val_loss; M4c needs >= 2 epochs -->", ""]
    best = min(have, key=lambda r: r[3])
    first, last = have[0], have[-1]
    best_metric = max((r for r in have if r[4] is not None), key=lambda r: r[4], default=None)
    shown = rows if len(rows) <= 20 else [r for r in rows if r in (first, best, last, best_metric)
                                          or r[0] % max(1, len(rows) // 10) == 0]
    tab = []
    for r in shown:
        mark = []
        if r is best:
            mark.append("val_loss ต่ำสุด")
        if best_metric is not None and r is best_metric:
            mark.append("val_metric สูงสุด")
        tab.append([r[0], f4(r[1]), f4(r[3]), f4(r[4]), " · ".join(mark)])
    out.append("`train_loss` = ค่าเฉลี่ยของทุก step ใน epoch นั้น (`train-log.csv`) · `val_loss` และ `val_metric` จาก "
               "`val-log.csv`:")
    out += ["", table(["epoch", "train_loss (เฉลี่ย)", "val_loss", "val_metric", "หมายเหตุ"], tab, "rrrrl"), ""]
    pct = (lambda a, b: f"{(b - a) * 100 / a:+.1f}%" if a else "n/a")
    if last is not best and last[3] > best[3] * 1.02 and last[1] < best[1]:
        verdict = (f"**พบ Overfitting หลัง epoch {best[0]}**: จาก epoch {best[0]} ถึง epoch {last[0]} `train_loss` ลดจาก "
                   f"{f4(best[1])} เหลือ {f4(last[1])} ({pct(best[1], last[1])}) แต่ `val_loss` เพิ่มจาก {f4(best[3])} "
                   f"เป็น {f4(last[3])} ({pct(best[3], last[3])})")
        recs = [f"เลือก checkpoint ใกล้ epoch {best[0]} (val_loss ต่ำสุด) หรือเปิด early stopping",
                "เพิ่ม augmentation / regularization หรือลดจำนวน epoch ให้จบใกล้จุดที่ val_loss ต่ำสุด"]
    elif last is best:
        g0, g1 = first[3] - first[1], last[3] - last[1]
        gap = (f"ช่องว่าง val_loss − train_loss {'แคบลง' if g1 <= g0 else 'กว้างขึ้น'}จาก {f4(g0)} เป็น {f4(g1)}")
        verdict = (f"**ยังไม่พบ Overfitting**: `val_loss` ยังลดถึง epoch สุดท้าย จาก {f4(first[3])} (epoch {first[0]}) "
                   f"เป็น {f4(last[3])} (epoch {last[0]}) ขณะที่ `train_loss` ลดจาก {f4(first[1])} เป็น {f4(last[1])} · "
                   f"{gap}")
        recs = ["เทรนต่ออีกหลาย epoch (ภายในงบ 60 นาที) เพราะ val_loss ยังลดลง",
                "ทดลอง learning rate หรือขนาดภาพที่ต่างไปบน validation"]
    else:
        verdict = (f"**ไม่พบ Overfitting ชัดเจน**: `val_loss` ต่ำสุด {f4(best[3])} ที่ epoch {best[0]} และ epoch สุดท้าย "
                   f"{last[0]} เป็น {f4(last[3])} ({pct(best[3], last[3])}, ไม่เกิน 2%) ขณะที่ `train_loss` จาก "
                   f"{f4(first[1])} (epoch {first[0]}) เป็น {f4(last[1])}")
        recs = [f"เทียบ checkpoint ของ epoch {best[0]} กับ epoch สุดท้ายบน validation ก่อนเลือก",
                "เพิ่มข้อมูลหรือ augmentation ถ้าต้องการตัวชี้วัดสูงขึ้น"]
    sel = (train_config or {}).get("selected_checkpoint")
    out += [f"ข้อสรุป: {verdict}" + (f" · checkpoint ที่เลือก: {sel}" if sel else ""), "", "สิ่งที่ควรทำต่อ:", ""]
    out += [f"{i}. {r}" for i, r in enumerate(recs, 1)]
    return out


def build(problem, train_dir, quality_dir=None, picks=None, val_path=None):
    prob = get_problem(problem)
    td = Path(train_dir)
    tc = read_json(td / "train-config.json", {}) or {}
    tag = tc.get("tag", "-")
    val_rows = read_jsonl(val_path or td / "val_predictions.jsonl")
    lines = [f"# COMPARE · {prob.NAME} (โจทย์ {prob.ID}) · `{tag}`", ""]
    meta = [f"base model `{tc.get('base_model', getattr(prob, 'BASE_MODEL', '-'))}`", f"method `{tc.get('method', '-')}`"]
    for k in ("conf_threshold", "image_size", "lora_rank", "epochs", "seed"):
        if tc.get(k) is not None:
            meta.append(f"`{k}` = {num(tc[k])}")
    lines += ["- " + " · ".join(meta),
              "- Baseline = " + ("`baseline.pt` (จบ epoch 3 ของการเทรนเดียวกัน)" if prob.TRACK == "A"
                                 else "โมเดลตั้งต้นไม่ใส่ adapter (prompt · ขนาดภาพ · temperature 0 · max_tokens ชุดเดียวกัน)"),
              ""]
    m4a, _ = section_m4a(prob, val_rows)
    lines += m4a + [""]
    if quality_dir:
        lines += section_hidden(prob, quality_dir) + [""]
    lines += section_m4b(prob, picks) + [""]
    lines += section_m4c(read_csv(td / "train-log.csv"), read_csv(td / "val-log.csv"), tc)
    return "\n".join(lines) + "\n"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--problem", default=None, help="09 · 06 · 07 · 02 · 04 (default env PROBLEM)")
    ap.add_argument("--train-dir", required=True, help="results/train (val_predictions.jsonl, train-log.csv, ...)")
    ap.add_argument("--val", help="val_predictions.jsonl (default <train-dir>/val_predictions.jsonl)")
    ap.add_argument("--quality-dir", help="results/quality (completeness of the hidden-set files)")
    ap.add_argument("--picks", help="m4b.json from python -m ai.report.pick_wrong")
    ap.add_argument("--out", default="-", help="COMPARE.md path (results/train/COMPARE.md) or '-'")
    ap.add_argument("--allow-box", action="store_true", help="allow writing inside ~/hw/results on the box")
    a = ap.parse_args(argv)
    text = build(a.problem, a.train_dir, a.quality_dir, read_json(a.picks) if a.picks else None, a.val)
    write_out(a.out, text, a.allow_box)
    return text


if __name__ == "__main__":
    main()
