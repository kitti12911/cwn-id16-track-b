"""answer-from-raw: Python ai/problems/p07|p02|p04|p09|p06 to_answer == web/problems/*.ts toAnswer.

Also 06 R3 / R4: Python p06.image_stats + status == web lib/pixels.ts brightCount + p06 rules on real PNG / JPEG files.

The web side runs through esbuild (web/node_modules) + node; skipped when they are missing.
"""
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from ai.problems import get_problem, p02, p04, p06, p07, p09, trackb

APP = Path(__file__).resolve().parents[2]
WEB = APP / "web"
ESBUILD = WEB / "node_modules" / ".bin" / "esbuild"


def lp(pct):
    """mock rule: main-field tokens sum to ln((conf_pct + 0.5) / 100), 0 for 100."""
    return 0.0 if pct >= 100 else math.log((pct + 0.5) / 100)


def toks(*pairs):
    return [{"token": t, "logprob": v} for t, v in pairs]


P02_FULL = {"text": '{"label": "neg"}',
            "logprobs": toks(('{"', -0.01), ("label", -0.02), ('":', 0.0), (' "', -0.3), ("neg", lp(85)), ('"}', -0.5)),
            "completion_tokens": 6}
P02_SPLIT = {"text": '{"label": "neg"}',     # value made of 2 tokens, one of them also carries the opening quote
             "logprobs": toks(('{"', 0.0), ("label", 0.0), ('":', 0.0), (' "n', math.log(0.9)), ("eg", math.log(0.5)),
                              ('"}', -2.0)),
             "completion_tokens": 6}
P04_TEXT = '{"category": "Personal Care", "gender": "Women", "colour": "Pink", "description": "  Pink lipstick ไทย  "}'


def p04_full(pct):
    a = P04_TEXT.index("Personal Care")
    pieces = [(P04_TEXT[:a], -0.1), ("Personal", lp(pct)), (" Care", 0.0), (P04_TEXT[a + 13:], -1.0)]
    return {"text": P04_TEXT, "logprobs": toks(*pieces), "completion_tokens": 30}


