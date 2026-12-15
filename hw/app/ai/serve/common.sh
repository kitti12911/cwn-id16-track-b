# Shared helpers for track_a/cluster.sh and track_b/cluster.sh (sourced, not run).
# Upstream processes: one per port, started with setsid so a whole process group (vLLM EngineCore too) stops at once.
# State lives in $RUN_DIR (default ~/hw/run): serve/<port>.pid · serve/<port>.spec · serve/<port>.log · nginx/.
# NGINX: render_nginx.py writes nginx_c1.conf / nginx_c2.conf / nginx.conf into $RESULTS/serving, the chosen one is
# copied to $RUN_DIR/nginx/nginx_active.conf and nginx runs (or reloads) with it. Logs stay one continuous file.

SERVE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HW_HOME="${HW_HOME:-$HOME/hw}"
RESULTS="${RESULTS:-$HW_HOME/results}"
RUN_DIR="${RUN_DIR:-$HW_HOME/run}"
KEY_FILE="${KEY_FILE:-$HW_HOME/secret/api_key}"
NGINX_BIN="${NGINX_BIN:-nginx}"
PY="${PYTHON:-python3}"
mkdir -p "$RUN_DIR/serve" "$RUN_DIR/nginx" "$RESULTS/serving"

utc_ms() { date -u +%Y-%m-%dT%H:%M:%S.%3NZ; }
log() { echo "[$(utc_ms)] $*"; }

ensure_key() {                       # $AI_API_KEY wins; else the box-only key file (made once, mode 600)
  if [ -n "${AI_API_KEY:-}" ]; then export AI_API_KEY; return 0; fi
  if [ ! -s "$KEY_FILE" ]; then
    mkdir -p "$(dirname "$KEY_FILE")"; chmod 700 "$(dirname "$KEY_FILE")"
    ( umask 077; openssl rand -hex 32 > "$KEY_FILE" )
    log "new API key written to $KEY_FILE (put the same value in the web .env as AI_API_KEY)"
  fi
}

ensure_tag() {
  if [ -z "${STUDENT_TAG:-}" ] && [ -s "$HW_HOME/TAG" ]; then STUDENT_TAG="$(tr -d '[:space:]' < "$HW_HOME/TAG")"; fi
  if [ -z "${STUDENT_TAG:-}" ]; then echo "STUDENT_TAG is not set (env or $HW_HOME/TAG)" >&2; exit 2; fi
  export STUDENT_TAG
}

