# Live Training Dashboard + timelapse (brief "ขั้นที่ 4", SPEC section 8)

Runs on the Mac. One page at `http://127.0.0.1:3440/`, 1280 × 720, 4 panels:
(1) latest blurred Vast.ai Instances screenshot · (2) both GPUs (`nvidia-smi`, refresh 2 s) ·
(3) train loss / val loss / val metric from `train-log.csv` · `val-log.csv` · (4) eval progress of
`val_predictions` / `baseline_predictions` / `predictions` (done ÷ total, errors, count per upstream).
Corner: UTC clock with seconds · nonce · short sha of `~/evidence` HEAD · phase.

| file | what |
|---|---|
| `server.mjs` | page + `/api/stats` (proxy of the box's stats JSON) + `/vast.jpg` · no dependencies |
| `public/` | the page (`index.html`, `app.js`, canvas charts, no libraries) |
| `capture.mjs` | Playwright: every 20 s dashboard frame `train_0001.jpg` / `eval_0001.jpg` (JPEG q70, 1280 wide) → `scp` to the box at once, then a blurred Vast.ai shot for panel 1 |
| `make_video.sh` | on the box: the brief's two ffmpeg lines (1 fps) → `train.mp4` · `eval.mp4` |
| `../ai/common/stats_server.py` | on the box: JSON at `127.0.0.1:9100/stats` (read only) |
| `lib/demo.mjs` · `demo/stats.json` | fake stats for offline tests |

## Offline test (no box, no Vast.ai account)

```bash
cd app/dashboard && npm install && npx playwright install chromium
node server.mjs --demo                      # or: --stats-file demo/stats.json
open http://127.0.0.1:3440/
node capture.mjs --demo --no-scp --once --phase train   # -> ~/hw-dashboard/frames/train_0001.jpg
npm test                                     # blur on a fake Vast.ai page + one frame 1280x720 <= 150 KB
```

## Real run

Everything private stays **outside the repository**: the Vast.ai storage state (`$VAST_STATE`) and the work
folder `$DASH_WORK` (default `~/hw-dashboard`: `vast/latest.jpg`, `frames/`, `capture.jsonl`). `capture.mjs`
refuses paths inside the git repository.

```bash
# on the box (after the recorder is running)
cd ~/hw/app && nohup python3 -m ai.common.stats_server > ~/stats_server.log 2>&1 &

# on the Mac
ssh -N -L 9100:127.0.0.1:9100 -p <PORT> root@<HOST> &          # tunnel to stats_server
export VAST_STATE=~/.config/cwn/vast-state.json                  # outside the repo, chmod 600
node capture.mjs --login                                         # once: sign in to Vast.ai, Enter -> state saved
export BOX=root@<HOST> BOX_PORT=<PORT> NONCE=<nonce>             # same host/port as your ssh command
node server.mjs &
node capture.mjs --check-vast    # one blurred shot -> ~/hw-dashboard/vast/latest.jpg: CHECK email/credit/keys are blurred
node capture.mjs                 # leave running through `train` and `eval`
```

- Frames are taken only while the phase is `train` or `eval` (read from the stats JSON); the phase names the
  frame. `--phase train|eval` forces the name. Numbering continues from `~/hw-dashboard/frames/` after a restart.
- Ticks are on a fixed 20 s grid from the start (K15: 20 s ± 5 s); the dashboard frame is taken first, the slow
  Vast.ai reload after it, so panel 1 is at most ~20 s old and never shifts the frame time.
- Each frame is `scp`'d at once to `~/evidence/evidence/live/timelapse/frames/` (2 tries; a frame that reaches the
  box > 60 s after its time is out of the chain and is logged). `~/hw-dashboard/capture.jsonl` has one line per
  frame: time, sha256, bytes, scp result and lag.
- Blur: CSS on email / balance / credit / key / token / avatar selectors plus a text pass (emails, long hex or
  token strings, "Credit"/"Balance" boxes, bare `$` amounts without `/hr`). Vast.ai's class names change: if
  `--check-vast` shows something private, add selectors with `VAST_BLUR='.foo, #bar'`.
- Over 150 KB at q70 (should not happen on this dark page) the frame is retaken at q60, then q50.

## Videos (on the box, before `teardown`)

```bash
bash ~/hw/app/dashboard/make_video.sh        # in ~/evidence/evidence/live/timelapse
```

Runs the brief's lines (`ffmpeg -framerate 1 -i frames/train_%04d.jpg -vf scale=1280:-2 -c:v libx264 -crf 28
-preset slow -pix_fmt yuv420p train.mp4`, same for `eval`), with `-y` so it can be re-run. An MP4 over 10 MB is
redone with `-crf 32`, then width 960 (the brief's fallback). It warns about gaps in the numbering (ffmpeg stops at
the first missing frame), more than 180 frames (> 3 min) and frames over 150 KB.
