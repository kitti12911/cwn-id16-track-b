# PLAN · id16b

**Goal:** Build hw/app for problem 06 StormEye (track B, exam ID 16, tag hw-16b-r4hadj) of the CWN Final Homework: start from the proven shared base /workspace/plans/cwn-base/app (Next.js + PostgreSQL Outbox + Dispatcher on port 3430, mock-ai + NGINX mock mode, GPU-side Python kit, Live Training Dashboard, conformance tests) and make it exactly right for StormEye: model Qwen3-VL-2B + LoRA (HF hurricane-damage images, damaged/undamaged + Thai summary), serving vLLM OpenAI server with the LoRA on ports 8001 (GPU 0) / 8002 (GPU 1), SLO p95 ttft_ms <= 2000 ms, p5 speed >= 15 tokens/s, errors < 1 %, box 2x RTX 5090 (or 2x RTX 4090). Source of truth: the repo docs in /workspace/plans/repo-16b/hw/ and the problem file.

Made 2026-12-15 17:00 · max agents 4 · quota: assumed (no account called) · time factor k: {'yolo': 0.551, 'review': 0.046}

> Plan only. Nothing ran. KC-QUEST picked accounts from quota and simulated the timing.

## 1. Accounts

| account | 5 h used | week used | week resets in (h) | slots | source |
| --- | --- | --- | --- | --- | --- |
| yolo1 | 36.0% | 0% | 168.0 | 4 | assumed |
| yolo2 | 36.0% | 0% | 168.0 | 4 | assumed |
| cyolo1 | 100.0% | 0% | 168.0 | 0 | assumed |

## 2. DAG

![DAG](dag.png)

**Critical path:** B01 → B02 → B05 → B12 · 9.6M tok

## 3. Who does what, when

![Gantt](gantt-plan.png)

| block | skill | title | size · M tok | waits for | rank | accounts (role) | start–end min | KC-QUEST reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B01 | cyolo | Skeleton: copy shared base, set problem env | S · 0.6 | – | 9.6 | **unassigned** | – | no account can take role do (0.6M) |
| B02 | review | Adapter 06 rules audit + unit tests | L · 3 | B01 | 9 | **blocked** | – | waits for a block nobody can take |
| B03 | yolo | BUG_MODE=1: exactly the 3 secret bugs | M · 1.5 | B01 | 7.5 | **blocked** | – | waits for a block nobody can take |
| B04 | cyolo | Test fixtures for every TEST-DATA file | M · 1.5 | B01 | 7.5 | **blocked** | – | waits for a block nobody can take |
| B05 | yolo | Playwright e2e: minimum TCs (TEST-PLAN 4.1) | L · 3 | B02, B04 | 6 | **blocked** | – | waits for a block nobody can take |
| B06 | yolo | Playwright e2e: rule TCs (TEST-PLAN 4.2) | L · 3 | B03, B04 | 6 | **blocked** | – | waits for a block nobody can take |
| B07 | debate | Decide training settings for the 60-min window | S · 0.6 | B01 | 6.6 | **blocked** | – | waits for a block nobody can take |
| B08 | yolo | Box runbook script (recorder first, all phases) | M · 1.5 | B07 | 6 | **blocked** | – | waits for a block nobody can take |
| B09 | cyolo | Serving + load config check for this problem | M · 1.5 | B01 | 6 | **blocked** | – | waits for a block nobody can take |
| B10 | cyolo | App README: fresh clone runs with 3 commands | S · 0.6 | B01 | 3.6 | **blocked** | – | waits for a block nobody can take |
| B11 | review | Security + evidence rules review | M · 1.5 | B08, B09 | 4.5 | **blocked** | – | waits for a block nobody can take |
| B12 | yolo | Integrate + test: compose up, all suites green | L · 3 | B02, B03, B04, B05, B06, B07, B08, B09, B10, B11 | 3 | **blocked** | – | waits for a block nobody can take |

Total ≈ **0 min** · peak 0 agents at once.
Reason shorthand: U urgency (week reset soon) · F fit · R 5 h room · V speed × critical · L load.
