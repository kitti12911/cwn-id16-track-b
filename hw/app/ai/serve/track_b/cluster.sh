#!/bin/bash
# Track B serving on the rented 2-GPU box: vLLM, 1 replica per GPU (SPEC section 7, brief "การวัด Serving").
# Each replica serves the base model as `baseline` and the LoRA adapter as `trained` (--lora-modules), so the
# baseline and trained evals run without restarting (problem files §3). Logprobs work per request (top_logprobs 1).
#   bash cluster.sh c1         1 replica on GPU 0 (:8001), --max-num-seqs 1          + nginx_c1.conf
#   bash cluster.sh c2         1 replica on GPU 0 (:8001), --max-num-seqs MAX_NUM_SEQS + nginx_c2.conf
#   bash cluster.sh c3         2 replicas: GPU 0 (:8001) + GPU 1 (:8002), MAX_NUM_SEQS   + nginx.conf
#   bash cluster.sh stop       stop both replicas (nginx keeps running)
#   bash cluster.sh stop-gpu1  stop the GPU 1 replica (:8002) now · prints the UTC stop time
#   bash cluster.sh status | nginx-stop
# Env: BASE_MODEL (default from PROBLEM: 02 Qwen/Qwen3-4B-Instruct-2507 · 04 / 06 Qwen/Qwen3-VL-2B-Instruct) ·
#      ADAPTER (~/hw/results/train/weights/adapter) · MAX_NUM_SEQS (256) · GPU_MEM_UTIL (0.90) · MAX_MODEL_LEN (4096)
#      MAX_LORA_RANK (default: r from adapter_config.json) · VLLM (vllm of the venv) · VLLM_EXTRA_ARGS ·
#      STUDENT_TAG · AI_API_KEY (or KEY_FILE ~/hw/secret/api_key) · FAIL_TIMEOUT (30s) · MAX_FAILS (1)
set -u
source "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/common.sh"

VLLM="${VLLM:-vllm}"
ADAPTER="${ADAPTER:-$RESULTS/train/weights/adapter}"
MAX_NUM_SEQS="${MAX_NUM_SEQS:-256}"
GPU_MEM_UTIL="${GPU_MEM_UTIL:-0.90}"
MAX_MODEL_LEN="${MAX_MODEL_LEN:-4096}"
READY_TIMEOUT="${READY_TIMEOUT:-900}"
case "${PROBLEM:-}" in
  02) DEFAULT_BASE=Qwen/Qwen3-4B-Instruct-2507 ;;
  04|06) DEFAULT_BASE=Qwen/Qwen3-VL-2B-Instruct ;;
  *)  DEFAULT_BASE="" ;;
esac
BASE_MODEL="${BASE_MODEL:-$DEFAULT_BASE}"

lora_rank() {                        # vLLM needs --max-lora-rank >= r, from its allowed set
  [ -n "${MAX_LORA_RANK:-}" ] && { echo "$MAX_LORA_RANK"; return; }
  "$PY" - "$ADAPTER/adapter_config.json" <<'PY'
import json, sys
r = int(json.load(open(sys.argv[1])).get("r", 8))
print(next(x for x in (8, 16, 32, 64, 128, 256, 320, 512) if x >= r))
PY
}

start_b() {                          # start_b <port> <gpu> <max_num_seqs>
  local rank mm=() extra=()
  rank=$(lora_rank) || { echo "cannot read $ADAPTER/adapter_config.json" >&2; exit 2; }
  [[ "$BASE_MODEL" == *VL* ]] && mm=(--limit-mm-per-prompt '{"image":1}')
  [ -n "${VLLM_EXTRA_ARGS:-}" ] && read -r -a extra <<< "$VLLM_EXTRA_ARGS"
  local spec="base=$BASE_MODEL adapter=$ADAPTER max_num_seqs=$3 gpu_mem=$GPU_MEM_UTIL max_len=$MAX_MODEL_LEN rank=$rank gpu=$2"
  start_port "$1" "$2" "$spec" "$VLLM" serve "$BASE_MODEL" \
    --host 127.0.0.1 --port "$1" \
    --served-model-name baseline \
    --enable-lora --max-loras 1 --max-lora-rank "$rank" --lora-modules trained="$ADAPTER" \
    --max-num-seqs "$3" --gpu-memory-utilization "$GPU_MEM_UTIL" --max-model-len "$MAX_MODEL_LEN" \
    --max-logprobs 5 --generation-config vllm "${mm[@]}" "${extra[@]}"
}

need_model() {
  [ -n "$BASE_MODEL" ] || { echo "set BASE_MODEL (or PROBLEM=02|04|06)" >&2; exit 2; }
  [ -s "$ADAPTER/adapter_config.json" ] || { echo "adapter not found: $ADAPTER/adapter_config.json" >&2; exit 2; }
}

case "${1:-}" in
  c1|c2)
    need_model
    [ "$1" = c1 ] && n=1 || n=$MAX_NUM_SEQS
    [ "$1" = c2 ] && [ "$n" -lt 2 ] && { echo "c2 needs MAX_NUM_SEQS >= 2" >&2; exit 2; }
    stop_port 8002
    start_b 8001 0 "$n"
    wait_ready "$READY_TIMEOUT" 8001 || exit 1
    use_nginx B "$1" ;;
  c3)
    need_model
    start_b 8001 0 "$MAX_NUM_SEQS"
    start_b 8002 1 "$MAX_NUM_SEQS"
    wait_ready "$READY_TIMEOUT" 8001 8002 || exit 1
    use_nginx B c3 ;;
  stop)
    stop_ports 8001 8002; log "stopped all track B upstreams" ;;
  stop-gpu1)
    t=$(utc_ms); up=""
    { [ -f "$RUN_DIR/serve/8002.pid" ] || [ -n "$(pids_on_port 8002)" ]; } && up="127.0.0.1:8002"
    stop_port 8002 TERM
    echo "stop_utc=$t done_utc=$(utc_ms) stopped=$up" ;;
  status) status_ports 8001 8002 ;;
  nginx-stop) nginx_stop ;;
  *) echo "usage: $0 c1|c2|c3|stop|stop-gpu1|status|nginx-stop"; exit 1 ;;
esac
