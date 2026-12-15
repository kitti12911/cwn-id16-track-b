"""Problem 02 · VoiceOfCustomer (track B, text): Thai customer message sentiment (ref/problems/02_voice_of_customer.md).

raw.text = {"label": "neg"} · main field `label` · answer = {"label", "conf_pct"}. Same as web/problems/p02.ts.
Truth uses {"label": ...}. The same SYSTEM_PROMPT is used to train, to evaluate and to load-test.
"""
from . import trackb

ID = "02"
NAME = "VoiceOfCustomer"
TRACK = "B"
ITEM_KIND = "text"
HIDDEN_COUNT = 200
RED_BELOW_TENTHS = 600
BASE_MODEL = "Qwen/Qwen3-4B-Instruct-2507"
MAIN_FIELD = "label"
MAX_TOKENS = 16
MAX_CHARS = 500
LABELS = ["pos", "neu", "neg", "q"]
CATEGORY_TO_LABEL = {0: "pos", 1: "neu", 2: "neg", 3: "q"}   # wisesight_sentiment `category`
SLO = {"ttft_p95_ms": 2000, "speed_p5_tps": 15.0, "error_rate_pct_lt": 1}
MAIN_METRIC = "macro_f1"

# identical to web/problems/p02.ts SYSTEM_PROMPT (the web sends it in gpu mode; train, eval and loadgen use it too)
SYSTEM_PROMPT = "\n".join([
    "You classify one Thai customer message from social media.",
    'Answer with exactly one JSON object and nothing else: {"label": "<pos|neu|neg|q>"}',
    "pos = positive · neu = neutral · neg = negative / complaint · q = a question.",
])


def prepare_text(text):
    """Trim, then keep the first 500 characters (code points), both when training and when measuring."""
    return str(text).strip()[:MAX_CHARS]


def load_item(path):
    with open(path, encoding="utf-8") as f:
        return prepare_text(f.read())


def build_messages(item, image_size=None):
    return [{"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prepare_text(item)}]


def target_text(truth):
    """Assistant reply used as the training target."""
    return '{"label": "%s"}' % truth["label"]


def to_answer(raw):
    if not isinstance(raw, dict):
        return None
    obj = trackb.parse_object(raw.get("text"))
    if obj is None or not isinstance(obj.get(MAIN_FIELD), str):
        return None
    conf = trackb.conf_pct(raw, MAIN_FIELD)
    if conf is None:
        return None
    return {"label": obj[MAIN_FIELD].strip().lower(), "conf_pct": conf}


# ------------------------------------------------------------------ data prep (training harness, ai/train/train_lora.py)
# §2 of the problem file: pythainlp/wisesight_sentiment · train = sorted(Random(SEED).sample(range(21628), 8000))
# of split `train` · val = sorted(Random(SEED).sample(range(2404), 800)) of split `validation` (a fresh Random(SEED)
# for each) · split `test` is never loaded · texts cut to 500 characters before use · row numbers go to split.json.
DATASET = {"source": "huggingface", "name": "pythainlp/wisesight_sentiment", "license": "CC0"}
SPLIT_ROWS = {"train": 21628, "validation": 2404}
TRAIN_SIZE, VAL_SIZE = 8000, 800


def select_rows(seed):
    import random
    return (sorted(random.Random(seed).sample(range(SPLIT_ROWS["train"]), TRAIN_SIZE)),
            sorted(random.Random(seed).sample(range(SPLIT_ROWS["validation"]), VAL_SIZE)))


def _row(ds, i, prefix):
    from .data import sha256_text
    ex = ds[int(i)]
    raw = ex.get("texts", ex.get("text"))
    cat = ex["category"]
    text = prepare_text(raw)
    return {"id": f"{prefix}_{int(i):05d}", "row": int(i), "text": text, "sha256": sha256_text(text),
            "truth": {"label": CATEGORY_TO_LABEL[int(cat)]}}


def prepare_data(data_dir, seed, limits=None, results_dir=None, download_ok=True):
    """Rows of §2 -> <data_dir>/train.jsonl · val.jsonl ({id,row,text,sha256,truth}); returns split.json lists.
    limits=(n_train, n_val) keeps the first n selected rows (dry run)."""
    from pathlib import Path
    from .data import check_sizes, load_hf, read_jsonl, write_jsonl
    data_dir = Path(data_dir).expanduser()
    tr_rows, va_rows = select_rows(seed)
    if limits:
        tr_rows, va_rows = tr_rows[:limits[0]], va_rows[:limits[1]]
    ftr, fva = data_dir / "train.jsonl", data_dir / "val.jsonl"
    ok = ftr.exists() and fva.exists() and \
        [r["row"] for r in read_jsonl(ftr)] == tr_rows and [r["row"] for r in read_jsonl(fva)] == va_rows
    if not ok:
        if not download_ok:
            raise SystemExit(f"no prepared data in {data_dir}")
        train_ds = load_hf(DATASET["name"], "train", SPLIT_ROWS["train"])
        val_ds = load_hf(DATASET["name"], "validation", SPLIT_ROWS["validation"])
        write_jsonl(ftr, [_row(train_ds, i, "train") for i in tr_rows])
        write_jsonl(fva, [_row(val_ds, i, "val") for i in va_rows])
    train, val = read_jsonl(ftr), read_jsonl(fva)
    check_sizes("02", len(train), len(val), TRAIN_SIZE, VAL_SIZE, bool(limits))
    return {"train": [{"id": r["id"], "sha256": r["sha256"], "row": r["row"]} for r in train],
            "val": [{"id": r["id"], "sha256": r["sha256"], "row": r["row"], "text": r["text"], "truth": r["truth"]}
                    for r in val],
            "val_dir": None}


def load_rows(data_dir, split):
    """'train' | 'val' rows written by prepare_data."""
    from pathlib import Path
    from .data import read_jsonl
    return read_jsonl(Path(data_dir).expanduser() / f"{split}.jsonl")


def train_example(row, image_size=None, labels_path=None):
    """(OpenAI-format messages, assistant target text): the same prompt as eval / loadgen / the web."""
    return build_messages(row["text"]), target_text(row["truth"])
