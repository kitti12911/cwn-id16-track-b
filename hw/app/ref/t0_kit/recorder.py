#!/usr/bin/env python3
"""recorder.py - evidence recorder for the CWN final homework. Version 1.0-rc1.

Runs on the rented GPU machine. Do not modify: the grader compares this file's sha256.

  nohup python3 recorder.py --nonce "$NONCE" --examinee 3a \
      --repo ~/evidence --watch ~/hw/results --phase-file ~/hw/PHASE > ~/recorder.log 2>&1 &

Writes <repo>/evidence/live/heartbeat.jsonl
  - one line every 60 s; every 5 s while the phase is eval / load / failover / teardown
  - one extra line immediately whenever the phase file changes (so every phase appears)
  - each line: UTC time, nonce, tag, instance id, every GPU (uuid, model, util %, memory used,
    power, temperature), phase, sha256 of files under --watch and <repo>/evidence/live that are
    new or changed since the previous line, prev_hash = sha256 of the previous line (hash chain)
Commits and pushes branch evidence-live right after the first line and then every 10 minutes.
A failed push is retried every 60 s. Pushing never blocks the heartbeat.
Stop it with SIGTERM (kill <pid>): it writes a last line, hashes every file, pushes, and exits.
Standard library only (Python 3.8+).
"""
import argparse
import glob
import hashlib
import json
import os
import signal
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone

VERSION = "1.0-rc1"
NVIDIA_SMI_CANDIDATES = ("/usr/bin/nvidia-smi", "/usr/local/nvidia/bin/nvidia-smi", "/usr/local/bin/nvidia-smi")
FAST_PHASES = {"eval", "load", "failover", "teardown"}
SLOW_EVERY = 60
FAST_EVERY = 5
POLL = 0.2                       # how often the phase file is checked
PUSH_EVERY = 600
PUSH_RETRY = 60
PUSH_TIMEOUT = 60
BIG_FILE = 64 * 1024 * 1024      # files above this size are re-hashed at most once per 30 s ...
BIG_EVERY = 30                   # ... except on a phase change, in teardown, and at exit
GIT_ID = ("-c", "user.name=cwn-recorder", "-c", "user.email=recorder@cwn.local")


def utc_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def log(msg):
    print(f"{utc_now()} {msg}", flush=True)


