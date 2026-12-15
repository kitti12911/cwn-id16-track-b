# mock-ai

Mock AI server for `AI_MODE=mock` (SPEC section 4). One Node 20 + tsx server; the track and the answers come from
the problem adapter picked by `PROBLEM` (`../web/problems`), so nothing here is problem-specific.

| Track | Route | mock-ai-0 | mock-ai-1 |
| --- | --- | --- | --- |
| A | `POST /v1/detect` (multipart `file`) | 8101 | 8201 |
| B | `POST /v1/chat/completions` (normal + `stream: true`), `GET /v1/models` | 8001 | 8002 |

- Answer = `problem.mockRaw(name, text)`; name from `X-Item-Name` (URI-encoded), else the uploaded file name.
  Track B logprobs make the main-field tokens sum to `ln((conf_pct + 0.5) / 100)` → `floor(exp(sum)×100) = conf_pct`.
- `poison` in name/text → 500 always · `fail2` → 500 on the first 2 requests of that exact item, 200 on the 3rd.
  The count is shared by both mocks (each asks its peer `GET /_mock/fail2?key=`), because NGINX spreads retries.
  `POST /_mock/reset` clears it. `GET /health` → 200.
- Env: `PROBLEM` · `MOCK_INDEX` (0|1) · `MOCK_DELAY_MS` (200) · optional `MOCK_TRACK` (A|B), `PORT`, `MOCK_PEER`.

Local run: `npm ci && PROBLEM=02 MOCK_INDEX=0 npx tsx server.ts`. In compose the build context is `app/`
(`mock-ai/Dockerfile` copies `web/problems` and `web/lib/rules`).
