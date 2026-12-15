# TEST · StormEye (problem 06 · track B · `hw-16b-r4hadj`) · B12 integrate + test

Run on 2026-12-15, 20:20–20:48 (UTC+7), by yolo2 inside the shared agent container, against the real compose stack
`COMPOSE_PROJECT_NAME=id16b` (web · db · nginx · mock-ai-0 · mock-ai-1). Every number below is copied from the tool output.
Steps that bind a port ran inside `flock /workspace/plans/.ports.lock`, and each one ended with
`docker compose -p id16b down -v` (exit 0). Before each `up`, the script waited until port 3430 had stopped answering.
Afterwards, no `id16b` containers or volumes were left.

Tools: Node 22.23.3 · Python 3.12.3 · pytest 9.2.0 · Docker Compose 5.6.0 · Playwright 1.64.0 (Chromium).

## Summary

| Check | Result |
| --- | --- |
| `cp .env.example .env && docker compose -p id16b up -d --build` → `/api/health` | **200 `{"status":"ok"}` after 12 s** (both runs; images were cached, so this was not a `--no-cache` build) · limit 600 s |
| vitest (`web/`) | **310 passed** (7 files) |
| `tsc --noEmit` web · conformance | **0 errors** both |
| pytest (`ai/tests`, full suite, under ports lock) | **314 passed, 5 skipped** in 54.61 s (skips = GPU-box packages `datasets`, `ultralytics`, `peft`) |
| Conformance `PROBLEM=06` (V1–V18) | **19/19 passed** (3.6 min) · V17: rules failing with `BUG_MODE=1` = **G3 G4 G6** |
| e2e `tests/e2e` (TEST-PLAN 4.1 + 4.2) | **46/46 passed** (10.3 min): min.spec 19/19 · rules.spec 27/27 |
| TC-BUG-1 child runner with `BUG_MODE=1` | **42/45 passed** · failing: TC-G3-2, TC-G4-1, TC-G6-1 → rules **G3 G4 G6** (≥ 3 ✓) |
| `bash -n ai/box/run_16b.sh ai/serve/track_b/cluster.sh` | ok (syntax check only; GPU parts not run here) |
| TC-GPU-1 | **not run**: it needs the rented 2-GPU box (EC-5) |

No test failed, so no other block's files needed fixing. The only file B12 wrote is this one. It also created
`.env` from `.env.example` (mock values; ignored by git) and ran `npm ci` in `tests/conformance`.

## 1. Stack up + health

`/tmp/b12/locked.sh` (kept outside the repo; one script per stage: `conf` and `e2e`):

```text
== conf start 20:27:47
up exit=0
health={"status":"ok"} after 12 s
db Up 7 seconds (healthy) · mock-ai-0 Up 7 seconds · mock-ai-1 Up 8 seconds · nginx Up 6 seconds · web Up 2 seconds (health: starting)
...
down exit=0 20:31:40
== e2e start 20:37:52
up exit=0
health={"status":"ok"} after 12 s
...
down exit=0 20:48:26
```

nginx access log lines (`logs/nginx_access.log`, last field = `STUDENT_TAG`). The second and third show the
track B POST retry after mock-ai-1 was stopped (TC-FO-1):

```text
e62b4432352e4f7185d09f2609c036a1|1797341498.896|172.18.0.2:8002|0.201|0.201|200|POST|/v1/chat/completions|hw-16b-r4hadj
2201924c3eb34896f118418ebad00b4e|1797342471.372|172.18.0.4:8002, 172.18.0.3:8001|5.003, 0.207|5.210|200|POST|/v1/chat/completions|hw-16b-r4hadj
fefd4c07e1a16b02e67cea2a7c3965d4|1797342486.358|172.18.0.3:8001|0.202|0.202|200|POST|/v1/chat/completions|hw-16b-r4hadj
```

## 2. Unit tests, type checks, pytest

```bash
cd web && npx vitest run
#  ✓ bugs.test.ts (19) · logprobs.test.ts (23) · dispatcher.test.ts (2) · ai-client.test.ts (1)
#  ✓ rules.test.ts (71) · problems.test.ts (147) · p06.test.ts (47)
#  Test Files 7 passed (7) · Tests 310 passed (310) · Duration 2.85s
cd web && npx tsc --noEmit -p .                         # exit 0
cd tests/conformance && npm ci && npx tsc --noEmit -p . # exit 0
flock /workspace/plans/.ports.lock bash -c 'python3 -m pytest ai/tests -q -rs; docker compose -p id16b down -v'
#  SKIPPED [1] test_train.py:122 datasets · [1] test_train.py:313 ultralytics · [3] test_train.py:387 peft
#  314 passed, 5 skipped, 1 warning in 54.61s
```

The serving suite's earlier "2 cluster port-test failures with concurrent listeners" (SERVING-CHECK.md, B09) did not
recur: the full suite is clean when it runs under the ports lock.

## 3. Conformance (V1–V18) · `PROBLEM=06`

```bash
cd tests/conformance && COMPOSE_PROJECT_NAME=id16b PROBLEM=06 npx playwright test
# [conformance] PROBLEM=06 fixtures → tests/conformance/fixtures-out/06
# stats: {"duration":217389,"expected":19,"skipped":0,"unexpected":0,"flaky":0}
```

