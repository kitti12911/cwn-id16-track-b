# RUNBOOK · StormEye on the rented box (problem 06 · track B · exam 16 · tag `hw-16b-r4hadj`)

One script runs every GPU-day step: [`ai/box/run_16b.sh`](run_16b.sh). It is resumable: each step that ends well
writes `~/hw/run/steps/<step>.done`, and a rerun skips the done steps. It stops at the first failing step, and each
step stops at its first failing command (`set -e` inside the step).

| Fixed value | |
|---|---|
| Tag · nonce · examinee | `hw-16b-r4hadj` · `r4hadjlh8xna` · `16b` (SEED from the nonce with the brief's formula, `ai.common.nonce.seed`) |
| Model | `Qwen/Qwen3-VL-2B-Instruct` + LoRA (`baseline` and `trained` in one vLLM per GPU) |
| Serving | vLLM OpenAI server · GPU 0 → `127.0.0.1:8001` · GPU 1 → `127.0.0.1:8002` · NGINX `:8080` with the Bearer key |
| SLO | p95 `ttft_ms` ≤ 2,000 · p5 speed ≥ 15 tokens/s · errors < 1 % |
| Box | 2× RTX 5090 (or 2× RTX 4090) · image `pytorch/pytorch:<ver>-cuda12.x-cudnn9-runtime`, not `vastai/pytorch` |
| recorder | `recorder.py` 1.0-rc1 · sha256 `954d3c36115e00a9f0d90f5f1024283e3d6addc6126e3ac0ead50517545d4f3a` |
| Hidden set | `hidden_eval_p06_stormeye.zip` (any `~/hidden_eval_p06_*.zip`) · sha256 `bf57aa61…f9e578` · 200 images · only `manifest.csv` goes into `results/quality/` |
| Train settings | [`decisions/train-settings.md`](../../decisions/train-settings.md): 1 GPU, all 4,000 train + 500 val, 128 px (no `--image-size`), LoRA r16/α32/d0.05, lr 2e-4, warmup 25 steps, micro 8 × accum 2, 3 epochs, `--max-minutes 50 --reserve-s 120 --ckpt-every 50 --gen-batch 32` |

## Before you start (on the Mac)

1. `evidence-live` branch exists with `evidence/live/TAG` = `hw-16b-r4hadj`. Make a fine-grained token (Contents: Read and write, this repo only, 7 days).
2. Rent the box with label `hw-16b-r4hadj`. Save `vastai show instance <id> --raw` scrubbed:
   `python -m ai.report.teardown scrub - --out vast_instance_start.json`.
3. Copy to the box: the app → `~/hw/app`, `recorder.py` → `~/recorder.py` (or the script copies `app/ref/t0_kit/recorder.py`),
   `hidden_eval_p06_stormeye.zip` → `~/`, and `vast_instance_start.json` → `~/evidence/evidence/live/` once that clone exists.
4. On the box, type the secrets in the shell (never in a file in the repo, never printed):
   `export EVIDENCE_REPO=<owner>/<repo> GH_EVIDENCE_TOKEN=github_pat_... VAST_INSTANCE_ID=<id> HF_TOKEN=...` (optional: put the non-GitHub ones in `~/.hwenv`).
5. Start the run in `tmux` (a lost SSH session must not stop it): `tmux new -s hw 'bash ~/hw/app/ai/box/run_16b.sh'`.

## Commands

```bash
bash ~/hw/app/ai/box/run_16b.sh                 # all steps not done yet, in order
bash ~/hw/app/ai/box/run_16b.sh <step>          # one step (FORCE=1 runs a done step again)
bash ~/hw/app/ai/box/run_16b.sh --from <step>   # from <step> on
bash ~/hw/app/ai/box/run_16b.sh status          # done markers · PHASE · recorder pid · heartbeat lines · GPU memory · ports
bash ~/hw/app/ai/box/run_16b.sh reset <step>    # forget one done marker
```

Logs: `~/hw/run/logs/<step>.log` (outside `~/hw/results`, so they are not part of the evidence). Operator waits: the
script prints `WAITING: ...`. Continue with `touch ~/hw/run/ack/<NAME>` or Enter.

## Steps

The minutes are estimates for 2× RTX 5090 (they were not measured). On 2× RTX 4090, training takes about 40–45 minutes. The total is about 2–2.5 hours, which fits the brief's 1.5–3 hours.

| # | Step | `~/hw/PHASE` | Min | What it does | Evidence it makes |
|---|---|---|---|---|---|
| 1 | `setup` | `setup` | 2 | `echo setup > ~/hw/PHASE` · writes `~/hw/NONCE` `~/hw/TAG` · apt `git curl` if missing · checks `recorder.py` sha256 = 1.0-rc1 · clones `evidence-live` to `~/evidence` (the token is masked in the output) · checks `evidence/live/TAG` and that `nvidia-smi` sees 2 GPUs. Nothing else runs before the recorder | `~/hw/PHASE` = `setup` |
| 2 | `recorder` | `setup` | 1 | **Started first, before any install or training.** `nohup python3 ~/recorder.py --nonce r4hadjlh8xna --examinee 16b --repo ~/evidence --watch ~/hw/results --phase-file ~/hw/PHASE > ~/recorder.log` · pid → `~/hw/run/recorder.pid`. If the first `instance_id=` line of `~/recorder.log` says `instance_id=None`, the step stops it with `kill <pid>` (TERM) and starts it again with `--instance-id $VAST_INSTANCE_ID`. Checks that `heartbeat.jsonl` has lines. Then it starts the dashboard source `ai.common.stats_server` on `127.0.0.1:9100` | `~/recorder.log` line 1 (`recorder 1.0-rc1 tag=hw-16b-r4hadj instance_id=<id>`) · `evidence/live/heartbeat.jsonl` (first push right after heartbeat 1) |
| 3 | `data` | `setup` | 10–15 | apt `nginx ffmpeg jq unzip openssl` (and stops the apt nginx through its pid file) · venv `~/venv` + `pip install vllm` (brings torch and transformers 5) + peft etc. · asserts `torch.cuda.is_available()` and 2 GPUs · checks the zip sha256 · unzips to `~/hidden_eval/` (outside `results/`) · checks all 200 files against `manifest.csv` · `python -m ai.train.prepare_data --problem 06` (4,000 train + 500 val asserted) · `ai.box.k6 forbidden` saves the forbidden ranks (1–400, 2,651+ per label) to `~/hw/data/06/forbidden/` (K6 reference, outside `results/`) · downloads the Qwen3-VL-2B weights into the HF cache (**`HF_HUB_OFFLINE` is unset**) · prints the SEED | `results/train/split.json` · `results/train/prompt.md` (M1) |
| 4 | `train` | `train` | ≈ 30 (≤ 50 hard stop, K5 ≤ 60) | Checks that the GPUs are free first (`nvidia-smi`; it stops a stuck `VLLM::EngineCore`, matched only with `pgrep -f '^VLLM::'` and `'^[^ ]*python[^ ]* (-m )?[^ ]*vllm([ .]\|$)'`). Before `phase train` it writes `split.json` with the train script's own code (`prepare_data`) and runs the **K6 check** (`ai.box.k6 check`, log `~/hw/run/logs/k6_check.txt`). It fails closed: a missing or empty `split.json`, `~/hidden_eval/` (images + `manifest.csv`) or `forbidden/` folder, a split entry that is not a JSON object, an item without a valid sha256, a rank outside 401–2,400 / 2,401–2,650, or any sha256/row-id overlap stops the step. Then `echo train > ~/hw/PHASE` and training runs **only through the K6 gate** `python -u -m ai.box.train_k6 --hidden ~/hidden_eval --forbidden ~/hw/data/06/forbidden --k6-log ~/hw/run/logs/k6_gate.txt -- --problem 06 --method lora --rank 16 --alpha 32 --dropout 0.05 --epochs 3 --lr 2e-4 --warmup 25 --micro-batch 8 --grad-accum 2 --max-minutes 50 --reserve-s 120 --ckpt-every 50 --gen-batch 32` (the args after `--` go to `ai.train.train_lora` unchanged). The gate runs the same K6 check on the `split.json` that `train_lora` itself writes, **right after its `write_split` and before the model loads or any step runs**; a FAIL exits 6 and the step dies with nothing trained (every resume and the `--fresh` retry are checked again). On CUDA OOM in the first 10 minutes it runs once more with `--fresh --micro-batch 4 --grad-accum 4` (still batch 16). If it crashes later, PHASE stays `train`. Run `run_16b.sh train` again: it resumes from the last checkpoint with the same deadline. After the run it requires the gate's `K6 OK (split.json written by train_lora, checked before training)` line in `train_lora.out` and keeps a final `k6_check` as evidence. It checks every output file, then writes **`eval` to PHASE right away** so the train phase closes | `results/train/train-config.json` · `train-log.csv` · `val-log.csv` · `curves.png` · `model-card.json` · **`weights/adapter/` + `weights/adapter.tar.gz`** (Release asset, sha256 in heartbeat before teardown) · Mac: `evidence/live/timelapse/frames/train_*.jpg` every 20 s |
| 5 | `eval` | `eval` | 15–20 (≤ 60) | Checks `train_lora` is gone (`pgrep -f '^[^ ]*python[^ ]* (-u )?-m ai\.(train\.train_lora\|box\.train_k6)( \|$)'`) · `cluster.sh c3` (vLLM on 8001/GPU 0 + 8002/GPU 1 with `--lora-modules trained=...adapter --max-lora-rank 16`, NGINX `:8080`; it makes `~/hw/secret/api_key` with mode 600) · `/v1/models` lists `baseline` + `trained` · `run_eval` baseline/trained on the 500 val rows, then baseline/trained on the 200 hidden images (`--resume`, through NGINX, ORDER from the nonce) · checks row counts, then K8 with `ai.box.k8` on each predictions file: raw counts, `5 × count ≥ all rows` for GPU 0 (`:8001`) and GPU 1 (`:8002`), the denominator is every row including rows with no upstream, any non-`127.0.0.1:8001/8002` address fails | `results/train/val_predictions.jsonl` (1,000) · `results/quality/baseline_predictions.jsonl` (200) · `results/quality/predictions.jsonl` (200) · `results/quality/manifest.csv` (byte copy, the only hidden-set file committed) · `results/serving/nginx.conf` (no real key) · `nginx_access.log` / `nginx_error.log` start · Mac: `timelapse/frames/eval_*.jpg` |
| 6 | `serve` | `serve` | 10 (operator) | Keeps c3 · NGINX must answer **401** without the key · models check · `e2e_report pick` puts the first 10 of ORDER into `~/c1_items`. **Waits for `C1_DONE`.** On the Mac: `ssh -N -L 8080:127.0.0.1:8080 -L 9100:127.0.0.1:9100 ...`, web `.env` `AI_MODE=gpu` + `AI_API_KEY` from `scp` of `~/hw/secret/api_key`, send the 10 items through `/submit` while recording | `evidence/gif/gpu-e2e.gif` (= `TC-GPU-1.gif`) · their `request_id`s in `nginx_access.log` · later `results/deploy/E2E.md` from `e2e_report report` on the Mac |
| 7 | `load` | `load` | 35–40 | For c1 (GPU 0, `--max-num-seqs 1`), then c2 (GPU 0, 256), then c3 (2 GPUs, 256): it clears the GPUs and starts the config. Then it runs one level per `loadgen` call (levels 1 2 4 … 512, 10 s warm-up + 60 s). It stops after 2 failing levels in a row. A crash resumes at the next level from `summary.json`. Before the c3 levels it pauses 20 s (`GIF_PAUSE_S`) so you can start recording. Then it runs `summarize`, K8 on the `c3` rows of `loadgen_raw.jsonl` (`ai.box.k8 --config c3`, same raw-count rule) and prints the capacities | `results/serving/loadgen_raw.jsonl` · `summary.json` (c1/c2/c3 capacity + levels) · `nginx_access.log` · `nginx_error.log` · `nginx_c1.conf` `nginx_c2.conf` · `evidence/gif/gpu-load.gif` (c3, both GPU groups counting) |
| 8 | `failover` | `failover` | 4 | c3 healthy on 8001 + 8002 · 20 s pause for the GIF · `ai.loadgen.failover`: N_f = max(1, ⌊cap_c3 / 2⌋) users for 90 s, `cluster.sh stop-gpu1` (:8002) at second 30 · `summarize` · counts `nginx_error.log` lines about `:8002` · **runs only once** (`failover.started` marker; hw_checker uses run 1, `FORCE=1` to run again) | `results/serving/failover_timeline.json` · `summary.json` → `failover` (errors in [40, 90) = 0) · `nginx_error.log` upstream error within 10 s · GPU 1 memory drop in heartbeat within 15 s · `evidence/gif/gpu-failover.gif` (seconds 25–45) |
| 9 | `teardown` | `teardown` | 10 | Checks the weights are in `results/train/weights/` **before** the teardown phase · `ffmpeg` builds `timelapse/train.mp4` and `eval.mp4` (crf 28, crf 32 if > 10 MB) still in the `failover` phase · stops vLLM + NGINX + stats_server · `echo teardown > ~/hw/PHASE` · **no gzip on the box**: raw logs stay as the heartbeat hashed them (it only prints a note for logs > 50 MB) · `vast_instance_end.json` (scrubbed; via `vastai` on the box or waits for `END_JSON` from the Mac) · **waits for `RESULTS_COPIED`** (`rsync` of `~/hw/results/` to the Mac, read-only, `--exclude 'train/weights/'`; the weights go to `~/hw-release/weights/` outside the repo) · stops the recorder with `kill <pid>` (never `-9`) and waits for `exit on signal ... final_push=ok` in `~/recorder.log`. If the final push was not ok, it starts the recorder again and stops it again | `evidence/live/timelapse/train.mp4` `eval.mp4` · `evidence/live/vast_instance_end.json` · last heartbeat with phase `teardown` pushed on `evidence-live` |

## After the box (on the Mac, not in the script)

Check on GitHub that the last `evidence-live` commit has the `teardown` heartbeat. Then destroy the instance. Save
`instances_empty.txt` (`python -m ai.report.teardown empty --run --label hw-16b-r4hadj --instance-id <id>`). Record
`vast_backcheck.mp4` within 60 min. Get `vast_billing.csv` 1–24 h later. Push only these closing files. Delete the
token. Write `cost.md`. Then `gh release create hw-final ~/hw-release/weights/adapter.tar.gz`.

Logs > 50 MB: only on the Mac copy, after teardown and after the reports (HELPERS.md step 11), last before the commit:
`python -m ai.report.gz_big hw/results/serving --apply --keep-dir ~/raw_logs-16b` (`.gz` + `.gz.sha256` with the raw
sha256; the raw file moves out of the repo). `gz_big --apply` refuses `~/hw/results` while `~/hw/PHASE` exists.

Once, before the first commit of `main`: `bash hw/app/security/install-root-gitignore.sh <repo root>` (adds
`security/repo-root.gitignore` to the repo-root `.gitignore` and proves it with `git check-ignore`).

Before every commit on `main`, check that no weights or secrets are staged (the `weights/` folder is never committed,
brief L621; `app/.gitignore` does not reach `hw/results/`, so the copy step leaves `train/weights/` out with
`rsync --exclude`):

```bash
git add hw && git diff --cached --name-only \
  | grep -E '(^|/)(train/weights/|hidden_eval/|secret/)|\.(safetensors|pt|pem)$|adapter\.tar\.gz$|(^|/)\.env$|api_key' \
  && { echo "STOP: unstage these files (git restore --staged <file>)"; } || echo "staged files ok"
```

## Rules the script keeps

- **Recorder first, stop with TERM.** No install or download runs before the recorder. The script never uses `kill -9` on the recorder. It never pushes `evidence-live` itself.
- **K5.** The `train` phase holds only the training run: setup and the downloads are done before it, and `eval` is written right after `[done]`. Weights are in `~/hw/results/train/weights/` before `teardown`.
- **Track B.** `HF_HUB_OFFLINE` and `TRANSFORMERS_OFFLINE` are unset. Before training and before each new config, `nvidia-smi` must show no stuck `VLLM::EngineCore`. Process matching is anchored, so it never hits an editor, `pip install vllm` or the recorder. No `pkill` is used.
- **Hidden set.** It is unzipped to `~/hidden_eval/`, outside `--watch`. Only `manifest.csv` is copied into `results/quality/`. Images never go into `results/` or `evidence/`.
- **Secrets.** The API key only lives in `~/hw/secret/api_key` (mode 600). curl reads it through `-H @-`, so it never shows up in `ps` or the logs. The GitHub token is masked in the clone output.
- **Results files.** They are written live under `~/hw/results/` (NGINX logs point there) and are never edited after the copy.

## Recovery

| Problem | Do |
|---|---|
| A step failed | Read `~/hw/run/logs/<step>.log`, fix the cause, then run `run_16b.sh <step>` (or the plain command). Done steps are skipped |
| `instance_id=None` and no `VAST_INSTANCE_ID` | `export VAST_INSTANCE_ID=<id>`, then `run_16b.sh recorder` |
| Train crashed | `run_16b.sh train`: it resumes from the checkpoint, with the same deadline, and PHASE stays `train` |
| GPU memory still used after 90 s | `nvidia-smi --query-compute-apps=pid,process_name,used_memory --format=csv`, then `kill <that pid>` |
| vLLM does not start | Check `~/hw/run/serve/8001.log` / `8002.log`. Use `MAX_NUM_SEQS=128` or `GPU_MEM_UTIL=0.85` (env) and run the step again |
| Final push not ok | Check the network and token, then run `run_16b.sh teardown` again (FORCE=1 if already marked) |

## Checked here

`bash -n ai/box/run_16b.sh` passes. A dry run with a temporary `HOME` covered `--help`, `status` and an unknown step (exit 2). A
test with a failing command inside a step showed that the step stops and the run stops there. The GPU, stop and
teardown parts were not run in this container.
