#!/bin/bash
# Track A serving on the rented 2-GPU box (SPEC section 7, brief "การวัด Serving").
#   bash cluster.sh c1         1 process on GPU 0 (:8101), MAX_BATCH=1 (one image at a time)  + nginx_c1.conf
#   bash cluster.sh c2         1 process on GPU 0 (:8101), micro-batching MAX_BATCH (32)      + nginx_c2.conf
#   bash cluster.sh c3         PROCS_PER_GPU (4) processes per GPU: 8101.. on GPU 0, 8201.. on GPU 1 + nginx.conf
#   bash cluster.sh stop       stop every upstream (nginx keeps running)
#   bash cluster.sh stop-gpu1  stop every upstream of GPU group 1 (82xx) now · prints the UTC stop time
#   bash cluster.sh status | nginx-stop
# Env: WEIGHTS (~/hw/results/train/weights/best.pt; baseline.pt for the baseline eval) · MAX_BATCH (32) ·
#      MAX_WAIT_MS (5) · IMGSZ (640) · CONF_THRESHOLD (0.25) · PROCS_PER_GPU (4, 1-4) · STUDENT_TAG · AI_API_KEY
#      (or KEY_FILE ~/hw/secret/api_key) · PYTHON (python3 of the venv) · FAIL_TIMEOUT (10s) · MAX_FAILS (1)
set -u
source "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/common.sh"

SERVER="$SERVE_DIR/track_a/server.py"
WEIGHTS="${WEIGHTS:-$RESULTS/train/weights/best.pt}"
MAX_BATCH="${MAX_BATCH:-32}"
MAX_WAIT_MS="${MAX_WAIT_MS:-5}"
IMGSZ="${IMGSZ:-640}"
CONF_THRESHOLD="${CONF_THRESHOLD:-0.25}"
PROCS_PER_GPU="${PROCS_PER_GPU:-4}"
READY_TIMEOUT="${READY_TIMEOUT:-300}"
ALL_PORTS=(8101 8102 8103 8104 8201 8202 8203 8204)
GPU1_PORTS=(8201 8202 8203 8204)

start_a() {                          # start_a <port> <gpu> <max_batch>
  local spec="weights=$WEIGHTS max_batch=$3 max_wait_ms=$MAX_WAIT_MS imgsz=$IMGSZ conf=$CONF_THRESHOLD gpu=$2"
  start_port "$1" "$2" "$spec" env WEIGHTS="$WEIGHTS" MAX_BATCH="$3" MAX_WAIT_MS="$MAX_WAIT_MS" IMGSZ="$IMGSZ" \
    CONF_THRESHOLD="$CONF_THRESHOLD" HOST=127.0.0.1 "$PY" "$SERVER"
}

need_weights() { [ -s "$WEIGHTS" ] || { echo "WEIGHTS not found: $WEIGHTS" >&2; exit 2; }; }

case "${1:-}" in
  c1|c2)
    need_weights
    [ "$1" = c1 ] && mb=1 || mb=$MAX_BATCH
    [ "$1" = c2 ] && [ "$mb" -lt 2 ] && { echo "c2 needs MAX_BATCH >= 2" >&2; exit 2; }
    stop_ports 8102 8103 8104 "${GPU1_PORTS[@]}"
    start_a 8101 0 "$mb"
    wait_ready "$READY_TIMEOUT" 8101 || exit 1
    use_nginx A "$1" ;;
  c3)
    need_weights
    [[ "$PROCS_PER_GPU" =~ ^[1-4]$ ]] || { echo "PROCS_PER_GPU must be 1-4" >&2; exit 2; }
    ports=()
    for i in $(seq 0 $((PROCS_PER_GPU - 1))); do ports+=($((8101 + i)) $((8201 + i))); done
    for p in "${ALL_PORTS[@]}"; do [[ " ${ports[*]} " == *" $p "* ]] || stop_port "$p"; done
    for i in $(seq 0 $((PROCS_PER_GPU - 1))); do
      start_a $((8101 + i)) 0 "$MAX_BATCH"
      start_a $((8201 + i)) 1 "$MAX_BATCH"
    done
    wait_ready "$READY_TIMEOUT" "${ports[@]}" || exit 1
    use_nginx A c3 "$PROCS_PER_GPU" ;;
  stop)
    stop_ports "${ALL_PORTS[@]}"; log "stopped all track A upstreams" ;;
  stop-gpu1)
    t=$(utc_ms); up=()
    for p in "${GPU1_PORTS[@]}"; do [ -f "$RUN_DIR/serve/$p.pid" ] || [ -n "$(pids_on_port "$p")" ] && up+=("127.0.0.1:$p"); done
    stop_ports "${GPU1_PORTS[@]}"
    echo "stop_utc=$t done_utc=$(utc_ms) stopped=$(IFS=,; echo "${up[*]}")" ;;
  status) status_ports "${ALL_PORTS[@]}" ;;
  nginx-stop) nginx_stop ;;
  *) echo "usage: $0 c1|c2|c3|stop|stop-gpu1|status|nginx-stop"; exit 1 ;;
esac
