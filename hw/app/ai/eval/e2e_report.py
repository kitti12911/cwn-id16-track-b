"""C1 · results/deploy/E2E.md: the first 10 items of ORDER sent through the web (GPU mode), each with request_id ·
x_upstream · status, every request_id checked in the box's nginx_access.log (rubric C1a · K7 · K8).

1) pick: copy the first 10 hidden files of ORDER into a folder (upload them in the web / gpu-e2e recorder)
    python -m ai.eval.e2e_report pick --hidden ~/hidden_eval --nonce <NONCE> --out /tmp/c1_items
2) report: read the web's /api/results (as reviewer1, sees every unit) or a saved JSON, and the access log
    python -m ai.eval.e2e_report report --hidden ~/hidden_eval --nonce <NONCE> --web http://127.0.0.1:3430 \
        --access-log /tmp/box_nginx_access.log --tag hw-16a-xxxxxx --out hw/results/deploy/E2E.md

Runs on the Mac (the web is there). The access log: a read-only copy of ~/hw/results/serving/nginx_access.log from
the box (scp it to /tmp; never edit the box file); after teardown it may be nginx_access.log.gz, read as is. Exit 2 when a check fails (the file is still written, so you can
see why): a request_id not in the log, an x_upstream that differs from $upstream_addr, a missing item, or only one
GPU group (C1a needs upstreams of both GPU groups: track A 81xx + 82xx, track B 8001 + 8002).
"""
import argparse
import csv
import http.cookiejar
import json
import shutil
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import nonce as noncemod  # noqa: E402
from ai.eval.run_eval import find_file  # noqa: E402
from ai.report.common import gpu_group, table, write_out  # noqa: E402

N_ITEMS = 10
TEST_PASSWORD = "Hw-test-pass"           # the brief's public test password (not a secret)



def _addrs(v):
    """$upstream_addr as a list: NGINX retries give "a, b" (or "a : b" across groups); brief 15 Dec accepts the list."""
    return [x.strip() for x in str(v or "").replace(" : ", ",").split(",") if x.strip()]

def manifest_ids(hidden, manifest=None):
    with open(manifest or Path(hidden) / "manifest.csv", newline="") as f:
        return [r["id"] for r in csv.DictReader(f)]


def first_ids(hidden, nonce, manifest=None, n=N_ITEMS):
    return noncemod.order(nonce, manifest_ids(hidden, manifest))[:n]


def cmd_pick(a):
    nc = noncemod.get_nonce(a.nonce)
    ids = first_ids(a.hidden, nc, a.manifest, a.n)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    for old in out.iterdir():
        if old.is_file():
            old.unlink()
    for i, iid in enumerate(ids, 1):
        src = find_file(a.hidden, iid)
        shutil.copyfile(src, out / src.name)
        print(f"{i:2d} {iid} -> {out / src.name}")
    return ids


def fetch_results(web, user, password):
    jar = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    body = json.dumps({"username": user, "password": password}).encode()
    req = urllib.request.Request(f"{web.rstrip('/')}/api/auth/login", data=body,
                                 headers={"Content-Type": "application/json", "Accept": "application/json"})
    with op.open(req, timeout=30) as r:
        if r.status != 200:
            raise SystemExit(f"login as {user} failed: HTTP {r.status}")
    with op.open(urllib.request.Request(f"{web.rstrip('/')}/api/results", headers={"Accept": "application/json"}),
                 timeout=60) as r:
        return json.loads(r.read().decode())["rows"]


def read_access_log(path):
    """{request_id: {"msec", "upstream", "status", "tag"}} from the brief's log_format (fields split by '|')."""
    out = {}
    p = Path(path)
    if not p.exists() and p.with_name(p.name + ".gz").exists():   # gz_big compresses logs > 50 MB at teardown
        p = p.with_name(p.name + ".gz")
    if p.suffix == ".gz":
        import gzip
        f = gzip.open(p, "rt", encoding="utf-8", errors="replace")
    else:
        f = open(p, encoding="utf-8", errors="replace")
    with f:
        for line in f:
            p = line.rstrip("\n").split("|")
            if len(p) >= 9:
                out[p[0]] = {"msec": p[1], "upstream": p[2], "status": p[5], "tag": p[8]}
    return out


def msec_utc(msec):
    try:
        t = float(msec)
    except (TypeError, ValueError):
        return "-"
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{int(round(t * 1000)) % 1000:03d}Z"


