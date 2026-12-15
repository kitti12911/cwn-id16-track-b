"""Problem 04 · ShopSnap (track B, image): product category / gender / colour + description (ref/problems/04_shopsnap.md).

raw.text = {"category","gender","colour","description"} · main field `category` ·
answer = {"category","gender","colour","conf_pct","desc_len"}. Same as web/problems/p04.ts.
Truth uses {"category","gender","colour"} (masterCategory, gender, baseColour).
The system prompt lists the values found in the own training set (results/train/labels.json).
"""
import base64
import io
import json
import os
from pathlib import Path

from . import trackb

ID = "04"
NAME = "ShopSnap"
TRACK = "B"
ITEM_KIND = "image"
HIDDEN_COUNT = 200
RED_BELOW_TENTHS = 750
BASE_MODEL = "Qwen/Qwen3-VL-2B-Instruct"
MAIN_FIELD = "category"
MAX_TOKENS = 160
SLO = {"ttft_p95_ms": 2000, "speed_p5_tps": 15.0, "error_rate_pct_lt": 1}
MAIN_METRIC = "acc_mean"
LABELS_FILE = Path(os.environ.get("HW_LABELS", Path.home() / "hw" / "results" / "train" / "labels.json"))
USER_TEXT = "Describe this product as the JSON object."


def labels(path=None):
    """{"category": [...], "gender": [...], "colour": [...]} from labels.json, or empty lists."""
    p = Path(path or LABELS_FILE)
    if p.exists():
        d = json.loads(p.read_text())
        return {k: list(d.get(k, [])) for k in ("category", "gender", "colour")}
    return {"category": [], "gender": [], "colour": []}


DEFAULT_LABELS = {
    "category": ["Apparel", "Accessories", "Footwear", "Personal Care", "Free Items", "Sporting Goods", "Home"],
    "gender": ["Men", "Women", "Boys", "Girls", "Unisex"],
}


def system_prompt(labels_path=None):
    """Same text as web/problems/p04.ts SYSTEM_PROMPT; the lists come from labels.json when it exists."""
    lb = labels(labels_path)
    cats = lb["category"] or DEFAULT_LABELS["category"]
    gens = lb["gender"] or DEFAULT_LABELS["gender"]
    colour = (f"colour: one of {', '.join(lb['colour'])}." if lb["colour"] else
              "colour: the main colour name (e.g. Black, White, Navy Blue, Blue, Red, Pink, Grey, Brown, Green).")
    return "\n".join([
        "You describe one product photo from a fashion shop.",
        "Answer with exactly one JSON object and nothing else, fields in this order:",
        '{"category": "...", "gender": "...", "colour": "...", "description": "..."}',
        f"category: one of {', '.join(cats)}.",
        f"gender: one of {', '.join(gens)}.",
        colour,
        "description: one English sentence describing the product.",
    ])


def load_item(path):
    return Path(path).read_bytes()


