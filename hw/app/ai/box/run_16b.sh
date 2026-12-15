#!/usr/bin/env bash
# StormEye (problem 06 · track B · tag hw-16b-r4hadj) on the rented 2-GPU box: every GPU-day step in one script.
#
#   bash ~/hw/app/ai/box/run_16b.sh               run every step not done yet, in order, stop at the first failure
#   bash ~/hw/app/ai/box/run_16b.sh <step>        run one step (a done step is skipped unless FORCE=1)
#   bash ~/hw/app/ai/box/run_16b.sh --from <step> run from <step> on (done steps are still skipped)
#   bash ~/hw/app/ai/box/run_16b.sh status        done markers, PHASE, recorder, GPUs
#   bash ~/hw/app/ai/box/run_16b.sh reset <step>  forget the done marker of one step
#
# Steps: setup recorder data train eval serve load failover teardown (RUNBOOK-16b.md: minutes + evidence per step).
# Done markers: ~/hw/run/steps/<step>.done · step logs: ~/hw/run/logs/<step>.log (outside ~/hw/results).
# ~/hw/PHASE is written by the steps (setup · train · eval · serve · load · failover · teardown).
# Operator handshakes (C1 through the web, results copied back, vast_instance_end.json) wait for a marker file in
# ~/hw/run/ack/ or Enter on a terminal.
#
# Env (optional): EVIDENCE_REPO=<owner>/<repo> + GH_EVIDENCE_TOKEN (only when ~/evidence is not cloned yet) ·
# VAST_INSTANCE_ID (when the recorder cannot detect it) · HF_TOKEN · MAX_NUM_SEQS (256) · GIF_PAUSE_S (20) · FORCE=1
# Secrets (API key, tokens) are never printed: the key lives in ~/hw/secret/api_key (mode 600).
set -uo pipefail

# ---------------------------------------------------------------- fixed values of this exam (brief + t0_kit)
export NONCE=r4hadjlh8xna
export STUDENT_TAG=hw-16b-r4hadj
EXAMINEE=16b
export PROBLEM=06
RECORDER_SHA=954d3c36115e00a9f0d90f5f1024283e3d6addc6126e3ac0ead50517545d4f3a          # recorder.py 1.0-rc1
HIDDEN_ZIP_NAME=hidden_eval_p06_stormeye.zip
HIDDEN_ZIP_SHA=bf57aa6119327274a3bf27e0c21b37dd1437aed9f107e91331eca1f027f9e578        # t0_kit/SHA256SUMS.txt
HIDDEN_N=200
BASE_MODEL_ID=Qwen/Qwen3-VL-2B-Instruct
STEPS=(setup recorder data train eval serve load failover teardown)

# ---------------------------------------------------------------- paths
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export HW_HOME="$HOME/hw"
export RESULTS="$HW_HOME/results"
export RUN_DIR="$HW_HOME/run"
export KEY_FILE="$HW_HOME/secret/api_key"
VENV="${VENV:-$HOME/venv}"
export PYTHON="$VENV/bin/python" VLLM="$VENV/bin/vllm"
export PYTHONPATH="$APP"
EVIDENCE="$HOME/evidence"
LIVE="$EVIDENCE/evidence/live"
RECORDER="$HOME/recorder.py"
RECORDER_LOG="$HOME/recorder.log"
HIDDEN="$HOME/hidden_eval"
HIDDEN_ZIP="${HIDDEN_ZIP:-$(ls "$HOME"/hidden_eval_p06_*.zip 2>/dev/null | head -n 1)}"; HIDDEN_ZIP="${HIDDEN_ZIP:-$HOME/$HIDDEN_ZIP_NAME}"
DATA_DIR="$HW_HOME/data/06"
VAL_DIR="$DATA_DIR/images"
CL="$APP/ai/serve/track_b/cluster.sh"
STEPD="$RUN_DIR/steps"; LOGD="$RUN_DIR/logs"; ACKD="$RUN_DIR/ack"
export MAX_NUM_SEQS="${MAX_NUM_SEQS:-256}"
GIF_PAUSE_S="${GIF_PAUSE_S:-20}"
# PRACTICE=1 (dress rehearsal only, never on the real run): recorder --no-push into a local repo, short train
# (PRACTICE_TRAIN_MIN, default 6), load levels from LEVELS_B (default "1 8 64").
PRACTICE=${PRACTICE:-0}
TRAIN_MIN=50; RESERVE_S=120
if [ "$PRACTICE" = 1 ]; then TRAIN_MIN=${PRACTICE_TRAIN_MIN:-6}; RESERVE_S=60; fi
mkdir -p "$STEPD" "$LOGD" "$ACKD" "$RESULTS"

# Track B rules (brief 15 Dec): never offline while training; the key file is the only key source.
unset HF_HUB_OFFLINE TRANSFORMERS_OFFLINE AI_API_KEY
if [ -f "$HOME/.hwenv" ]; then set -a; source "$HOME/.hwenv"; set +a; fi   # e.g. HF_TOKEN, VAST_INSTANCE_ID (never printed)
unset HF_HUB_OFFLINE TRANSFORMERS_OFFLINE AI_API_KEY

