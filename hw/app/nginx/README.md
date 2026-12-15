# nginx (mock mode)

Official `nginx:1.27` + `templates/default.conf.template` (SPEC section 4). At start the image runs envsubst on the
template, filling `${STUDENT_TAG}` (last field of every log line) and `${AI_API_KEY}` (Bearer check, 401 otherwise).

- Listens on 8080 inside the compose network (`AI_BASE_URL=http://nginx:8080`), not published.
- `least_conn`, passive failover `max_fails=1` (`fail_timeout=10s` track A · `30s` track B),
  track A `proxy_next_upstream error timeout http_502 http_503 non_idempotent`, track B `proxy_buffering off`.
- Track by path: `/v1/detect` → `mock-ai-0:8101`/`mock-ai-1:8201`; `/v1/*` → `mock-ai-0:8001`/`mock-ai-1:8002`.
- Adds `X-Request-Id` (32 hex) and `X-Upstream`; logs the brief's `hw` format to `/var/log/hw/nginx_access.log` and
  `nginx_error.log` (mounted from `app/logs/`).

The GPU box uses its own config rendered by `ai/serve/render_nginx.py` (same log format and headers).
