"""Problem 06 · StormEye (track B, image): damaged / undamaged building + Thai summary (ref/problems/06_stormeye.md).

raw.text = {"label","summary_th"} · main field `label` (conf_pct) ·
answer = {"label","p_pct","summary_len"} with p_pct = conf_pct (damaged) or 100 - conf_pct (undamaged).
Same as web/problems/p06.ts. Truth uses {"label"}. status() = R1–R4 + G7 of §5 with the image numbers S, W, P
(image_stats: the same count as the web's lib/pixels.ts, parity test in ai/tests/test_answers.py).

Image size: one size everywhere (web dispatcher, run_eval, loadgen, training) = the ORIGINAL file (128 × 128 JPG).
The Qwen3-VL processor upscales small images itself (its min_pixels) in training and in vLLM alike, so no
--image-size is used for this problem: build_messages refuses one.
"""
import hashlib
import json
from pathlib import Path

from . import trackb
from .p04 import image_data_url

ID = "06"
NAME = "StormEye"
TRACK = "B"
ITEM_KIND = "image"
HIDDEN_COUNT = 200
RED_BELOW_TENTHS = 500
BASE_MODEL = "Qwen/Qwen3-VL-2B-Instruct"
MAIN_FIELD = "label"
MAX_TOKENS = 128
SLO = {"ttft_p95_ms": 2000, "speed_p5_tps": 15.0, "error_rate_pct_lt": 1}
MAIN_METRIC = "f1_damaged"
LABELS = ("damaged", "undamaged")
BRIGHT_MIN = 230                                   # §4: cloud pixel = R >= 230 and G >= 230 and B >= 230
IMAGE_SIZE = None                                  # original image everywhere (see the module docstring)
# §4 schema: summary_len = code points of summary_th after trimming both ends, 0–2,000 (longer -> 2,000). The trim set
# is the web's String.prototype.trim set, written out: str.strip() would also trim U+001C–U+001F / U+0085 and keep
# U+FEFF (parity test in ai/tests/test_answers.py).
SUMMARY_LEN_MAX = 2000
TRIM_CHARS = ("\t\n\v\f\r \u00a0\u1680" + "".join(map(chr, range(0x2000, 0x200B)))
              + "\u2028\u2029\u202f\u205f\u3000\ufeff")

# same text as web/problems/p06.ts SYSTEM_PROMPT / USER_TEXT (parity test)
SYSTEM_PROMPT = "\n".join([
    "You assess one satellite image of buildings taken after a hurricane.",
    "Answer with exactly one JSON object and nothing else, fields in this order:",
    '{"label": "...", "summary_th": "..."}',
    "label: damaged (buildings are damaged or flooded) or undamaged (buildings are not damaged).",
    "summary_th: one short sentence in Thai that describes what the image shows.",
])
USER_TEXT = "Assess this satellite image and answer with the JSON object."


def load_item(path):
    return Path(path).read_bytes()


def build_messages(item, image_size=None, labels_path=None):
    if image_size:
        raise SystemExit("problem 06 sends the original image everywhere (web, eval, loadgen, training): "
                         "drop --image-size (the Qwen3-VL processor upscales small images itself)")
    return [{"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": [
                {"type": "image_url", "image_url": {"url": image_data_url(item)}},
                {"type": "text", "text": USER_TEXT}]}]


def summary_len(s):
    """Same as web p06 summaryLen."""
    return min(SUMMARY_LEN_MAX, len(s.strip(TRIM_CHARS)))


def to_answer(raw):
    """Same as web p06 toAnswer: JSON not readable or label not exactly damaged / undamaged -> None (ERROR)."""
    if not isinstance(raw, dict):
        return None
    obj = trackb.parse_object(raw.get("text"))
    if obj is None:
        return None
    label = obj.get(MAIN_FIELD)
    if label not in LABELS:
        return None
    conf = trackb.conf_pct(raw, MAIN_FIELD)
    if conf is None:
        return None
    summary = obj.get("summary_th")
    return {"label": label, "p_pct": conf if label == "damaged" else 100 - conf,
            "summary_len": summary_len(summary) if isinstance(summary, str) else 0}


