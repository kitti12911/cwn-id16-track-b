# ADAPTER-06-CHECK · StormEye adapter audit (block B02)

Problem file: `ref/problems/06_stormeye.md` (line numbers `L…` below). Test data: `repo-16b/hw/docs/TEST-DATA.md` §2
(`TD L…`), after the D3 review (`test/PLAN-REVIEW.md` D3-08: FR-05 bad JSON / wrong label and FR-08 tie order are
covered by adapter unit tests). Adapters: `web/problems/p06.ts`, `ai/problems/p06.py`, metrics `ai/eval/metrics.py`.

Test name keys:

- **V**: `web/tests/unit/p06.test.ts` (vitest, new file, one `it` per row, named by TC id). Each test runs the mock name through `mockRaw`, then the stored-JSON round trip, `toAnswer` and `statusFor`. S, W and P are counted from a real PNG or JPG file with `lib/pixels.ts`.
- **B**: `web/tests/unit/problems.test.ts` › `adapter 06 StormEye · boundaryCases › <note>`. This runs one test per `boundaryCases` row, and the notes now start with the TC id. The same rows also feed conformance V2–V6.
- **P**: `ai/tests/test_p06_boundaries.py` (pytest, new file). `test_boundary_row[<TC>]` is one parametrized case per row. Each case builds a Pillow image, then runs `image_stats`, `to_answer` and `status`.
- **X**: `ai/tests/test_answers.py::test_p06_pixels_and_status_web_parity` checks that the web and Pillow give the same W, P, S and status.

## Result

| Run | Result |
|---|---|
| `cd web && npx vitest run` | 7 files, **310 passed** (p06.test.ts 47 · problems.test.ts 147) · `tsc --noEmit` clean |
| `python3 -m pytest -q ai/tests` (under the ports lock) | **277 passed**, 5 skipped (no `datasets` / `ultralytics` / `peft` here, GPU-side only) |

An earlier full pytest run had 1 failure in `test_serve_cluster.py::test_key_never_in_results_or_ps`, which is not part of
this block. It passed on 2 reruns. It reads `ps` on a shared host, so it is flaky.

## Changes (real differences only)

1. `web/problems/p06.ts` `boundaryCases` (L120–123): added the TEST-DATA §2 extra rows `p65.png` → `WARN`, `p66.png` → `WARN` and `p0.png` → `OK` (TD L52–53). TEST-DATA says they are in `boundaryCases`, but they were missing. They sit after the G7 rows, so the first 15 cases that V16 uses are unchanged.
2. `web/problems/p06.ts` notes (L103–124): each row now starts with its TC id. Test names and conformance labels now map 1:1 to TEST-PLAN.
3. Tests added: **V** and **P** as new files. `problems.test.ts` now also checks the 3 extra rows. `test_answers.py` image list gains `white112.jpg` / `white48.jpg` for web↔Pillow parity of the JPG row.

4. Review round 1: `summary_len` now follows the L204 schema (0–2,000). Both adapters cap it with `SUMMARY_LEN_MAX = 2000`. Before this, a summary longer than 2,000 code points gave a value above 2,000. The cap keeps `label` and `p_pct`, so the item is not turned into ERROR. L193 lists only bad JSON or a wrong label as ERROR.
5. Review round 1: one trim set for both sides. p06.ts trimmed with `String.prototype.trim` (shared `charLength`) and p06.py with `str.strip()` (shared `trackb.text_len`). These differ on U+FEFF (JS trims it), U+001C–U+001F and U+0085 (Python trims them). Both now use the same written-out set, the JS `trim()` set (`TRIM_RE` · `TRIM_CHARS`). That keeps the web's earlier values. A check over every BMP code point confirms the two sets are equal. `summaryOf` (batch-summary) uses the same `trimSummary`. The shared `charLength` and `text_len` are unchanged because p02 and p04 use them.

6. Review round 2: CMYK JPEG parity (settled decision: **reject on both sides**). A CMYK JPEG 100 × 100 filled with
   (8, 0, 0, 18) gave web W = 0 (jpeg-js fallback) but Pillow W = 10,000 (`convert('RGB')`), so `p10` was OK on the web
   and INVALID in Python. Now `web/lib/pixels.ts` has no jpeg-js fallback: every JPEG that `lib/jpeg.ts` does not decode
   exactly like libjpeg (component count other than 1 or 3 = CMYK / YCCK, fractional sampling, arithmetic, 12-bit,
   lossless) → `null` → INVALID. `ai/problems/p06.py image_stats` returns `None` for a JPEG whose Pillow mode is not
   `L` / `RGB` → INVALID. Rule written down: **an uploaded JPEG counts for R3 / R4 only if it is gray (1 component) or
   YCbCr / RGB (3 components); otherwise the item is INVALID on both sides.**