T0=$(date +%s)
utc() { date -u +%Y-%m-%dT%H:%M:%SZ; }
say() { echo "[$(utc) +$(( $(date +%s) - T0 ))s] $*"; }
die() { say "FAIL: $*"; return 1; }
banner() { echo; echo "=================================================================="; echo "  $*"; echo "=================================================================="; }

phase() {                               # phase <name>: atomic write of ~/hw/PHASE (recorder adds a line at once)
  local cur; cur=$(cat "$HW_HOME/PHASE" 2>/dev/null || true)
  [ "$cur" = "$1" ] && return 0
  echo "$1" > "$HW_HOME/PHASE.tmp" && mv -f "$HW_HOME/PHASE.tmp" "$HW_HOME/PHASE"
  say "PHASE $cur -> $1"
}

wait_ack() {                            # wait_ack <name> <text>: marker ~/hw/run/ack/<name> or Enter on a terminal
  local name=$1 text=$2 ans
  [ -e "$ACKD/$name" ] && { say "ack $name already given"; return 0; }
  banner "WAITING: $text"
  echo "  continue with:  touch $ACKD/$name   (or press Enter here)"
  until [ -e "$ACKD/$name" ]; do
    if [ -t 0 ]; then
      if read -r -t 10 ans; then utc > "$ACKD/$name"; fi
    else
      sleep 10
    fi
  done
  say "ack $name"
}

pause_for_gif() { banner "$1"; say "starting in ${GIF_PAUSE_S}s"; sleep "$GIF_PAUSE_S"; }

py() { "$PYTHON" "$@"; }

recorder_pid() {                        # pid of the running recorder (pid file checked against /proc cmdline)
  local p; p=$(cat "$RUN_DIR/recorder.pid" 2>/dev/null || true)
  [ -n "$p" ] && kill -0 "$p" 2>/dev/null && tr '\0' ' ' < "/proc/$p/cmdline" 2>/dev/null | grep -q recorder.py && echo "$p"
  return 0
}

gpu_mem() { nvidia-smi --query-gpu=index,memory.used --format=csv,noheader,nounits 2>/dev/null; }

# Anchored process patterns: they can only hit the real process (an unanchored word also hits any process whose
# arguments mention it, e.g. an editor or `pip install vllm`). EngineCore renames itself VLLM::EngineCore (also
# VLLM::Worker); the API server is `<venv>/bin/python <venv>/bin/vllm serve ...` or `python -m vllm.entrypoints...`.
VLLM_PAT_CORE='^VLLM::'
VLLM_PAT_API='^[^ ]*python[^ ]* (-m )?[^ ]*vllm([ .]|$)'
TRAIN_PAT='^[^ ]*python[^ ]* (-u )?-m ai\.(train\.train_lora|box\.train_k6)( |$)'
FORBIDDEN_DIR="$DATA_DIR/forbidden"

k6_check() {                            # K6, fails closed: split vs hidden set + forbidden ranks (sha256, id, rank)
  ( cd "$APP" && py -m ai.box.k6 check --split "$RESULTS/train/split.json" --hidden "$HIDDEN" \
      --forbidden "$FORBIDDEN_DIR" ) 2>&1 | tee "$LOGD/k6_check.txt" | tail -n 1
  [ "${PIPESTATUS[0]}" = 0 ]
}
K6_ARGS=(--hidden "$HIDDEN" --forbidden "$FORBIDDEN_DIR" --k6-log "$LOGD/k6_gate.txt")   # ai.box.train_k6 gate
vllm_pids() { { pgrep -f "$VLLM_PAT_CORE"; pgrep -f "$VLLM_PAT_API"; } 2>/dev/null | sort -u | tr '\n' ' '; }

