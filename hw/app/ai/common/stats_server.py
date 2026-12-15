"""Stats for the Live Training Dashboard (brief "ขั้นที่ 4"): one JSON at GET /stats on 127.0.0.1:9100.

Runs on the rented box; the Mac reaches it through an SSH tunnel (ssh -N -L 9100:127.0.0.1:9100 -p PORT root@HOST).
Read only: it never writes into ~/hw/results or ~/evidence.

JSON: ts_utc · nonce · tag · phase (~/hw/PHASE) · evidence_sha (short HEAD of ~/evidence) ·
gpus [{index,name,util,mem_used_mb,mem_total_mb,power_w,temp_c}] from /usr/bin/nvidia-smi ·
train {rows, last, points[]} from train-log.csv (all steps, thinned to --max-points) · val {rows[]} from val-log.csv ·
eval {files: {val_predictions|baseline_predictions|predictions: {done,total,errors,by_model,by_upstream}}}

    python -m ai.common.stats_server                 # real box
    python -m ai.common.stats_server --demo          # fake, changing numbers (no GPU, no files) for testing
    curl -s 127.0.0.1:9100/stats
"""
import argparse
import csv
import io
import json
import math
import os
import random
import shutil
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import phase as phasemod  # noqa: E402
from ai.common.jsonl import utc_iso  # noqa: E402

HOME = Path.home()
NVIDIA_SMI = "/usr/bin/nvidia-smi"  # full path like recorder.py; falls back to PATH
GPU_QUERY = "index,name,utilization.gpu,memory.used,memory.total,power.draw,temperature.gpu"
EVAL_FILES = (("val_predictions", "train"), ("baseline_predictions", "quality"), ("predictions", "quality"))


