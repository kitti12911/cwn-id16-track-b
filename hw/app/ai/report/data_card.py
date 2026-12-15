"""DATA-CARD.md (M1 · rubric M1a) from split.json: train / validation counts per class or label, checked against the
problem file. Track A also counts the train boxes per class from the dataset's YOLO labels (--dataset-dir).

    python -m ai.report.data_card --problem 09 --split results/train/split.json --dataset-dir ~/data/bccd-ouzjz-2 \
        --train-config results/train/train-config.json --out hw/results/train/DATA-CARD.md

Run it where the data is (the box for --dataset-dir), but write OUTSIDE ~/hw/results (e.g. ~/DATA-CARD.md) and copy
it into the repo: a file in ~/hw/results enters heartbeat and can never be edited after.
"""
import argparse
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.problems import get_problem  # noqa: E402
from ai.report.common import read_json, table, warn, write_out  # noqa: E402

# Text of each problem file §2 (split rule), so the card says where the numbers come from.
SPLIT_RULE = {
    "09": "Training Set ทั้งหมด 255 ภาพ · Validation Set ทั้งหมด 73 ภาพ · ไม่ใช้ Test Set (36 ภาพ) ในการเทรน "
          "เลือก checkpoint หรือเลือก `conf_threshold` (โจทย์ 09 §2)",
    "06": "ให้ลำดับแยกตาม `label` ตามลำดับในไฟล์ · train = ลำดับ 401–2,400 ของแต่ละ `label` (4,000 ภาพ) · "
          "validation = ลำดับ 2,401–2,650 ของแต่ละ `label` (500 ภาพ) · ไม่ใช้ลำดับ 1–400 และ 2,651 ขึ้นไป (โจทย์ 06 §2)",
}


def class_names(ds_dir):
    import yaml
    data = yaml.safe_load((Path(ds_dir) / "data.yaml").read_text())
    names = data["names"]
    return [names[k] for k in sorted(names)] if isinstance(names, dict) else list(names)


def yolo_counts(ds_dir, split, ids, count_map):
    """Boxes per answer key over the label files of `ids` in <ds_dir>/<split>/labels (names win over numbers)."""
    names = class_names(ds_dir)
    tot = {k: 0 for k in count_map}
    with_any = {k: 0 for k in count_map}
    missing = 0
    for iid in ids:
        lp = Path(ds_dir) / split / "labels" / f"{iid}.txt"
        if not lp.exists():
            missing += 1
            continue
        per = {k: 0 for k in count_map}
        for line in lp.read_text().splitlines():
            if line.strip():
                cls = names[int(line.split()[0])]
                for k, name in count_map.items():
                    if name == cls:
                        per[k] += 1
        for k in count_map:
            tot[k] += per[k]
            with_any[k] += per[k] > 0
    return tot, with_any, missing


def truth_counts(entries, keys):
    tot = {k: 0 for k in keys}
    with_any = {k: 0 for k in keys}
    for e in entries:
        t = e.get("truth") or {}
        for k in keys:
            v = int(t.get(k, 0) or 0)
            tot[k] += v
            with_any[k] += v > 0
    return tot, with_any


def label_of(e):
    if "label" in e:
        return e["label"]
    t = e.get("truth")
    return t.get("label") if isinstance(t, dict) else None


def card_track_a(prob, split, dataset_dir):
    keys = list(prob.COUNT_MAP)
    names = [prob.COUNT_MAP[k] for k in keys]
    rows, notes = [], []
    tr_ids = [str(e["id"]) for e in split["train"]]
    va_tot, va_any = truth_counts(split["val"], keys)
    if dataset_dir:
        tr_tot, tr_any, miss = yolo_counts(dataset_dir, "train", tr_ids, prob.COUNT_MAP)
        if miss:
            notes.append(f"train: {miss} images have no label file (counted as 0 boxes)")
    else:
        tr_tot = tr_any = None
        warn("no --dataset-dir: train boxes per class are unknown (M1a wants train counts per class)")
    for split_name, n, tot, anyc in (("train", len(tr_ids), tr_tot, tr_any),
                                     ("validation", len(split["val"]), va_tot, va_any)):
        cells = [f"{tot[k]} ({anyc[k]})" if tot else "—" for k in keys]
        rows.append([split_name, n, *cells])
    header = ["split", "images", *[f"`{n}` boxes (images with ≥ 1)" for n in names]]
    out = [table(header, rows, "lr" + "r" * len(keys))]
    # status distribution of the validation truth (R1–R4 + G7 of the problem file)
    if hasattr(prob, "status"):
        dist = {}
        for e in split["val"]:
            s = prob.status(e["truth"])
            dist[s] = dist.get(s, 0) + 1
        order = [s for s in ("OK", "WARN", "ALERT", "INVALID") if s in dist]
        out += ["", "สถานะจากเฉลยของ validation (กติกา R1–R4 และ G7 ของโจทย์):", "",
                table(["status", *order], [["images", *[dist[s] for s in order]]], "l" + "r" * len(order))]
    names_map = ", ".join(f"`{k}` = `{v}`" for k, v in prob.COUNT_MAP.items())
    out += ["", f"การจับคู่คลาส: {names_map} (นับตาม **ชื่อคลาส** ใน `data.yaml` ไม่ใช่เลขคลาส)"]
    return out, notes


