# SPEC · CWN Final Homework shared base

This folder (`app/`) becomes `hw/app/` in each homework repository. It is a **problem-neutral base**: the whole
system for the Final Homework, with a pluggable **problem adapter**. Three demo adapters prove the design:
`07` SiteGate (track A, image), `02` VoiceOfCustomer (track B, text), `04` ShopSnap (track B, image).

**Source of truth:** `ref/brief.md` (Thai, the teacher's brief) and `ref/problems/*.md`. If this SPEC and the brief
disagree, the brief wins: write the difference in your one-line answer. Proven code from earlier labs is in
`ref/week3/` (YOLO train/eval/serve, Qwen3-VL LoRA train + vLLM serve): reuse it, do not reinvent it.

Every block: write only your own files (listed in your block), keep to the folder layout below, use the exact names
in this SPEC, and never put secrets in files (`.env.example` only has the public test values from the brief).

## 1. Folder layout (fixed)

```text
app/
├── docker-compose.yml        services: web · db · nginx · mock-ai-0 · mock-ai-1 (exact names, no others)
├── .env.example              mock-mode values (section 2)
├── README.md                 3-command start + how to switch problem / track
├── web/                      Next.js 14 App Router, TypeScript, node-postgres (`pg`), no ORM
│   ├── db/schema.sql · db/seed.ts · db/migrate.ts
│   ├── problems/             types.ts · index.ts (registry) · p07.ts · p02.ts · p04.ts
│   ├── lib/rules/            index.ts (G1–G12 helpers) · logprobs.ts · bugs.ts
│   ├── lib/dispatcher/       index.ts (Outbox worker) · ai-client.ts · telemetry.ts
│   ├── lib/                  db.ts · auth.ts · env.ts · time.ts
│   ├── app/                  pages + app/api/** routes
│   ├── instrumentation.ts    starts migrate + seed + dispatcher once per server start
│   └── tests/unit/           vitest
├── mock-ai/                  Node + TypeScript (tsx); imports ../web/problems at build time
├── nginx/                    templates/default.conf.template (mock mode)
├── logs/                     nginx_access.log · nginx_error.log (mounted from the nginx container)
├── dashboard/                Live Training Dashboard + timelapse capture (runs on the Mac)
├── ai/                       Python 3.11, runs on the rented GPU box
│   ├── common/               nonce.py · tag.py · phase.py · jsonl.py · stats_server.py
│   ├── problems/             p07.py · p02.py · p04.py (answer from raw, truth, data prep, prompts)
│   ├── train/                train_yolo.py · train_lora.py · logging_cb.py · curves.py · model_card.py
│   ├── serve/                track_a/server.py · track_a/cluster.sh · track_b/cluster.sh · render_nginx.py · templates/
│   ├── eval/                 run_eval.py · metrics.py
│   ├── loadgen/              loadgen.py · summarize.py · failover.py
│   └── tests/                pytest
└── tests/conformance/        Playwright tests that mirror the teacher's V1–V17 (mock mode)
```

## 2. Environment (`.env`, read by web and mock-ai)

| Name | Mock default | Meaning |
| --- | --- | --- |
| `AI_MODE` | `mock` | `mock` or `gpu` |
| `PROBLEM` | `07` | which adapter (`07` · `02` · `04`; later the real problem) |
| `STUDENT_TAG` | `hw-16a-mock00` | machine label `hw-<exam><a/b>-<nonce6>`; last field of every log line |
| `AI_BASE_URL` | `http://nginx:8080` | mock: compose nginx · gpu: rented box (via `.env`) |
| `AI_API_KEY` | `mock-key` | sent as `Authorization: Bearer <key>`; nginx returns 401 without it |
| `ENABLE_TEST_API` | `1` | turns on `/api/test/*` |
| `TEST_KEY` | `hw-test-key` | header `X-Test-Key` for the test API |
| `BUG_MODE` | `0` | `1` turns on the 3 planted bugs (section 6) |
| `MOCK_DELAY_MS` | `200` | mock processing time per item |
| `DATABASE_URL` | `postgres://hw:hw@db:5432/hw` | |
| `SESSION_SECRET` | `dev-only-secret` | HMAC for the session cookie |
| `GIT_COMMIT` | `dev` | short sha shown in the build-stamp (passed as build arg) |
| `VAST_INSTANCE_ID` | empty | shown in the build-stamp in gpu mode |
| `DISPATCH_CONCURRENCY` | `8` | parallel in-flight items |

Start: `cd hw/app && cp .env.example .env && docker compose up -d --build` → `GET http://127.0.0.1:3430/api/health`
returns 200 `{"status":"ok"}` in ≤ 600 s with no other step. Web listens on **3430**. A batch of 30 items reaches
final status in ≤ 60 s. Test users (password `Hw-test-pass`): `staff1` (submitter, U1) · `staff2` (submitter, U2) ·
`reviewer1` (reviewer, all units) · `admin1` (admin). Seed them on every start (idempotent, bcrypt hashes).

## 3. Problem adapter (`web/problems/types.ts`) — the only problem-specific code in the web

```ts
export type Status = 'OK' | 'WARN' | 'ALERT' | 'INVALID';
export type ItemKind = 'image' | 'text';
export interface BoundaryCase { rule: string; input: string; expect: Status }   // input = file name or text
export interface Problem {
  id: string; name: string; track: 'A' | 'B'; itemKind: ItemKind;
  redBelowTenths: number;            // G10, e.g. 900 = 90.0 (integers only, see brief "compare as integers")
  // track A
  classes?: string[]; countMap?: Record<string, string>;   // answer key -> class name
  // track B
  mainField?: string; maxTokens?: number; systemPrompt?: string; modelName?: string;
  textLength?(text: string): number; // length used by G2 and rules (e.g. p02 ignores the mock prefix)
  mockRaw(itemName: string, text: string | null): MockRaw;   // what the mock returns (section 4)
  toAnswer(raw: unknown): Record<string, unknown> | null;     // raw -> answer (track A: count boxes with conf >= raw.conf_threshold)
  rules(answer: Record<string, unknown> | null, item: { text: string | null; name: string }, bug: boolean): Status; // R1–R4 + G7
  boundaryCases: BoundaryCase[];     // every row of the problem's edge table + G7 examples (used by tests and TEST-DATA)
}
```

`index.ts` exports `getProblem()` (from `PROBLEM`). Adapters `p07`, `p02`, `p04` follow `ref/problems/*.md` §4–§5
exactly (answer schema, mock format, R1–R4, edge table, red threshold). `answer = null` → status `ERROR` (G5 path),
except where the problem file says otherwise.

Track B confidence (`web/lib/rules/logprobs.ts`): `conf = exp(sum of logprob of the tokens that make up the value of
mainField)`; `conf_pct = floor(conf × 100)`. Find the value's character span in `raw.text` and sum the tokens whose
span overlaps it (tokens are concatenated in order to get offsets). Never ask the model for a confidence number.

## 4. AI contract (Dispatcher → NGINX → upstream), same in mock and GPU mode

Every request carries `Authorization: Bearer <AI_API_KEY>` and `X-Item-Name: <encodeURIComponent(name)>`
(the mock reads it; the GPU side ignores it). NGINX adds response headers `X-Request-Id` (32 hex) and `X-Upstream`.
The caller stores both exactly as received.

**Track A** · `POST /v1/detect` · multipart field `file` (with filename) → 200
`{"boxes":[{"cls":"Person","conf":0.9134,"xyxy":[12,40,118,96]}], "conf_threshold":0.25, "imgsz":640}`
— all boxes with conf ≥ 0.10, conf rounded to 4 decimals, xyxy in pixels of the original image.

**Track B** · `POST /v1/chat/completions` (OpenAI / vLLM format) ·
`{"model": <modelName>, "messages":[system, user], "temperature":0, "max_tokens":<maxTokens>, "logprobs":true,
"top_logprobs":1}` · user content = the text, or for images `[{"type":"image_url","image_url":{"url":"data:image/...;base64,..."}}, {"type":"text","text":...}]`.
Raw stored for the item = `{"text": choices[0].message.content, "logprobs": [{"token","logprob"}...], "completion_tokens": n}`.
`stream: true` must also work (SSE `data:` chunks, `[DONE]`, `stream_options.include_usage`) for loadgen.

**Mock (`mock-ai/`)**: one Node server, track from the adapter. Listens on `PORT` (track A: mock-ai-0 `8101`,
mock-ai-1 `8201`; track B: `8001`, `8002`). Waits `MOCK_DELAY_MS`, then answers from `problem.mockRaw(...)`:
track A returns boxes (conf 0.9 for counted boxes); track B returns the JSON text with logprobs built so that the
main-field tokens sum to `ln((conf_pct + 0.5) / 100)` (use `0` for 100), so `floor(exp(sum)×100)` gives back exactly
`conf_pct`. Name or text containing `poison` → HTTP 500 always; `fail2` → HTTP 500 on the first 2 requests for that
exact item name/text, 200 on the 3rd (count per name, in memory). `/health` → 200.

**NGINX** (mock: `nginx` service, port 8080 inside the compose network; GPU: on the box): `least_conn`, passive
failover (`max_fails=1 fail_timeout=10s` track A · `30s` track B, `proxy_next_upstream error timeout http_502 http_503
non_idempotent` for A), checks the Bearer key (401 otherwise), `proxy_buffering off` (B), adds the 2 headers, and
writes the brief's log format (tag literal from `STUDENT_TAG`):

```nginx
log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|$request_method|$uri|${STUDENT_TAG}';
```

Mock logs go to `/var/log/hw/nginx_access.log` + `nginx_error.log`, mounted from `app/logs/`. Use the official
image's `templates/*.template` + envsubst for `${STUDENT_TAG}` and `${AI_API_KEY}`.

## 5. Web behaviour (`ref/brief.md` "ข้อกำหนดของเว็บเพื่อการตรวจ" + "กติกากลาง" G1–G12 — read both fully)

- **Outbox**: one `items` row per item; submit inserts all rows of a batch in one transaction as `QUEUED`, or rejects
  the whole batch (no row) for G1/G2/G3/G6. G6 = HTTP **429** + `Retry-After` at the submit API.
- **Dispatcher** (`web/lib/dispatcher`, started from `instrumentation.ts`, runs inside the web container):
  `DISPATCH_CONCURRENCY` loops. A pick is one short transaction that locks a single `dispatcher_state` row
  (`FOR UPDATE`), applies **G4** (urgent first; at most 4 urgent in a row while a normal item is `QUEUED`; FIFO by
  `received_at` within a group), takes the item with `FOR UPDATE SKIP LOCKED`, sets `PROCESSING`, and on its first
  pick sets `seq = nextval` (global, from 1, reset by `/api/test/reset`). **G5**: up to 3 attempts per item (non-200
  or > 60 s = fail), retried by the same loop; after 3 fails → `ERROR`. `attempts` 0–3. On success: store raw,
  `request_id`, `upstream`, answer = `problem.toAnswer(raw)`, status = `problem.rules(...)` (null answer → `ERROR`).
  Export `pause()`, `resume()`, `isPaused()`, `resetCounters()` for the test API. Paused = no new picks.
- **Telemetry** (`telemetry.ts`, in DB or memory): per upstream (`X-Upstream` value): `count` of 200 answers since
  reset, last result, last time. `state = down` when its last request failed, or it had no answer in the last 30 s
  while another upstream did; else `up`. `telemetry-pending` = normal items `QUEUED` + `PROCESSING`.
- **Status after override (G8)**: reviewer only; reason ≥ 10 chars (Unicode code points after trim); keep
  `original_status`, who, when. Reports (G9) use the status after override.
- **Reports**: per unit U1 · U2 for a date (Asia/Bangkok day of submit). `ok_rate = OK ÷ (OK+WARN+ALERT) × 100`,
  half-up to 1 decimal, `NA` when 0. Red when `ok_rate × 10 < redBelowTenths` (integers). CSV
  `date,unit,total,ok,warn,alert,invalid,error,ok_rate`.
- **Permissions (G12)**: submitter sees and submits own unit only; reviewer sees all, overrides, reports; admin sees
  `/telemetry` only (cannot submit or override). Others → redirect to `/login` or 403.
- **Pages + `data-testid` + `data-*`**: exactly the brief's tables (login, submit, results, override dialog, report,
  telemetry, `build-stamp` on every page). `/results` shows every visible row on one page (≥ 300), newest first, and
  refreshes itself every 2 s. `build-stamp` = `STUDENT_TAG · AI_MODE · GIT_COMMIT · server UTC time` (+ instance id
  in gpu mode).
