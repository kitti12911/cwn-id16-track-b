"""results/cost.md (E1 · K12 · rubric E1a) from vast_billing.csv + vast_instance_end.json (one per machine).

Brief L847: table of instance id · label · GPU model · price per hour · start and end (UTC) · GPU cost · disk cost ·
transfer cost · TOTAL (USD, 2–4 decimals) · a machine that failed to start or was deleted on the way gets its own row.
K12: the total must be within 1 % of the instance's rows in vast_billing.csv, so the total is the SUM of those rows
(never a recomputation). GPU / disk / transfer come from the CSV rows when their description says so, else they are
estimates from the instance JSON rates (marked "≈").

    python -m ai.report.cost_md --billing evidence/live/vast_billing.csv \
        --instance evidence/live/vast_instance_end.json --empty evidence/live/instances_empty.txt \
        --out hw/results/cost.md
The billing CSV layout of Vast.ai is not fixed here: rows are matched by the instance id (or --match text) in any
cell, the amount column is the first header with amount/cost/total/charge (or --amount-col).
"""
import argparse
import re
import sys
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.report.common import read_csv, read_json, table, warn, write_out  # noqa: E402

KIND_RE = [("gpu", re.compile(r"gpu|compute|instance charge|rental|runtime", re.I)),
           ("disk", re.compile(r"disk|storage|volume", re.I)),
           ("transfer", re.compile(r"bandwidth|internet|network|transfer|download|upload|inet", re.I))]
AMOUNT_HDR = re.compile(r"amount|cost|total|charge|price|usd", re.I)


def money(s):
    """'$1,234.5678' / '-0.12' / '(0.12)' -> Decimal, None when not a number."""
    if s is None:
        return None
    t = str(s).strip().replace(",", "").replace("$", "").replace("USD", "").strip()
    neg = t.startswith("(") and t.endswith(")")
    t = t.strip("()")
    try:
        d = Decimal(t)
    except InvalidOperation:
        return None
    return -d if neg else d


def amount_column(rows, explicit=None):
    if explicit:
        return explicit
    if not rows:
        return None
    for h in rows[0]:
        if h and AMOUNT_HDR.search(h) and any(money(r.get(h)) is not None for r in rows):
            return h
    return None


def match_rows(rows, needles):
    needles = [str(n) for n in needles if n]
    out = []
    for r in rows:
        cells = " | ".join(str(v) for v in r.values() if v is not None)
        if any(re.search(rf"(?<![0-9A-Za-z]){re.escape(n)}(?![0-9A-Za-z])", cells) for n in needles):
            out.append(r)
    return out


def kind_of(row, amount_col):
    text = " ".join(str(v) for k, v in row.items() if k != amount_col and v)
    for kind, rx in KIND_RE:
        if rx.search(text):
            return kind
    return "other"