CASES = [
    # --- 07 · track A
    ("07", {"boxes": [{"cls": "Person", "conf": 0.9134, "xyxy": [1, 2, 3, 4]},
                      {"cls": "Person", "conf": 0.25, "xyxy": [1, 2, 3, 4]},
                      {"cls": "Person", "conf": 0.2499, "xyxy": [1, 2, 3, 4]},
                      {"cls": "NO-Hardhat", "conf": 0.5, "xyxy": [1, 2, 3, 4]},
                      {"cls": "NO-Safety Vest", "conf": 0.31, "xyxy": [1, 2, 3, 4]},
                      {"cls": "Safety Cone", "conf": 0.99, "xyxy": [1, 2, 3, 4]}],
            "conf_threshold": 0.25, "imgsz": 640},
     {"P": 2, "NH": 1, "NM": 0, "NV": 1}),
    ("07", {"boxes": [], "conf_threshold": 0.5, "imgsz": 640}, {"P": 0, "NH": 0, "NM": 0, "NV": 0}),
    # the threshold is not rounded: 0.2500 < 0.25001 is not counted, 0.2501 is
    ("07", {"boxes": [{"cls": "Person", "conf": 0.25, "xyxy": [1, 2, 3, 4]},
                      {"cls": "NO-Hardhat", "conf": 0.2501, "xyxy": [1, 2, 3, 4]}],
            "conf_threshold": 0.25001, "imgsz": 640},
     {"P": 0, "NH": 1, "NM": 0, "NV": 0}),
    # conf >= conf_threshold exactly, no epsilon: 0.2500 is not counted at 0.25000000001 (web ceilScaled)
    ("07", {"boxes": [{"cls": "Person", "conf": 0.25, "xyxy": [1, 2, 3, 4]},
                      {"cls": "NO-Hardhat", "conf": 0.2501, "xyxy": [1, 2, 3, 4]}],
            "conf_threshold": 0.25000000001, "imgsz": 640},
     {"P": 0, "NH": 1, "NM": 0, "NV": 0}),
    # 0.57 × 10000 = 5699.999… in floats: the decimal digits give 5700, so 0.57 counts at 0.57
    ("07", {"boxes": [{"cls": "Person", "conf": 0.57, "xyxy": [1, 2, 3, 4]},
                      {"cls": "NO-Mask", "conf": 0.5699, "xyxy": [1, 2, 3, 4]}],
            "conf_threshold": 0.57, "imgsz": 640},
     {"P": 1, "NH": 0, "NM": 0, "NV": 0}),
    ("07", {"boxes": [{"cls": "Person", "conf": 0.0, "xyxy": [1, 2, 3, 4]},
                      {"cls": "NO-Mask", "conf": 0.0001, "xyxy": [1, 2, 3, 4]}],
            "conf_threshold": 1e-7, "imgsz": 640},           # exponent form (String "1e-7", repr "1e-07")
     {"P": 0, "NH": 0, "NM": 1, "NV": 0}),
    ("07", {"boxes": [{"cls": "Person", "conf": 0.3, "xyxy": [1, 2, 3, 4]}], "conf_threshold": 0.3, "imgsz": 640},
     {"P": 1, "NH": 0, "NM": 0, "NV": 0}),
    ("07", {"boxes": [{"cls": "Person", "conf": "x"}], "conf_threshold": 0.25}, None),
    ("07", {"conf_threshold": 0.25}, None),
    ("07", {"boxes": []}, None),
    ("07", None, None),
    # --- 02 · track B text
    ("02", P02_FULL, {"label": "neg", "conf_pct": 85}),
    ("02", {"text": P02_FULL["text"], "logprobs": toks(("neg", lp(85))), "completion_tokens": 6},
     {"label": "neg", "conf_pct": 85}),                                   # brief schema: only main-field tokens
    ("02", P02_SPLIT, {"label": "neg", "conf_pct": 45}),                  # exp(ln .9 + ln .5) = 0.45
    # already filtered but with JSON punctuation tokens around the value: only the value tokens count
    ("02", {"text": P02_FULL["text"], "logprobs": toks((' "', -0.3), ("neg", lp(85)), ('"}', -0.5))},
     {"label": "neg", "conf_pct": 85}),
    ("02", {"text": P02_FULL["text"], "logprobs": toks((' "n', math.log(0.9)), ("eg", math.log(0.5)), ('"}', -2.0))},
     {"label": "neg", "conf_pct": 45}),
    # filtered list where the literal is not found: all of them are the main-field tokens by contract
    ("02", {"text": P02_FULL["text"], "logprobs": toks(("NE", math.log(0.5)), ("G", math.log(0.5)))},
     {"label": "neg", "conf_pct": 25}),
    ("02", {"text": P02_FULL["text"], "logprobs": [{"token": "neg"}]}, None),   # malformed token entry
    # empty value: the token holding the closing quote decides (web B03 round 3: "" reaches R4 INVALID, not ERROR)
    ("02", {"text": '{"label": ""}', "logprobs": toks(('{"label": "', -0.2), ('"}', lp(70)))},
     {"label": "", "conf_pct": 70}),
    ("02", {"text": '{"label": ""}', "logprobs": toks(('"}', lp(70)))}, {"label": "", "conf_pct": 70}),  # filtered
    # repeated main-field key: JSON parsing keeps the LAST value, and so does the confidence span
    ("02", {"text": '{"label":"neg","label":"pos"}',
            "logprobs": toks(('{"label":"', 0.0), ("neg", math.log(0.3)), ('","label":"', 0.0), ("pos", lp(90)),
                             ('"}', 0.0))},
     {"label": "pos", "conf_pct": 90}),
    ("02", {"text": '{"label":"neg","label":"pos"}', "logprobs": toks(("pos", lp(90)))},   # filtered: pos tokens
     {"label": "pos", "conf_pct": 90}),
    # only top-level keys count: a nested "label" before the real one is not the main field
    ("02", {"text": '{"x": {"label": "neg"}, "label": "pos"}',
            "logprobs": toks(('{"x": {"label": "', 0.0), ("neg", math.log(0.3)), ('"}, "label": "', 0.0),
                             ("pos", lp(77)), ('"}', 0.0))},
     {"label": "pos", "conf_pct": 77}),
    ("04", {"text": '{"category": "Bags", "gender": "Men", "category": "Apparel"}',
            "logprobs": toks(('{"category": "', 0.0), ("Bags", math.log(0.2)), ('", "gender": "', 0.0),
                             ("Men", 0.0), ('", "category": "', 0.0), ("Apparel", lp(66)), ('"}', 0.0))},
     {"category": "Apparel", "gender": "Men", "colour": "", "conf_pct": 66, "desc_len": 0}),
    # strict parse (web parseJsonObject round 3): one bare object or one ```json fence, nothing around it
    ("02", {"text": 'Answer: {"label": "neg"}', "logprobs": toks(("Answer: ", 0.0), ('{"label": "neg"}', 0.0))}, None),
    ("02", {"text": '{"label": "neg"} ok', "logprobs": toks(('{"label": "neg"} ok', 0.0))}, None),
    ("02", {"text": '```\n{"label": "neg"}```', "logprobs": toks(('```\n{"label": "', 0.0), ("neg", lp(60)),
                                                                   ('"}```', 0.0))},
     {"label": "neg", "conf_pct": 60}),
    ("02", {"text": '```JSON  \r\n{"label": "neg"}\r\n```', "logprobs": toks(("neg", lp(60)))},
     {"label": "neg", "conf_pct": 60}),
    ("02", {"text": 'x ```json\n{"label": "neg"}\n```', "logprobs": toks(("neg", 0.0))}, None),
    ("02", {"text": '{"label": "neg", "x": NaN}', "logprobs": toks(("neg", 0.0))}, None),   # JSON.parse rejects NaN
    ("02", {"text": '{"label": "pos"}', "logprobs": toks(('{"label": "', 0.0), ("pos", 0.0), ('"}', -9.0))},
     {"label": "pos", "conf_pct": 100}),
    ("02", {"text": '```json\n{"label": " NEG "}\n```',
            "logprobs": toks(('```json\n{"label": "', 0.0), (" NEG ", lp(80)), ('"}\n```', 0.0))},
     {"label": "neg", "conf_pct": 80}),
    ("02", {"text": '{"label": "xx"}', "logprobs": toks(('{"label": "', 0.0), ("xx", lp(90)), ('"}', 0.0))},
     {"label": "xx", "conf_pct": 90}),
    # value equal to its key: both tokens overlap the value span [10, 15) of the LAST "label" key -> 0.9 x 0.5
    ("02", {"text": '{"label":"label"}', "logprobs": toks(('{"label":"la', math.log(0.9)), ('bel"}', math.log(0.5)))},
     {"label": "label", "conf_pct": 45}),
    ("02", {"text": "neg", "logprobs": toks(("neg", 0.0))}, None),       # not JSON
    ("02", {"text": '{"label": 3}', "logprobs": toks(('{"label": 3}', 0.0))}, None),
    ("02", {"text": '{"label": "neg"}'}, None),                           # no logprobs
    # --- 04 · track B image
    ("04", p04_full(62), {"category": "Personal Care", "gender": "Women", "colour": "Pink", "conf_pct": 62,
                          "desc_len": 17}),   # "Pink lipstick ไทย" = 17 code points
    ("04", {"text": '{"category": "Apparel"}', "logprobs": toks(('{"category": "', 0.0), ("Apparel", lp(96)),
                                                                  ('"}', 0.0))},
     {"category": "Apparel", "gender": "", "colour": "", "conf_pct": 96, "desc_len": 0}),
    ("04", {"text": '{"gender": "Men"}', "logprobs": toks(('{"gender": "Men"}', 0.0))}, None),
    # --- 09 · track A (class NAMES RBC / WBC / Platelets, same threshold rule as 07)
    ("09", {"boxes": [{"cls": "RBC", "conf": 0.9, "xyxy": [1, 2, 3, 4]}, {"cls": "RBC", "conf": 0.25, "xyxy": [1, 2, 3, 4]},
                      {"cls": "RBC", "conf": 0.2499, "xyxy": [1, 2, 3, 4]}, {"cls": "WBC", "conf": 0.5, "xyxy": [1, 2, 3, 4]},
                      {"cls": "Platelets", "conf": 0.31, "xyxy": [1, 2, 3, 4]},
                      {"cls": "platelets", "conf": 0.99, "xyxy": [1, 2, 3, 4]}],     # wrong case: not counted
            "conf_threshold": 0.25, "imgsz": 640},
     {"rbc": 2, "wbc": 1, "plt": 1}),
    ("09", {"boxes": [], "conf_threshold": 0.25, "imgsz": 640}, {"rbc": 0, "wbc": 0, "plt": 0}),
    ("09", {"boxes": [{"cls": "WBC", "conf": 0.57}], "conf_threshold": 0.57}, {"rbc": 0, "wbc": 1, "plt": 0}),
    ("09", {"boxes": [{"cls": "WBC", "conf": None}], "conf_threshold": 0.25}, None),
    ("09", {"boxes": [{"cls": "WBC", "conf": 0.5}]}, None),
    ("09", None, None),
    # --- 06 · track B image: p_pct = conf_pct (damaged) or 100 - conf_pct (undamaged)
    ("06", {"text": '{"label": "damaged", "summary_th": " บ้านถูกน้ำท่วม "}',
            "logprobs": toks(('{"label": "', 0.0), ("damaged", lp(72)), ('", "summary_th": "', -0.4),
                             (" บ้านถูกน้ำท่วม ", -1.0), ('"}', 0.0))},
     {"label": "damaged", "p_pct": 72, "summary_len": 14}),
    ("06", {"text": '{"label": "undamaged", "summary_th": "ปกติ"}',
            "logprobs": toks(('{"label": "', 0.0), ("und", math.log(0.9)), ("amaged", math.log(0.9)), ('"', 0.0))},
     {"label": "undamaged", "p_pct": 19, "summary_len": 4}),                 # conf 81 -> p 19
    ("06", {"text": '{"label": "damaged"}', "logprobs": toks(("damaged", 0.0))},
     {"label": "damaged", "p_pct": 100, "summary_len": 0}),
    ("06", {"text": '{"label": "undamaged", "summary_th": 5}', "logprobs": toks(("undamaged", 0.0))},
     {"label": "undamaged", "p_pct": 0, "summary_len": 0}),
    ("06", {"text": '{"label": "Damaged"}', "logprobs": toks(("Damaged", 0.0))}, None),     # exact label only
    ("06", {"text": '{"label": " damaged"}', "logprobs": toks((" damaged", 0.0))}, None),
    ("06", {"text": '{"label": "flooded"}', "logprobs": toks(("flooded", 0.0))}, None),
    ("06", {"text": '{"summary_th": "x"}', "logprobs": toks(("x", 0.0))}, None),
    ("06", {"text": '{"label": "damaged"}'}, None),
] + [
    # --- 06 · summary_len schema 0–2,000 (06 L204) and the trim set (web trim() == Python TRIM_CHARS): same on both sides
    ("06", {"text": json.dumps({"label": "damaged", "summary_th": summary}, ensure_ascii=False),
            "logprobs": toks(("damaged", 0.0))},
     {"label": "damaged", "p_pct": 100, "summary_len": n})
    for summary, n in [
        ("บ" * 1999, 1999), ("บ" * 2000, 2000), ("บ" * 2001, 2000), ("บ" * 5000, 2000),  # below · at · above · far
        ("  " + "บ" * 2001 + "  ", 2000), ("\ufeffบ\ufeff", 1),                       # U+FEFF is trimmed
        ("\x1cบ\x1f", 3), ("\x85บ\x85", 3),                                            # U+001C–U+001F, U+0085 kept
        ("\t\n\v\f\r \u00a0\u1680\u2000\u200a\u2028\u2029\u202f\u205f\u3000บ\u3000", 1),
        ("\u200bบ\u200b", 3), ("\u180eบ", 2), ("😀" * 2001, 2000),                  # not whitespace · astral = 1
        (" \u3000 ", 0), ("", 0)]
]