- **Test API** (`ENABLE_TEST_API=1` + header `X-Test-Key`): `POST /api/test/reset` (clear items/results/reports/
  telemetry, keep users, dispatcher running, seq back to 0) · `POST /api/test/dispatcher {"paused":true|false}`.
- **Counting characters**: Unicode code points after trimming both ends (`[...s.trim()].length`).

## 6. BUG_MODE=1 (3 planted bugs, generic so every problem gets them)

`web/lib/rules/bugs.ts`, used only when `BUG_MODE=1`: (1) G3 accepts an urgent batch of 6; (2) G4 allows 5 urgent in
a row; (3) G6 rejects only when P + n > 201. With `BUG_MODE=0` every rule is exact.

## 7. GPU side (`ai/`, Python 3.11, runs on the rented 2-GPU box)

- `common/nonce.py`: `SEED = int(sha256(NONCE)[:8], 16)` · `ORDER(ids) = sorted(ids, key=sha256(f"{NONCE}:{id}"))` ·
  loadgen item for user u, request j = `ORDER[(u + j) % len(ORDER)]`. `tag.py`: `hw-<exam><a|b>-<nonce[:6]>`.
  `phase.py`: read/write `~/hw/PHASE`. `jsonl.py`: append one JSON line + flush. Results go to `~/hw/results/` while
  running (never created later). Times: UTC ISO 8601 with milliseconds and `Z`.