def iso(ts):
    if ts in (None, ""):
        return None
    if isinstance(ts, (int, float)):
        return datetime.fromtimestamp(float(ts), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return str(ts)


def empty_time(path):
    if not path or not Path(path).exists():
        return None
    first = Path(path).read_text().splitlines()[0]
    m = re.search(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z", first)
    return m.group(0) if m else None


def fmt(d, digits=4):
    return "-" if d is None else f"{d.quantize(Decimal(1).scaleb(-digits))}"


def instance_row(inst, billing, amount_col, extra_match, end_utc):
    iid = str(inst.get("id"))
    rows = match_rows(billing, [iid] + list(extra_match or []))
    amounts = [(kind_of(r, amount_col), money(r.get(amount_col))) for r in rows]
    amounts = [(k, a) for k, a in amounts if a is not None]
    total = sum((a for _, a in amounts), Decimal(0))
    if amounts and total < 0:              # some exports write charges as negative debits
        total, amounts = -total, [(k, -a) for k, a in amounts]
    by_kind = {}
    for k, a in amounts:
        by_kind[k] = by_kind.get(k, Decimal(0)) + a
    start = iso(inst.get("start_date"))
    dur_h = None
    if inst.get("duration") is not None:
        dur_h = Decimal(str(inst["duration"])) / 3600
    est = {}
    if dur_h is not None:
        if inst.get("dph_base") is not None:
            est["gpu"] = Decimal(str(inst["dph_base"])) * dur_h
        if inst.get("storage_total_cost") is not None:
            est["disk"] = Decimal(str(inst["storage_total_cost"])) * dur_h
    parts = {}
    for k in ("gpu", "disk", "transfer"):
        if k in by_kind:
            parts[k] = fmt(by_kind[k])
        elif k in est:
            parts[k] = "≈ " + fmt(est[k])
        else:
            parts[k] = "-"
    gpu = f"{inst.get('num_gpus', '?')}× {inst.get('gpu_name', '-')}"
    price = inst.get("dph_total")
    return {"id": iid, "label": inst.get("label") or "-", "gpu": gpu,
            "price": fmt(Decimal(str(price))) if price is not None else "-",
            "start": start or "-", "end": iso(inst.get("captured_utc")) or end_utc or "-",
            "parts": parts, "total": total if amounts else None, "n_rows": len(amounts),
            "other": by_kind.get("other"), "hours": dur_h}


def build(billing_path, instances, empty=None, amount_col=None, match=None, ceiling=None):
    billing = read_csv(billing_path)
    col = amount_column(billing, amount_col)
    if col is None:
        raise SystemExit(f"{billing_path}: no amount column found (pass --amount-col; headers: {list(billing[0]) if billing else []})")
    end_utc = empty_time(empty)
    rows, grand = [], Decimal(0)
    L = ["# cost · ค่าใช้จ่ายการเช่า GPU", ""]
    for inst in instances:
        r = instance_row(inst, billing, col, match, end_utc)
        if r["total"] is None:
            warn(f"instance {r['id']}: no row in {billing_path} matches its id (pass --match with the text the CSV uses)")
        else:
            grand += r["total"]
        rows.append([f"`{r['id']}`", f"`{r['label']}`", r["gpu"], r["price"], r["start"], r["end"],
                     r["parts"]["gpu"], r["parts"]["disk"], r["parts"]["transfer"],
                     f"**{fmt(r['total'])}**" if r["total"] is not None else "ไม่พบในบิล"])
    L.append(table(["instance id", "ป้ายเครื่อง", "รุ่น GPU", "ราคาต่อชั่วโมง (USD)", "เวลาเริ่ม (UTC)", "เวลาจบ (UTC)",
                    "ค่า GPU (USD)", "ค่า disk (USD)", "ค่ารับส่งข้อมูล (USD)", "ยอดรวม (USD)"], rows, "llllllrrrr"))
    L += ["", f"**ยอดรวมทั้งหมด: {fmt(grand)} USD**", "",
          f"- ยอดรวมของแต่ละเครื่อง = ผลรวมคอลัมน์ `{col}` ของแถวใน `vast_billing.csv` ที่มี instance id นั้น "
          "(K12: ต่างจากบิลไม่เกิน 1%)",
          "- ค่าที่มี ≈ เป็นค่าประมาณจากอัตราใน `vast_instance_end.json` (`dph_base` / `storage_total_cost` × `duration`) "
          "เพราะบิลไม่แยกประเภทนั้น · ยอดรวมใช้ตัวเลขจากบิลเท่านั้น"]
    if end_utc:
        L.append(f"- เวลาจบ = `captured_utc` ของ `vast_instance_end.json` (เก็บก่อนลบเครื่อง) · ยืนยันว่าลบแล้วใน "
                 f"`instances_empty.txt` เวลา {end_utc}")
    if ceiling:
        L.append(f"- เทียบเพดานงบ: {fmt(grand)} / {ceiling} USD")
    return "\n".join(L) + "\n", grand


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--billing", required=True, help="evidence/live/vast_billing.csv")
    ap.add_argument("--instance", action="append", required=True,
                    help="vast_instance_end.json (repeat for a machine that failed or was deleted on the way)")
    ap.add_argument("--empty", help="evidence/live/instances_empty.txt (end time = its first line)")
    ap.add_argument("--amount-col", help="CSV column with the USD amount (default: guessed from the header)")
    ap.add_argument("--match", action="append", help="extra text that marks this instance's CSV rows")
    ap.add_argument("--ceiling", help="budget ceiling in USD to print next to the total")
    ap.add_argument("--out", default="-", help="results/cost.md path or '-'")
    a = ap.parse_args(argv)
    insts = [read_json(p) for p in a.instance]
    text, _ = build(a.billing, insts, a.empty, a.amount_col, a.match, a.ceiling)
    write_out(a.out, text)
    return text


if __name__ == "__main__":
    main()