@pytest.mark.parametrize("pid,raw,want", CASES)
def test_python_to_answer(pid, raw, want):
    assert get_problem(pid).to_answer(raw) == want


def test_run_eval_raw_keeps_only_main_tokens_and_answer_is_unchanged():
    sel = trackb.main_tokens(P02_SPLIT["text"], P02_SPLIT["logprobs"], "label")
    assert [t["token"] for t in sel] == [' "n', "eg"]
    raw = {"text": P02_SPLIT["text"], "logprobs": sel, "completion_tokens": 6}
    assert p02.to_answer(raw) == p02.to_answer(P02_SPLIT)


def test_conf_pct_round_trip_of_the_mock_rule():
    for pct in range(0, 101):
        raw = {"text": '{"label": "neg"}', "logprobs": toks(('{"label": "', 0.0), ("neg", lp(pct)), ('"}', 0.0))}
        assert p02.to_answer(raw)["conf_pct"] == pct


def test_p07_status_rules():
    st = lambda p, nh, nm, nv: p07.status({"P": p, "NH": nh, "NM": nm, "NV": nv})  # noqa: E731
    assert [st(5, 0, 0, 0), st(5, 1, 0, 0), st(5, 0, 1, 0), st(5, 0, 2, 0)] == ["OK", "ALERT", "WARN", "ALERT"]
    assert [st(4, 0, 0, 1), st(4, 0, 0, 2), st(4, 0, 0, 3)] == ["WARN", "WARN", "ALERT"]
    assert [st(0, 0, 0, 0), st(1, 0, 0, 0), st(15, 0, 0, 0), st(16, 0, 0, 0)] == ["INVALID", "OK", "OK", "INVALID"]
    assert st(16, 1, 0, 0) == "INVALID" and st(5, 0, 1, 3) == "ALERT"