def _num(s):
    try:
        v = float(s)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def read_gpus():
    exe = NVIDIA_SMI if os.path.exists(NVIDIA_SMI) else shutil.which("nvidia-smi")
    if not exe:
        return [], "nvidia-smi not found"
    try:
        out = subprocess.run([exe, f"--query-gpu={GPU_QUERY}", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired) as e:
        return [], f"nvidia-smi: {e}"
    if out.returncode != 0:
        return [], f"nvidia-smi exit {out.returncode}: {out.stderr.strip()[:200]}"
    gpus = []
    for row in csv.reader(io.StringIO(out.stdout)):
        row = [c.strip() for c in row]
        if len(row) < 7:
            continue
        gpus.append({"index": int(row[0]), "name": row[1], "util": _num(row[2]), "mem_used_mb": _num(row[3]),
                     "mem_total_mb": _num(row[4]), "power_w": _num(row[5]), "temp_c": _num(row[6])})
    return gpus, None


def git_short_sha(repo):
    try:
        out = subprocess.run(["git", "-C", str(repo), "rev-parse", "--short", "HEAD"],
                             capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return (out.stdout.strip() or None) if out.returncode == 0 else None


def first_line(path):
    try:
        return Path(path).read_text().strip().splitlines()[0].strip() or None
    except (OSError, IndexError):
        return None


class Tail:
    """Reads a growing file from the last offset (complete lines only); restarts if the file shrinks."""

    def __init__(self, path):
        self.path = Path(path)
        self.offset = 0
        self.ino = None
        self.buf = b""

    def new_lines(self):
        """-> (lines, reset): reset=True when the file was replaced/truncated and the caller must drop state."""
        try:
            st = self.path.stat()
        except FileNotFoundError:
            reset = self.offset > 0 or self.ino is not None
            self.offset, self.ino, self.buf = 0, None, b""
            return [], reset
        reset = False
        if st.st_ino != self.ino or st.st_size < self.offset:
            self.offset, self.ino, self.buf, reset = 0, st.st_ino, b"", True
        if st.st_size == self.offset:
            return [], reset
        with open(self.path, "rb") as f:
            f.seek(self.offset)
            data = f.read()
        self.offset += len(data)
        data = self.buf + data
        *lines, self.buf = data.split(b"\n")
        return [ln.decode("utf-8", "replace") for ln in lines if ln.strip()], reset


class CsvLog:
    """train-log.csv / val-log.csv: header from the first line, every row kept (numbers as floats)."""

    def __init__(self, path):
        self.tail = Tail(path)
        self.header = None
        self.rows = []

    def update(self):
        lines, reset = self.tail.new_lines()
        if reset:
            self.header, self.rows = None, []
        for ln in lines:
            cells = next(csv.reader([ln]))
            if self.header is None:
                self.header = [c.strip() for c in cells]
                continue
            row = dict(zip(self.header, cells))
            self.rows.append({k: (v if k in ("tag", "ts_utc") else _num(v)) for k, v in row.items()})
        return self.rows


class PredFile:
    """predictions-style JSONL: count done / errors per model and per x_upstream."""

    def __init__(self, path):
        self.tail = Tail(path)
        self.reset()

    def reset(self):
        self.done = self.errors = self.bad_lines = 0
        self.by_model, self.by_upstream = {}, {}

    def update(self):
        lines, reset = self.tail.new_lines()
        if reset:
            self.reset()
        for ln in lines:
            try:
                d = json.loads(ln)
            except ValueError:
                self.bad_lines += 1
                continue
            err = d.get("error") is not None or d.get("answer") is None
            self.done += 1
            self.errors += err
            m = self.by_model.setdefault(str(d.get("model")), {"done": 0, "errors": 0})
            m["done"] += 1
            m["errors"] += err
            up = d.get("x_upstream") or "-"
            self.by_upstream[up] = self.by_upstream.get(up, 0) + 1


class Stats:
    def __init__(self, args):
        self.args = args
        self.results = Path(args.results).expanduser()
        self.lock = threading.Lock()
        self.train = CsvLog(self.results / "train" / "train-log.csv")
        self.val = CsvLog(self.results / "train" / "val-log.csv")
        self.preds = {name: PredFile(self.results / sub / f"{name}.jsonl") for name, sub in EVAL_FILES}
        self.sha_cache = (0.0, None)

    def hidden_total(self):
        m = Path(self.args.hidden).expanduser() / "manifest.csv"
        try:
            with open(m, newline="") as f:
                return sum(1 for _ in csv.DictReader(f))
        except OSError:
            return None

    def val_total(self):
        try:
            return len(json.loads((self.results / "train" / "split.json").read_text())["val"])
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def evidence_sha(self):
        t, sha = self.sha_cache
        if time.time() - t > 10:
            sha = git_short_sha(Path(self.args.evidence).expanduser())
            self.sha_cache = (time.time(), sha)
        return sha

    def snapshot(self):
        with self.lock:
            gpus, gpu_error = read_gpus()
            train_rows = self.train.update()
            val_rows = self.val.update()
            hidden, val_n = self.hidden_total(), self.val_total()
            files = {}
            for name, p in self.preds.items():
                p.update()
                per_model = val_n if name == "val_predictions" else hidden
                # val_predictions holds both models in one file -> total = items × models seen (at least 1)
                total = None if per_model is None else per_model * (max(1, len(p.by_model))
                                                                    if name == "val_predictions" else 1)
                files[name] = {"done": p.done, "total": total, "errors": p.errors, "bad_lines": p.bad_lines,
                               "by_model": p.by_model, "by_upstream": dict(sorted(p.by_upstream.items()))}
            return {
                "ts_utc": utc_iso(),
                "demo": False,
                "nonce": self.args.nonce or os.environ.get("NONCE") or first_line(HOME / "hw" / "NONCE"),
                "tag": os.environ.get("STUDENT_TAG") or first_line(HOME / "hw" / "TAG"),
                "phase": phasemod.read_phase(Path(self.args.phase_file).expanduser()),
                "evidence_sha": self.evidence_sha(),
                "gpus": gpus,
                "gpu_error": gpu_error,
                "train": {"rows": len(train_rows), "last": train_rows[-1] if train_rows else None,
                          "points": thin(train_rows, self.args.max_points)},
                "val": {"rows": val_rows},
                "eval": {"files": files},
            }


def thin(rows, n):
    """At most n rows, evenly spread, always with the first and the last row."""
    if len(rows) <= n:
        return rows
    step = (len(rows) - 1) / (n - 1)
    return [rows[round(i * step)] for i in range(n)]


class Demo:
    """Fake, changing stats (one 'run' every 6 minutes: train 4 min, eval 2 min) for offline dashboard tests."""

    def __init__(self, args):
        self.args = args
        self.t0 = time.time()

    def snapshot(self):
        el = time.time() - self.t0
        cyc = el % 360
        ph = "train" if cyc < 240 else "eval"
        steps = int(min(cyc, 240) * 2) + 1
        rnd = random.Random(7)
        pts = []
        for s in range(steps):
            loss = 0.35 + 2.2 * math.exp(-s / 140) + rnd.uniform(-0.08, 0.08)
            pts.append({"tag": "hw-7a-demo00", "ts_utc": utc_iso(self.t0 + s / 2), "step": s, "epoch": s // 96,
                        "train_loss": round(loss, 4), "lr": 1e-3 * (1 - s / 500), "gpu_mem_mb": 14800 + s % 7})
        val = [{"tag": "hw-7a-demo00", "ts_utc": utc_iso(self.t0 + e * 48), "epoch": e, "step": e * 96 + 95,
                "val_loss": round(0.5 + 1.6 * math.exp(-e / 1.6), 4), "val_metric": round(0.9 - 0.6 * math.exp(-e / 1.8), 4)}
               for e in range(steps // 96)]
        busy = ph == "train"
        gpus = [{"index": i, "name": "NVIDIA GeForce RTX 4090",
                 "util": float(round((90 if busy else 55) + 8 * math.sin(el / (5 + i)))), "mem_used_mb": 15000.0 + 600 * i,
                 "mem_total_mb": 24564.0, "power_w": 310.0 - 20 * i, "temp_c": 66.0 + i} for i in range(2)]
        done = int(max(0.0, cyc - 240) * 400 / 120)
        base_done, pred_done = min(done, 200), max(0, min(done - 200, 200))
        files = {
            "val_predictions": {"done": 0, "total": 120, "errors": 0, "bad_lines": 0, "by_model": {}, "by_upstream": {}},
            "baseline_predictions": {"done": base_done, "total": 200, "errors": 1 if base_done > 50 else 0, "bad_lines": 0,
                                     "by_model": {"baseline": {"done": base_done, "errors": 1 if base_done > 50 else 0}},
                                     "by_upstream": split_up(base_done)},
            "predictions": {"done": pred_done, "total": 200, "errors": 0, "bad_lines": 0,
                            "by_model": {"trained": {"done": pred_done, "errors": 0}} if pred_done else {},
                            "by_upstream": split_up(pred_done)},
        }
        return {"ts_utc": utc_iso(), "demo": True, "nonce": "k7m2qxdemo", "tag": "hw-7a-k7m2qx", "phase": ph,
                "evidence_sha": f"{int(el // 60):07x}", "gpus": gpus, "gpu_error": None,
                "train": {"rows": len(pts), "last": pts[-1], "points": thin(pts, self.args.max_points)},
                "val": {"rows": val}, "eval": {"files": files}}


def split_up(n):
    ups = ["127.0.0.1:8101", "127.0.0.1:8102", "127.0.0.1:8201", "127.0.0.1:8202"]
    return {u: n // 4 + (1 if i < n % 4 else 0) for i, u in enumerate(ups)} if n else {}


def make_handler(source):
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            path = self.path.split("?")[0]
            if path in ("/stats", "/"):
                try:
                    body, code = json.dumps(source.snapshot()).encode(), 200
                except Exception as e:  # keep serving; the dashboard shows the error
                    body, code = json.dumps({"ts_utc": utc_iso(), "error": f"{type(e).__name__}: {e}"}).encode(), 500
            elif path == "/health":
                body, code = b'{"ok":true}', 200
            else:
                body, code = b'{"error":"not found"}', 404
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    return H


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--host", default="127.0.0.1", help="keep 127.0.0.1: reach it through the SSH tunnel")
    ap.add_argument("--port", type=int, default=9100)
    ap.add_argument("--results", default=str(HOME / "hw" / "results"))
    ap.add_argument("--evidence", default=str(HOME / "evidence"))
    ap.add_argument("--hidden", default=os.environ.get("HIDDEN_DIR", str(HOME / "hidden_eval")),
                    help="hidden set folder; total = rows of its manifest.csv")
    ap.add_argument("--phase-file", default=str(phasemod.PHASE_FILE))
    ap.add_argument("--nonce", default=None)
    ap.add_argument("--max-points", type=int, default=600, help="train-log rows sent (thinned evenly)")
    ap.add_argument("--demo", action="store_true", help="fake changing numbers, no GPU or files needed")
    ap.add_argument("--once", action="store_true", help="print one JSON and exit")
    args = ap.parse_args(argv)
    source = Demo(args) if args.demo else Stats(args)
    if args.once:
        print(json.dumps(source.snapshot(), indent=1))
        return
    srv = ThreadingHTTPServer((args.host, args.port), make_handler(source))
    print(f"stats_server on http://{args.host}:{args.port}/stats{' (demo)' if args.demo else ''}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