No R1–R4 / G7 rule logic changed. R1–R4, G7, the mock, `batchTop` and the metrics already matched the problem file.
7. Review round 3: the trim whitespace set is now listed code point by code point (section 'Trim whitespace set'), with a pytest that pins exactly those 25 code points. REQUIREMENTS R2 names `p64` on the 65 line, so `p64 → WARN` is now a unit test on both sides (V and `[REQ-R2-p64]`). No adapter code changed.

## Rule → problem file line → code → tests

| Rule | Problem file | Code (web · py) | Tests |
|---|---|---|---|
| R1 `p_pct` < 40 OK · 40–69 WARN · ≥ 70 ALERT | L228–230 | p06.ts L77–79 · p06.py L117–120 | V `TC-R1-1…6` · B · P `[TC-R1-1…6]` |
| R2 35 ≤ `p_pct` ≤ 65 → at least WARN | L231, L235 | p06.ts L80 · p06.py L121–122 | V `TC-R2-1…3` · P `[TC-R2-1…3]` |
| R3 W × 100 > 60 × P → INVALID · cloud = R, G, B ≥ 230 | L216, L232 | p06.ts L81–84 (`brightMin` 230 L148) · lib/pixels.ts · p06.py L123–124, `image_stats` | V `TC-R3-1…3`, `R3 pixel rule…` · P `[TC-R3-1…3]`, `test_r3_white_rows_count_exactly` · X |
| R3 / R4 input: JPEG must be gray or RGB, CMYK → INVALID both sides (settled decision, not in the problem file) | L216 (W / P of the image) | lib/pixels.ts · lib/jpeg.ts `nf` 1 / 3 · p06.py `image_stats` mode L / RGB | V `CMYK JPEG (16 × 16 …) is not counted → INVALID…` · P `test_cmyk_jpeg_is_rejected_like_the_web` · X `cmyk.jpg` (100 × 100, (8,0,0,18): web null == Python None, both INVALID) |
| R4 S = short side < 100 → INVALID | L215, L233 | p06.ts L85–87 · p06.py L125–126 | V `TC-R4-1…3`, `R4 S is the short side…` · P `[TC-R4-1…3]`, `test_r4_short_side_either_way` |
| G7 INVALID > ALERT > WARN > OK | L249 | p06.ts L88 `worstStatus` · p06.py L127–129 | V `TC-PRI-1`, `TC-PRI-2` · P `[TC-PRI-1]`, `[TC-PRI-2]` |
| R3 test images must be PNG | L247 | `row()` inputs all `.png` | problems.test.ts `boundaryCases = every table row … all PNG` |
| G10 red when ok_rate < 50.0 | L251 | p06.ts `redBelowTenths: 500` · p06.py `RED_BELOW_TENTHS` | problems.test.ts `red threshold 50.0 …` · P `test_meta_matches_problem_file` |
| Mock `p<p_pct>[_…]`, else p10 · label damaged from 50 · `summary_th` = `สรุปจำลอง p<n>` | L218–222 | p06.ts L13–14, L30–42 | V `TC-MOCK-1`, `mock p<p_pct>[_suffix]…` · problems.test.ts `mock: p<p_pct>…` (0–100) |
| `raw.text` JSON `{"label","summary_th"}` in order | L191 | p06.ts L39 | problems.test.ts `mock: …` (keys order) |
| `answer` null on bad JSON / label not one of the 2 values → ERROR | L193 | p06.ts L49–57 · p06.py L70–82 | V `TEST-DATA ERROR label "Damaged"…`, `TEST-DATA ERROR JSON broken…` · P `test_extra_error_answer_null[*]` · test_answers.py CASES 06 |
| `p_pct` = conf_pct (damaged) · 100 − conf_pct (undamaged) | L196 | p06.ts L58–60 · p06.py L84 | problems.test.ts `toAnswer: p_pct = …` · P `test_answer_schema_and_p_pct` |
| `summary_len` = code points after trim | L204 | p06.ts L16–28 `TRIM_RE`, `trimSummary` / `summaryLen`, L61 · p06.py L33–38 `SUMMARY_LEN_MAX` + `TRIM_CHARS`, L65–67 `summary_len`, L85 | problems.test.ts `toAnswer…` (8 for `'  บ้านปกติ  '`) · V `trim set = String.prototype.trim …` (8 chars), `trimSummary == String.prototype.trim for every BMP code point` · P `test_summary_trim_set_is_the_web_trim_set[*]` · test_answers.py CASES 06 (web == Python: U+FEFF trimmed, U+001C/U+001F/U+0085/U+200B kept) |
| `summary_len` schema range 0–2,000 (longer → 2,000) | L204 | p06.ts L19 `SUMMARY_LEN_MAX`, L27 · p06.py L36, L67 | V `summary of %i code points … → summary_len %i` (0 · 1 · 1999 · 2000 · 2001 · 10000), `astral characters count 1 each, capped at 2,000` · P `test_summary_len_schema_0_to_2000[*]` (same 6) · test_answers.py CASES 06 (1999 · 2000 · 2001 · 5000 · emoji × 2001, web == Python) |
| batch-summary: counts per status + top 3 `summary_th` by `p_pct` desc, ties by `data-seq` | L194 | p06.ts L149–155 · lib/rules `batchTopRows` | V `TC-SUM-1…`, `TEST-DATA tie p80_a..d…` · problems.test.ts `batch top: ties…` |
| `max_tokens` 128 · base model | L183, L177 | p06.ts L144 · p06.py L25, L27 | P `test_meta_matches_problem_file` |
| §6 positive = damaged · null answer = wrong (FN / FP) | L255 | metrics.py L150–163 | P `test_metrics_null_answer_counts_wrong` · test_metrics.py `test_p06_null_answer_is_wrong` |
| §6 recall / precision / f1, 3 decimals, hand example 0.800 / 0.667 / 0.727 | L259–261, L265–274 | metrics.py L166–168 (half up once) | P `test_metrics_hand_example` · test_metrics.py `test_p06_hand_example` |
| §7 target 0.820 · gain 0.050 | L280–281 | ai/report/common.py L19 | test_report.py |
| §8 SLO p95 ttft ≤ 2,000 · p5 speed ≥ 15.0 · errors < 1 % | L290–292 | p06.py L28 · loadgen/summarize.py L116–117 | P `test_meta_matches_problem_file` · test_summarize.py (2,000 = pass, 14.985 = fail, 0.990 % = pass) |