| V | s | V | s |
| --- | --- | --- | --- |
| V1–V5 | ✓ | V12 G8 override | ✓ 9.3 |
| V6 G7 | ✓ 3.1 | V13 (1) G9 G10 | ✓ 32.3 |
| V7 G1 G2 | ✓ 7.3 | V13 (2) G11 CSV | ✓ 8.5 |
| V8 G3 | ✓ 4.9 | V14 G12 | ✓ 12.9 |
| V9 G4 | ✓ 5.8 | V15 2 upstreams | ✓ 7.8 |
| V10 G5 | ✓ 7.3 | V16 stop mock-ai-1 | ✓ 23.3 |
| V11 G6 | ✓ 8.9 | V18 batch-summary (TC-SUM-1) | ✓ 4.1 |
| | | V17 `BUG_MODE=1` | ✓ 48.8 · `[V17] rules failing with BUG_MODE=1: G3 G4 G6` |

**19 passed (3.6m)** · EC-3 (V1–V17 17/17) met.

## 4. e2e · TEST-PLAN §4 (`tests/e2e`)

```bash
cd tests/e2e && COMPOSE_PROJECT_NAME=id16b NODE_PATH=../conformance/node_modules \
  ../conformance/node_modules/.bin/playwright test -c playwright.config.ts
# Running 46 tests using 1 worker … 46 passed (10.3m) · e2e exit=0
# stats: {"duration":620032,"expected":46,"skipped":0,"unexpected":0,"flaky":0}
```

`tests/e2e` has no `package.json`. It borrows `@playwright/test` from `tests/conformance/node_modules` through `NODE_PATH`.

### 4.1 Problem minimum (19/19 · EC-1)

TC-R1-1…6, TC-R2-1…3, TC-R3-1…3, TC-R4-1…3, TC-PRI-1, TC-PRI-2, TC-SUM-1 and TC-MOCK-1 all **passed**, at 4.0–4.4 s each.

### 4.2 Shared rules + system (27/27)

| TC | s | note from the test |
| --- | --- | --- |
| TC-SYS-1 | 7.7 | stamp: `hw-16b-r4hadj · mock · dev · 2026-12-15 13:39:31 UTC` |
| TC-AUTH-1 | 8.3 | |
| TC-UI-1 | 15.2 | 300 rows one page · report-date today |
| TC-G1-1 | 4.1 | 30 items final after **2.5 s** (limit 60 s) |
| TC-G1-2 · TC-G2-1 · TC-G2-2 | 4.3 · 3.4 · 3.8 | |
| TC-G3-1 · TC-G3-2 | 2.9 · 2.9 | |
| TC-G4-1 | 5.8 | pick order `UUUUNUUUUNUUNNNNNNNN` |
| TC-G4-2 | 5.5 | |
| TC-G5-1 · TC-G5-2 | 4.0 · 7.3 | |
| TC-G6-1 | 8.0 | 199/200 accepted · 201 → 429 Retry-After 60 |
| TC-G6-2 | 5.8 | API answer: HTTP 429 Retry-After 120 |
| TC-G8-1 · TC-G8-2 | 8.4 · 4.1 | |
| TC-G9-1 · TC-G9-2 | 9.1 · 17.7 | 49.3 (half-up) red |
| TC-G10-1 / -2 / -3 | 15.0 / 5.9 / 15.9 | 49.9 red · 50.0 none · 50.1 none |
| TC-G11-1 | 6.4 | `2026-12-15,U1,8,2,3,0,2,1,40.0` · `2026-12-15,U2,2,0,0,0,1,1,NA` |
| TC-G12-1 | 6.0 | |
| TC-LB-1 | 7.2 | telemetry `172.18.0.3:8001=15/up 172.18.0.4:8002=15/up` · both in nginx_access.log |
| TC-FO-1 | 41.3 | extra item sent 31.5 s after the stop · `8001=21/up 8002=0/down` |
| TC-BUG-1 | 314.7 | runner exit code 1 · `BUG_MODE=1: 42/45 passed · rules failing: G3 G4 G6` |

The TC-BUG-1 child runner's three expected failures are TC-G3-2 (6-image urgent batch accepted), TC-G4-1 (5 urgent
in a row) and TC-G6-1 (P + n = 201 accepted). They match BUGS-SECRET.md exactly, which meets EC-4 (3/3).

## 5. Exit criteria status (TEST-PLAN §6)

| EC | Status |
| --- | --- |
| EC-1 19/19 | **met** |
| EC-2 ≥ 44/46 mock TCs | **met**: 46/46 (4.1 + 4.2 incl. TC-BUG-1) |
| EC-3 V1–V17 17/17 | **met** (19/19 incl. V18 and V13 split) |
| EC-4 BUG_MODE=1 3/3 | **met**: G3 G4 G6 |
| EC-5 TC-GPU-1 10/10 | **open**: needs the GPU box (`ai/box/run_16b.sh`, RUNBOOK-16b.md) |
| EC-6 GIFs 47/47 | **open**: webm videos are in `tests/e2e/test-results/` (ignored by git); GIFs come from `node dashboard/tc_gifs.mjs --results tests/e2e/test-results/results.json`, which was not run here |
| EC-7 PLAN-REVIEW | outside this app |

## 6. Not verified here

- A `--no-cache` build from a clean clone (both `up` runs reused cached layers; the shared base's clean build took 55 s).
- Anything on the GPU: training, vLLM with the LoRA on 8001/8002, the SLO (p95 TTFT ≤ 2000 ms, p5 ≥ 15 tok/s,
  errors < 1 %), GPU failover, and TC-GPU-1.