def card_track_b(prob, split):
    labels = list(getattr(prob, "LABELS", []))
    rows, notes = [], []
    for split_name, entries in (("train", split["train"]), ("validation", split["val"])):
        per = {}
        unknown = 0
        for e in entries:
            lab = label_of(e)
            if lab is None:
                unknown += 1
            else:
                per[lab] = per.get(lab, 0) + 1
        for lab in per:
            if lab not in labels:
                labels.append(lab)
        cells = [per.get(lab, 0) if not unknown else "—" for lab in labels]
        if unknown:
            notes.append(f"{split_name}: {unknown} entries of split.json carry no label")
        rows.append([split_name, len(entries), *cells])
    out = [table(["split", "items", *[f"`{lab}`" for lab in labels]], rows, "lr" + "r" * len(labels))]
    # 06: ranks per label must be exactly 401–2,400 (train) and 2,401–2,650 (val)
    if hasattr(prob, "TRAIN_RANKS"):
        for split_name, entries, (lo, hi) in (("train", split["train"], prob.TRAIN_RANKS),
                                             ("validation", split["val"], prob.VAL_RANKS)):
            for lab in labels:
                ranks = sorted(int(e["rank"]) for e in entries if label_of(e) == lab and "rank" in e)
                if ranks != list(range(lo, hi + 1)):
                    notes.append(f"{split_name} `{lab}`: ranks are not exactly {lo}–{hi}")
        out += ["", f"ลำดับต่อ `label` ใน `split.json` (ช่อง `rank`): train {prob.TRAIN_RANKS[0]}–{prob.TRAIN_RANKS[1]} · "
                f"validation {prob.VAL_RANKS[0]}–{prob.VAL_RANKS[1]} · `id` = เลขแถวของ Dataset (เริ่ม 0)"]
    if hasattr(prob, "SUMMARY_TEMPLATES"):
        from ai.problems import trackb
        out += ["", "## ข้อความ `summary_th` เป้าหมาย (สร้างเอง)", "",
                "Dataset มีแค่ภาพกับ `label` จึงสร้าง `summary_th` เป้าหมายของชุดเทรนจาก `label` ด้วยข้อความแม่แบบ "
                f"{len(next(iter(prob.SUMMARY_TEMPLATES.values())))} แบบต่อ `label`: แถวที่ r ของ Dataset ใช้แม่แบบที่ "
                "`r mod 4` (โค้ด `ai/problems/p06.py` `SUMMARY_TEMPLATES` / `summary_target`) · คุณภาพของ `summary_th` "
                "ไม่คิดเป็นตัวชี้วัด (โจทย์ §6)"]
        for lab, temps in prob.SUMMARY_TEMPLATES.items():
            out += ["", f"### `{lab}`", ""]
            out += [f"{i}. `{t}` ({trackb.text_len(t)} ตัวอักษร)" for i, t in enumerate(temps)]
    return out, notes


def build(problem, split, train_config=None, dataset_dir=None):
    prob = get_problem(problem)
    tc = train_config or {}
    ds = split.get("dataset") or getattr(prob, "DATASET", {}) or {}
    tag = tc.get("tag") or "-"
    want = (getattr(prob, "TRAIN_SIZE", None), getattr(prob, "VAL_SIZE", None))
    got = (len(split["train"]), len(split["val"]))
    lines = [f"# DATA-CARD · {prob.NAME} (โจทย์ {prob.ID}) · `{tag}`", ""]
    src = ds.get("name") or "/".join(str(ds.get(k)) for k in ("workspace", "project", "version") if ds.get(k))
    lines += [f"- **Dataset:** `{src}` ({ds.get('source', '-')}) · สัญญาอนุญาต {ds.get('license', '-')}",
              f"- **การแบ่ง:** {SPLIT_RULE.get(prob.ID, 'ตามไฟล์โจทย์ §2')}",
              f"- **จำนวนรวม:** train {got[0]} · validation {got[1]} · ไฟล์โจทย์กำหนด train {want[0]} · validation "
              f"{want[1]} → **{'ตรง' if got == want else 'ไม่ตรง'}**",
              "- **sha256:** ของทุกรายการอยู่ใน `split.json` (" + ("sha256 ของไฟล์ภาพต้นฉบับ" if prob.ITEM_KIND == "image"
                                                                else "sha256 ของข้อความ UTF-8 หลังตัดช่องว่างหัวท้าย") + ")"]
    if tc.get("seed") is not None:
        lines.append(f"- **seed:** `{tc['seed']}` (สูตรจาก nonce) · ใช้ตอนเทรน การแบ่งข้อมูลของโจทย์นี้ตายตัว")
    lines += ["", "## จำนวนต่อ split", ""]
    body, notes = card_track_a(prob, split, dataset_dir) if prob.TRACK == "A" else card_track_b(prob, split)
    lines += body
    if got != want:
        notes.insert(0, f"counts train {got[0]} · val {got[1]} differ from the problem file {want[0]} · {want[1]}")
    if notes:
        lines += ["", "## หมายเหตุจากเครื่องมือ", ""] + [f"- {n}" for n in notes]
        for n in notes:
            warn(n)
    return "\n".join(lines) + "\n"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--problem", default=None, help="09 · 06 · 07 · 02 · 04 (default env PROBLEM)")
    ap.add_argument("--split", required=True, help="results/train/split.json")
    ap.add_argument("--train-config", help="results/train/train-config.json (tag, seed)")
    ap.add_argument("--dataset-dir", help="track A: dataset folder with data.yaml + train/labels (train box counts)")
    ap.add_argument("--out", default="-", help="DATA-CARD.md path ('-' prints)")
    ap.add_argument("--allow-box", action="store_true", help="allow writing inside ~/hw/results on the box")
    a = ap.parse_args(argv)
    text = build(a.problem, read_json(a.split), read_json(a.train_config) if a.train_config else None,
                 a.dataset_dir)
    write_out(a.out, text, a.allow_box)
    return text


if __name__ == "__main__":
    main()
