"""K6 guard for problem 06 (brief K6): split.json may share no item with the hidden set or with the forbidden ranks
(1-400 and 2,651+ of each label, problem 06 §2). The checker decides by sha256 of the image file.

Fails closed (owner decision after run 1): a missing or empty split file, hidden folder or forbidden folder is a FAIL,
so is a split entry that is not a JSON object, an item without a valid sha256 or with a rank outside train
401-2,400 / val 2,401-2,650. run_16b.sh trains through ai.box.train_k6, which runs `check` inside the train process on
the split.json train_lora just wrote, before the model loads or any step runs.

    python -m ai.box.k6 forbidden --data-dir ~/hw/data/06          # writes <data-dir>/forbidden/<row>.jpg + forbidden.jsonl
    python -m ai.box.k6 check --split ~/hw/results/train/split.json --hidden ~/hidden_eval \
        --forbidden ~/hw/data/06/forbidden                          # exit 0 = K6 OK, 1 = FAIL

Prints counts and ids only (never image bytes). The forbidden images stay outside ~/hw/results (not watched).
"""
import argparse
import csv
import hashlib
import json
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

IMAGE_EXT = (".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff")
TRAIN_RANKS, VAL_RANKS = (401, 2400), (2401, 2650)          # = ai.problems.p06 (checked in ai/tests/test_box_guards.py)


def _is_sha(v):
    return isinstance(v, str) and len(v) == 64 and all(c in "0123456789abcdefABCDEF" for c in v)


def _sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def image_hashes(folder):
    """sha256 -> file name for every image under folder (recursive); {} when the folder is missing."""
    d = Path(folder).expanduser()
    if not d.is_dir():
        return {}
    return {_sha(p): p.name for p in sorted(d.rglob("*")) if p.is_file() and p.suffix.lower() in IMAGE_EXT}


def check(split, hidden, forbidden, train_ranks=TRAIN_RANKS, val_ranks=VAL_RANKS):
    """-> dict with "ok" and every reason it is not ok (fail closed)."""
    fail = []
    split = Path(split).expanduser()
    s = {}
    if not split.is_file() or split.stat().st_size == 0:
        fail.append(f"split file missing or empty: {split}")
    else:
        try:
            s = json.loads(split.read_text(encoding="utf-8"))
        except ValueError as e:
            fail.append(f"split file is not JSON: {e}")
    parts = {k: s.get(k) if isinstance(s, dict) else None for k in ("train", "val")}
    for k, v in parts.items():
        if not isinstance(v, list) or not v:
            fail.append(f"split.json '{k}' missing or empty")
    entries = [(k, i, x) for k, v in parts.items() if isinstance(v, list) for i, x in enumerate(v)]
    not_obj = [f"{k}[{i}]" for k, i, x in entries if not isinstance(x, dict)]      # unchecked entry = FAIL
    items = [(k, x) for k, _, x in entries if isinstance(x, dict)]
    no_sha = [x.get("id") for _, x in items if not _is_sha(x.get("sha256"))]
    bad_rank = []
    for k, x in items:
        lo, hi = train_ranks if k == "train" else val_ranks
        r = x.get("rank")
        if isinstance(r, bool) or not isinstance(r, int) or not lo <= r <= hi:
            bad_rank.append(f"{k}:{x.get('id')}:rank={r}")
    mine = {x["sha256"].lower(): str(x.get("id")) for _, x in items if _is_sha(x.get("sha256"))}
    ids = {str(x.get("id")) for _, x in items}

    hidden = Path(hidden).expanduser()
    hid = image_hashes(hidden)
    manifest = hidden / "manifest.csv"
    rows = list(csv.DictReader(open(manifest, newline="", encoding="utf-8"))) if manifest.is_file() else []
    if not hid:
        fail.append(f"hidden (test) folder missing or has no images: {hidden}")
    if not rows:
        fail.append(f"hidden manifest.csv missing or empty: {manifest}")
    hid.update({r["sha256"].lower(): r.get("id", "?") for r in rows if r.get("sha256")})

    forbidden = Path(forbidden).expanduser()
    forb = image_hashes(forbidden)
    if not forb:
        fail.append(f"forbidden folder missing or has no images: {forbidden}")
    forb_ids = {p.stem for p in forbidden.iterdir() if p.suffix.lower() in IMAGE_EXT} if forbidden.is_dir() else set()

    over_hidden = sorted(f"{mine[h]}={hid[h]}" for h in mine.keys() & hid.keys())
    over_forb = sorted(f"{mine[h]}={forb[h]}" for h in mine.keys() & forb.keys())
    over_forb_id = sorted(ids & forb_ids)
    if not_obj:
        fail.append(f"{len(not_obj)} split entries are not JSON objects (cannot be checked)")
    if no_sha:
        fail.append(f"{len(no_sha)} split items without a valid sha256")
    if bad_rank:
        fail.append(f"{len(bad_rank)} split items outside the allowed ranks")
    if over_hidden:
        fail.append(f"{len(over_hidden)} split items share a sha256 with the hidden set")
    if over_forb or over_forb_id:
        fail.append(f"{len(over_forb)} split items share a sha256 and {len(over_forb_id)} a row id with the "
                    "forbidden ranks")
    return {"ok": not fail, "fail": fail, "split_items": len(items), "train": len(parts["train"] or []),
            "val": len(parts["val"] or []), "hidden_hashes": len(hid), "forbidden_hashes": len(forb),
            "not_object": not_obj[:10], "no_sha256": no_sha[:10], "bad_rank": bad_rank[:10], "overlap_hidden": over_hidden[:20],
            "overlap_forbidden": over_forb[:20], "overlap_forbidden_id": over_forb_id[:20],
            "split_sha256": _sha(split) if split.is_file() else None}