- `common/stats_server.py`: tiny HTTP server on the box (127.0.0.1:9100, reached by SSH tunnel) → JSON with
  `nvidia-smi` per GPU (util, mem), PHASE, tail of `train-log.csv` / `val-log.csv`, eval progress (lines done /
  total, errors, count per upstream of the predictions files), short sha of `~/evidence` HEAD.
- `train/`: `train_yolo.py` (track A, Ultralytics `yolo11s.pt`, reuse `ref/week3/yolo`) and `train_lora.py` (track B,
  LoRA / QLoRA on Qwen3-VL-2B-Instruct or Qwen3-4B-Instruct-2507, reuse `ref/week3/vlm`). Both: seed from nonce, a
  hard stop at `--max-minutes` (≤ 60), **one row per optimizer step** in `train-log.csv`
  (`tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb`), one row per epoch in `val-log.csv`
  (`tag,ts_utc,epoch,step,val_loss,val_metric`), `train-config.json`, `model-card.json` (sha256 + bytes of assets),
  `curves.png`, `split.json`, weights into `results/train/weights/`. Track A saves `baseline.pt` when the problem
  says so (p07: end of epoch 3). The problem module gives the data (download, split sizes, prompts, truth).
- `serve/track_a/server.py`: FastAPI micro-batching (env `PORT`, `WEIGHTS`, `MAX_BATCH` default 32, `MAX_WAIT_MS` 5,
  `IMGSZ`, `CONF_THRESHOLD`), `POST /v1/detect` per section 4, `/health`. `track_a/cluster.sh c1|c2|c3|stop|stop-gpu1`
  (ports 8101–8104 GPU 0, 8201–8204 GPU 1, `CUDA_VISIBLE_DEVICES` per group). `track_b/cluster.sh c1|c2|c3|stop|stop-gpu1`
  (vLLM, ports 8001 GPU 0 / 8002 GPU 1, `--lora-modules trained=<adapter>`, base served as the baseline,
  `--max-num-seqs`, `--gpu-memory-utilization 0.90`, logprobs on). `render_nginx.py --track A|B --config c1|c2|c3
  --tag … --key …` writes `nginx.conf` / `nginx_c1.conf` / `nginx_c2.conf` with logs in `~/hw/results/serving/`.