def image_stats(data):
    """{"width","height","bright","pixels"} of an image file (bytes), the numbers of §4 (S = min(width, height),
    W = bright, P = pixels), or None when Pillow cannot read it or it is a JPEG that is not gray / RGB (CMYK).
    Same rules as the web (lib/rules/image.ts + lib/pixels.ts): colour values only (alpha ignored), 16-bit samples
    by their high byte, palette by its colours."""
    import io
    try:
        from PIL import Image, ImageChops
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception:
        return None
    if img.format == "JPEG" and img.mode not in ("L", "RGB"):
        return None                                      # CMYK / YCCK JPEG: rejected, as the web (lib/pixels.ts)
    w, h = img.size
    if img.mode in ("I;16", "I;16B", "I;16L", "I"):       # 16-bit gray: high byte (Pillow's RGB convert clips)
        values = getattr(img, "get_flattened_data", img.getdata)()   # Pillow >= 12.1 renamed getdata
        bright = sum(1 for v in values if (int(v) >> 8) >= BRIGHT_MIN)
        return {"width": w, "height": h, "bright": bright, "pixels": w * h}
    rgb = img.convert("RGB")
    r, g, b = rgb.split()
    low = ImageChops.darker(ImageChops.darker(r, g), b)  # min channel >= 230  <=>  all three >= 230
    bright = sum(low.histogram()[BRIGHT_MIN:])
    return {"width": w, "height": h, "bright": bright, "pixels": w * h}


def status(answer, stats):
    """R1–R4 + G7 (web p06 rules): stats from image_stats(); None stats (unreadable) -> INVALID; None answer -> None."""
    if answer is None:
        return None
    p = int(answer.get("p_pct", 0))
    found = {"OK"}
    if 40 <= p <= 69:
        found.add("WARN")                                    # R1
    elif p >= 70:
        found.add("ALERT")
    if 35 <= p <= 65:
        found.add("WARN")                                    # R2
    if stats is None or stats["bright"] * 100 > 60 * stats["pixels"]:
        found.add("INVALID")                                 # R3
    if stats is None or min(stats["width"], stats["height"]) < 100:
        found.add("INVALID")                                 # R4
    for s in ("INVALID", "ALERT", "WARN", "OK"):
        if s in found:
            return s


# ------------------------------------------------------------------ data prep (training harness, ai/train/train_lora.py)
# §2 of the problem file: jonathan-roberts1/Satellite-Images-of-Hurricane-Damage, only split `train` (10,000 rows) ·
# label 0 = damaged, 1 = undamaged · rank the rows PER LABEL in file order (first row of a label = rank 1) ·
# train = ranks 401–2,400 of each label (4,000) · val = ranks 2,401–2,650 of each label (500) · ranks 1–400 and
# 2,651+ are never used · seed not used (fixed ranks) · split.json ids = dataset row numbers (0-based HF index).
DATASET = {"source": "huggingface", "name": "jonathan-roberts1/Satellite-Images-of-Hurricane-Damage",
           "license": "CC BY 4.0"}
SPLIT_ROWS = {"train": 10000}
LABEL_OF = {0: "damaged", 1: "undamaged"}
TRAIN_RANKS, VAL_RANKS = (401, 2400), (2401, 2650)
TRAIN_SIZE, VAL_SIZE = 4000, 500