def test_p09_status_rules():
    st = lambda r, w, p: p09.status({"rbc": r, "wbc": w, "plt": p})  # noqa: E731
    assert [st(12, 1, 1), st(12, 2, 1), st(12, 3, 1), st(12, 0, 0)] == ["OK", "WARN", "ALERT", "OK"]    # R1
    assert [st(12, 1, 3), st(12, 1, 4), st(12, 3, 4)] == ["OK", "WARN", "ALERT"]                      # R2
    assert [st(4, 1, 1), st(5, 1, 1), st(7, 1, 1), st(8, 1, 1)] == ["ALERT", "WARN", "WARN", "OK"]    # R3
    assert [st(0, 0, 0), st(38, 1, 1), st(39, 1, 1), st(39, 3, 0)] == ["INVALID", "OK", "INVALID", "INVALID"]
    assert st(6, 3, 1) == "ALERT" and p09.status(None) is None                                          # G7


def test_p06_status_rules():
    gray = {"width": 128, "height": 128, "bright": 0, "pixels": 128 * 128}
    st = lambda p, s=gray: p06.status({"label": "damaged", "p_pct": p, "summary_len": 3}, s)  # noqa: E731
    assert [st(34), st(35), st(39), st(40), st(65), st(66), st(69), st(70), st(100)] == \
        ["OK", "WARN", "WARN", "WARN", "WARN", "WARN", "WARN", "ALERT", "ALERT"]
    cloud = lambda rows: {"width": 100, "height": 100, "bright": rows * 100, "pixels": 10000}  # noqa: E731
    assert [st(10, cloud(59)), st(10, cloud(60)), st(10, cloud(61)), st(90, cloud(61))] == \
        ["OK", "OK", "INVALID", "INVALID"]                                                     # R3, G7
    side = lambda w, h: {"width": w, "height": h, "bright": 0, "pixels": w * h}  # noqa: E731
    assert [st(10, side(99, 128)), st(10, side(100, 128)), st(10, side(128, 99))] == ["INVALID", "OK", "INVALID"]
    assert st(10, None) == "INVALID" and p06.status(None, gray) is None