gpus_free() {                           # gpus_free: stop our vLLM, kill a stuck VLLM::EngineCore, wait for both GPUs
  local i p busy
  if [ -f "$CL" ] && ls "$RUN_DIR"/serve/*.pid > /dev/null 2>&1; then bash "$CL" stop > /dev/null 2>&1 || true; fi
  for i in $(seq 1 30); do
    p=$(vllm_pids)
    [ -n "${p// /}" ] || p=""
    [ -n "$p" ] && { say "stuck vLLM processes: $p-> TERM"; ps -o pid=,args= -p "${p// /,}" 2>/dev/null | cut -c1-150; kill $p 2>/dev/null || true; }
    [ "$i" -gt 6 ] && [ -n "$p" ] && { say "still there -> KILL"; kill -KILL $p 2>/dev/null || true; }
    busy=$(gpu_mem | awk -F', *' '$2 > 1500 {print "GPU" $1 "=" $2 "MiB"}')
    [ -z "$p" ] && [ -z "$busy" ] && { say "GPUs free: $(gpu_mem | tr '\n' ' ')"; return 0; }
    sleep 3
  done
  nvidia-smi --query-compute-apps=pid,process_name,used_memory --format=csv,noheader 2>/dev/null; nvidia-smi
  die "GPU memory still used after 90 s ($busy): find the process with nvidia-smi / ps and stop it"
}

key_header() { printf 'Authorization: Bearer %s\n' "$(cat "$KEY_FILE")"; }   # only into curl -H @-, never echoed

models_check() {                        # baseline + trained listed through NGINX
  local out
  out=$(key_header | curl -s --max-time 10 -H @- http://127.0.0.1:8080/v1/models) || return 1
  echo "$out" | "$PYTHON" -c 'import json,sys; ids={m["id"] for m in json.load(sys.stdin)["data"]}; print("models", sorted(ids)); sys.exit(0 if {"baseline","trained"} <= ids else 1)'
}

# ================================================================ steps

do_setup() {      # phase setup · before the recorder: only what the recorder needs (git, its file, ~/evidence)
  [ "$HOME" = /root ] || say "WARNING: HOME=$HOME, the nginx log paths of the brief are /root/hw/results/serving"
  mkdir -p "$HW_HOME/secret" && chmod 700 "$HW_HOME/secret"
  echo "$NONCE" > "$HW_HOME/NONCE"; echo "$STUDENT_TAG" > "$HW_HOME/TAG"
  [ "hw-$EXAMINEE-${NONCE:0:6}" = "$STUDENT_TAG" ] || die "tag $STUDENT_TAG does not match nonce"
  [ -s "$HW_HOME/PHASE" ] || phase setup
  if ! command -v git > /dev/null || ! command -v curl > /dev/null; then
    say "apt: git curl"; DEBIAN_FRONTEND=noninteractive apt-get update -qq && apt-get install -y -qq git curl > /dev/null
  fi
  [ -s "$RECORDER" ] || cp "$APP/ref/t0_kit/recorder.py" "$RECORDER"
  [ "$(sha256sum "$RECORDER" | cut -d' ' -f1)" = "$RECORDER_SHA" ] || die "recorder.py sha256 differs from 1.0-rc1: get the teacher's file"
  say "recorder.py sha256 ok (1.0-rc1)"
  if [ "$PRACTICE" = 1 ] && [ ! -d "$EVIDENCE/.git" ]; then      # local repo only, nothing is pushed
    mkdir -p "$LIVE" && git -C "$EVIDENCE" init -q -b evidence-live && echo "$STUDENT_TAG" > "$LIVE/TAG"
    git -C "$EVIDENCE" add -A && git -C "$EVIDENCE" -c user.name=practice -c user.email=practice@local commit -q -m practice
  fi
  if [ ! -d "$EVIDENCE/.git" ]; then
    [ -n "${EVIDENCE_REPO:-}" ] && [ -n "${GH_EVIDENCE_TOKEN:-}" ] || die "~/evidence missing: export EVIDENCE_REPO=<owner>/<repo> GH_EVIDENCE_TOKEN=... (typed in the shell, not in a file)"
    git clone --branch evidence-live --single-branch \
      "https://x-access-token:${GH_EVIDENCE_TOKEN}@github.com/${EVIDENCE_REPO}.git" "$EVIDENCE" 2>&1 \
      | sed -E 's#x-access-token:[^@]*@#x-access-token:***@#g'
    [ -d "$EVIDENCE/.git" ] || die "clone of evidence-live failed"
  fi
  [ "$(git -C "$EVIDENCE" symbolic-ref --short HEAD 2>/dev/null)" = evidence-live ] || die "~/evidence is not on branch evidence-live"
  [ "$(tr -d '[:space:]' < "$LIVE/TAG" 2>/dev/null)" = "$STUDENT_TAG" ] || die "$LIVE/TAG is not $STUDENT_TAG"
  [ -s "$LIVE/vast_instance_start.json" ] || say "NOTE: scp the scrubbed vast_instance_start.json to $LIVE/ (recorder pushes it)"
  n=$(nvidia-smi -L 2>/dev/null | grep -c '^GPU' || true)
  [ "$n" = 2 ] || die "nvidia-smi sees $n GPUs, need 2"
  nvidia-smi -L
}

start_recorder() {                      # start_recorder [--instance-id ID] · an old log is kept as recorder.log.<time>
  [ -s "$RECORDER_LOG" ] && mv "$RECORDER_LOG" "$RECORDER_LOG.$(date +%H%M%S)"
  # exec: the background subshell BECOMES the recorder (right pid in recorder.pid, no inherited pipe), 15 Dec fix
  ( cd "$HOME" || exit 1; exec nohup python3 "$RECORDER" --nonce "$NONCE" --examinee "$EXAMINEE" \
      --repo "$EVIDENCE" --watch "$RESULTS" --phase-file "$HW_HOME/PHASE" "$@" $([ "$PRACTICE" = 1 ] && echo --no-push) > "$RECORDER_LOG" 2>&1 < /dev/null ) &
  echo $! > "$RUN_DIR/recorder.pid"
  sleep 8
}

stop_recorder() {                       # kill <pid> (TERM, never -9), wait for "exit on signal ... final_push=ok"
  local pid n i line
  pid=$(recorder_pid); [ -n "$pid" ] || { say "recorder not running"; return 1; }
  n=$(wc -l < "$RECORDER_LOG")
  kill "$pid"; say "kill $pid (TERM) sent to recorder"
  for i in $(seq 1 120); do
    line=$(tail -n +"$((n + 1))" "$RECORDER_LOG" | grep 'exit on signal' || true)
    [ -n "$line" ] && break; sleep 2
  done
  say "recorder: ${line:-no exit line after 240 s}"
  echo "$line" | grep -q 'final_push=ok'
}

do_recorder() {   # recorder FIRST on the box (brief ขั้นที่ 2), then the dashboard stats server
  local pid id
  [ -s "$HW_HOME/PHASE" ] || phase setup
  pid=$(recorder_pid)
  if [ -n "$pid" ]; then say "recorder already running (pid $pid)"; else
    id=""; [ -n "${VAST_INSTANCE_ID:-}" ] && id="--instance-id $VAST_INSTANCE_ID"
    # shellcheck disable=SC2086
    start_recorder $id
    pid=$(recorder_pid); [ -n "$pid" ] || { cat "$RECORDER_LOG"; die "recorder did not start"; }
    say "recorder pid $pid"
  fi
  if grep -m 1 'instance_id=' "$RECORDER_LOG" | grep -q 'instance_id=None'; then
    [ -n "${VAST_INSTANCE_ID:-}" ] || die "recorder.log line 1 says instance_id=None: export VAST_INSTANCE_ID=<id> and run this step again"
    say "instance_id=None -> restart with --instance-id"
    stop_recorder || true
    start_recorder --instance-id "$VAST_INSTANCE_ID"
    grep -m 1 'instance_id=' "$RECORDER_LOG" | grep -q 'instance_id=None' && die "still instance_id=None"
  fi
  head -n 1 "$RECORDER_LOG"
  [ -s "$LIVE/heartbeat.jsonl" ] || die "no heartbeat.jsonl yet"
  say "heartbeat lines: $(wc -l < "$LIVE/heartbeat.jsonl")"
  # Live Training Dashboard source (stdlib only, read only, 127.0.0.1:9100 through the SSH tunnel)
  if ! curl -sf -o /dev/null --max-time 2 http://127.0.0.1:9100/stats; then
    ( cd "$APP" || exit 1; PYTHONPATH="$APP" HIDDEN_DIR="$HIDDEN" exec nohup python3 -m ai.common.stats_server \
        > "$LOGD/stats_server.out" 2>&1 < /dev/null ) &
    echo $! > "$RUN_DIR/stats_server.pid"
    sleep 2
  fi
  curl -sf -o /dev/null --max-time 2 http://127.0.0.1:9100/stats && say "stats_server up on 127.0.0.1:9100" \
    || say "WARNING: stats_server not answering, see $LOGD/stats_server.out"
}

do_data() {       # phase setup · M1: packages, GPU check, hidden set, split + prompt, model weights
  phase setup
  export DEBIAN_FRONTEND=noninteractive
  if ! command -v nginx > /dev/null || ! command -v ffmpeg > /dev/null || ! command -v jq > /dev/null; then
    say "apt: nginx ffmpeg jq unzip"
    apt-get update -qq && apt-get install -y -qq nginx ffmpeg jq unzip openssl > /dev/null
  fi
  command -v unzip > /dev/null || apt-get install -y -qq unzip > /dev/null
  # the apt nginx may start on :80 with its own config: stop it by its pid file (ours runs from ~/hw/run/nginx)
  service nginx stop > /dev/null 2>&1 || true
  [ -s /run/nginx.pid ] && kill "$(cat /run/nginx.pid)" 2> /dev/null || true
  if [ ! -x "$VLLM" ]; then
    say "venv + pip vllm (brings torch + transformers 5)"
    python3 -m venv "$VENV"
    "$VENV/bin/pip" install -q --timeout 60 -U pip wheel
    "$VENV/bin/pip" install -q --timeout 120 vllm
    "$VENV/bin/pip" install -q --timeout 120 peft datasets accelerate huggingface_hub matplotlib pillow httpx pyyaml pytest
  fi
  py - <<'EOF'
import torch, transformers, vllm, peft
n = torch.cuda.device_count()
print("torch", torch.__version__, "cuda", torch.cuda.is_available(), "gpus", n,
      "| transformers", transformers.__version__, "vllm", vllm.__version__, "peft", peft.__version__)
assert torch.cuda.is_available() and n == 2, "need torch.cuda.is_available() True and 2 GPUs (not a vastai/pytorch image)"
EOF
  nginx -v 2>&1
  # hidden set: check the zip, unzip next to the home folder, check every file against manifest.csv
  [ -s "$HIDDEN_ZIP" ] || die "scp $HIDDEN_ZIP_NAME from t0_kit/hidden_eval/ to $HIDDEN_ZIP"
  [ "$(sha256sum "$HIDDEN_ZIP" | cut -d' ' -f1)" = "$HIDDEN_ZIP_SHA" ] || die "$HIDDEN_ZIP_NAME sha256 differs from SHA256SUMS.txt"
  [ -s "$HIDDEN/manifest.csv" ] || unzip -q -o "$HIDDEN_ZIP" -d "$HOME"
  py - "$HIDDEN" "$HIDDEN_N" <<'EOF'
import csv, hashlib, sys
from pathlib import Path
d, n = Path(sys.argv[1]), int(sys.argv[2])
rows = list(csv.DictReader(open(d / "manifest.csv")))
def f(i):   # manifest ids have no extension; the zip holds <id>.<ext> (15 Dec practice run)
    m = [x for x in d.iterdir() if x.name == i or x.stem == i]
    return m[0] if len(m) == 1 else None
bad = [r["id"] for r in rows if not f(r["id"]) or hashlib.sha256(f(r["id"]).read_bytes()).hexdigest() != r["sha256"]]
print("hidden_eval:", len(rows), "items, sha256 mismatches:", len(bad))
sys.exit(0 if len(rows) == n and not bad else 1)
EOF
  # M1: dataset -> ~/hw/data/06 + results/train/split.json + prompt.md (SEED from the nonce)
  ( cd "$APP" && py -m ai.train.prepare_data --problem 06 ) | tail -n 5
  py - <<'EOF'
import json, os
s = json.load(open(os.path.expanduser("~/hw/results/train/split.json")))
tr, va = s.get("train", []), s.get("val", [])
print("split.json train", len(tr), "val", len(va))
assert len(tr) == 4000 and len(va) == 500, "problem 06 needs 4,000 train + 500 validation"
EOF
  # K6 reference: the forbidden ranks (1-400, 2,651+ per label) as files, outside ~/hw/results; checked in `train`
  [ -s "$DATA_DIR/forbidden.jsonl" ] || ( cd "$APP" && py -m ai.box.k6 forbidden --data-dir "$DATA_DIR" )
  [ -d "$VAL_DIR" ] || die "no $VAL_DIR"
  say "download $BASE_MODEL_ID into the HF cache"
  py -c "from huggingface_hub import snapshot_download as d; print(d('$BASE_MODEL_ID'))"
  py -c "from ai.common import nonce; print('SEED', nonce.seed('$NONCE'))"
}

do_train() {      # phase train · M2 with decisions/train-settings.md (1 GPU, all 4,000, r16, 3 epochs, hard stop 50 min)
  local cur rc t
  if py -c "import json,sys; sys.exit(0 if json.load(open('$RESULTS/train/train-config.json')).get('finished') else 1)" 2>/dev/null; then
    say "train-config.json says finished: not training again"
  else
    cur=$(cat "$HW_HOME/PHASE" 2>/dev/null || true)
    case "$cur" in setup|train) ;; *) die "PHASE is '$cur': training only right after setup (train phase must be one block)";; esac
    if [ "$cur" = setup ]; then gpus_free || return 1; fi
    # K6 before PHASE=train: write split.json with the train script's own code (prepare_data = same write_split) and
    # check it. The binding gate is ai.box.train_k6: it runs train_lora and checks the split.json train_lora itself
    # writes, right after write_split and before the model loads or any step runs (FAIL = exit 6, nothing trained).
    ( cd "$APP" && py -m ai.train.prepare_data --problem 06 ) | tail -n 1 || die "prepare_data failed"
    k6_check || die "K6 FAIL (see $LOGD/k6_check.txt): split.json shares an item with the hidden set or the forbidden ranks, or a reference folder is missing/empty. Not training"
    phase train
    t=$(date +%s)
    set +e
    ( cd "$APP" && py -u -m ai.box.train_k6 "${K6_ARGS[@]}" -- --problem 06 --method lora \
        --rank 16 --alpha 32 --dropout 0.05 \
        --epochs 3 --lr 2e-4 --warmup 25 \
        --micro-batch 8 --grad-accum 2 \
        --max-minutes "$TRAIN_MIN" --reserve-s "$RESERVE_S" --ckpt-every 50 --gen-batch 32 ) 2>&1 | tee "$LOGD/train_lora.out"
    rc=${PIPESTATUS[0]}
    if [ "$rc" != 0 ] && grep -q 'CUDA out of memory\|OutOfMemoryError' "$LOGD/train_lora.out" \
       && [ $(( $(date +%s) - t )) -lt 600 ]; then
      say "CUDA OOM in the first 10 min -> same batch 16 as micro 4 x accum 4 (--fresh)"
      ( cd "$APP" && py -u -m ai.box.train_k6 "${K6_ARGS[@]}" -- --problem 06 --method lora --fresh \
          --rank 16 --alpha 32 --dropout 0.05 --epochs 3 --lr 2e-4 --warmup 25 \
          --micro-batch 4 --grad-accum 4 \
          --max-minutes "$TRAIN_MIN" --reserve-s "$RESERVE_S" --ckpt-every 50 --gen-batch 32 ) 2>&1 | tee -a "$LOGD/train_lora.out"
      rc=${PIPESTATUS[0]}
    fi
    set -e
    [ "$rc" = 6 ] && die "K6 FAIL on the split.json train_lora wrote, before any training step (see $LOGD/k6_gate.txt). Not training"
    [ "$rc" = 0 ] || die "train_lora exit $rc · PHASE stays train · run 'run_16b.sh train' again: it resumes with the same deadline"
  fi
  grep -q '^K6 OK (split.json written by train_lora' "$LOGD/train_lora.out" \
    || die "no in-process K6 OK line in $LOGD/train_lora.out: the trained split was not checked before training"
  k6_check || die "K6 FAIL on the final split.json (see $LOGD/k6_check.txt)"     # evidence copy of the gate result
  for f in train-config.json train-log.csv val-log.csv curves.png model-card.json split.json prompt.md \
           weights/adapter/adapter_config.json weights/adapter.tar.gz; do
    [ -s "$RESULTS/train/$f" ] || die "missing results/train/$f"
  done
  phase eval                            # close the train phase at once (K5: train <= 60 min)
  py -c "import json; c=json.load(open('$RESULTS/train/train-config.json')); print({k: c.get(k) for k in ('seed','epochs_done','best_epoch','selected_checkpoint','train_seconds')})"
  ls -la "$RESULTS/train/weights/"
}

eval_check() {
  py - "$RESULTS" "$HIDDEN_N" <<'EOF'
import collections, json, sys
from pathlib import Path
res, n = Path(sys.argv[1]), int(sys.argv[2])
want = {"train/val_predictions.jsonl": 1000, "quality/baseline_predictions.jsonl": n, "quality/predictions.jsonl": n}
bad = False
for f, expect in want.items():
    rows = [json.loads(l) for l in open(res / f)]
    err = sum(r["error"] is not None for r in rows)
    print(f, len(rows), "/", expect, "errors", err, "models", dict(collections.Counter(r["model"] for r in rows)))
    bad |= len(rows) != expect
print("manifest.csv copied:", (res / "quality/manifest.csv").exists())
sys.exit(1 if bad or not (res / "quality/manifest.csv").exists() else 0)
EOF
  local rc=$?
  # K8 (raw counts, denominator = ALL rows incl. no upstream): each GPU group answers >= 20 % of each file
  ( cd "$APP" && py -m ai.box.k8 "$RESULTS/train/val_predictions.jsonl" "$RESULTS/quality/baseline_predictions.jsonl" \
      "$RESULTS/quality/predictions.jsonl" ) || rc=1
  return "$rc"
}

do_eval() {       # phase eval · M3 + C2 through NGINX :8080 with config c3 (both GPUs), 4 in flight, ORDER of the nonce
  phase eval
  [ -s "$RESULTS/train/weights/adapter/adapter_config.json" ] || die "no adapter: run the train step first"
  pgrep -f "$TRAIN_PAT" > /dev/null && die "train_lora still running"
  [ "$(bash "$CL" status 2>/dev/null | grep -c '^:800[12] up')" = 2 ] || gpus_free || return 1   # keep a running c3
  bash "$CL" c3
  models_check
  cd "$APP"
  py -m ai.eval.run_eval --problem 06 --model baseline --val --val-dir "$VAL_DIR" --key-file "$KEY_FILE" --resume 2>&1 | tail -n 3
  py -m ai.eval.run_eval --problem 06 --model trained  --val --val-dir "$VAL_DIR" --key-file "$KEY_FILE" --resume 2>&1 | tail -n 3
  py -m ai.eval.run_eval --problem 06 --model baseline --hidden "$HIDDEN" --key-file "$KEY_FILE" --resume 2>&1 | tail -n 3
  py -m ai.eval.run_eval --problem 06 --model trained  --hidden "$HIDDEN" --key-file "$KEY_FILE" --resume 2>&1 | tail -n 3
  eval_check
}

do_serve() {      # phase serve · C1: the web on the Mac sends the first 10 of ORDER through NGINX (gpu-e2e.gif)
  phase serve
  bash "$CL" c3                         # keeps the healthy c3 of the eval step
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://127.0.0.1:8080/v1/models)
  say "no key -> HTTP $code"; [ "$code" = 401 ] || die "NGINX must answer 401 without the Bearer key"
  models_check
  ( cd "$APP" && py -m ai.eval.e2e_report pick --hidden "$HIDDEN" --nonce "$NONCE" --out "$HOME/c1_items" )
  wait_ack C1_DONE "C1 on the Mac: ssh -N -L 8080:127.0.0.1:8080 -L 9100:127.0.0.1:9100 -p <port> root@<host> ·
  web .env AI_MODE=gpu + AI_API_KEY = the box's ~/hw/secret/api_key (copy with scp, never paste in chat) ·
  scp -r root@<host>:c1_items /tmp/ · record evidence/gif/gpu-e2e.gif while the 10 items go through /submit ·
  /telemetry shows 127.0.0.1:8001 and 127.0.0.1:8002 up"
}

next_level() {                          # next_level <config>: next N to run, or DONE (2 failing in a row / all ran)
  PRACTICE=$PRACTICE py - "$1" <<'EOF'
import json, os, sys
from ai.loadgen.loadgen import LEVELS
cfg, levels = sys.argv[1], LEVELS["B"]
if os.environ.get("PRACTICE") == "1":
    levels = [int(x) for x in os.environ.get("LEVELS_B", "1 8 64").split()]
try:
    s = json.load(open(os.path.expanduser("~/hw/results/serving/summary.json"))).get(cfg) or {}
except FileNotFoundError:
    s = {}
first = {}
for st in s.get("levels", []):                 # first run of each N is the one hw_checker uses
    if st["n"] not in first or st["run"] < first[st["n"]]["run"]:
        first[st["n"]] = st
ran = [n for n in levels if n in first]
tail = 0
for n in reversed(ran):
    if first[n]["pass"]:
        break
    tail += 1
rest = [n for n in levels if not ran or n > ran[-1]]
print("DONE" if tail >= 2 or not rest else rest[0])
EOF
}

run_config() {                          # run_config c1|c2|c3: (re)start the config, then its levels one by one
  local c=$1 n prev=""
  [ -e "$STEPD/load_$c.done" ] && { say "load $c already done"; return 0; }
  gpus_free || return 1
  bash "$CL" "$c"
  [ "$c" = c3 ] && pause_for_gif "c3 load: record evidence/gif/gpu-load.gif of /telemetry (both GPU groups counting)"
  while :; do
    n=$(cd "$APP" && next_level "$c")
    [ "$n" = DONE ] && break
    [ "$n" = "$prev" ] && die "load $c n=$n ran but summary.json has no run of it: see $LOGD/load.log"
    prev=$n
    say "load $c n=$n"
    ( cd "$APP" && py -m ai.loadgen.loadgen --problem 06 --config "$c" --hidden "$HIDDEN" --key-file "$KEY_FILE" --levels "$n" ) 2>&1 | tail -n 3
  done
  utc > "$STEPD/load_$c.done"
}

do_load() {       # phase load · C3: c1 -> c2 -> c3, levels 1..512, 10 s warm-up + 60 s, stop after 2 failing levels
  phase load
  run_config c1; run_config c2; run_config c3
  ( cd "$APP" && py -m ai.loadgen.summarize --problem 06 ) | tail -n 2
  # K8 (raw counts, denominator = ALL c3 rows incl. no upstream): each GPU group answers >= 20 % of the c3 requests
  ( cd "$APP" && py -m ai.box.k8 --config c3 "$RESULTS/serving/loadgen_raw.jsonl" )
  py - <<'EOF'
import json, os
s = json.load(open(os.path.expanduser("~/hw/results/serving/summary.json")))
for c in ("c1", "c2", "c3"):
    print(c, "capacity", s[c]["capacity"], [(l["n"], l["run"], l["ttft_p95_ms"], l["speed_p5_tps"], l["error_rate_pct"], l["pass"]) for l in s[c]["levels"]])
raise SystemExit(0 if all(s[c]["capacity"] > 0 for c in ("c1", "c2", "c3")) else 1)
EOF
}

do_failover() {   # phase failover · C4: N_f = max(1, floor(cap_c3 / 2)) users, 90 s, stop GPU 1 (:8002) at second 30
  phase failover
  if [ -e "$STEPD/failover.started" ] && [ "${FORCE:-0}" != 1 ]; then
    die "a failover run already started (hw_checker uses run 1): look at summary.json failover; FORCE=1 runs again"
  fi
  bash "$CL" c3
  curl -sf -o /dev/null --max-time 3 http://127.0.0.1:8001/health && curl -sf -o /dev/null --max-time 3 http://127.0.0.1:8002/health \
    || die "c3 not healthy on 8001 + 8002"
  pause_for_gif "failover: record evidence/gif/gpu-failover.gif of /telemetry, seconds 25-45 (GPU 1 goes down)"
  utc > "$STEPD/failover.started"
  ( cd "$APP" && py -m ai.loadgen.failover --problem 06 --hidden "$HIDDEN" --key-file "$KEY_FILE" ) 2>&1 | tail -n 10
  ( cd "$APP" && py -m ai.loadgen.summarize --problem 06 ) > /dev/null
  say "nginx_error.log lines about :8002: $(grep -c '8002' "$RESULTS/serving/nginx_error.log" || true)"
  py -c "import json; f=json.load(open('$RESULTS/serving/summary.json'))['failover']; print(f); raise SystemExit(0 if f.get('pass') else 1)"
}

do_teardown() {   # phase teardown · weights there, timelapse, stop serving, end json, copy back, recorder final push
  local f fr
  for f in weights/adapter.tar.gz weights/adapter/adapter_config.json model-card.json; do
    [ -s "$RESULTS/train/$f" ] || die "missing results/train/$f: weights must be there before teardown (K5)"
  done
  for fr in train eval; do              # timelapse video before the teardown phase (brief ขั้นที่ 4.5)
    if ls "$LIVE/timelapse/frames/${fr}_0001.jpg" > /dev/null 2>&1 && [ ! -s "$LIVE/timelapse/$fr.mp4" ]; then
      ffmpeg -loglevel error -y -framerate 1 -i "$LIVE/timelapse/frames/${fr}_%04d.jpg" -vf scale=1280:-2 \
        -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p "$LIVE/timelapse/$fr.mp4"
      if [ "$(stat -c %s "$LIVE/timelapse/$fr.mp4")" -gt 10000000 ]; then
        ffmpeg -loglevel error -y -framerate 1 -i "$LIVE/timelapse/frames/${fr}_%04d.jpg" -vf scale=1280:-2 \
          -c:v libx264 -crf 32 -preset slow -pix_fmt yuv420p "$LIVE/timelapse/$fr.mp4"
      fi
      say "timelapse $fr.mp4 $(stat -c %s "$LIVE/timelapse/$fr.mp4") bytes"
    fi
  done
  bash "$CL" stop || true
  bash "$CL" nginx-stop || true
  [ -s "$RUN_DIR/stats_server.pid" ] && kill "$(cat "$RUN_DIR/stats_server.pid")" 2> /dev/null || true
  phase teardown
  # Logs > 50 MB are NOT gzipped here: raw logs stay as the heartbeat hashed them. gz_big runs only on the Mac copy,
  # after teardown and after the reports (HELPERS.md step 11); it refuses ~/hw/results while ~/hw/PHASE exists.
  du -b "$RESULTS"/serving/*.log "$RESULTS"/serving/*.jsonl 2>/dev/null | awk '$1 > 52428800 {print "NOTE: > 50 MB, gz_big on the Mac copy later:", $2}' || true
  if [ ! -s "$LIVE/vast_instance_end.json" ]; then
    if command -v vastai > /dev/null && [ -n "${VAST_INSTANCE_ID:-}" ]; then
      vastai show instance "$VAST_INSTANCE_ID" --raw | ( cd "$APP" && py -m ai.report.teardown scrub - --out "$LIVE/vast_instance_end.json" )
    else
      wait_ack END_JSON "on the Mac: vastai show instance <id> --raw | python -m ai.report.teardown scrub - --out vast_instance_end.json ;
  scp vast_instance_end.json root@<host>:evidence/evidence/live/"
      [ -s "$LIVE/vast_instance_end.json" ] || die "no $LIVE/vast_instance_end.json"
    fi
  fi
  wait_ack RESULTS_COPIED "on the Mac (read only copy, never edit; weights are not committed, only the Release asset):
  rsync -a --exclude 'train/weights/' -e 'ssh -p <port>' root@<host>:hw/results/ hw/results/ ;
  rsync -a -e 'ssh -p <port>' root@<host>:hw/results/train/weights/ ~/hw-release/weights/  (outside the repo, for gh release) ;
  rsync -a -e 'ssh -p <port>' root@<host>:hw/run/serve/ ~/hw-run-copy/serve/  (SERVING.md --serve-logs)"
  stop_recorder || {
    say "final push not ok -> restart the recorder (chain resumes) and stop it again"
    start_recorder ${VAST_INSTANCE_ID:+--instance-id "$VAST_INSTANCE_ID"}; sleep 20
    stop_recorder || die "final_push still not ok: check network / token, then run 'run_16b.sh teardown' again"
  }
  git -C "$EVIDENCE" log -1 --format='evidence-live HEAD %h %cI %s'
  banner "BOX DONE · on the Mac: check evidence-live on GitHub has the teardown heartbeat, destroy the instance,
  instances_empty.txt, vast_backcheck.mp4 within 60 min, vast_billing.csv after 1-24 h, delete the token ·
  last before the commit: python -m ai.report.gz_big hw/results/serving --apply --keep-dir ~/raw_logs-16b"
}

# ================================================================ runner

run_step() {                            # run_step <name>: one step in a subshell with set -e, logged, marker on success
  local s=$1 t rc
  if [ -e "$STEPD/$s.done" ] && [ "${FORCE:-0}" != 1 ]; then say "== $s already done ($(cat "$STEPD/$s.done"))"; return 0; fi
  t=$(date +%s)
  say "== $s start (PHASE $(cat "$HW_HOME/PHASE" 2>/dev/null || echo -))"
  ( set -eo pipefail; "do_$s" ) 2>&1 | tee -a "$LOGD/$s.log"
  rc=${PIPESTATUS[0]}
  if [ "$rc" = 0 ]; then
    echo "$(utc) $(( $(date +%s) - t ))s" > "$STEPD/$s.done"
    say "== $s ok ($(( $(date +%s) - t ))s)"
  else
    say "== $s FAIL ($(( $(date +%s) - t ))s) · log $LOGD/$s.log · fix, then: bash $0 $s"
  fi
  return "$rc"
}

status() {
  local s
  for s in "${STEPS[@]}"; do printf '%-9s %s\n' "$s" "$(cat "$STEPD/$s.done" 2>/dev/null || echo -)"; done
  echo "PHASE     $(cat "$HW_HOME/PHASE" 2>/dev/null || echo -)"
  echo "recorder  pid $(recorder_pid) · $(head -n 1 "$RECORDER_LOG" 2>/dev/null | cut -c1-120)"
  echo "heartbeat $(wc -l 2>/dev/null < "$LIVE/heartbeat.jsonl" || echo 0) lines"
  gpu_mem | sed 's/^/GPU /'
  [ -f "$CL" ] && bash "$CL" status 2>/dev/null || true
}

is_step() { local s; for s in "${STEPS[@]}"; do [ "$s" = "$1" ] && return 0; done; return 1; }

main() {
  local from="" s go=0
  case "${1:-all}" in
    status) status; return ;;
    reset) is_step "${2:-}" || { echo "reset <step>"; return 2; }; rm -f "$STEPD/$2.done"; say "marker of $2 removed"; return ;;
    --from) is_step "${2:-}" || { echo "--from <step>: one of ${STEPS[*]}"; return 2; }; from=$2 ;;
    all) ;;
    -h|--help) sed -n '2,19p' "$0"; return ;;
    *) is_step "$1" || { echo "unknown step '$1': one of ${STEPS[*]} · status · reset <step> · --from <step>"; return 2; }
       run_step "$1"; return ;;
  esac
  for s in "${STEPS[@]}"; do
    [ -z "$from" ] || [ "$s" = "$from" ] && go=1
    [ "$go" = 1 ] || continue
    run_step "$s"                       # not `run_step || ...`: that would switch set -e off inside the step
    [ "$?" = 0 ] || return 1
  done
  say "ALL STEPS DONE"
}

main "$@"