# §2 "Dataset ไม่มีข้อความสรุป": made-up summary_th targets, 4 templates per label. Row r uses template r % 4.
# The DATA-CARD.md cites this list.
SUMMARY_TEMPLATES = {
    "damaged": [
        "อาคารในภาพได้รับความเสียหายหรือมีน้ำท่วมรอบอาคาร",
        "พบน้ำท่วมขังรอบอาคารและบริเวณใกล้เคียง",
        "หลังคาและพื้นที่รอบอาคารมีร่องรอยความเสียหายจากพายุ",
        "พื้นที่นี้มีอาคารเสียหายหรือถูกน้ำท่วม ควรส่งทีมไปตรวจ",
    ],
    "undamaged": [
        "อาคารในภาพอยู่ในสภาพปกติ ไม่พบความเสียหาย",
        "ไม่พบน้ำท่วมหรือความเสียหายบริเวณอาคาร",
        "หลังคาและพื้นที่รอบอาคารดูปกติหลังพายุ",
        "อาคารในพื้นที่นี้ไม่เสียหาย ยังไม่ต้องส่งทีม",
    ],
}


def summary_target(label, row):
    t = SUMMARY_TEMPLATES[label]
    return t[int(row) % len(t)]


def target_text(truth_label, summary):
    """Assistant reply used as the training target: the §4 object, fields in order."""
    return json.dumps({"label": truth_label, "summary_th": summary}, ensure_ascii=False)


def select_rows(labels):
    """labels = dataset label per row (file order) -> (train rows, val rows), each sorted by row number.
    Each entry is (row, label_name, rank); rank counts from 1 per label (§2)."""
    rank = {}
    train, val = [], []
    for row, lab in enumerate(labels):
        if isinstance(lab, bool) or lab not in LABEL_OF:
            raise SystemExit(f"row {row}: label {lab!r} is not 0 / 1 (§2)")
        name = LABEL_OF[lab]
        rank[name] = rank.get(name, 0) + 1
        k = rank[name]
        if TRAIN_RANKS[0] <= k <= TRAIN_RANKS[1]:
            train.append((row, name, k))
        elif VAL_RANKS[0] <= k <= VAL_RANKS[1]:
            val.append((row, name, k))
    for name in LABEL_OF.values():
        if rank.get(name, 0) < VAL_RANKS[1]:
            raise SystemExit(f"label {name} has {rank.get(name, 0)} rows, §2 needs >= {VAL_RANKS[1]}")
    return train, val


def _save_row(ds, entry, img_dir):
    from .data import sha256_bytes
    row, label, rank = entry
    ex = ds[int(row)]
    im = ex["image"]
    data = im.get("bytes") if isinstance(im, dict) else None
    if data is None and isinstance(im, dict) and im.get("path"):
        data = Path(im["path"]).read_bytes()
    if data is None:                                    # decoded PIL image (older datasets): re-encode as JPEG
        import io
        buf = io.BytesIO()
        im.convert("RGB").save(buf, format="JPEG", quality=95)
        data = buf.getvalue()
    ext = ".png" if data[:8] == b"\x89PNG\r\n\x1a\n" else ".jpg"
    path = Path(img_dir) / (f"{int(row)}{ext}")
    path.write_bytes(data)
    return {"id": str(int(row)), "row": int(row), "rank": rank, "path": str(path), "sha256": sha256_bytes(data),
            "truth": {"label": label}, "summary_th": summary_target(label, row)}


def _labels(ds):
    if hasattr(ds, "column_names") and "label" in ds.column_names:
        return list(ds["label"])
    return [ds[i]["label"] for i in range(len(ds))]


def prompt_md(image_size=None):
    """results/train/prompt.md (§10): the one prompt + message format used by baseline, trained and loadgen."""
    sha = hashlib.sha256(SYSTEM_PROMPT.encode("utf-8")).hexdigest()
    user = json.dumps([{"type": "image_url", "image_url": {"url": "data:image/jpeg;base64,<original image bytes>"}},
                       {"type": "text", "text": USER_TEXT}], ensure_ascii=False, indent=2)
    return "\n".join([
        "# StormEye (problem 06) · prompt",
        "",
        "One prompt for the Baseline (base model, no adapter), the trained LoRA and the serving benchmark",
        "(web dispatcher, `ai/eval/run_eval.py`, `ai/loadgen/loadgen.py`, `ai/train/train_lora.py`).",
        "",
        f"- Model: `{BASE_MODEL}` (baseline = served as `baseline`, trained = LoRA served as `trained`)",
        f"- Decoding: `temperature = 0` · `max_tokens = {MAX_TOKENS}` · `logprobs = true` · `top_logprobs = 1`",
        f"- Main field: `{MAIN_FIELD}` (conf_pct from its token logprobs) · p_pct = conf_pct (damaged) or "
        "100 − conf_pct (undamaged)",
        f"- image_size: {image_size or 'original file (128 × 128), no resize'} · the Qwen3-VL processor scales "
        "small images up itself (same in training and vLLM)",
        f"- System prompt SHA-256: `{sha}`",
        "",
        "## System prompt",
        "",
        "```text",
        SYSTEM_PROMPT,
        "```",
        "",
        "## User message",
        "",
        "```json",
        user,
        "```",
        "",
        "## Expected reply",
        "",
        "```json",
        '{"label": "damaged", "summary_th": "..."}',
        "```",
        "",
    ])


