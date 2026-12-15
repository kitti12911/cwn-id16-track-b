# Adapters 09 BloodCount and 06 StormEye (12 Dec 2026)

Two new problem adapters for the shared base, web (`web/problems/p09.ts`, `p06.ts`) and AI
(`ai/problems/p09.py`, `p06.py`). Problem files: `ref/problems/09_bloodcount.md` and `06_stormeye.md` (teacher repo
`05_Final_Homework/problems/`). Line numbers below are lines of those files. Test results: `TEST.md`, last section.

## 09 BloodCount (track A)

| Topic | What the adapter does | Why (problem file) |
| --- | --- | --- |
| Classes | counts by class **name** `RBC` / `WBC` / `Platelets` → `rbc` / `wbc` / `plt`; exact, case-sensitive | L109–115 "use the class name if the numbers differ" · L140 |
| `prepare_data` | stops when `data.yaml` lacks one of the 3 names; truth from label files by name | L109 |
| Threshold | the same exact-decimal rule as 07: `round(conf × 10⁴) ≥ ceil(conf_threshold × 10⁴)` | L141 (`conf ≥ conf_threshold`) |
| R1–R4 + G7 | `wbc` 2 WARN / ≥ 3 ALERT · `plt` ≥ 4 at least WARN · `rbc` 5–7 WARN / < 5 ALERT · T = 0 or T > 40 INVALID | L165–190 |
| Boundary cases | all 21 edge rows of L182–188 + `r39_w3_p0`, `r6_w3_p1` (L190) + `slide.jpg` (TC-MOCK-1, L245) | §5, §9 |
| Mock | `r<rbc>_w<wbc>_p<plt>` with suffix; else `r12_w1_p1`; boxes at conf 0.9 in a 640 × 480 frame plus 3 boxes below 0.25 that must not count | L105, L162–163 |
| Metrics | `status_agreement` (main), `wape_rbc` / `wape_wbc` / `wape_plt`, `acc_wbc`, 1 decimal, half up | L194–215 |
| `null` answer | status mismatch and 0 for every class (also in WAPE and `acc_wbc`) | L196 |
| WAPE with Σ truth = 0 | reported as `null` (division by 0; the file has no rule). Cannot happen on real BCCD data | ambiguous, L201 |
| Training | `yolo11s.pt`, `baseline.pt` at the end of epoch 3, `--epochs` must be ≥ 10 (and > 3) | L127–133 |
| Split | Training Set 255, Validation Set 73, size checked; Test Set (36) never listed in `data.yaml` | L102–104 |
| `results/train/data.yaml` | copy of the dataset's own `data.yaml` | L251 |
| SLO | p95 `latency_ms` ≤ 500 ms, errors < 1 % | L229–232 |

## 06 StormEye (track B, image)

| Topic | What the adapter does | Why (problem file) |
| --- | --- | --- |
| `label` | must be exactly `damaged` or `undamaged` (no trim, no case folding) or the answer is `null` → ERROR. 02 / 04 trim and fold; 06 does not | L193 "not 1 of the 2 values" read literally |
| `p_pct` | `conf_pct` (damaged) or 100 − `conf_pct` (undamaged) | L196 |
| `summary_len` | code points of `summary_th` after trim; 0 when it is missing or not a string | L204 |
| W / P / S | the web reads the **real file** in the dispatcher (`lib/pixels.ts`), mock and real mode alike | L213–216, L222 |
| W, near-white | R ≥ 230 **and** G ≥ 230 **and** B ≥ 230, inclusive; compare `W × 100 > 60 × P` with integers | L216, L232 |
| Alpha / palette / 16-bit / gray | alpha ignored; palette by its colours; 16-bit by the high byte; gray = R = G = B. Not in the file: chosen to match Pillow's `convert("RGB")` | ambiguous |
| JPEG pixels | own decoder `web/lib/jpeg.ts` giving the **same RGB as Pillow / libjpeg-turbo** (integer IDCT, fancy upsampling); 86 Pillow-made JPEGs (4:4:4, 4:2:2, 4:2:0, progressive, gray, odd sizes) match byte for byte. jpeg-js alone differed by up to 56 per channel on 4:2:0 | L216 + parity with the Python side |
| Unreadable file | W or S cannot be read → INVALID (not ERROR: the item is not usable) | ambiguous |
| R1–R4 + G7 | `p_pct` < 40 OK, 40–69 WARN, ≥ 70 ALERT · 35–65 at least WARN · R3 · S < 100 INVALID | L226–249 |
| Boundary cases | every edge row of L241–245 (R3 as PNG, 100 × 100, gray + white rows) + TC-PRI-1/2 + `house.png` | L244–249, §9 |
| Mock | `p<p_pct>` with suffix, else `p10`; `damaged` when `p_pct` ≥ 50; `summary_th` = `สรุปจำลอง p<p_pct>`; `p_pct` > 100 is capped at 100 | L220–221 |
| Test images | gray (128, 128, 128), 128 × 128 (unit tests and conformance fixtures) | L222 |
| Batch page | `/batch/<id>` (linked from `/results` column "ชุด" and from the submit notice): `data-testid="batch-summary"` with a count per status and the `summary_th` of the top 3 by `p_pct`, ties by `data-seq` ascending | L194, TC-SUM-1 L306 |
| Batch page details | counts use the **current** status (after an override); PENDING = queued + processing; INVALID items can be in the top 3 (they have a `p_pct`); items with no answer (ERROR) are not | ambiguous |
| Metrics | `recall_damaged` / `precision_damaged` / `f1_damaged` (main), 3 decimals; `null` answer = wrong label (FN or FP) | L255–274 |
| Split | ranks per `label` in file order: train 401–2,400, val 2,401–2,650; ids in `split.json` = 0-based dataset row number, plus `rank` and `sha256` of the original JPEG bytes | L158–161, L314 |
| `summary_th` targets | 4 Thai templates per label in `p06.SUMMARY_TEMPLATES`; row r uses template r mod 4. `DATA-CARD.md` must cite this list (not written here) | L165 |
| `prompt.md` | written to `results/train/` by `prepare_data` and again by `train_lora.py`: model, decoding (temperature 0, `max_tokens` 128, logprobs), main field, image size, system prompt + SHA-256, user message, expected reply | L313 |
| Image size | **one size everywhere: the original file (128 × 128)**. The web dispatcher, `run_eval`, `loadgen` and `train_lora` send the file as it is; `p06.build_messages` refuses `--image-size`. The Qwen3-VL processor scales small images up itself, the same way in training and in vLLM | L286 "same `image_size` as the quality run" |
| Base model | `Qwen/Qwen3-VL-2B-Instruct` (also in `ai/serve/track_b/cluster.sh` for `PROBLEM=06`) | §3 |
| SLO | p95 `ttft_ms` ≤ 2,000 ms, p5 `speed_tps` ≥ 15.0, errors < 1 % | L288–292 |

## Not done here

- No GPU run: YOLO / LoRA training, vLLM, the real dataset downloads. The CPU dry runs for 09 (YOLO) and 06
  (LoRA) are in the tests but skip in this container (no `ultralytics` / `peft` / `datasets`).
- `DATA-CARD.md`, `COMPARE.md`, the Test Plan rows of §9 and the README per problem: student deliverables, not
  part of the kit.
- CMYK / YCCK JPEGs fall back to jpeg-js (not byte-equal to Pillow). Arithmetic-coded, 12-bit and lossless JPEGs
  cannot be counted → INVALID.
- mock-ai needed no change (it only reads the file name).
