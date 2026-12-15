"""track_a/cluster.sh and track_b/cluster.sh with stub upstreams, a fake vllm and a fake nginx (no GPU needed):
ports and CUDA_VISIBLE_DEVICES per config, MAX_BATCH / --max-num-seqs, nginx file switch, stop and stop-gpu1."""
import json
import os
import shutil
import subprocess
import sys
import textwrap
import urllib.request
from pathlib import Path

import pytest

SERVE = Path(__file__).resolve().parents[1] / "serve"
pytestmark = pytest.mark.skipif(not (shutil.which("bash") and shutil.which("curl") and shutil.which("setsid")),
                                reason="needs bash, curl, setsid")

STUB = textwrap.dedent("""\
    import json, os, sys
    from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
    info = {"argv": sys.argv[1:], "port": int(os.environ["PORT"]), "cuda": os.environ.get("CUDA_VISIBLE_DEVICES"),
            "max_batch": os.environ.get("MAX_BATCH"), "weights": os.environ.get("WEIGHTS"), "host": os.environ.get("HOST")}
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            b = json.dumps(info).encode()
            self.send_response(200); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
        def log_message(self, *a): pass
    ThreadingHTTPServer(("127.0.0.1", info["port"]), H).serve_forever()
""")


@pytest.fixture
def box(tmp_path):
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    (tmp_path / "stub.py").write_text(STUB)
    # fake python: server.py -> stub upstream; anything else (render_nginx.py, inline scripts) -> real python
    (bin_ / "fakepy").write_text(f'#!/bin/bash\nif [[ "$1" == *server.py ]]; then exec {sys.executable} '
                                 f'{tmp_path}/stub.py "$@"; fi\nexec {sys.executable} "$@"\n')
    # fake vllm: `vllm serve <model> ... --port N` -> stub upstream on PORT (cluster.sh sets PORT too)
    (bin_ / "vllm").write_text(f'#!/bin/bash\nexec {sys.executable} {tmp_path}/stub.py "$@"\n')
    # fake nginx: log the call; a start (no -t / -s) "runs" as this pytest process so the next switch reloads
    (bin_ / "nginx").write_text(f'#!/bin/bash\necho "$*" >> {tmp_path}/nginx_calls\n'
                                f'[[ "$*" == *-t* || "$*" == *-s* ]] || echo {os.getpid()} > {tmp_path}/hw/run/nginx/nginx.pid\n')
    for f in bin_.iterdir():
        f.chmod(0o755)
    adapter = tmp_path / "hw" / "results" / "train" / "weights" / "adapter"
    adapter.mkdir(parents=True)
    (adapter / "adapter_config.json").write_text(json.dumps({"r": 12}))
    (adapter.parent / "best.pt").write_bytes(b"w")
    env = {**os.environ, "HOME": str(tmp_path), "HW_HOME": str(tmp_path / "hw"), "PYTHON": str(bin_ / "fakepy"),
           "VLLM": str(bin_ / "vllm"), "NGINX_BIN": str(bin_ / "nginx"), "STUDENT_TAG": "hw-16a-mock00",
           "AI_API_KEY": "test-key-123", "READY_TIMEOUT": "30", "PROBLEM": "02"}
    yield tmp_path, env
    for track in ("a", "b"):
        subprocess.run(["bash", str(SERVE / f"track_{track}" / "cluster.sh"), "stop"], env=env, capture_output=True)


def run(track, cmd, env, **extra):
    r = subprocess.run(["bash", str(SERVE / f"track_{track}" / "cluster.sh"), cmd], env={**env, **extra},
                       capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stdout + r.stderr
    return r.stdout


def info(port):
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2) as r:
        return json.loads(r.read())


def up(port):
    try:
        info(port)
        return True
    except OSError:
        return False


def active(tmp):
    return (tmp / "hw" / "run" / "nginx" / "nginx_active.conf").read_text()