port_alive() { curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:$1/health"; }

pids_on_port() {                     # listeners on 127.0.0.1/0.0.0.0:<port>; ss when present, else /proc
  if command -v ss > /dev/null; then
    ss -ltnpH "sport = :$1" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u; return
  fi
  python3 - "$1" <<'PY'
import os, sys
port = "%04X" % int(sys.argv[1]); inodes = set()
for f in ("/proc/net/tcp", "/proc/net/tcp6"):
    try:
        for line in open(f).readlines()[1:]:
            c = line.split()
            if c[1].endswith(":" + port) and c[3] == "0A":
                inodes.add("socket:[%s]" % c[9])
    except OSError:
        pass
for pid in filter(str.isdigit, os.listdir("/proc")):
    try:
        if any(os.readlink(f"/proc/{pid}/fd/{fd}") in inodes for fd in os.listdir(f"/proc/{pid}/fd")):
            print(pid)
    except OSError:
        pass
PY
}

# start_port <port> <gpu> <spec> <cmd...>: keep a healthy process with the same spec, else (re)start it.
start_port() {
  local port=$1 gpu=$2 spec=$3; shift 3
  if [ -f "$RUN_DIR/serve/$port.spec" ] && [ "$(cat "$RUN_DIR/serve/$port.spec")" = "$spec" ] && port_alive "$port"; then
    log "keep  :$port (GPU $gpu) $spec"; return 0
  fi
  stop_port "$port" TERM
  log "start :$port (GPU $gpu) $spec"
  echo "[$(utc_ms)] start $spec" >> "$RUN_DIR/serve/$port.log"
  CUDA_VISIBLE_DEVICES=$gpu PORT=$port setsid nohup "$@" >> "$RUN_DIR/serve/$port.log" 2>&1 < /dev/null &
  echo $! > "$RUN_DIR/serve/$port.pid"
  echo "$spec" > "$RUN_DIR/serve/$port.spec"
}

# stop_port <port> [TERM|KILL]: stop the process group, wait up to 5 s, then SIGKILL what is left.
stop_port() {
  local port=$1 sig=${2:-TERM} pg="" p
  [ -f "$RUN_DIR/serve/$port.pid" ] && pg=$(cat "$RUN_DIR/serve/$port.pid")
  [ -n "$pg" ] && kill -"$sig" -- "-$pg" 2>/dev/null
  for p in $(pids_on_port "$port"); do kill -"$sig" "$p" 2>/dev/null; done
  for _ in $(seq 1 50); do
    { [ -z "$pg" ] || ! kill -0 -- "-$pg" 2>/dev/null; } && [ -z "$(pids_on_port "$port")" ] && break
    sleep 0.1
  done
  [ -n "$pg" ] && kill -KILL -- "-$pg" 2>/dev/null
  for p in $(pids_on_port "$port"); do kill -KILL "$p" 2>/dev/null; done
  rm -f "$RUN_DIR/serve/$port.pid" "$RUN_DIR/serve/$port.spec"
}

stop_ports() { local p; for p in "$@"; do stop_port "$p" TERM & done; wait; }

# wait_ready <timeout_s> <port...>
wait_ready() {
  local limit=$1 t0 p; shift; t0=$(date +%s)
  for p in "$@"; do
    until port_alive "$p"; do
      if [ $(( $(date +%s) - t0 )) -ge "$limit" ]; then
        log "port $p not ready after ${limit}s, see $RUN_DIR/serve/$p.log"; tail -n 20 "$RUN_DIR/serve/$p.log"; return 1
      fi
      if [ -f "$RUN_DIR/serve/$p.pid" ] && ! kill -0 "$(cat "$RUN_DIR/serve/$p.pid")" 2>/dev/null; then
        log "port $p process exited, see $RUN_DIR/serve/$p.log"; tail -n 20 "$RUN_DIR/serve/$p.log"; return 1
      fi
      sleep 2
    done
  done
  log "ready after $(( $(date +%s) - t0 )) s: $*"
}

# use_nginx <track> <config> [procs_per_gpu]: render all 3 files, switch the running nginx to <config>.
use_nginx() {
  local track=$1 config=$2 ppg=${3:-4} file active="$RUN_DIR/nginx/nginx_active.conf" keyarg=()
  ensure_tag; ensure_key
  [ -z "${AI_API_KEY:-}" ] && keyarg=(--key-file "$KEY_FILE")     # else render reads $AI_API_KEY (not in `ps`)
  "$PY" "$SERVE_DIR/render_nginx.py" --track "$track" --config all --tag "$STUDENT_TAG" ${keyarg[@]+"${keyarg[@]}"} \
    --procs-per-gpu "$ppg" --out-dir "$RESULTS/serving" --run-dir "$RUN_DIR/nginx" \
    ${FAIL_TIMEOUT:+--fail-timeout "$FAIL_TIMEOUT"} ${MAX_FAILS:+--max-fails "$MAX_FAILS"} > /dev/null || exit 1
  case "$config" in c1) file=nginx_c1.conf ;; c2) file=nginx_c2.conf ;; *) file=nginx.conf ;; esac
  cp "$RESULTS/serving/$file" "$active.new" && chmod 600 "$active.new" && mv "$active.new" "$active"
  "$NGINX_BIN" -t -q -c "$active" || { log "nginx -t failed for $file"; exit 1; }
  if [ -s "$RUN_DIR/nginx/nginx.pid" ] && kill -0 "$(cat "$RUN_DIR/nginx/nginx.pid")" 2>/dev/null; then
    "$NGINX_BIN" -c "$active" -s reload
  else
    "$NGINX_BIN" -c "$active"
  fi
  echo "$config" > "$RUN_DIR/nginx/active_config"
  log "nginx :8080 -> $file (track $track $config)"
}

nginx_stop() {
  [ -s "$RUN_DIR/nginx/nginx.pid" ] && "$NGINX_BIN" -c "$RUN_DIR/nginx/nginx_active.conf" -s quit && log "nginx stopped"
}

status_ports() {
  local p
  echo "nginx: $(cat "$RUN_DIR/nginx/active_config" 2>/dev/null || echo none)"
  for p in "$@"; do
    if port_alive "$p"; then echo ":$p up   $(cat "$RUN_DIR/serve/$p.spec" 2>/dev/null)"; else echo ":$p down"; fi
  done
}
