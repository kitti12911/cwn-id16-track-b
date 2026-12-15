# SECURITY-CHECK · StormEye (problem 06 · track B · exam 16 · tag `hw-16b-r4hadj`) · block B11

Sources: brief "การหักคะแนน", "ขั้นที่ 1–7", "รูปแบบล็อก NGINX" (L698–708), "K1–K15" (L902–920) · t0_kit README
(15 Dec) · problem 06 L142 (key secret, hidden set stays on the box) and L161 (forbidden ranks) · REQUIREMENTS NFR-05 ·
TEST-DATA §เทรน/ห้ามใช้ · RUNBOOK-16b.md · SERVING-CHECK.md · HELPERS.md.
Round 3 (15 Dec 2026, yolo1) applies the owner's 4 settled decisions after the run-1 review. Round 4 fixes the
review's 2 points: K6 now gates inside the train process, between `train_lora`'s split write and training, and
non-object split entries fail. No GPU, Docker, port,
`pgrep`, or stop/teardown part was run. Every check used fake data in `mktemp -d` folders. No real secret was read or
printed.

**Overall: PASS** for the done list and the 4 settled decisions (table 1). The guards are proven on fake data. They
run for real only on the rented box. Nothing in this review depends on that run.

## 1 · Settled decisions (owner, after run 1)

