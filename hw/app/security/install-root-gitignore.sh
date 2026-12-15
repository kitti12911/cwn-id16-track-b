#!/usr/bin/env bash
# Merge security/repo-root.gitignore into <repo>/.gitignore (adds only missing lines, idempotent), then prove it with
# git check-ignore: secrets, weights, hidden set, fixtures-out and run logs are ignored; evidence files are NOT.
#   bash hw/app/security/install-root-gitignore.sh <repo root>        (on the Mac, before the first commit of main)
#   bash hw/app/security/install-root-gitignore.sh --check <repo root> (prove only, change nothing)
set -euo pipefail
CHECK=0; [ "${1:-}" = --check ] && { CHECK=1; shift; }
REPO=$(cd "${1:?usage: $0 [--check] <repo root>}" && pwd)
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/repo-root.gitignore"
git -C "$REPO" rev-parse --is-inside-work-tree > /dev/null
if [ "$CHECK" = 0 ]; then
  touch "$REPO/.gitignore"
  added=0
  while IFS= read -r l; do
    [ -z "$l" ] && continue
    grep -qxF -- "$l" "$REPO/.gitignore" || { printf '%s\n' "$l" >> "$REPO/.gitignore"; added=$((added + 1)); }
  done < "$SRC"
  echo "added $added lines to $REPO/.gitignore"
fi
fail=0
for p in .env hw/app/.env hw/app/web/.env.local .env.production .hwenv hw/secret/api_key api_key api_key.map key.pem \
         id_ed25519 .auth/state.json vast-state.json my-storage-state.json \
         hw/results/train/weights/adapter.tar.gz hw/results/train/weights/adapter/adapter_model.safetensors \
         hw/results/train/weights/adapter/adapter_config.json best.pt adapter.tar.gz hw-release/weights/adapter.tar.gz \
         hidden_eval/0001.jpg hidden_eval/manifest.csv hidden_eval_p06_stormeye.zip c1_items/a.jpg \
         hw/data/06/forbidden/12.jpg hw/data/06/images/1.jpg \
         hw/app/tests/e2e/fixtures-out/a.png hw/app/tests/conformance/fixtures-out/b.png hw/app/tests/e2e/test-results/x.webm \
         hw/app/logs/nginx_access.log hw/app/logs/nginx_error.log raw_logs-16b/nginx_access.log \
         hw-run-copy/serve/8001.log hw/run/logs/train.log recorder.log train_lora.out \
         hw/app/web/node_modules/x/index.js hw/app/web/.next/build hw/app/ai/__pycache__/x.pyc; do
  git -C "$REPO" check-ignore -q --no-index -- "$p" || { echo "NOT IGNORED: $p"; fail=1; }
done
for p in hw/app/.env.example hw/app/logs/.gitkeep hw/results/serving/nginx_access.log hw/results/serving/nginx_error.log \
         hw/results/serving/loadgen_raw.jsonl hw/results/serving/nginx_access.log.gz \
         hw/results/serving/nginx_access.log.gz.sha256 hw/results/serving/loadgen_raw.jsonl.gz \
         hw/results/serving/nginx.conf hw/results/serving/summary.json hw/results/quality/manifest.csv \
         hw/results/quality/predictions.jsonl hw/results/train/split.json hw/results/train/model-card.json \
         hw/results/train/train-log.csv hw/app/ai/tests/fixtures/rehearsal/trackA/serving/nginx_error.log \
         hw/app/dashboard/test/fake-vast/state-fake.json hw/evidence/gif/gpu-e2e.gif evidence/live/heartbeat.jsonl \
         hw/agent-team/ledger.jsonl hw/app/ai/box/k6.py; do
  git -C "$REPO" check-ignore -q --no-index -- "$p" && { echo "WRONGLY IGNORED: $p"; fail=1; }
done
[ "$fail" = 0 ] && echo "root .gitignore OK" || { echo "root .gitignore FAIL"; exit 1; }