def image_data_url(data, image_size=None):
    """Bytes -> data URL; with image_size, the short side is scaled up to image_size (needs Pillow)."""
    mime = "image/png" if data[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg"
    if image_size:
        from PIL import Image
        img = Image.open(io.BytesIO(data)).convert("RGB")
        k = image_size / min(img.size)
        img = img.resize((round(img.width * k), round(img.height * k)), Image.BICUBIC)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        data, mime = buf.getvalue(), "image/png"
    return f"data:{mime};base64,{base64.b64encode(data).decode()}"


def build_messages(item, image_size=None, labels_path=None):
    return [{"role": "system", "content": system_prompt(labels_path)},
            {"role": "user", "content": [
                {"type": "image_url", "image_url": {"url": image_data_url(item, image_size)}},
                {"type": "text", "text": USER_TEXT}]}]


def target_text(row):
    """Assistant reply used as the training target (row has category, gender, colour, description)."""
    return json.dumps({k: row[k] for k in ("category", "gender", "colour", "description")}, ensure_ascii=False)


def _s(v):
    return v.strip() if isinstance(v, str) else ""


def to_answer(raw):
    if not isinstance(raw, dict):
        return None
    obj = trackb.parse_object(raw.get("text"))
    if obj is None or not isinstance(obj.get(MAIN_FIELD), str):
        return None
    conf = trackb.conf_pct(raw, MAIN_FIELD)
    if conf is None:
        return None
    desc = obj.get("description")
    return {"category": _s(obj.get("category")), "gender": _s(obj.get("gender")),
            "colour": _s(obj.get("colour")), "conf_pct": conf,
            "desc_len": trackb.text_len(desc) if isinstance(desc, str) else 0}


# ------------------------------------------------------------------ data prep (training harness, ai/train/train_lora.py)
# §2 of the problem file: ashraq/fashion-product-images-small (split train, 44,072 rows) · train = rows 1,000–8,999
# (8,000) · val = rows 9,000–9,999 (1,000) · no other row is touched · truth = masterCategory / gender / baseColour ·
# training description = productDisplayName · labels.json = values found in the own training set.
DATASET = {"source": "huggingface", "name": "ashraq/fashion-product-images-small",
           "license": "see the dataset page (record it in DATA-CARD.md)"}
SPLIT_ROWS = {"train": 44072}
TRAIN_RANGE, VAL_RANGE = (1000, 9000), (9000, 10000)
TRAIN_SIZE, VAL_SIZE = 8000, 1000


def _clean(v):
    return v.strip() if isinstance(v, str) else ""


def _save_row(ds, i, prefix, img_dir):
    from .data import sha256_bytes
    ex = ds[int(i)]
    im = ex["image"]
    data = im.get("bytes") if isinstance(im, dict) else None
    if data is None and isinstance(im, dict) and im.get("path"):
        data = Path(im["path"]).read_bytes()
    if data is None:                                    # decoded PIL image (older datasets): re-encode as JPEG
        buf = io.BytesIO()
        im.convert("RGB").save(buf, format="JPEG", quality=95)
        data = buf.getvalue()
    ext = ".png" if data[:8] == b"\x89PNG\r\n\x1a\n" else ".jpg"
    rid = f"{prefix}_{int(i):05d}"
    path = Path(img_dir) / (rid + ext)
    path.write_bytes(data)
    return {"id": rid, "row": int(i), "path": str(path), "sha256": sha256_bytes(data),
            "truth": {"category": _clean(ex.get("masterCategory")), "gender": _clean(ex.get("gender")),
                      "colour": _clean(ex.get("baseColour"))},
            "description": _clean(ex.get("productDisplayName"))}


def collect_labels(rows):
    """labels.json content: sorted distinct non-empty values of the training rows."""
    out = {}
    for k in ("category", "gender", "colour"):
        out[k] = sorted({r["truth"][k] for r in rows if r["truth"][k]})
    return out


def prepare_data(data_dir, seed=None, limits=None, results_dir=None, download_ok=True):
    """Rows of §2 -> <data_dir>/images/<id>.jpg + train.jsonl · val.jsonl; labels.json into results_dir (and
    <data_dir>/labels.json). Seed not used (fixed row ranges). limits=(n_train, n_val) keeps the first n rows."""
    from .data import check_sizes, load_hf, read_jsonl, write_jsonl
    from ai.train.logging_cb import write_json
    data_dir = Path(data_dir).expanduser()
    tr_rows, va_rows = list(range(*TRAIN_RANGE)), list(range(*VAL_RANGE))
    if limits:
        tr_rows, va_rows = tr_rows[:limits[0]], va_rows[:limits[1]]
    ftr, fva = data_dir / "train.jsonl", data_dir / "val.jsonl"
    ok = ftr.exists() and fva.exists() and \
        [r["row"] for r in read_jsonl(ftr)] == tr_rows and [r["row"] for r in read_jsonl(fva)] == va_rows
    if not ok:
        if not download_ok:
            raise SystemExit(f"no prepared data in {data_dir}")
        ds = load_hf(DATASET["name"], "train", SPLIT_ROWS["train"])
        try:                                                  # keep the original JPEG bytes (sha256 of the file)
            from datasets import Image as HFImage
            ds = ds.cast_column("image", HFImage(decode=False))
        except ImportError:
            pass
        img_dir = data_dir / "images"
        img_dir.mkdir(parents=True, exist_ok=True)
        write_jsonl(ftr, [_save_row(ds, i, "train", img_dir) for i in tr_rows])
        write_jsonl(fva, [_save_row(ds, i, "val", img_dir) for i in va_rows])
    train, val = read_jsonl(ftr), read_jsonl(fva)
    check_sizes("04", len(train), len(val), TRAIN_SIZE, VAL_SIZE, bool(limits))
    lb = collect_labels(train)
    write_json(data_dir / "labels.json", lb)
    if results_dir:
        write_json(Path(results_dir) / "labels.json", lb)
    return {"train": [{"id": r["id"], "sha256": r["sha256"], "row": r["row"]} for r in train],
            "val": [{"id": r["id"], "sha256": r["sha256"], "row": r["row"], "truth": r["truth"]} for r in val],
            "val_dir": str(data_dir / "images"), "labels": lb}


def load_rows(data_dir, split):
    from .data import read_jsonl
    return read_jsonl(Path(data_dir).expanduser() / f"{split}.jsonl")


def train_example(row, image_size=None, labels_path=None):
    """(OpenAI-format messages, assistant target): the system prompt lists labels.json values, the image is sent
    as the same data URL eval / loadgen / the web send (scaled when image_size is set)."""
    msgs = build_messages(Path(row["path"]).read_bytes(), image_size, labels_path)
    target = target_text({**row["truth"], "description": row.get("description", "")})
    return msgs, target
