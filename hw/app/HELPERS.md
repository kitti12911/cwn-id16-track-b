# Helpers for the evidence files (gap rows 8–11 · 18–20)

Tools that turn the raw run files into the files the checker reads. Every tool has `--help`. Python runs on 3.11 and
3.12; Node tools need ffmpeg + ffprobe and Playwright chromium. Test results: [TEST.md](TEST.md) "Helpers".

| Tool | Gap row | Run where | Command | Output file(s) |
| --- | --- | --- | --- | --- |
| `ai/eval/run_eval.py` (manifest copy) | 8 | box | `python -m ai.eval.run_eval --problem 09 --model trained --hidden ~/hidden_eval` | `results/quality/manifest.csv` (byte copy; stops if a different one is there) |
| `ai/eval/e2e_report.py pick` | 9 | Mac | `python -m ai.eval.e2e_report pick --hidden <copy of hidden_eval> --nonce $NONCE --out /tmp/c1_items` | 10 files (first 10 of ORDER) |
| `ai/eval/e2e_report.py report` | 9 | Mac | `python -m ai.eval.e2e_report report --hidden … --nonce $NONCE --web http://127.0.0.1:3430 --access-log <ro copy> --tag $STUDENT_TAG --out hw/results/deploy/E2E.md` | `results/deploy/E2E.md` (exit 2 if a check fails) |
| `dashboard/record_gpu.mjs e2e` | 10 | Mac | `node record_gpu.mjs e2e --files /tmp/c1_items` | `evidence/gif/gpu-e2e.gif` + `.json` |
| `dashboard/record_gpu.mjs load` | 10 | Mac | `node record_gpu.mjs load` (while loadgen c3 runs) | `evidence/gif/gpu-load.gif` |
| `dashboard/record_gpu.mjs failover` | 10 | Mac | `node record_gpu.mjs failover --keep-webm`, then `failover.py` on the box within ~20 s | `evidence/gif/gpu-failover.gif` (+ `.webm`) |
| `dashboard/record_gpu.mjs cut` | 10 | Mac | `node record_gpu.mjs cut --webm gpu-failover.webm --timeline failover_timeline.json` | `gpu-failover.gif`, re-cut to t0 + 25–45 s |
| `tests/conformance` video + `dashboard/tc_gifs.mjs` | 11 | Mac | `npx playwright test` then `node tc_gifs.mjs --md /tmp/tc.md` | `evidence/gif/TC-*.gif` · `tc_gifs.json` · table for `TEST-REPORT.md` |
| `ai/report/teardown.py scrub` | 18 | box | `vastai show instance <id> --raw \| python -m ai.report.teardown scrub - --out vast_instance_end.json` | `evidence/live/vast_instance_end.json` |
| `ai/report/teardown.py empty` | 18 | Mac | `python -m ai.report.teardown empty --run --label $STUDENT_TAG --instance-id <id> --out instances_empty.txt` | `evidence/live/instances_empty.txt` (UTC on line 1; exit 3 if the machine is still listed) |
| `dashboard/backcheck.mjs video` | 18 | Mac | `node backcheck.mjs video --state <state outside repo> --label $STUDENT_TAG --instance <id> --nonce $NONCE` | `evidence/live/vast_backcheck.mp4` (1280 × 720, ≤ 60 s, ≤ 10 MB, blurred) |
| `dashboard/backcheck.mjs csv` | 18 | Mac | `node backcheck.mjs csv --state <state outside repo>` | `evidence/live/vast_billing.csv` |
| `ai/report/cost_md.py` | 19 | Mac | `python -m ai.report.cost_md --billing vast_billing.csv --instance vast_instance_end.json --empty instances_empty.txt --out hw/results/cost.md` | `results/cost.md` |
| `ai/report/data_card.py` | 19 | box | `python -m ai.report.data_card --problem 09 --split results/train/split.json --dataset-dir ~/data/<ds> --train-config results/train/train-config.json --out ~/DATA-CARD.md` | `DATA-CARD.md` (copy into the repo) |
| `ai/report/pick_wrong.py` (picks 3–10, best P(≥ 80 % wrong)) | 20 | Mac | `python -m ai.report.pick_wrong --problem 09 --pred …/predictions.jsonl --baseline …/baseline_predictions.jsonl --val …/val_predictions.jsonl --hidden <copy> --out-json m4b.json --sheet m4b_sheet.png` | `m4b.json` · contact sheet PNG |
| `ai/report/compare_md.py` | 19 | Mac | `python -m ai.report.compare_md --problem 09 --train-dir hw/results/train --quality-dir hw/results/quality --picks m4b.json --out hw/results/train/COMPARE.md` | `results/train/COMPARE.md` |
| `ai/report/serving_md.py` | 19 | Mac | `python -m ai.report.serving_md --problem 09 --serving-dir hw/results/serving --serve-logs <copy of ~/hw/run/serve> --heartbeat evidence/live/heartbeat.jsonl --raw hw/results/serving/loadgen_raw.jsonl --out hw/results/serving/SERVING.md` | `results/serving/SERVING.md` (+ K10 recompute check) |
| `ai/report/gz_big.py` | T0 | Mac (repo copy) | `python -m ai.report.gz_big hw/results/serving --apply --keep-dir ~/raw_logs-16a` (LAST, after the reports, before the final commit) | logs > 50 MB → `.gz` + `.gz.sha256` (raw sha256); raw moved out of the repo |

Rules for all of them:

- Generators write into the repo copy on the Mac, never into `~/hw/results` on the box (the tools refuse that path
  while `~/hw/PHASE` exists). Files in `results/` must keep the sha256 the heartbeat recorded.
- The Vast.ai storage state stays outside the repo, is never printed and never copied to the box.
- Lines in `<!-- -->` in a generated file are notes to check by eye, then delete.

## GPU-day order

1. `eval`: `run_eval` baseline + trained on the box copies `manifest.csv` into `results/quality/`.
2. `eval` (box): `data_card` into `~/DATA-CARD.md`.
3. `serve`: `e2e_report pick`, then `record_gpu e2e --files /tmp/c1_items` (tunnel to the web), then
   `e2e_report report` with a read-only copy of `nginx_access.log` -> `E2E.md`.
4. `load` c3: `record_gpu load` while loadgen runs.
5. `failover`: start `record_gpu failover --keep-webm`, then `failover.py`; re-cut with `record_gpu cut --timeline`
   once `failover_timeline.json` is copied back.
6. Any time with the web up: conformance with video, then `tc_gifs` -> `TC-*.gif`.
7. Before teardown: copy `~/hw/results/`, `~/hw/run/serve/*.log` and `nginx_access.log` back (read-only copies).
8. `teardown` step 1: `teardown scrub` -> `vast_instance_end.json`. Step 3 (after delete): `teardown empty --run`.
9. Within 60 min after delete: `backcheck video`. After 1–24 h: `backcheck csv`, then `cost_md`.
10. On the Mac copy: `pick_wrong` (look at the sheet, swap wrong-looking picks), `compare_md`, `serving_md`.
11. Last, before the final commit: `gz_big --apply` on `hw/results/serving` (only logs > 50 MB).
