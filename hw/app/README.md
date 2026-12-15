# StormEye · CWN Final Homework

StormEye (problem 06, track B) classifies hurricane damage as `damaged` or `undamaged` and produces a Thai summary. The app uses Next.js, a PostgreSQL outbox and dispatcher, and NGINX. Mock mode needs no GPU.

## Start from a fresh clone

With Docker and Docker Compose installed, run these three commands from the repository root:

```sh
cd hw/app
cp .env.example .env
docker compose up -d --build
```

Open http://localhost:3430 and check http://localhost:3430/api/health for HTTP 200. Allow up to 600 seconds for startup. Only web port **3430** is published in mock mode; NGINX listens on **8080** inside the Compose network and routes to mock upstreams on **8001** and **8002**. PostgreSQL is internal. NGINX logs are in `logs/`.

## Configuration

`.env.example` contains local mock values. `PROBLEM=06`, `STUDENT_TAG=hw-16b-r4hadj`, `AI_MODE=mock`, and `AI_BASE_URL=http://nginx:8080` select StormEye and the mock proxy. `AI_API_KEY` authenticates requests to the proxy; `DATABASE_URL` and `SESSION_SECRET` configure the database and sessions. `ENABLE_TEST_API` and `TEST_KEY` enable and protect test endpoints; `BUG_MODE=0` uses normal rules, `MOCK_DELAY_MS` controls mock latency, and `DISPATCH_CONCURRENCY` controls dispatcher workers. `GIT_COMMIT` sets the build stamp and `VAST_INSTANCE_ID` identifies a GPU instance when used. The example credentials are for local testing only. Keep real credentials in `.env` and never commit it.

## Tests

From `hw/app`, with the mock stack running and healthy:

```sh
(cd web && npm ci && npm test)                                  # Vitest
python3 -m pytest ai/tests -q -rs                               # pytest
(cd tests/conformance && npm ci && npx playwright install chromium && npm run fixtures && PROBLEM=06 npx playwright test)
```

The Python suite requires pytest and its dependencies; some training tests require the GPU-side packages and may be skipped without them. See [TEST.md](TEST.md) for dependencies and further checks. Playwright exercises the running mock stack and may reset test data and restart services; use a disposable database.

## GPU mode

See [`ai/box/`](ai/box/) for the GPU-side setup and serving kit. The intended deployment uses Qwen3-VL-2B with the trained LoRA, one vLLM replica per GPU on ports 8001 and 8002, behind NGINX on port 8080. Set `AI_MODE=gpu`, `AI_BASE_URL` to the GPU box's mapped NGINX address, `AI_API_KEY` to its key, and `VAST_INSTANCE_ID` in `.env`, then recreate the web service. The serving targets are p95 TTFT ≤ 2000 ms, p5 speed ≥ 15 tokens/s, and errors < 1% on two RTX 5090s or two RTX 4090s.

Stop with `docker compose down`; add `-v` only to delete the database volume.