# ------------------------------------------------------------------ web parity
RUNNER = """
import p07 from '%(web)s/problems/p07.ts';
import p02 from '%(web)s/problems/p02.ts';
import p04 from '%(web)s/problems/p04.ts';
import p09 from '%(web)s/problems/p09.ts';
import p06 from '%(web)s/problems/p06.ts';
import { brightCount } from '%(web)s/lib/pixels.ts';
const P: Record<string, any> = { '07': p07, '02': p02, '04': p04, '09': p09, '06': p06 };
const input = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const out = {
  answers: input.cases.map((c: any) => P[c[0]].toAnswer(c[1]) ?? null),
  mock: input.mock.map((m: any) => { const raw = P[m[0]].mockRaw(m[1], m[2]); return [raw, P[m[0]].toAnswer(raw) ?? null]; }),
  prompts: { '02': p02.systemPrompt, '04': p04.systemPrompt, '04user': (p04 as any).userPrompt,
             '06': p06.systemPrompt, '06user': (p06 as any).userPrompt },
  // 06 R3 / R4 on real files: [name, b64, p_pct] -> [W / P stats, status]
  images: input.images.map((im: any) => {
    const c = brightCount(new Uint8Array(Buffer.from(im[1], 'base64')), 230);
    const info = { text: null, name: im[0], width: c?.width, height: c?.height, brightPixels: c?.bright, pixels: c?.total };
    const stats = c ? { width: c.width, height: c.height, bright: c.bright, pixels: c.total } : null;
    return [stats, p06.rules({ label: 'damaged', p_pct: im[2], summary_len: 1 }, info)];
  }),
};
process.stdout.write(JSON.stringify(out));
"""