- `eval/run_eval.py`: hidden set (`manifest.csv` + files named by id) or validation (`split.json` with truth), sent
  through `http://127.0.0.1:8080` in `ORDER`, 1 request per item, 4 in parallel, writes `predictions.jsonl` /
  `baseline_predictions.jsonl` / `val_predictions.jsonl` with the brief's schema (`tag,id,model,request_id,x_upstream,
  t_send,t_recv,status,raw,answer,[truth],error`). Failed item → `answer: null` + `error`, never dropped or resent.
  `metrics.py` computes the problem's metrics exactly as `ref/problems/*.md` §6 (rounding rules included).
- `loadgen/loadgen.py --track A|B --config c1|c2|c3|failover`: closed loop, think time 0, levels A
  `1,2,4,8,16,32,48,64,96,128,192,256` · B `1,2,4,8,16,32,64,128,256,512`, 10 s warm-up + 60 s measured per level,
  stop after 2 failing levels in a row, 60 s timeout, one line per request in `loadgen_raw.jsonl` (fields in the brief,
  B with `stream:true`, `ttft`, `completion_tokens`, `stream_broken`). `summarize.py` recomputes `summary.json` with
  the brief's exact definitions (nearest-rank percentiles, counted window `[start+10 s, start+70 s)`, capacity, first
  run only). `failover.py`: N_f = max(1, floor(cap_c3 × 0.5)) users for 90 s, runs `cluster.sh stop-gpu1` at second 30,
  writes `failover_timeline.json` and the failover part of `summary.json`.

## 8. Dashboard (`dashboard/`, runs on the Mac)

A small Node server (port 3440) serving one page, 1280×720, 4 panels as in the brief ("ขั้นที่ 4"): (1) latest
Vast.ai Instances screenshot, (2) both GPUs from `stats_server` via tunnel (refresh ≤ 5 s), (3) loss + val metric
charts from the logs, (4) eval progress; corner: UTC clock with seconds, nonce, short evidence sha, phase.
`capture.mjs`: every 20 s, (a) open `https://cloud.vast.ai/instances/` with the Playwright storage state at
`$VAST_STATE` (path outside the repo), **inject CSS that blurs email, balance/credit and keys**, screenshot for panel
1; (b) screenshot the dashboard → `train_0001.jpg` … / `eval_0001.jpg` … (JPEG q70, 1280 wide, ≤ 150 KB) and `scp`
each to the box `~/evidence/evidence/live/timelapse/frames/` at once. `make_video.sh` runs the brief's ffmpeg lines.

## 9. Tests

- `web/tests/unit` (vitest): every adapter's `boundaryCases`, G1–G12 edges, logprob confidence, BUG_MODE flips.
- `ai/tests` (pytest): nonce/ORDER, metrics hand examples from the problem files, `summarize.py` on a synthetic
  `loadgen_raw.jsonl` with known answers, answer-from-raw parity with the web adapters.
- `tests/conformance` (Playwright, Node): V1–V17 from the brief against mock mode (`PROBLEM` from env; V2–V5 use the
  adapter's `boundaryCases`; V16 uses `docker compose stop mock-ai-1`).