| # | Decision | Where it holds now | Proof (fake data, this container) |
|---|---|---|---|
| 1 | **K6 fails closed.** A missing or empty forbidden or test (hidden) folder, or split file, is a FAIL. The split check runs right before training, after the split is written | `ai/box/k6.py` `check` fails on: no or empty or non-JSON `split.json` · empty `train` or `val` · **a split entry that is not a JSON object** (string, number, null, list, bool → `not_object`, round 4) · an item without a valid 64-hex `sha256` · a rank outside train 401–2,400 / val 2,401–2,650 · `~/hidden_eval/` missing or without images · `manifest.csv` missing or empty · `forbidden/` missing or without images · any sha256 (case-insensitive) overlap with the hidden images + manifest · any sha256 or row-id overlap with the forbidden ranks. `forbidden` writes the original bytes of ranks 1–400 and 2,651+ of each label to `~/hw/data/06/forbidden/` + `forbidden.jsonl`, outside `~/hw/results`. **Gate inside the train process (round 4):** new `ai/box/train_k6.py` runs `ai.train.train_lora.main` unchanged, but wraps the `write_split` name it calls. Right after `train_lora` writes `results/train/split.json` (L353), and before `load_model` or any step, `k6.check` runs on that exact file. On FAIL it exits 6, so nothing is trained. Each resume and the `--fresh` OOM retry write the split again and are checked again. `run_16b.sh` `do_train` only trains via `py -u -m ai.box.train_k6 "${K6_ARGS[@]}" -- <train_lora args>` (both calls; `K6_ARGS` L114, log `~/hw/run/logs/k6_gate.txt`). `rc=6` → die "K6 FAIL … Not training". After the run, the step requires the gate's `K6 OK (split.json written by train_lora, checked before training)` line in `train_lora.out`. The early `prepare_data` + `k6_check` before `phase train` stays as a first gate, and a final `k6_check` stays as evidence. `TRAIN_PAT` also matches `ai.box.train_k6` | `ai/tests/test_box_guards.py`: OK case · 9 fail-closed cases · overlaps (hidden sha, upper-case hidden sha, forbidden sha, forbidden row id) · rank edges · **5 non-object entries** · **5 bad sha256 values** · **gate: with a fake `train_lora.main` that writes the split through `write_split`, then marks "trained", an OK split trains (argv after `--` passed unchanged, log ends `K6 OK`), while a hidden overlap, a non-object entry or a missing forbidden folder exits 6 with no "trained"** · the real `train_lora.py` imports `write_split` by name and calls it before `load_model` · `run_16b.sh` trains only via `ai.box.train_k6` (2 calls, `rc=6` die, `TRAIN_PAT`). `TRAIN_PAT` was checked with `grep -E` against `…/python -u -m ai.box.train_k6 …` (match), `python -m ai.train.train_lora` (match) and `vim ai.box.train_k6` (no match) |
| 2 | **K8 raw counts, no rounding; denominator = ALL requests,** including no-upstream rows | New `ai/box/k8.py`. Each group passes only if `5 × count ≥ all rows`, using integers. The group is the last address of `x_upstream` (split on `,` and ` : `, as in `$upstream_addr`). Any address other than `127.0.0.1:8001` / `:8002` fails. No rows fails. `.gz`-aware. `eval_check` L341–343 runs it on `val_predictions.jsonl`, `baseline_predictions.jsonl` and `predictions.jsonl`, each file on its own. `do_load` L421 runs it on the `c3` rows of `loadgen_raw.jsonl`. The two round-2 heredocs are gone. They divided by "rows that reached a GPU", so 30/100 passed when 75 more rows had no upstream | Tests: 80/20 OK (exactly 20 %), 81/19 FAIL, 70/30 + 75 no-upstream = 30/175 FAIL (passed in round 2), 40/20 + 40 none = 20/100 OK, + 41 = 20/101 FAIL, empty FAIL, retry list counted by its last address, external host FAIL, track-A port FAIL, `--config` filter, `.gz` only, missing file FAIL. Shell: the real `eval_check` printed `gpu0=500/1000 gpu1=200/1000 no_upstream=300 … OK` |
| 3 | **Logs > 50 MB are gzipped only on the Mac copy after teardown** (`ai/report/gz_big.py`, HELPERS step 11). The box never gzips or moves raw logs | `do_teardown` L467–469: the `gz_big --apply` call is removed. It only prints a NOTE for logs > 50 MB. The closing banner names the Mac command. `gz_big.py`: the docstring now says Mac only, and `--apply` calls `common.guard_out`, so it exits when the folder is inside `~/hw/results` while `~/hw/PHASE` exists (box). A dry run is still allowed. RUNBOOK "After the box" has `python -m ai.report.gz_big hw/results/serving --apply --keep-dir ~/raw_logs-16b`. The `.gz` readers from round 2 (`jsonl.read`, `common.read_jsonl`, `e2e_report.read_access_log`, `serving_md.error_log_hits`) stay for the Mac copy | `test_gz_big_refuses_box_results` (box: SystemExit, raw file untouched; Mac: compresses). `test_box_script_never_gzips_or_moves_raw_logs` scans the script code, comments and the Mac banner excluded. It finds no `-m ai.report.gz_big`, no `gzip/pigz/xz/zstd` command, and no `mv`/`rm` of the serving logs. This test fails on the round-2 script. `test_gz_big.py` + `test_gz_readers.py` pass |
| 4 | **Repo-root `.gitignore` lives outside `app/`.** Ship `app/security/repo-root.gitignore` + its installer. The owner installs it (not a blocker) | `security/repo-root.gitignore` covers: `.env` / `.env.*` (except `**/.env.example`), `.hwenv`, `**/secret/`, `api_key(.map)`, keys, storage state · `**/weights/`, `**/adapter/`, `*.safetensors`, `*.pt`, `*.pth`, `*.ckpt`, `adapter_model.*`, `*.tar.gz`, `hw-release/` · `hidden_eval*/`, `hidden_eval_*.zip`, `c1_items/`, `**/data/06/`, `forbidden/` · `**/fixtures-out/`, `test-results/`, `playwright-report/` · logs that are not evidence: `hw/app/logs/*` (keeps `.gitkeep`), `raw_logs*/`, `hw-run-copy/`, `**/run/logs/`, `recorder.log*`, `*.out` · caches. It deliberately does **not** ignore `hw/results/serving/*.log` / `*.jsonl` / `.gz` / `.gz.sha256` (evidence). `security/install-root-gitignore.sh <repo>` appends the missing lines (idempotent). `--check` only proves the rules | In a scratch repo with a copy of `app/` as `hw/app`, the installer added 59 lines, then 0 on the second run, and printed `root .gitignore OK`. 38 must-ignore probes are ignored (`.env`, `hw/app/web/.env.local`, `hw/results/train/weights/adapter.tar.gz` + `…/adapter_model.safetensors`, `best.pt`, `hidden_eval/0001.jpg`, `hidden_eval_p06_stormeye.zip`, `c1_items/a.jpg`, `hw/data/06/forbidden/12.jpg`, `fixtures-out`, `hw/app/logs/nginx_access.log`, `raw_logs-16b/…`, `recorder.log`, …). 21 must-keep probes are not ignored (`.env.example`, `logs/.gitkeep`, serving logs, their `.gz` + `.gz.sha256`, `manifest.csv`, predictions, `split.json`, `train-log.csv`, test fixture `nginx_error.log`, `state-fake.json`, `evidence/…`, `agent-team/ledger.jsonl`). The root rules ignore **no** app file that `app/.gitignore` keeps (diff of `git ls-files -o -i` with and without the root file: empty) |

## 2 · Done list