**Trim whitespace set (both ends of `summary_th`, same on web and Python):** U+0009 TAB · U+000A LF · U+000B VT · U+000C FF · U+000D CR · U+0020 SPACE · U+00A0 NBSP · U+1680 OGHAM SPACE MARK · U+2000–U+200A (EN QUAD … HAIR SPACE, 11 code points) · U+2028 LINE SEPARATOR · U+2029 PARAGRAPH SEPARATOR · U+202F NARROW NBSP · U+205F MEDIUM MATHEMATICAL SPACE · U+3000 IDEOGRAPHIC SPACE · U+FEFF BOM / ZWNBSP. That is 25 code points (= `String.prototype.trim`). Not trimmed: U+001C–U+001F, U+0085, U+180E, U+200B and any other code point. Code: p06.ts `TRIM_RE` · p06.py `TRIM_CHARS`. Parity: V `trimSummary == String.prototype.trim for every BMP code point` + P `test_summary_trim_set_is_the_web_trim_set[*]`, `test_trim_set_is_the_documented_25_code_points` + test_answers.py CASES 06.

## Boundary row → problem file / TEST-DATA line → test

| TC | Input → expected | 06 line | TD line | vitest (V) | pytest (P) |
|---|---|---|---|---|---|
| TC-R1-1 | p39 → WARN | L242, L300 | L28 | `TC-R1-1 p39 → WARN (from R2)` | `test_boundary_row[TC-R1-1]` |
| TC-R1-2 | p40 → WARN | L242, L300 | L29 | `TC-R1-2 p40 → WARN` | `[TC-R1-2]` |
| TC-R1-3 | p41 → WARN | L242, L300 | L30 | `TC-R1-3 p41 → WARN` | `[TC-R1-3]` |
| TC-R1-4 | p69 → WARN | L243, L300 | L31 | `TC-R1-4 p69 → WARN` | `[TC-R1-4]` |
| TC-R1-5 | p70 → ALERT | L243, L300 | L32 | `TC-R1-5 p70 → ALERT` | `[TC-R1-5]` |
| TC-R1-6 | p71 → ALERT | L243, L300 | L33 | `TC-R1-6 p71 → ALERT` | `[TC-R1-6]` |
| TC-R2-1 | p34 → OK | L241, L301 | L34 | `TC-R2-1 p34 → OK` | `[TC-R2-1]` |
| TC-R2-2 | p35 → WARN | L241, L301 | L35 | `TC-R2-2 p35 → WARN` | `[TC-R2-2]` |
| TC-R2-3 | p36 → WARN | L241, L301 | L36 | `TC-R2-3 p36 → WARN` | `[TC-R2-3]` |
| TC-R3-1 | p10, PNG 100 × 100, 59 white rows → OK | L244, L302 | L37 | `TC-R3-1 p10_white59 …` | `[TC-R3-1]` |
| TC-R3-2 | 60 white rows → OK | L244, L302 | L38 | `TC-R3-2 p10_white60 …` | `[TC-R3-2]` |
| TC-R3-3 | 61 white rows → INVALID | L244, L302 | L39 | `TC-R3-3 p10_white61 …` | `[TC-R3-3]` |
| TC-R4-1 | p10, gray 99 × 128 → INVALID | L245, L303 | L40 | `TC-R4-1 p10_99x128 …` | `[TC-R4-1]` |
| TC-R4-2 | 100 × 128 → OK | L245, L303 | L41 | `TC-R4-2 p10_100x128 …` | `[TC-R4-2]` |
| TC-R4-3 | 101 × 128 → OK | L245, L303 | L42 | `TC-R4-3 p10_101x128 …` | `[TC-R4-3]` |
| TC-PRI-1 | p90 + 61 white rows → INVALID | L249, L304 | L43 | `TC-PRI-1 p90_white61 …` | `[TC-PRI-1]` |
| TC-PRI-2 | p90 + 99 × 128 → INVALID | L249, L305 | L44 | `TC-PRI-2 p90_99x128 …` | `[TC-PRI-2]` |
| TC-SUM-1 | p10 · p45 · p72 · p90 → OK 1 · WARN 1 · ALERT 2 · summaries p90 → p72 → p45 | L194, L306 | L45 | `TC-SUM-1 …` | — (web only: batch page) |
| TC-MOCK-1 | house.png → OK (p10) | L221, L307 | L46 | `TC-MOCK-1 house.png …` | `[TC-MOCK-1]` |
| REQUIREMENTS R2 line 65 | p64 → WARN | L231, L235, L241 | REQUIREMENTS L68 | `REQUIREMENTS R2 upper line p64 → WARN …` | `[REQ-R2-p64]` |
| extra R2 upper end | p65 → WARN · p66 → WARN | L231, L235 | L52 | `TEST-DATA extra R2 upper end p65 …`, `… p66 …` | `[EXTRA-R2-p65]`, `[EXTRA-R2-p66]` |
| extra R1 lowest | p0 → OK | L228 | L53 | `TEST-DATA extra R1 lowest p0 …` | `[EXTRA-R1-p0]` |
| extra R3 JPG | JPG 128 × 128 almost white → INVALID | L216, L232 | L54 | `TEST-DATA extra R3 JPG …` | `test_extra_r3_jpg_almost_white_is_invalid` · X (`white112.jpg`) |
| extra ERROR | label `Damaged` / JSON missing → answer null → ERROR | L193 | L55 | `TEST-DATA ERROR label "Damaged"…`, `TEST-DATA ERROR JSON broken…` | `test_extra_error_answer_null[*]` |
| extra tie | p80_a..d → first 3 by `data-seq` ascending | L194 | L56 | `TEST-DATA tie p80_a..d …` | — (web only) |

## Notes (checked, no change)

- `BUG_MODE` does not touch p06. BUGS-SECRET puts all 3 bugs in G3, G4 and G6 (`lib/rules/bugs.ts`), and the B tests assert the same status with `bug = true`.
- When the web or Pillow cannot read the pixels or the size, the item is `INVALID` (R3 and R4 cannot be judged). The problem file does not cover this case. Both sides do the same.
- Mock `p<n>` with n > 100 is clamped to 100. The problem file does not cover this either.
- §3 `image_size`: p06.py sends the original 128 × 128 image everywhere and refuses `--image-size`, which the problem file allows (L182, "may enlarge"). The value must still be recorded in `train-config.json`. That belongs to the training block, not this one.

## Later (edge cases the problem file and TEST-DATA do not name)

- Arithmetic-coded JPEG: the web rejects it (INVALID); Pillow's libjpeg-turbo may decode it (counted). Not in the
  hidden set (JPG from the dataset are baseline); align if it ever matters.
- `web/lib/dispatcher/index.ts` L220 comment still says "JPEG jpeg-js"; the code path is now `lib/jpeg.ts` only.
  Comment only, other block's file, left unchanged.
- 12-bit / lossless JPEG: both sides fail to read it today (INVALID), but this depends on the Pillow build.

