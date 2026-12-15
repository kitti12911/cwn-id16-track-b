"""render_nginx.py: the brief's NGINX settings, ports per config, log paths, and no secret in the committed files."""
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

SERVE = Path(__file__).resolve().parents[1] / "serve"
sys.path.insert(0, str(SERVE))
import render_nginx as rn  # noqa: E402

TAG, KEY = "hw-16a-mock00", "k3y-For.Tests_123"
LOG_FORMAT = ("log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|"
              "$request_method|$uri|hw-16a-mock00';")


def servers(text):
    return re.findall(r"server (127\.0\.0\.1:\d+) max_fails=(\d+) fail_timeout=(\w+);", text)


@pytest.fixture
def dirs(tmp_path):
    return {"out_dir": tmp_path / "results" / "serving", "run_dir": tmp_path / "run" / "nginx"}


def test_ports_per_config():
    assert rn.upstream_ports("A", "c1") == [8101]
    assert rn.upstream_ports("A", "c2") == [8101]
    assert rn.upstream_ports("A", "c3") == [8101, 8102, 8103, 8104, 8201, 8202, 8203, 8204]
    assert rn.upstream_ports("A", "c3", 2) == [8101, 8102, 8201, 8202]
    assert rn.upstream_ports("B", "c1") == [8001]
    assert rn.upstream_ports("B", "c3") == [8001, 8002]
    with pytest.raises(ValueError):
        rn.upstream_ports("A", "c3", 5)


def test_write_all_files_and_log_paths(dirs):
    paths = rn.write_configs("A", "all", TAG, KEY, **dirs)
    out = dirs["out_dir"].resolve()
    assert [p.name for p in paths] == ["nginx_c1.conf", "nginx_c2.conf", "nginx.conf"]
    for p in paths:
        t = p.read_text()
        assert LOG_FORMAT in t
        assert f"access_log {out}/nginx_access.log hw;" in t
        assert f"error_log  {out}/nginx_error.log warn;" in t
        assert "add_header X-Request-Id $request_id always;" in t
        assert "add_header X-Upstream   $upstream_addr always;" in t
        assert "least_conn;" in t and "listen 8080;" in t
        assert "{{" not in t and "}}" not in t
    c1, c3 = paths[0].read_text(), paths[2].read_text()
    assert servers(c1) == [("127.0.0.1:8101", "1", "10s")]
    assert [s[0] for s in servers(c3)] == [f"127.0.0.1:{p}" for p in (8101, 8102, 8103, 8104, 8201, 8202, 8203, 8204)]
    assert all(s[1:] == ("1", "10s") for s in servers(c3))


def test_track_a_proxy_settings(dirs):
    t = rn.render("A", "c3", TAG, **dirs)
    assert "proxy_next_upstream error timeout http_502 http_503 non_idempotent;" in t
    assert "proxy_buffering off;" not in t
    assert "client_max_body_size    32m;" in t


def test_track_b_proxy_settings(dirs):
    t = rn.render("B", "c3", "hw-16b-abc123", **dirs)
    assert servers(t) == [("127.0.0.1:8001", "1", "30s"), ("127.0.0.1:8002", "1", "30s")]
    assert "proxy_buffering off;" in t
    assert "proxy_next_upstream error timeout non_idempotent;" in t  # brief 15 Dec: required for track B too
    assert "client_max_body_size    32m;" in t
    assert "|hw-16b-abc123';" in t


def test_key_only_in_box_file(dirs):
    paths = rn.write_configs("B", "all", "hw-16b-abc123", KEY, **dirs)
    for p in paths:
        assert KEY not in p.read_text()
    key_map = dirs["run_dir"] / "api_key.map"
    assert key_map.read_text() == f'"Bearer {KEY}" 1;\n'
    assert key_map.stat().st_mode & 0o077 == 0
    assert f"include {dirs['run_dir'].resolve()}/api_key.map;" in paths[0].read_text()


def test_overrides(dirs):
    t = rn.render("A", "c3", TAG, procs_per_gpu=1, max_fails=2, fail_timeout="5s", user="root", **dirs)
    assert servers(t) == [("127.0.0.1:8101", "2", "5s"), ("127.0.0.1:8201", "2", "5s")]
    assert "\nuser root;\n" in t


@pytest.mark.parametrize("tag", ["hw-3a", "HW-3A-ABCDEF", "hw-3a-k7m2q", "x'; evil"])
def test_bad_tag_rejected(tag, dirs):
    with pytest.raises(ValueError):
        rn.render("A", "c1", tag, **dirs)


@pytest.mark.parametrize("key", ["", "a b c d", 'k"ey1', "k$ey1", "abc"])
def test_bad_key_rejected(key, dirs):
    with pytest.raises(ValueError):
        rn.write_configs("A", "c1", TAG, key, **dirs)
    assert not (dirs["out_dir"] / "nginx_c1.conf").exists()


def test_cli(tmp_path, monkeypatch):
    monkeypatch.setenv("AI_API_KEY", KEY)
    out, run = tmp_path / "o", tmp_path / "r"
    r = subprocess.run([sys.executable, str(SERVE / "render_nginx.py"), "--track", "b", "--config", "c2", "--tag", TAG,
                        "--out-dir", str(out), "--run-dir", str(run)], capture_output=True, text=True, check=True)
    assert r.stdout.strip() == str((out / "nginx_c2.conf").resolve())
    assert KEY not in r.stdout + r.stderr
    keyfile = tmp_path / "key"
    keyfile.write_text("from-file-key\n")
    monkeypatch.delenv("AI_API_KEY")
    subprocess.run([sys.executable, str(SERVE / "render_nginx.py"), "--track", "A", "--config", "c1", "--tag", TAG,
                    "--key-file", str(keyfile), "--out-dir", str(out), "--run-dir", str(run)], check=True,
                   capture_output=True)
    assert (run / "api_key.map").read_text() == '"Bearer from-file-key" 1;\n'
    r = subprocess.run([sys.executable, str(SERVE / "render_nginx.py"), "--track", "A", "--config", "c1",
                        "--out-dir", str(out)], capture_output=True, text=True, env={"PATH": "/usr/bin:/bin"})
    assert r.returncode != 0


@pytest.mark.skipif(not shutil.which("nginx"), reason="nginx not installed")
@pytest.mark.parametrize("track", ["A", "B"])
def test_nginx_accepts_config(track, dirs):
    for p in rn.write_configs(track, "all", TAG, KEY, **dirs):
        r = subprocess.run(["nginx", "-t", "-q", "-c", str(p)], capture_output=True, text=True)
        assert r.returncode == 0, r.stderr