def prepare_data(data_dir, seed=None, limits=None, results_dir=None, download_ok=True):
    """Rows of §2 -> <data_dir>/images/<row>.jpg + train.jsonl · val.jsonl (+ prompt.md into results_dir).
    Seed not used (fixed ranks). limits=(n_train, n_val) keeps the first n rows of each (dry run)."""
    from .data import check_sizes, load_hf, read_jsonl, write_jsonl
    data_dir = Path(data_dir).expanduser()
    ftr, fva = data_dir / "train.jsonl", data_dir / "val.jsonl"
    want = (min(limits[0], TRAIN_SIZE), min(limits[1], VAL_SIZE)) if limits else (TRAIN_SIZE, VAL_SIZE)
    ok = ftr.exists() and fva.exists()
    if ok:                                                    # prepared before: enough rows for this run?
        train, val = read_jsonl(ftr), read_jsonl(fva)
        ok = len(train) >= want[0] and len(val) >= want[1] if limits else (len(train), len(val)) == want
    if not ok:
        if not download_ok:
            raise SystemExit(f"no prepared data in {data_dir}")
        ds = load_hf(DATASET["name"], "train", SPLIT_ROWS["train"])
        try:                                                  # keep the original JPEG bytes (sha256 of the file)
            from datasets import Image as HFImage
            ds = ds.cast_column("image", HFImage(decode=False))
        except ImportError:
            pass
        tr_rows, va_rows = select_rows(_labels(ds))
        if limits:
            tr_rows, va_rows = tr_rows[:limits[0]], va_rows[:limits[1]]
        img_dir = data_dir / "images"
        img_dir.mkdir(parents=True, exist_ok=True)
        write_jsonl(ftr, [_save_row(ds, e, img_dir) for e in tr_rows])
        write_jsonl(fva, [_save_row(ds, e, img_dir) for e in va_rows])
        train, val = read_jsonl(ftr), read_jsonl(fva)
    if limits:
        train, val = train[:limits[0]], val[:limits[1]]
    check_sizes("06", len(train), len(val), TRAIN_SIZE, VAL_SIZE, bool(limits))
    if results_dir:
        Path(results_dir).mkdir(parents=True, exist_ok=True)
        (Path(results_dir) / "prompt.md").write_text(prompt_md(), encoding="utf-8")
    keep = ("id", "sha256", "row", "rank")
    return {"train": [{**{k: r[k] for k in keep}, "label": r["truth"]["label"]} for r in train],
            "val": [{**{k: r[k] for k in keep}, "truth": r["truth"]} for r in val],
            "val_dir": str(data_dir / "images")}


def load_rows(data_dir, split):
    from .data import read_jsonl
    return read_jsonl(Path(data_dir).expanduser() / f"{split}.jsonl")


def train_example(row, image_size=None, labels_path=None):
    """(OpenAI-format messages, assistant target): the same messages eval / loadgen / the web send."""
    msgs = build_messages(Path(row["path"]).read_bytes(), image_size)
    return msgs, target_text(row["truth"]["label"], row.get("summary_th") or summary_target(row["truth"]["label"],
                                                                                              row["row"]))