MOCK = [("07", "p6_nh0_nm1_nv3_a.jpg", None), ("07", "gate.jpg", None), ("07", "p16_nh2_nm0_nv0.png", None),
        ("02", "x", "[[neg:85]] ส่งของช้ามาก"), ("02", "x", "[[pos:49]] ใช้ได้"), ("02", "x", "[[q:100]] มีไหม"),
        ("02", "x", "สินค้าถึงแล้ว"), ("04", "kP_f62_d14.jpg", None), ("04", "kA_f100_d201.png", None),
        ("04", "shirt.png", None), ("09", "r12_w1_p1.jpg", None), ("09", "r6_w3_p4_a.jpg", None),
        ("09", "r0_w0_p0.png", None), ("09", "slide.jpg", None), ("06", "p72.png", None), ("06", "p0_white61.png", None),
        ("06", "p100.png", None), ("06", "p49.png", None), ("06", "p50.png", None), ("06", "house.png", None)]


def _png(w, h, white_rows=0, mode="RGB", gray=128):
    import io
    from PIL import Image
    im = Image.new("RGB", (w, h), (gray, gray, gray))
    if white_rows:
        im.paste((255, 255, 255), (0, 0, w, white_rows))
    if mode != "RGB":
        im = im.convert(mode)
    o = io.BytesIO()
    im.save(o, "PNG")
    return o.getvalue()


def _jpeg(w, h, **kw):
    """noisy colour picture with a bright band: many pixels near the 230 line, so decoder differences would show."""
    import io
    import random
    from PIL import Image
    rnd = random.Random(w * 1000 + h)
    im = Image.new("RGB", (w, h))
    px = im.load()
    for y in range(h):
        for x in range(w):
            base = 236 if y < h // 2 else 120
            px[x, y] = tuple(max(0, min(255, base + rnd.randint(-14, 14) + (x % 7) - 3)) for _ in range(3))
    o = io.BytesIO()
    im.save(o, "JPEG", **kw)
    return o.getvalue()


def _png16(w, h):
    import io
    from PIL import Image
    im = Image.new("I;16", (w, h))
    im.putdata([(230 * 256 if (x + y) % 2 else 229 * 256 + 255) for y in range(h) for x in range(w)])
    o = io.BytesIO()
    im.save(o, "PNG")
    return o.getvalue()


def images():
    """[name, bytes, p_pct]: the 06 boundary files (PNG, as the web fixtures) plus JPEG / PNG variants."""
    out = [("white59.png", _png(100, 100, 59), 10), ("white60.png", _png(100, 100, 60), 10),
           ("white61.png", _png(100, 100, 61), 10), ("p90_white61.png", _png(100, 100, 61), 90),
           ("99x128.png", _png(99, 128), 10), ("100x128.png", _png(100, 128), 10), ("128x99.png", _png(128, 99), 50),
           ("house.png", _png(128, 128), 10), ("gray_L.png", _png(120, 100, 61, "L"), 10),
           ("palette.png", _png(100, 100, 61, "P"), 10), ("rgba.png", _png(100, 100, 30, "RGBA"), 72),
           ("la.png", _png(100, 100, 30, "LA"), 72), ("bits1.png", _png(100, 100, 61, "1"), 10),
           ("16bit.png", _png16(100, 100), 10), ("broken.png", _png(100, 100)[:60], 10)]
    for sub in (0, 1, 2):
        for prog in (False, True):
            out.append((f"s{sub}_p{int(prog)}.jpg", _jpeg(128, 128, subsampling=sub, progressive=prog, quality=85), 45))
    out += [("odd.jpg", _jpeg(129, 101, subsampling=2, quality=60), 10),
            ("small.jpg", _jpeg(99, 120, quality=90), 10),
            ("gray.jpg", _gray_jpeg(), 10),
            ("white112.jpg", _white_jpeg(112), 10),     # TEST-DATA §2 extra: JPG almost all white -> INVALID
            ("white48.jpg", _white_jpeg(48), 10),
            ("cmyk.jpg", _cmyk_jpeg(), 10)]             # review round 2: CMYK JPEG rejected on both sides
    return out