def build(ids, rows, log, tag=None, web=None):
    """(markdown, problems list)."""
    by_id = {}
    for r in rows:                                   # /api/results is newest first: keep the newest row per id
        iid = Path(str(r.get("item") or "")).stem
        by_id.setdefault(iid, r)
    problems, table_rows, groups = [], [], set()
    for k, iid in enumerate(ids, 1):
        r = by_id.get(iid)
        if r is None:
            problems.append(f"{iid}: not in the web results")
            table_rows.append([k, f"`{iid}`", "-", "ไม่พบในเว็บ", "-", "-", "-", "ไม่"])
            continue
        rid, up = r.get("requestId"), r.get("upstream")
        g = gpu_group(up)
        if g is not None:
            groups.add(g)
        hit = log.get(rid) if rid else None
        if hit is None:
            problems.append(f"{iid}: request_id {rid} not in nginx_access.log")
            found = "ไม่พบ"
        elif _addrs(hit["upstream"]) != _addrs(up):
            problems.append(f"{iid}: x_upstream {up!r} != $upstream_addr {hit['upstream']!r}")
            found = f"พบ แต่ upstream ในล็อก = `{hit['upstream']}`"
        else:
            found = f"พบ · {msec_utc(hit['msec'])} · HTTP {hit['status']}"
            if tag and hit["tag"] != tag:
                problems.append(f"{iid}: log tag {hit['tag']!r} != {tag!r}")
        if r.get("status") not in ("OK", "WARN", "ALERT", "INVALID", "ERROR"):
            problems.append(f"{iid}: status {r.get('status')} is not final")
        table_rows.append([k, f"`{iid}`", f"`{r.get('item')}`", f"`{r.get('status')}`", f"`{rid}`", f"`{up}`",
                           f"GPU {g}" if g is not None else "?", found])
    if groups != {0, 1}:
        problems.append(f"GPU groups seen: {sorted(groups)} (C1a needs both 0 and 1)")
    L = [f"# E2E · ระบบแบบที่ 3 ผ่านเว็บ (ขั้น C1) · `{tag or '-'}`", "",
         "- ส่ง 10 รายการแรกของ `ORDER` (เรียงด้วย sha256 ของ `nonce:id`) ผ่านหน้า `/submit` ของเว็บบนเครื่องเรา "
         "(`AI_MODE=gpu`) → Dispatcher → NGINX ของเครื่องที่เช่า (ระบบแบบที่ 3) · `request_id` และ `x_upstream` "
         "คือ header `X-Request-Id` / `X-Upstream` ที่เว็บเก็บไว้ตามที่ได้รับ",
         f"- ข้อมูลจาก `/api/results` ของเว็บ{f' ({web})' if web else ''} และตรวจกับ `results/serving/nginx_access.log`",
         f"- กลุ่ม GPU ที่ตอบ: {', '.join(f'GPU {g}' for g in sorted(groups)) or '-'} · ตรวจ: "
         + ("**ผ่าน** (พบทุก `request_id` ในล็อก · upstream ตรง · มีทั้ง 2 กลุ่ม GPU)" if not problems
            else f"**ไม่ผ่าน {len(problems)} ข้อ**"), ""]
    L.append(table(["#", "`id`", "ไฟล์", "สถานะ", "`request_id`", "`x_upstream`", "กลุ่ม GPU",
                    "ใน `nginx_access.log`"], table_rows, "rlllllll"))
    if problems:
        L += ["", "<!-- PROBLEMS (fix, rerun, delete this note):"] + [f"  - {p}" for p in problems] + ["-->"]
    return "\n".join(L) + "\n", problems


def cmd_report(a):
    nc = noncemod.get_nonce(a.nonce)
    ids = a.ids.split(",") if a.ids else first_ids(a.hidden, nc, a.manifest, a.n)
    if a.results_json:
        data = json.loads(Path(a.results_json).read_text())
        rows = data["rows"] if isinstance(data, dict) else data
    else:
        rows = fetch_results(a.web, a.user, a.password)
    log = read_access_log(a.access_log)
    text, problems = build(ids, rows, log, a.tag, None if a.results_json else a.web)
    write_out(a.out, text)
    for p in problems:
        print(f"CHECK FAILED: {p}", file=sys.stderr)
    if problems:
        sys.exit(2)
    print(f"E2E ok: {len(ids)} items, all request_ids in the log, both GPU groups", file=sys.stderr)
    return text


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("pick", "report"):
        s = sub.add_parser(name)
        s.add_argument("--hidden", help="hidden_eval/ folder (manifest.csv + files named by id)")
        s.add_argument("--manifest", help="manifest.csv (default <hidden>/manifest.csv)")
        s.add_argument("--nonce", help="default env NONCE or ~/hw/NONCE")
        s.add_argument("--n", type=int, default=N_ITEMS)
    p = sub.choices["pick"]
    p.add_argument("--out", required=True, help="folder for the 10 files (emptied first)")
    r = sub.choices["report"]
    r.add_argument("--ids", help="comma list instead of ORDER from --hidden")
    r.add_argument("--web", default="http://127.0.0.1:3430")
    r.add_argument("--user", default="reviewer1", help="reviewer sees every unit")
    r.add_argument("--password", default=TEST_PASSWORD)
    r.add_argument("--results-json", help="saved /api/results JSON instead of --web")
    r.add_argument("--access-log", required=True, help="copy of the box's results/serving/nginx_access.log")
    r.add_argument("--tag", help="machine tag: also checked against the log's last field")
    r.add_argument("--out", default="-", help="results/deploy/E2E.md or '-'")
    a = ap.parse_args(argv)
    if a.cmd == "pick":
        if not a.hidden:
            ap.error("pick needs --hidden")
        return cmd_pick(a)
    if not a.ids and not a.hidden and not a.manifest:
        ap.error("report needs --hidden / --manifest (ORDER) or --ids")
    return cmd_report(a)


if __name__ == "__main__":
    main()
