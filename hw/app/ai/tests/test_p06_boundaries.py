"""Problem 06 StormEye: one test per row of ref/problems/06_stormeye.md §5 edge table / §9 test cases and per row of
repo-16b hw/docs/TEST-DATA.md §2, on the Python side (ai/problems/p06.py: to_answer + image_stats + status).

Each row builds a real image with Pillow (PNG gray (128, 128, 128), top rows white (255, 255, 255)), counts S / W / P
with p06.image_stats and gets the status from a raw shaped like the mock reply (main-field tokens only, conf_pct
rule of the brief). Web parity of the same numbers: ai/tests/test_answers.py. Map: ADAPTER-06-CHECK.md.
"""
import io
import math

import pytest

from ai.eval import metrics
from ai.problems import p06


def _png(w=128, h=128, white_rows=0):
    from PIL import Image
    im = Image.new("RGB", (w, h), (128, 128, 128))
    if white_rows:
        im.paste((255, 255, 255), (0, 0, w, white_rows))
    o = io.BytesIO()
    im.save(o, "PNG")
    return o.getvalue()


def _jpg(w=128, h=128, white_rows=0):
    from PIL import Image
    im = Image.new("RGB", (w, h), (128, 128, 128))
    if white_rows:
        im.paste((255, 255, 255), (0, 0, w, white_rows))
    o = io.BytesIO()
    im.save(o, "JPEG", quality=90)
    return o.getvalue()


def _raw(p_pct):
    """raw of the §4 mock for p<p_pct>: label damaged from 50, conf_pct = p_pct (damaged) or 100 - p_pct."""
    label = "damaged" if p_pct >= 50 else "undamaged"
    conf = p_pct if label == "damaged" else 100 - p_pct
    lp = 0.0 if conf >= 100 else math.log((conf + 0.5) / 100)
    text = '{"label": "%s", "summary_th": "สรุปจำลอง p%d"}' % (label, p_pct)
    return {"text": text, "logprobs": [{"token": label, "logprob": lp}], "completion_tokens": 9}


def status_of(p_pct, data):
    answer = p06.to_answer(_raw(p_pct))
    assert answer["p_pct"] == p_pct
    return p06.status(answer, p06.image_stats(data))


# (TC id, p_pct, image bytes factory args, expected) · 06 L239–245 edge table · L300–307 §9 · TEST-DATA §2
ROWS = [
    ("TC-R1-1", 39, {}, "WARN"), ("TC-R1-2", 40, {}, "WARN"), ("TC-R1-3", 41, {}, "WARN"),
    ("TC-R1-4", 69, {}, "WARN"), ("TC-R1-5", 70, {}, "ALERT"), ("TC-R1-6", 71, {}, "ALERT"),
    ("TC-R2-1", 34, {}, "OK"), ("TC-R2-2", 35, {}, "WARN"), ("TC-R2-3", 36, {}, "WARN"),
    ("TC-R3-1", 10, {"w": 100, "h": 100, "white_rows": 59}, "OK"),
    ("TC-R3-2", 10, {"w": 100, "h": 100, "white_rows": 60}, "OK"),
    ("TC-R3-3", 10, {"w": 100, "h": 100, "white_rows": 61}, "INVALID"),
    ("TC-R4-1", 10, {"w": 99, "h": 128}, "INVALID"),
    ("TC-R4-2", 10, {"w": 100, "h": 128}, "OK"),
    ("TC-R4-3", 10, {"w": 101, "h": 128}, "OK"),
    ("TC-PRI-1", 90, {"w": 100, "h": 100, "white_rows": 61}, "INVALID"),
    ("TC-PRI-2", 90, {"w": 99, "h": 128}, "INVALID"),
    ("TC-MOCK-1", 10, {}, "OK"),                              # house.png -> default p10, gray 128 x 128
    ("REQ-R2-p64", 64, {}, "WARN"),                           # REQUIREMENTS R2 line 65: p64 / p65 / p66
    ("EXTRA-R2-p65", 65, {}, "WARN"), ("EXTRA-R2-p66", 66, {}, "WARN"), ("EXTRA-R1-p0", 0, {}, "OK"),
]


@pytest.mark.parametrize("tc,p_pct,img,want", ROWS, ids=[r[0] for r in ROWS])
def test_boundary_row(tc, p_pct, img, want):
    assert status_of(p_pct, _png(**img)) == want


def test_r3_white_rows_count_exactly():
    """06 L216: W counts R, G, B >= 230 · TC-R3 images give W = 5,900 / 6,000 / 6,100 of P = 10,000."""
    got = [p06.image_stats(_png(100, 100, k)) for k in (59, 60, 61)]
    assert [(s["bright"], s["pixels"]) for s in got] == [(5900, 10000), (6000, 10000), (6100, 10000)]
    assert p06.BRIGHT_MIN == 230


def test_extra_r3_jpg_almost_white_is_invalid():
    """TEST-DATA §2: JPG 128 x 128 almost all white -> INVALID (the hidden set is JPG); a mostly gray JPG -> OK."""
    s = p06.image_stats(_jpg(white_rows=112))
    assert (s["width"], s["height"], s["pixels"]) == (128, 128, 16384) and s["bright"] * 100 > 60 * s["pixels"]
    assert status_of(10, _jpg(white_rows=112)) == "INVALID"
    assert status_of(10, _jpg(white_rows=48)) == "OK"