def test_track_a_configs(box):
    tmp, env = box
    serving = tmp / "hw" / "results" / "serving"
    run("a", "c1", env)
    i = info(8101)
    assert (i["cuda"], i["max_batch"], i["host"]) == ("0", "1", "127.0.0.1")
    assert i["weights"].endswith("results/train/weights/best.pt")
    assert active(tmp) == (serving / "nginx_c1.conf").read_text()
    assert {p.name for p in serving.glob("nginx*.conf")} == {"nginx.conf", "nginx_c1.conf", "nginx_c2.conf"}

    run("a", "c2", env)
    assert info(8101)["max_batch"] == "32" and not up(8201)
    assert active(tmp) == (serving / "nginx_c2.conf").read_text()

    run("a", "c3", env, PROCS_PER_GPU="2")
    assert [info(p)["cuda"] for p in (8101, 8102, 8201, 8202)] == ["0", "0", "1", "1"]
    assert not up(8103) and not up(8203)
    assert "127.0.0.1:8202" in active(tmp) and "127.0.0.1:8203" not in active(tmp)
    calls = (tmp / "nginx_calls").read_text().splitlines()
    assert calls[0].startswith("-t ") and "-s" not in calls[1]                  # test, start once, then reloads
    assert sum(c.endswith("-s reload") for c in calls) == 2

    out = run("a", "stop-gpu1", env)
    assert "stopped=127.0.0.1:8201,127.0.0.1:8202" in out and "stop_utc=" in out
    assert up(8101) and up(8102) and not up(8201) and not up(8202)
    run("a", "stop", env)
    assert not up(8101) and not up(8102)


def test_track_b_configs(box):
    tmp, env = box
    run("b", "c1", env)
    a = info(8001)["argv"]
    assert a[:2] == ["serve", "Qwen/Qwen3-4B-Instruct-2507"] and info(8001)["cuda"] == "0"
    assert a[a.index("--max-num-seqs") + 1] == "1"
    assert a[a.index("--served-model-name") + 1] == "baseline"
    assert a[a.index("--lora-modules") + 1].startswith("trained=") and a[a.index("--max-lora-rank") + 1] == "16"
    assert a[a.index("--gpu-memory-utilization") + 1] == "0.90" and a[a.index("--host") + 1] == "127.0.0.1"
    assert "--limit-mm-per-prompt" not in a and "--max-logprobs" in a
    assert "127.0.0.1:8002" not in active(tmp)

    run("b", "c3", env, PROBLEM="04")
    for port, gpu in ((8001, "0"), (8002, "1")):
        a = info(port)["argv"]
        assert info(port)["cuda"] == gpu and a[1] == "Qwen/Qwen3-VL-2B-Instruct"
        assert a[a.index("--max-num-seqs") + 1] == "256" and "--limit-mm-per-prompt" in a
    assert "fail_timeout=30s" in active(tmp) and "proxy_buffering off;" in active(tmp)

    out = run("b", "stop-gpu1", env)
    assert "stopped=127.0.0.1:8002" in out and up(8001) and not up(8002)
    run("b", "stop", env)
    assert not up(8001)
    run("b", "c1", env, PROBLEM="06")                    # 06 is an image problem: the VL base, like 04
    a = info(8001)["argv"]
    assert a[1] == "Qwen/Qwen3-VL-2B-Instruct" and "--limit-mm-per-prompt" in a
    run("b", "stop", env)


def test_key_never_in_results_or_ps(box):
    tmp, env = box
    run("a", "c1", env)
    for f in (tmp / "hw" / "results").rglob("*"):
        if f.is_file():
            assert b"test-key-123" not in f.read_bytes(), f
    assert (tmp / "hw" / "run" / "nginx" / "api_key.map").read_text() == '"Bearer test-key-123" 1;\n'
    assert "test-key-123" not in (tmp / "nginx_calls").read_text()


def test_missing_weights_fails(box):
    tmp, env = box
    r = subprocess.run(["bash", str(SERVE / "track_a" / "cluster.sh"), "c1"], env={**env, "WEIGHTS": "/nope.pt"},
                       capture_output=True, text=True)
    assert r.returncode == 2 and "WEIGHTS not found" in r.stderr
