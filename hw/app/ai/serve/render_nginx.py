"""Render the GPU-box NGINX config for one serving config (SPEC section 4 + 7, brief "รูปแบบล็อก NGINX").

    python render_nginx.py --track A|B --config c1|c2|c3|all --tag hw-3a-k7m2qx --key <AI_API_KEY>
        [--procs-per-gpu 4] [--out-dir ~/hw/results/serving] [--run-dir ~/hw/run/nginx]
        [--max-fails 1] [--fail-timeout 10s|30s] [--listen 8080]

Writes (into --out-dir, default ~/hw/results/serving/):
    c1 -> nginx_c1.conf   1 upstream on GPU 0 (A 8101 · B 8001)
    c2 -> nginx_c2.conf   same upstream as c1 (micro-batching / continuous batching is set on the server side)
    c3 -> nginx.conf      both GPU groups (A 8101..810N + 8201..820N · B 8001 + 8002) = the system's real config
Every file is a full nginx config (start with `nginx -c <file>`), logs to <out-dir>/nginx_access.log and
nginx_error.log (one continuous file for all configs, never rotated), and prints the written paths.
The tag is a literal in log_format. The key is checked against `Authorization: Bearer <key>` (401 otherwise) through
<run-dir>/api_key.map (mode 600, box only), so the committed nginx*.conf files hold no secret.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

LISTEN = 8080
TEMPLATE = Path(__file__).resolve().parent / "templates" / "nginx.conf.tmpl"
TRACK_PORTS = {"A": (8101, 8201), "B": (8001, 8002)}   # first port of GPU 0 / GPU 1 group (brief, fixed)
FAIL_TIMEOUT = {"A": "10s", "B": "30s"}                   # brief: lesson defaults
FILE_FOR = {"c1": "nginx_c1.conf", "c2": "nginx_c2.conf", "c3": "nginx.conf"}
TAG_RE = re.compile(r"^hw-[0-9]{1,2}[ab]-[a-z0-9]{6}$")
KEY_RE = re.compile(r"^[A-Za-z0-9._~+/=-]{4,256}$")      # no quotes, spaces or `$` in the literal


def upstream_ports(track: str, config: str, procs_per_gpu: int = 4) -> list[int]:
    """Ports NGINX balances over. c1/c2: one upstream on GPU 0. c3: same count on both GPU groups."""
    g0, g1 = TRACK_PORTS[track]
    if config in ("c1", "c2"):
        return [g0]
    if config != "c3":
        raise ValueError(f"config must be c1, c2 or c3, not {config!r}")
    if track == "B":
        return [g0, g1]                                   # 1 vLLM replica per GPU
    if not 1 <= procs_per_gpu <= 4:
        raise ValueError("track A uses 1-4 processes per GPU (ports 8101-8104 / 8201-8204)")
    return [g0 + i for i in range(procs_per_gpu)] + [g1 + i for i in range(procs_per_gpu)]


def key_map_line(key: str) -> str:
    if not KEY_RE.match(key):
        raise ValueError("key must be 4-256 chars of [A-Za-z0-9._~+/=-]")
    return f'"Bearer {key}" 1;\n'


def render(track: str, config: str, tag: str, *, procs_per_gpu: int = 4,
           out_dir: str | Path = "~/hw/results/serving", run_dir: str | Path = "~/hw/run/nginx",
           max_fails: int = 1, fail_timeout: str | None = None, listen: int = LISTEN,
           user: str | None = None) -> str:
    track = track.upper()
    if track not in TRACK_PORTS:
        raise ValueError("track must be A or B")
    if not TAG_RE.match(tag):
        raise ValueError(f"tag {tag!r} is not hw-<exam><a|b>-<nonce6>")
    fail_timeout = fail_timeout or FAIL_TIMEOUT[track]
    out = Path(os.path.expanduser(str(out_dir))).resolve()
    run = Path(os.path.expanduser(str(run_dir))).resolve()
    servers = "\n".join(f"        server 127.0.0.1:{p} max_fails={max_fails} fail_timeout={fail_timeout};"
                        for p in upstream_ports(track, config, procs_per_gpu))
    if track == "A":
        proxy = """            proxy_next_upstream error timeout http_502 http_503 non_idempotent;
            proxy_connect_timeout 2s;
            proxy_send_timeout 120s;
            proxy_read_timeout 120s;"""
    else:
        proxy = """            proxy_next_upstream error timeout non_idempotent;
            proxy_connect_timeout 2s;
            proxy_send_timeout 120s;
            proxy_read_timeout 300s;
            proxy_buffering off;
            proxy_cache off;
            proxy_request_buffering on;"""
    user_line = f"user {user};" if user else "# user: default"
    values = {"TRACK": track, "CONFIG": config, "TAG": tag, "USER_LINE": user_line, "RUN": str(run), "OUT": str(out),
              "SERVERS": servers, "PROXY": proxy, "LISTEN": str(listen)}
    text = TEMPLATE.read_text()
    for k, v in values.items():
        text = text.replace("{{" + k + "}}", v)
    if "{{" in text:
        raise ValueError("template has an unknown placeholder")
    return text


def write_configs(track: str, config: str, tag: str, key: str, **kw) -> list[Path]:
    out = Path(os.path.expanduser(str(kw.get("out_dir", "~/hw/results/serving")))).resolve()
    run = Path(os.path.expanduser(str(kw.get("run_dir", "~/hw/run/nginx")))).resolve()
    texts = {c: render(track, c, tag, **kw) for c in (["c1", "c2", "c3"] if config == "all" else [config])}
    line = key_map_line(key)                              # validate everything before writing anything
    out.mkdir(parents=True, exist_ok=True)
    for sub in ("client_body", "proxy"):
        (run / sub).mkdir(parents=True, exist_ok=True)
    key_map = run / "api_key.map"                         # the key stays out of the committed nginx*.conf
    with os.fdopen(os.open(key_map, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.write(line)
    key_map.chmod(0o600)
    written = []
    for c, text in texts.items():
        path = out / FILE_FOR[c]
        tmp = path.with_suffix(".tmp")
        tmp.write_text(text)
        tmp.replace(path)
        written.append(path)
    return written


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--track", required=True, type=str.upper, choices=["A", "B"])
    ap.add_argument("--config", required=True, choices=["c1", "c2", "c3", "all"])
    ap.add_argument("--tag", default=os.environ.get("STUDENT_TAG"))
    ap.add_argument("--key", default=os.environ.get("AI_API_KEY"), help="default: $AI_API_KEY or --key-file")
    ap.add_argument("--key-file", default=None, help="read the key from this file (keeps it out of `ps`)")
    ap.add_argument("--procs-per-gpu", type=int, default=int(os.environ.get("PROCS_PER_GPU", "4")))
    ap.add_argument("--out-dir", default="~/hw/results/serving")
    ap.add_argument("--run-dir", default="~/hw/run/nginx")
    ap.add_argument("--max-fails", type=int, default=1)
    ap.add_argument("--fail-timeout", default=None, help="default 10s (A) / 30s (B)")
    ap.add_argument("--listen", type=int, default=LISTEN)
    ap.add_argument("--user", default="root" if hasattr(os, "geteuid") and os.geteuid() == 0 else None,
                    help="nginx `user` directive (default root when run as root, so workers can use the run dir)")
    a = ap.parse_args(argv)
    key = Path(os.path.expanduser(a.key_file)).read_text().strip() if a.key_file else a.key
    if not a.tag or not key:
        ap.error("--tag (or $STUDENT_TAG) and --key / --key-file (or $AI_API_KEY) are required")
    try:
        paths = write_configs(a.track, a.config, a.tag, key, procs_per_gpu=a.procs_per_gpu, out_dir=a.out_dir,
                              run_dir=a.run_dir, max_fails=a.max_fails, fail_timeout=a.fail_timeout,
                              listen=a.listen, user=a.user)
    except ValueError as e:
        ap.error(str(e))
    for p in paths:
        print(p)
    return 0


if __name__ == "__main__":
    sys.exit(main())