def test_cmyk_jpeg_is_rejected_like_the_web():
    """Review round 2: a JPEG that is not gray / RGB (CMYK 100 x 100, (8, 0, 0, 18)) -> image_stats None -> INVALID,
    as web lib/pixels.ts (null). Pillow's convert('RGB') would count all 10,000 pixels as cloud."""
    import io
    from PIL import Image
    o = io.BytesIO()
    Image.new("CMYK", (100, 100), (8, 0, 0, 18)).save(o, "JPEG", quality=90)
    assert p06.image_stats(o.getvalue()) is None
    assert status_of(10, o.getvalue()) == "INVALID"
    assert p06.image_stats(_jpg(white_rows=0)) is not None           # RGB JPEG still counted


def test_r4_short_side_either_way():
    assert status_of(10, _png(128, 99)) == "INVALID"


@pytest.mark.parametrize("text", ['{"label": "Damaged", "summary_th": "x"}', '{"label": "damaged"', "",
                                  '{"summary_th": "x"}', '["damaged"]', '{"label": "flooded"}'])
def test_extra_error_answer_null(text):
    """06 L193 · TEST-DATA §2 ERROR row: JSON not readable or label not exactly damaged / undamaged -> None (ERROR)."""
    raw = {"text": text, "logprobs": [{"token": "damaged", "logprob": 0.0}], "completion_tokens": 3}
    assert p06.to_answer(raw) is None
    assert p06.status(None, p06.image_stats(_png())) is None   # None = ERROR path (G5), never a rule status


def test_answer_schema_and_p_pct():
    """06 L196–204: p_pct = conf_pct (damaged) or 100 - conf_pct (undamaged) · summary_len after trim."""
    assert p06.to_answer(_raw(94)) == {"label": "damaged", "p_pct": 94, "summary_len": len("สรุปจำลอง p94")}
    assert p06.to_answer(_raw(8)) == {"label": "undamaged", "p_pct": 8, "summary_len": len("สรุปจำลอง p8")}


def _summary_raw(summary):
    import json
    return {"text": json.dumps({"label": "damaged", "summary_th": summary}, ensure_ascii=False),
            "logprobs": [{"token": "damaged", "logprob": 0.0}], "completion_tokens": 9}


@pytest.mark.parametrize("n,want", [(0, 0), (1, 1), (1999, 1999), (2000, 2000), (2001, 2000), (10000, 2000)])
def test_summary_len_schema_0_to_2000(n, want):
    """06 L204: summary_len is 0–2,000 · below / at / above the 2,000 maximum (longer -> 2,000)."""
    assert p06.SUMMARY_LEN_MAX == 2000
    assert p06.to_answer(_summary_raw(" " + "ท" * n + " "))["summary_len"] == want


@pytest.mark.parametrize("ch,trimmed", [("\ufeff", True), ("\u00a0", True), ("\u3000", True), ("\u2028", True),
                                        ("\x1c", False), ("\x1f", False), ("\x85", False), ("\u200b", False)])
def test_summary_trim_set_is_the_web_trim_set(ch, trimmed):
    """06 L204 'after trim': the web String.prototype.trim set, not str.strip() (parity: test_answers.py CASES 06)."""
    assert p06.summary_len(ch + "บ" + ch) == (1 if trimmed else 3)


def test_metrics_hand_example():
    """06 L255–274: TP 4 · FN 1 · FP 2 · TN 3 -> recall 0.800 · precision 0.667 · f1 0.727."""
    pairs = [("damaged", "damaged")] * 4 + [("damaged", "undamaged")] + [("undamaged", "damaged")] * 2 + \
        [("undamaged", "undamaged")] * 3
    m = metrics.metrics_06([{"answer": {"label": a}, "truth": {"label": t}} for t, a in pairs])
    assert (m["recall_damaged"], m["precision_damaged"], m["f1_damaged"]) == (0.800, 0.667, 0.727)


def test_metrics_null_answer_counts_wrong():
    """06 L255: answer null -> truth damaged = FN · truth undamaged = FP."""
    m = metrics.metrics_06([{"answer": None, "truth": {"label": "damaged"}},
                            {"answer": None, "truth": {"label": "undamaged"}}])
    assert (m["tp"], m["fn"], m["fp"], m["tn"]) == (0, 1, 1, 0)


def test_meta_matches_problem_file():
    """06 L177 · L183 · L163 · L251 · L290–292."""
    assert p06.BASE_MODEL == "Qwen/Qwen3-VL-2B-Instruct" and p06.MAX_TOKENS == 128 and p06.HIDDEN_COUNT == 200
    assert p06.RED_BELOW_TENTHS == 500 and p06.MAIN_FIELD == "label" and p06.MAIN_METRIC == "f1_damaged"
    assert p06.SLO == {"ttft_p95_ms": 2000, "speed_p5_tps": 15.0, "error_rate_pct_lt": 1}


def test_trim_set_is_the_documented_25_code_points():
    """ADAPTER-06-CHECK.md 'Trim whitespace set': exactly these 25 code points, nothing else."""
    want = {0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680, *range(0x2000, 0x200B),
            0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF}
    assert len(want) == 25 and set(map(ord, p06.TRIM_CHARS)) == want