def sha256_file(path, chunk=1 << 20):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            b = f.read(chunk)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def sha256_text(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def find_nvidia_smi():
    for p in NVIDIA_SMI_CANDIDATES:
        if os.path.isfile(p):
            return p
    return NVIDIA_SMI_CANDIDATES[0]


def read_gpus(smi):
    q = "index,uuid,name,utilization.gpu,memory.used,memory.total,power.draw,temperature.gpu"
    try:
        out = subprocess.run([smi, f"--query-gpu={q}", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=20).stdout
    except Exception as e:  # noqa: BLE001
        return [], f"nvidia-smi failed: {e}"
    gpus = []
    for line in out.strip().splitlines():
        p = [x.strip() for x in line.split(",")]
        if len(p) < 8:
            continue

        def num(v):
            try:
                return float(v)
            except ValueError:
                return None
        gpus.append({"index": int(p[0]), "uuid": p[1], "model": p[2], "util_pct": num(p[3]),
                     "mem_used_mb": num(p[4]), "mem_total_mb": num(p[5]),
                     "power_w": num(p[6]), "temp_c": num(p[7])})
    return gpus, (None if gpus else "nvidia-smi returned no GPU")


def static_fingerprint(smi):
    fp = {"recorder_sha256": sha256_file(os.path.abspath(__file__)), "recorder_version": VERSION,
          "nvidia_smi_path": smi}
    try:
        fp["nvidia_smi_sha256"] = sha256_file(smi)
    except OSError as e:
        fp["nvidia_smi_sha256"] = None
        fp["nvidia_smi_error"] = str(e)
    info = {}
    for p in sorted(glob.glob("/proc/driver/nvidia/gpus/*/information")):
        try:
            with open(p, "r", errors="replace") as f:
                info[p] = sha256_text(f.read())
        except OSError:
            info[p] = None
    fp["proc_gpu_information_sha256"] = info
    return fp


def instance_id(explicit=None):
    """Vast.ai instance id. Order: --instance-id, environment, /proc/1/environ, /etc/environment."""
    if explicit:
        return str(explicit), "arg"
    keys = ("CONTAINER_ID", "VAST_CONTAINERLABEL")
    for k in keys:
        v = os.environ.get(k)
        if v:
            return v.replace("C.", ""), "env"
    try:
        with open("/proc/1/environ", "rb") as f:
            for item in f.read().split(b"\0"):
                k, _, v = item.decode("utf-8", "replace").partition("=")
                if k in keys and v:
                    return v.replace("C.", ""), "proc1"
    except OSError:
        pass
    try:
        with open("/etc/environment", "r", errors="replace") as f:
            for line in f:
                k, _, v = line.strip().partition("=")
                k = k.replace("export ", "").strip()
                v = v.strip().strip('"').strip("'")
                if k in keys and v:
                    return v.replace("C.", ""), "etc-environment"
    except OSError:
        pass
    return None, "not-found"


class Hasher:
    """sha256 of files that are new or changed since the last call."""

    def __init__(self, roots, skip_names):
        self.roots = roots
        self.skip = skip_names
        self.seen = {}        # path -> (size, mtime_ns)
        self.big_at = {}      # path -> last hash time

    def changed(self, force_big=False):
        out = {}
        now = time.time()
        for label, root in self.roots:
            if not os.path.isdir(root):
                continue
            for dp, dn, fn in os.walk(root):
                dn[:] = [d for d in dn if d != ".git"]
                for name in fn:
                    if name in self.skip:
                        continue
                    path = os.path.join(dp, name)
                    try:
                        st = os.stat(path)
                    except OSError:
                        continue
                    sig = (st.st_size, st.st_mtime_ns)
                    if self.seen.get(path) == sig:
                        continue
                    if (st.st_size > BIG_FILE and not force_big
                            and now - self.big_at.get(path, 0) < BIG_EVERY):
                        continue
                    try:
                        digest = sha256_file(path)
                    except OSError:
                        continue
                    self.seen[path] = sig
                    self.big_at[path] = now
                    rel = label + "/" + os.path.relpath(path, root).replace(os.sep, "/")
                    out[rel] = {"sha256": digest, "bytes": st.st_size}
        return out


class Pusher:
    """git add + commit + push. Runs in a background thread so it never blocks the heartbeat."""

    def __init__(self, repo, do_push):
        self.repo = repo
        self.do_push = do_push
        self.lock = threading.Lock()
        self.state = "none"
        self.last_ok = None       # UTC of the last successful push (or commit in --no-push mode)
        self.next_at = 0.0        # push right after the first heartbeat
        self.thread = None

    def _git(self, *args, timeout=PUSH_TIMEOUT):
        return subprocess.run(["git", "-C", self.repo, *args], capture_output=True, text=True, timeout=timeout)

    def run_once(self):
        with self.lock:
            try:
                self._git("add", "-A", "evidence/live")
                c = self._git(*GIT_ID, "commit", "-q", "-m", f"evidence-live: heartbeat {utc_now()}")
                msg = (c.stdout + c.stderr).lower()
                if c.returncode != 0 and "nothing to commit" not in msg and "nothing added" not in msg:
                    state = "commit-failed: " + (c.stderr or c.stdout).strip()[:200]
                elif not self.do_push:
                    state = "commit-only"
                else:
                    r = self._git("push", "-q", "origin", "HEAD:evidence-live")
                    state = "ok" if r.returncode == 0 else "push-failed: " + r.stderr.strip()[:200]
            except subprocess.TimeoutExpired:
                state = f"push-timeout: {PUSH_TIMEOUT}s"
            except Exception as e:  # noqa: BLE001
                state = f"push-error: {e}"
            good = state in ("ok", "commit-only")
            if good:
                self.last_ok = utc_now()
            self.state = state
            self.next_at = time.time() + (PUSH_EVERY if good else PUSH_RETRY)
            log(f"push: {state}")
            return good

    def maybe_start(self, force=False):
        if self.thread is not None and self.thread.is_alive():
            return
        if force or time.time() >= self.next_at:
            self.next_at = time.time() + PUSH_RETRY      # replaced by run_once when it finishes
            self.thread = threading.Thread(target=self.run_once, daemon=True)
            self.thread.start()

    def wait(self, timeout):
        if self.thread is not None:
            self.thread.join(timeout)


def read_phase(path):
    try:
        with open(path) as f:
            return f.read().strip() or "unknown"
    except OSError:
        return "unknown"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--nonce", required=True)
    ap.add_argument("--examinee", required=True, help="e.g. 3a")
    ap.add_argument("--repo", required=True)
    ap.add_argument("--watch", required=True)
    ap.add_argument("--phase-file", required=True)
    ap.add_argument("--instance-id", default=None, help="Vast.ai instance id, if it cannot be detected")
    ap.add_argument("--no-push", action="store_true", help="commit locally only (dry run)")
    a = ap.parse_args()

    repo = os.path.abspath(os.path.expanduser(a.repo))
    watch = os.path.abspath(os.path.expanduser(a.watch))
    phase_file = os.path.abspath(os.path.expanduser(a.phase_file))
    live = os.path.join(repo, "evidence", "live")
    os.makedirs(live, exist_ok=True)
    hb_path = os.path.join(live, "heartbeat.jsonl")
    tag = f"hw-{a.examinee}-{a.nonce[:6]}"

    prev_hash = "0" * 64
    seq = 0
    if os.path.exists(hb_path):                     # resume the chain after a restart
        with open(hb_path, "rb") as f:
            lines = f.read().splitlines()
        if lines:
            prev_hash = hashlib.sha256(lines[-1]).hexdigest()
            seq = len(lines)

    smi = find_nvidia_smi()
    static = static_fingerprint(smi)
    inst, inst_src = instance_id(a.instance_id)
    hasher = Hasher([("results", watch), ("live", live)], {"heartbeat.jsonl"})
    pusher = Pusher(repo, not a.no_push)
    stop = {"sig": None}

    def on_signal(signum, _frame):
        stop["sig"] = signum
    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)

    log(f"recorder {VERSION} tag={tag} instance_id={inst} ({inst_src}) nvidia_smi={smi} "
        f"recorder_sha256={static['recorder_sha256']} resume_seq={seq}")

    state = {"prev_hash": prev_hash, "seq": seq, "last_phase": None}

    def beat(phase, reason, force_big=False):
        gpus, gpu_err = read_gpus(smi)
        rec = {"seq": state["seq"], "ts_utc": utc_now(), "nonce": a.nonce, "tag": tag,
               "instance_id": inst, "phase": phase, "reason": reason, "gpus": gpus,
               "files": hasher.changed(force_big=force_big),
               "last_push": pusher.state, "last_push_ok_utc": pusher.last_ok,
               "prev_hash": state["prev_hash"]}
        if gpu_err:
            rec["gpu_error"] = gpu_err
        if state["seq"] == seq or state["seq"] % 60 == 0 or reason in ("phase-change", "exit"):
            rec["static"] = static
            rec["instance_id_source"] = inst_src
        line = json.dumps(rec, ensure_ascii=False, separators=(",", ":"))
        with open(hb_path, "a", encoding="utf-8") as f:
            f.write(line + "\n")
            f.flush()
            os.fsync(f.fileno())
        state["prev_hash"] = sha256_text(line)
        state["seq"] += 1
        return rec

    next_beat = 0.0
    while True:
        phase = read_phase(phase_file)
        changed = phase != state["last_phase"]
        now = time.time()
        if stop["sig"] is not None:
            break
        if changed or now >= next_beat:
            reason = "start" if state["last_phase"] is None else ("phase-change" if changed else "interval")
            rec = beat(phase, reason, force_big=changed or phase == "teardown")
            state["last_phase"] = phase
            every = FAST_EVERY if phase in FAST_PHASES else SLOW_EVERY
            next_beat = time.time() + every
            # push: on schedule, on entering teardown, and in teardown whenever a file changed
            pusher.maybe_start(force=(phase == "teardown" and (changed or bool(rec["files"]))))
        time.sleep(POLL)

    # exit path: last line with every file hashed, then one synchronous commit + push
    pusher.wait(PUSH_TIMEOUT + 5)
    beat(read_phase(phase_file), "exit", force_big=True)
    ok = pusher.run_once()
    log(f"exit on signal {stop['sig']} final_push={'ok' if ok else pusher.state} lines={state['seq']}")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