def _cmyk_jpeg():
    """CMYK JPEG 100 x 100 filled with (8, 0, 0, 18): Pillow's RGB convert would give W = 10,000 (all cloud)."""
    import io
    from PIL import Image
    o = io.BytesIO()
    Image.new("CMYK", (100, 100), (8, 0, 0, 18)).save(o, "JPEG", quality=90)
    return o.getvalue()


def _white_jpeg(white_rows):
    """JPG 128 x 128 gray (128, 128, 128) with the top rows white (TEST-DATA §2 R3 JPG row)."""
    import io
    from PIL import Image
    im = Image.new("RGB", (128, 128), (128, 128, 128))
    im.paste((255, 255, 255), (0, 0, 128, white_rows))
    o = io.BytesIO()
    im.save(o, "JPEG", quality=90)
    return o.getvalue()


def _gray_jpeg():
    import io
    from PIL import Image
    im = Image.open(io.BytesIO(_jpeg(110, 104, quality=80))).convert("L")
    o = io.BytesIO()
    im.save(o, "JPEG", quality=70)
    return o.getvalue()


@pytest.fixture(scope="module")
def web():
    if not (shutil.which("node") and ESBUILD.exists() and (WEB / "problems" / "p04.ts").exists()):
        pytest.skip("node / esbuild / web adapters not available")
    import tempfile
    d = Path(tempfile.mkdtemp())
    (d / "run.ts").write_text(RUNNER % {"web": WEB.as_posix()})
    r = subprocess.run([str(ESBUILD), str(d / "run.ts"), "--bundle", "--platform=node", "--format=cjs",
                        "--log-level=error", f"--outfile={d / 'run.cjs'}"], capture_output=True, text=True, cwd=WEB)
    if r.returncode != 0:
        pytest.fail(f"esbuild failed: {r.stderr}")
    import base64
    payload = json.dumps({"cases": [[c[0], c[1]] for c in CASES], "mock": MOCK,
                          "images": [[n, base64.b64encode(b).decode(), p] for n, b, p in images()]})
    r = subprocess.run(["node", str(d / "run.cjs")], input=payload, capture_output=True, text=True)
    if r.returncode != 0:
        pytest.fail(f"node failed: {r.stderr}")
    return json.loads(r.stdout)


def test_web_to_answer_parity(web):
    for (pid, raw, want), got in zip(CASES, web["answers"]):
        assert got == want, f"web {pid} toAnswer({json.dumps(raw)[:80]}) = {got}, want {want}"


def test_web_mock_raw_parity(web):
    for (pid, name, text), (raw, web_answer) in zip(MOCK, web["mock"]):
        assert get_problem(pid).to_answer(raw) == web_answer, (pid, name, text)
    assert web["mock"][0][1] == {"P": 6, "NH": 0, "NM": 1, "NV": 3}
    assert web["mock"][3][1] == {"label": "neg", "conf_pct": 85}
    assert web["mock"][7][1]["conf_pct"] == 62 and web["mock"][7][1]["desc_len"] == 14
    got = {name: ans for (pid, name, _), (_, ans) in zip(MOCK, web["mock"]) if pid in ("09", "06")}
    assert got["r6_w3_p4_a.jpg"] == {"rbc": 6, "wbc": 3, "plt": 4} and got["slide.jpg"] == {"rbc": 12, "wbc": 1, "plt": 1}
    assert got["p72.png"] == {"label": "damaged", "p_pct": 72, "summary_len": 13}       # "สรุปจำลอง p72"
    assert [got[n]["p_pct"] for n in ("p0_white61.png", "p100.png", "p49.png", "p50.png", "house.png")] == \
        [0, 100, 49, 50, 10]
    assert got["p49.png"]["label"] == "undamaged" and got["p50.png"]["label"] == "damaged"


def test_p06_pixels_and_status_web_parity(web):
    """§4 R3 W / P and R4 S: web brightCount (own PNG + libjpeg-compatible JPEG decoder) == Pillow, exactly."""
    imgs = images()
    assert len(web["images"]) == len(imgs)
    for (name, data, p), (stats, web_status) in zip(imgs, web["images"]):
        py = p06.image_stats(data)
        assert stats == py, f"{name}: web {stats} != python {py}"
        assert web_status == p06.status({"label": "damaged", "p_pct": p, "summary_len": 1}, py), name
    by = {n: s for (n, _, _), (s, _) in zip(imgs, web["images"])}
    assert [by[f"white{k}.png"]["bright"] for k in (59, 60, 61)] == [5900, 6000, 6100]
    assert by["broken.png"] is None and by["16bit.png"]["bright"] == 5000
    assert 0 < by["s2_p1.jpg"]["bright"] < 128 * 128            # the JPEG cases really sit near the 230 line
    st = {n: s for (n, _, _), (_, s) in zip(imgs, web["images"])}
    assert [st["white60.png"], st["white61.png"], st["p90_white61.png"], st["99x128.png"], st["100x128.png"]] == \
        ["OK", "INVALID", "INVALID", "INVALID", "OK"]
    assert [st["white112.jpg"], st["white48.jpg"]] == ["INVALID", "OK"]
    assert by["cmyk.jpg"] is None and st["cmyk.jpg"] == "INVALID"   # not RGB / gray: rejected the same way