def forbidden_entries(labels):
    """labels per dataset row (file order) -> [(row, label_name, rank)] of the forbidden ranks (p06 §2)."""
    from ai.problems import p06
    rank, out = {}, []
    for row, lab in enumerate(labels):
        name = p06.LABEL_OF[lab]
        rank[name] = rank.get(name, 0) + 1
        k = rank[name]
        if not (TRAIN_RANKS[0] <= k <= TRAIN_RANKS[1] or VAL_RANKS[0] <= k <= VAL_RANKS[1]):
            out.append((row, name, k))
    return out


def write_forbidden(data_dir, ds=None):
    """Save the original bytes of every forbidden-rank row to <data_dir>/forbidden/ (same code as the train rows)."""
    from ai.problems import p06
    from ai.problems.data import load_hf, write_jsonl
    data_dir = Path(data_dir).expanduser()
    out, listing = data_dir / "forbidden", data_dir / "forbidden.jsonl"
    if ds is None:
        ds = load_hf(p06.DATASET["name"], "train", p06.SPLIT_ROWS["train"])
        try:
            from datasets import Image as HFImage
            ds = ds.cast_column("image", HFImage(decode=False))
        except ImportError:
            pass
    entries = forbidden_entries(p06._labels(ds))
    if not entries:
        raise SystemExit("no forbidden rows found: the dataset is not the one of problem 06 §2")
    out.mkdir(parents=True, exist_ok=True)
    rows = [p06._save_row(ds, e, out) for e in entries]
    write_jsonl(listing, [{k: r[k] for k in ("id", "row", "rank", "sha256")} for r in rows])
    return len(rows)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("forbidden")
    f.add_argument("--data-dir", required=True)
    c = sub.add_parser("check")
    c.add_argument("--split", required=True)
    c.add_argument("--hidden", required=True)
    c.add_argument("--forbidden", required=True)
    a = ap.parse_args(argv)
    if a.cmd == "forbidden":
        n = write_forbidden(a.data_dir)
        print(f"forbidden ranks: {n} images in {Path(a.data_dir).expanduser() / 'forbidden'}")
        return 0
    r = check(a.split, a.hidden, a.forbidden)
    print(json.dumps(r, ensure_ascii=False))
    print("K6", "OK" if r["ok"] else "FAIL: " + " · ".join(r["fail"]))
    return 0 if r["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
