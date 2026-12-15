# B1–B2 · คำตอบของ dag-planner (ทุกตัวอักษร)

ผลของ `dagplan.py plan id16b --max-agents 4 --accounts yolo1,yolo2,cyolo1` (15 ธ.ค. 2569 17:00) · what-if อยู่ใน [plan/PLAN.whatif-codex-empty.md](../../plan/PLAN.whatif-codex-empty.md)

---

## PLAN · id16b

**Goal:** Build hw/app for problem 06 StormEye (track B, exam ID 16, tag hw-16b-r4hadj) of the CWN Final Homework: start from the proven shared base /workspace/plans/cwn-base/app (Next.js + PostgreSQL Outbox + Dispatcher on port 3430, mock-ai + NGINX mock mode, GPU-side Python kit, Live Training Dashboard, conformance tests) and make it exactly right for StormEye: model Qwen3-VL-2B + LoRA (HF hurricane-damage images, damaged/undamaged + Thai summary), serving vLLM OpenAI server with the LoRA on ports 8001 (GPU 0) / 8002 (GPU 1), SLO p95 ttft_ms <= 2000 ms, p5 speed >= 15 tokens/s, errors < 1 %, box 2x RTX 5090 (or 2x RTX 4090). Source of truth: the repo docs in /workspace/plans/repo-16b/hw/ and the problem file.

Made 2026-12-15 17:00 · max agents 4 · quota: real quota (team.py quota) · time factor k: {'yolo': 0.551, 'review': 0.046}

> Plan only. Nothing ran. KC-QUEST picked accounts from quota and simulated the timing.

## 1. Accounts

| account | 5 h used | week used | week resets in (h) | slots | source |
| --- | --- | --- | --- | --- | --- |
| yolo1 | 36% | 8% | 152.0 | 4 | real |
| yolo2 | 36% | 8% | 152.0 | 4 | real |
| cyolo1 | 0% | 0% | 167.7 | 3 | real |

## 2. DAG

![DAG](dag.png)

**Critical path:** B01 → B02 → B05 → B12 · 9.6M tok

## 3. Who does what, when

![Gantt](gantt-plan.png)

| block | skill | title | size · M tok | waits for | rank | accounts (role) | start–end min | KC-QUEST reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B01 | cyolo | Skeleton: copy shared base, set problem env | S · 0.6 | – | 9.6 | cyolo1 (do) | 0.0–7.5 | cyolo1 30.3 (U=0.125 F=0.002 R=0.984 V=0.7 L=0.0) · cap 37.54M · 5h 1.56% / week 0.2% |
| B02 | review | Adapter 06 rules audit + unit tests | L · 3 | B01 | 9 | yolo2 (do), cyolo1 (check) | 15.0–16.7 | yolo2 28.2 (U=0.136 F=0.011 R=0.562 V=0.938 L=0.0) · cap 40.67M · 5h 7.8% / week 0.98% · 2nd yolo1 27.6 · cyolo1 21.2 (U=0.125 F=0.003 R=0.867 V=0.657 L=0.667) · cap 31.49M · 5h 2.34% / week 0.29% |
| B03 | yolo | BUG_MODE=1: exactly the 3 secret bugs | M · 1.5 | B01 | 7.5 | yolo1 (do) | 7.5–14.4 | yolo1 26.3 (U=0.136 F=0.005 R=0.601 V=0.781 L=0.0) · cap 40.67M · 5h 3.9% / week 0.49% · 2nd yolo2 26.3 |
| B04 | cyolo | Test fixtures for every TEST-DATA file | M · 1.5 | B01 | 7.5 | cyolo1 (do) | 7.5–26.2 | cyolo1 27.5 (U=0.125 F=0.005 R=0.945 V=0.547 L=0.0) · cap 36.94M · 5h 3.9% / week 0.49% |
| B05 | yolo | Playwright e2e: minimum TCs (TEST-PLAN 4.1) | L · 3 | B02, B04 | 6 | yolo1 (do) | 26.2–40.0 | yolo1 20.1 (U=0.136 F=0.011 R=0.507 V=0.625 L=0.25) · cap 39.29M · 5h 7.8% / week 0.98% · 2nd yolo2 19.7 |
| B06 | yolo | Playwright e2e: rule TCs (TEST-PLAN 4.2) | L · 3 | B03, B04 | 6 | yolo2 (do) | 35.2–49.0 | yolo2 22.2 (U=0.136 F=0.011 R=0.479 V=0.625 L=0.0) · cap 40.67M · 5h 7.8% / week 0.98% · 2nd yolo1 19.0 |
| B07 | debate | Decide training settings for the 60-min window | S · 0.6 | B01 | 6.6 | yolo1 (claude), cyolo1 (codex), yolo2 (judge) | 26.2–35.2 | yolo1 24.6 (U=0.136 F=0.002 R=0.585 V=0.688 L=0.0) · cap 40.67M · 5h 1.56% / week 0.2% · 2nd yolo2 24.0 · cyolo1 25.1 (U=0.125 F=0.002 R=0.852 V=0.482 L=0.0) · cap 32.44M · 5h 1.56% / week 0.2% · yolo2 24.1 (U=0.136 F=0.001 R=0.557 V=0.688 L=0.0) · cap 40.67M · 5h 0.47% / week 0.06% |
| B08 | yolo | Box runbook script (recorder first, all phases) | M · 1.5 | B07 | 6 | yolo1 (do) | 35.2–42.1 | yolo1 19.4 (U=0.136 F=0.005 R=0.468 V=0.625 L=0.25) · cap 39.29M · 5h 3.9% / week 0.49% · 2nd yolo2 19.0 |
| B09 | cyolo | Serving + load config check for this problem | M · 1.5 | B01 | 6 | cyolo1 (do) | 7.5–26.2 | cyolo1 21.9 (U=0.125 F=0.005 R=0.906 V=0.438 L=0.333) · cap 34.52M · 5h 3.9% / week 0.49% |
| B10 | cyolo | App README: fresh clone runs with 3 commands | S · 0.6 | B01 | 3.6 | cyolo1 (do) | 7.5–15.0 | cyolo1 15.7 (U=0.125 F=0.002 R=0.891 V=0.262 L=0.667) · cap 32.09M · 5h 1.56% / week 0.2% |
| B11 | review | Security + evidence rules review | M · 1.5 | B08, B09 | 4.5 | yolo1 (do), cyolo1 (check) | 42.1–42.9 | yolo1 19.0 (U=0.136 F=0.005 R=0.429 V=0.469 L=0.0) · cap 40.67M · 5h 3.9% / week 0.49% · 2nd yolo2 16.7 · cyolo1 22.5 (U=0.125 F=0.001 R=0.84 V=0.328 L=0.0) · cap 31.84M · 5h 1.17% / week 0.15% |
| B12 | yolo | Integrate + test: compose up, all suites green | L · 3 | B02, B03, B04, B05, B06, B07, B08, B09, B10, B11 | 3 | yolo2 (do) | 49.0–62.8 | yolo2 16.4 (U=0.136 F=0.011 R=0.401 V=0.312 L=0.0) · cap 40.67M · 5h 7.8% / week 0.98% · 2nd yolo1 15.6 |

Total ≈ **62.8 min** · peak 4 agents at once.
Reason shorthand: U urgency (week reset soon) · F fit · R 5 h room · V speed × critical · L load.