def test_prompts_are_the_web_prompts(web):
    assert p02.SYSTEM_PROMPT == web["prompts"]["02"]
    assert p04.system_prompt(labels_path="/nonexistent/labels.json") == web["prompts"]["04"]
    assert p04.USER_TEXT == web["prompts"]["04user"]
    assert p06.SYSTEM_PROMPT == web["prompts"]["06"] and p06.USER_TEXT == web["prompts"]["06user"]


@pytest.mark.parametrize("text,field,want", [
    ('{"category": "Personal Care", "gender": "Women"}', "category", "Personal Care"),
    ('{"category": "Personal Care", "gender": "Women"}', "colour", None),
    ('{"label":"a\\"b","n": 42}', "label", 'a\\"b'),
    ('{"label":"a\\"b","n": 42}', "n", "42"),
    ('{"description": "the \\"label\\" text", "label": "neg"}', "label", "neg"),
    ('{"label":"neg","label":"pos"}', "label", "pos"),                    # last duplicate, like JSON parsing
    ('{"lab\\u0065l": "pos"}', "label", "pos"),                           # keys compared after decoding
    ('{"x": {"label": "neg"}}', "label", None),                          # nested keys do not count
    ('{"x": [1, {"label": "neg"}], "label": true}', "label", "true"),
    ('{"label": "neg", "x": }', "label", None),                          # invalid before the closing brace
    ('{"label": "neg"', "label", None),
    ('{}', "label", None),
])
def test_value_span_matches_web_find_field_value_span(text, field, want):
    span = trackb.value_span(text, field)
    assert (None if span is None else text[span[0]:span[1]]) == want


def test_duplicate_key_confidence_is_the_parsed_value():
    """{"label":"neg","label":"pos"} -> label pos with the confidence of pos, never of neg (review round 4)."""
    raw = {"text": '{"label":"neg","label":"pos"}',
           "logprobs": toks(('{"label":"', 0.0), ("neg", math.log(0.3)), ('","label":"', 0.0), ("pos", lp(90)),
                            ('"}', 0.0))}
    assert p02.to_answer(raw) == {"label": "pos", "conf_pct": 90}
    assert [t["token"] for t in trackb.main_tokens(raw["text"], raw["logprobs"], "label")] == ["pos"]


@pytest.mark.parametrize("thr,want", [(0.25, 2500), (0.25001, 2501), (0.25000000001, 2501), (0.57, 5700),
                                      (1e-7, 1), (0, 0), (1, 10000), (-0.25001, -2500)])
def test_p07_threshold_is_exact_ceil_without_epsilon(thr, want):
    assert p07._threshold4(thr) == want


LABEL_LABEL = {"text": '{"label":"label"}',
               "logprobs": toks(('{"label":"la', math.log(0.9)), ('bel"}', math.log(0.5)))}


def test_label_label_tokens_overlap_the_last_value_span():
    """Same selection as web mainFieldTokens: value span of the LAST main-field key, tokens overlapping it."""
    assert trackb.value_span(LABEL_LABEL["text"], "label") == (10, 15)
    assert [t["token"] for t in trackb.main_tokens(LABEL_LABEL["text"], LABEL_LABEL["logprobs"], "label")] == \
        ['{"label":"la', 'bel"}']
    assert trackb.conf_pct(LABEL_LABEL, "label") == 45
    assert p02.to_answer(LABEL_LABEL) == {"label": "label", "conf_pct": 45}


def test_label_label_web_parity(web):
    i = next(k for k, c in enumerate(CASES) if c[1] == LABEL_LABEL)
    assert web["answers"][i] == p02.to_answer(LABEL_LABEL) == {"label": "label", "conf_pct": 45}