| Done-when item | Result | How it was checked |
|---|---|---|
| No secret or real key in any file to commit | **PASS** | A regex scan of the 250 files in `app/` (node_modules, .next, caches, test-results and fixtures-out pruned). It looked for `github_pat_` (60+), `ghp_`/`gho_`, `hf_` (30+), `AKIA`, `sk-` / `sk-ant-`, private-key blocks, Slack tokens and long `Bearer` literals. **One hit**: the scrub-test fixture `ai/tests/test_report.py` L313 `hf_abcdefghijklmnopqrstuvwxyz123456` (the alphabet, fake on purpose). Env assignments: only `.env.example` (`mock-key`, `hw-test-key`, `dev-only-secret`, the brief's mock values) and the brief's placeholder `github_pat_...`. No `.env`, `*.pem`, `*.key`, `api_key*` or real storage state is in `app/`. The only `state*.json` is `dashboard/test/fake-vast/state-fake.json` (empty cookies) |
| `.gitignore` covers .env, weights, hidden inputs, fixtures-out, logs | **PASS** | `app/.gitignore` (round 1) covers all five inside `app/`. `security/repo-root.gitignore` covers them for the whole repo, including `hw/results/train/weights/`, which `app/.gitignore` cannot reach (decision 4). The box → Mac copy also leaves the weights out: `RESULTS_COPIED` L480 `rsync --exclude 'train/weights/'`, and the weights go to `~/hw-release/weights/` |
| NGINX conf has no key | **PASS** | GPU: `render_nginx.py --track B --config all --key-file <random 64-hex>` → `nginx.conf` `nginx_c1.conf` `nginx_c2.conf` with **0** key hits. The key is only in `<run-dir>/api_key.map` (mode 600, `include`d, under `~/hw/run/nginx`, outside `results/`). c3: `least_conn`, `server 127.0.0.1:8001` / `:8002` only, `proxy_next_upstream error timeout non_idempotent`, `client_max_body_size 32m`, `log_format hw` with the literal tag. Mock: `nginx/templates/default.conf.template` has only `${AI_API_KEY}` (envsubst at container start). curl on the box reads the key through `-H @-` (`key_header` L133), so it never shows in `ps` |
| Scrub of vast instance JSON | **PASS** | `ai.report.teardown scrub` (tests in `ai/tests/test_report.py`, passed): it removes secrets in `extra_env`, `jupyter_token`, `onstart`, `ssh_key`, `instance_api_key`, `image_args`, `template.env` and `args_str`. The 4 keys the brief names come out as `null`. It refuses to write if a secret-looking value is left. It is used for `vast_instance_start.json` (RUNBOOK step 2) and `vast_instance_end.json` (`do_teardown` L470–474, `vastai … --raw \| … scrub -`, or from the Mac so the Vast key never goes to the box) |
| Logs > 50 MB gzip step | **PASS** | Decision 3: only `gz_big` on the Mac copy, last, after the reports. `.gz` + `.gz.sha256` hold the **raw** sha256 (the heartbeat value, brief L708). The raw file is moved to `--keep-dir` outside the repo. The round trip is verified before the move. The box script never gzips (test above) |
| Every K1–K13 red flag mapped to the script step that avoids it | **PASS** | Table 4 |

## 3 · Secret paths

| Secret | Lives | Never in git / logs because |
|---|---|---|
| `GH_EVIDENCE_TOKEN` (fine-grained, 1 repo, Contents RW, 7 days) | typed in the box shell (RUNBOOK step 4) | The clone output is masked (`sed` L159 → `x-access-token:***@`). It stays in `~/evidence/.git/config` on the box only, which is destroyed. Delete the token after the closing push |
| `HF_TOKEN` | shell or `~/.hwenv` on the box | Read from env only (`ai/problems/data.py` `hf_token`), never printed. `.hwenv` is ignored (app + root) |
| AI API key | `~/hw/secret/api_key` (dir 700, file 600) + `~/hw/run/nginx/api_key.map` (600) · Mac: web `.env` | Committed `nginx*.conf` only `include` the map. `.env`, `secret/`, `api_key*` are ignored. The web sends it only as a header (`lib/dispatcher/ai-client.ts`) |
| Vast.ai login (Playwright storage state) | `$VAST_STATE` outside the repo (600) | `dashboard/capture.mjs` / `backcheck.mjs` refuse a path inside the repo. Never copied to the box. Email, balance and keys are blurred in every shot |
| Vast API key (`vastai`) | the Mac | Recommended: run the end-JSON scrub on the Mac (`do_teardown` waits for `END_JSON`) |
| Hidden set + forbidden ranks | `~/hidden_eval/`, `~/hw/data/06/forbidden/` on the box | Outside `--watch ~/hw/results`. Only `manifest.csv` goes to `results/quality/`. `c1_items/`, `hidden_eval*/`, `**/data/06/`, `forbidden/` are ignored at the repo root |

Last check before `git push origin main hw-final` (prints file names only):

```bash
bash hw/app/security/install-root-gitignore.sh --check .     # must end "root .gitignore OK"
git ls-files | grep -E '(^|/)\.env($|\.)|\.pem$|state.*\.json$|weights/|hidden_eval|c1_items|forbidden/|\.safetensors$|\.tar\.gz$|\.zip$' \
  | grep -v -e '\.env\.example$' -e 'fake-vast/state-fake\.json$'        # must print nothing
git grep -I -l -E 'github_pat_[A-Za-z0-9_]{60,}|ghp_[A-Za-z0-9]{36}|hf_[A-Za-z0-9]{34}|-----BEGIN [A-Z ]*PRIVATE KEY' $(git rev-list --all) -- . | sort -u   # must print nothing
find hw -type f -size +50M                                    # must print nothing (gz_big ran on the Mac copy)
```

## 4 · K1–K13: each red flag and the step that avoids it

Line numbers = `ai/box/run_16b.sh` after round 3. "Mac" = an operator step in RUNBOOK-16b.md "After the box".

| K | Red flag | Avoided by | Operator duty |
|---|---|---|---|
| K1 | recorder sha256 ≠ teacher's · hash chain broken | `setup` L152–153 copies `ref/t0_kit/recorder.py` and stops unless sha256 = `954d3c36…4f3a` (1.0-rc1). `stop_recorder` L178–189: `kill <pid>` (TERM, never `-9`), waits for `exit on signal … final_push=ok`. The script never writes `heartbeat.jsonl` and never pushes `evidence-live` | Never edit `~/evidence` by hand. No force push |
| K2 | nonce / seed / tag missing or wrong | L22–23 fixed `NONCE`, `STUDENT_TAG`. `setup` L147 tag = `hw-16b-` + nonce[0:6]. L163 `evidence/live/TAG`. `data` L276 SEED = `ai.common.nonce.seed`. The tag is in every JSONL/CSV row and is a literal in the NGINX `log_format` | Rent with label `hw-16b-r4hadj` |
| K3 | push gap > 15 min · one push at the end | `recorder` is step 2, before any install, under `tmux`. It pushes every 10 min and retries. `status` shows pid + heartbeat lines. `teardown` L483–487 restarts it once if the final push was not ok | Check `run_16b.sh status` at every operator wait |
| K4 | GPU uuid changes · 1 GPU · GPU idle in train/eval/load | `setup` L165 + `data` (torch sees 2 GPUs). `train` uses 1 GPU, micro 8 at 128 px. `eval` runs on c3 (both GPUs). `load` runs c3 after c1/c2 in the same phase | During c1/c2, GPU 1 is idle. K4 asks for ≥ 1 line per GPU per phase, which c3 gives |
| K5 | train-log outside `train` · train > 60 min · Release sha256 never in heartbeat | `train` L285 trains only right after `setup`. Downloads happen in `data`. `--max-minutes 50 --reserve-s 120`. `phase eval` L320 right after the files are checked. `teardown` L449–450 stops if the adapter, `adapter.tar.gz` or `model-card.json` is missing **before** `phase teardown` | Upload exactly that `adapter.tar.gz` (sha256 in `model-card.json`) to `hw-final` |
| K6 | `split.json` shares an item with the hidden set or the forbidden split | Decision 1: `ai/box/k6.py` + `ai/box/train_k6.py`. `data` L272 builds `forbidden/`. `train` runs a fail-closed check before `phase train`. Training then runs only through `ai.box.train_k6`, which checks the `split.json` that `train_lora` itself writes, after `write_split` and before the model loads (exit 6 = nothing trained). Non-object split entries fail. The hidden images and forbidden ranks never enter `results/` | If K6 FAILs on a real sha256 overlap (e.g. duplicate images in the dataset), do not train. Record it, take it to the owner, and report it in DATA-CARD.md |
| K7 | a `request_id` NGINX never saw · `x_upstream` ≠ `$upstream_addr` · \|t_end − msec\| > 2 s | M3/C2/C3/C4 all go through NGINX `:8080` (`run_eval`, `loadgen`, `failover`), and `X-Request-Id` / `X-Upstream` are recorded as received (comma lists kept). One NGINX log in `results/serving/`, reloaded and never rotated. **Raw logs are never gzipped or moved on the box** (decision 3), so the heartbeat hash and the file still match. `e2e_report report` checks the 10 C1 ids (Mac, `.gz`-aware) | Box clock via NTP (Vast default) |
| K8 | non-local upstream · one GPU group | `render_nginx.py` writes only `127.0.0.1:8001/8002`. Decision 2: `ai/box/k8.py` with raw counts over ALL requests and external addresses failing. `eval_check` L341–343 (3 files) and `load` L421 (`c3` rows) | — |
| K9 | predictions incomplete · `answer` ≠ from `raw` · no logprobs · trained ≤ baseline | `run_eval --resume` until 200/200 and 1,000 val (counts checked in `eval_check`). `logprobs: true, top_logprobs: 1`. `answer` computed from `raw` (p06 parity tests, B02). Same prompt, size and temperature 0 for both models | The real result decides "trained > baseline + 0.050" |
| K10 | `summary.json` ≠ `loadgen_raw.jsonl` > 1 % | `ai.loadgen.summarize` builds `summary.json` from the raw file only (`load` L420, `failover` L442). The first run of each N counts. No hand edits. gz on the Mac keeps the raw sha256 in `.gz.sha256` | — |
| K11 | `nginx_error.log` · `failover_timeline.json` · heartbeat disagree | `failover` runs once (`failover.started` L433–440). `cluster.sh stop-gpu1` stamps `stop_utc`. The heartbeat runs every 5 s in `failover`. L443 counts the `:8002` lines in `nginx_error.log`. The error log is never rotated or gzipped on the box | — |
| K12 | `cost.md` ≠ billing > 1 % · no proof of deletion | Mac: `teardown empty --run` after the last heartbeat → `instances_empty.txt`. `cost_md` from the instance row of `vast_billing.csv` (1–24 h later). `vast_backcheck.mp4` within 60 min | All on the Mac (RUNBOOK) |
| K13 | instance / uuid / weights / latency the same as someone else's | One real run on one rented box: own label, nonce-seeded training, latency from real `loadgen`. Nothing from `ai/tests/fixtures/` is copied to `results/` | Never reuse or share run files |

## 5 · Files changed in rounds 3–4

| File | Change |
|---|---|
| `ai/box/k6.py` (new), `ai/box/k8.py` (new), `ai/box/__init__.py` (new) | Guards for decisions 1 and 2 (round 4: non-object entries and bad sha256 fail) |
| `ai/box/train_k6.py` (new, round 4) | In-process K6 gate between `train_lora`'s `write_split` and training |
| `ai/box/run_16b.sh` | `k6_check` + `K6_ARGS` · `data` builds `forbidden/` · `train` K6 before `phase train` and trains only via `ai.box.train_k6` (rc 6 = K6 FAIL), and requires its `K6 OK` line · `TRAIN_PAT` covers `train_k6` · `eval_check` / `load` call `ai.box.k8` · `teardown` no gzip, Mac `gz_big` line in the banner. `bash -n` ok |
| `ai/box/RUNBOOK-16b.md` | Rows 3/4/5/7/9 (round 4: row 4 describes the `train_k6` gate, row 5 the pattern) + "After the box" (gz_big on the Mac, installer) match the script |
| `ai/report/gz_big.py` | Docstring says Mac only; `--apply` refuses `~/hw/results` while `~/hw/PHASE` exists |
| `security/repo-root.gitignore`, `security/install-root-gitignore.sh` (new) | Decision 4 |
| `ai/tests/test_box_guards.py` (new) | 35 tests for the above |

Regression (round 4): `pytest ai/tests` → **314 passed, 5 skipped**, `bash -n ai/box/run_16b.sh` ok. That full run also
included `test_serve_cluster` / `test_e2e_fake_nginx`, which start short local HTTP servers (127.0.0.1, ephemeral and 82xx
ports). It was **not** run inside `flock /workspace/plans/.ports.lock`. No docker was used, and nothing is left running.

## Independent review · round 4

**APPROVED** for the four settled decisions and the B11 done list. The reviewer inspected the in-process K6 gate,
K8 raw-count denominator, box teardown and Mac gzip step, root ignore template and installer, JSON scrubbing, and the
K1–K13 mapping. Focused tests `ai/tests/test_box_guards.py`, `test_gz_big.py`, and `test_gz_readers.py` passed
(38 passed); `bash -n` passed for the box script and installer. A credential-pattern scan reported only the documented
fake fixture and its description. This checkout has no Git repository, so final staged files and branch history must
still be checked in the owner's actual repository. Actual GPU and evidence results remain subject to the real run.

Notes for other owners (not blockers): HELPERS.md's `gz_big` row says `--keep-dir ~/raw_logs-16a`. For this repo, use
`~/raw_logs-16b` (as in RUNBOOK), so the two tracks' raw logs do not mix on one Mac.
