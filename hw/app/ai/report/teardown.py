"""Teardown evidence (brief ขั้นที่ 2.1 and ขั้นที่ 7 · E1): scrub `vastai show instance <id> --raw` into
vast_instance_start.json / vast_instance_end.json, and write instances_empty.txt with the UTC time on line 1.

    vastai show instance <id> --raw | python -m ai.report.teardown scrub - --out vast_instance_end.json
    python -m ai.report.teardown scrub saved_raw.json --out vast_instance_start.json
    vastai show instances | python -m ai.report.teardown empty - --label hw-16a-xxxxxx --instance-id 123 \
        --out instances_empty.txt
    python -m ai.report.teardown empty --run --label hw-16a-xxxxxx --instance-id 123 --out instances_empty.txt

scrub: the values of extra_env, jupyter_token, onstart, ssh_key (brief L560) and of any key whose name looks secret
(token, secret, password, api_key, private) are set to null at any depth; string values that look like a key
(github_pat_, hf_, ghp_, -----BEGIN, long hex/base64 after "key=") are replaced too. Only key NAMES are printed.
empty: refuses (exit 3, no file) when the output still shows the label or the instance id: the machine is not gone.
"""
import argparse
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

REQUIRED_KEYS = ("extra_env", "jupyter_token", "onstart", "ssh_key")
SECRET_NAME = re.compile(r"(token|secret|passw|api_?key|private|ssh_?key|credential|onstart|extra_env)", re.I)
SECRET_VALUE = re.compile(r"(github_pat_[A-Za-z0-9_]+|gh[pousr]_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}"
                          r"|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----"
                          r"|(?i:(?:key|token|secret|password)\s*[=:]\s*)[A-Za-z0-9+/_\-]{16,})")
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def utc_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def scrub(obj, path="", found=None):
    """Copy of obj with secret values set to null; found collects the dotted key names that were scrubbed."""
    found = [] if found is None else found
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            name = f"{path}.{k}" if path else str(k)
            if k in REQUIRED_KEYS or SECRET_NAME.search(str(k)):
                if v not in (None, "", [], {}):
                    found.append(name)
                out[k] = None
            else:
                out[k] = scrub(v, name, found)
        return out
    if isinstance(obj, list):
        return [scrub(v, f"{path}[{i}]", found) for i, v in enumerate(obj)]
    if isinstance(obj, str) and SECRET_VALUE.search(obj):
        found.append(path + " (value pattern)")
        return SECRET_VALUE.sub("[scrubbed]", obj)
    return obj


def cmd_scrub(a):
    text = sys.stdin.read() if a.input == "-" else Path(a.input).read_text()
    data = json.loads(text)
    if isinstance(data, list):          # `vastai show instances --raw` gives a list: keep the one instance
        if len(data) != 1:
            raise SystemExit(f"expected one instance, got a list of {len(data)} (use vastai show instance <id> --raw)")
        data = data[0]
    found = []
    clean = scrub(data, found=found)
    for k in REQUIRED_KEYS:             # the brief names these 4: they are always present (null) after scrub
        clean.setdefault(k, None)
    clean.setdefault("captured_utc", a.captured_utc or utc_now())
    left = SECRET_VALUE.search(json.dumps(clean))
    if left:
        raise SystemExit("a secret-looking value is still in the output: not written")
    out = json.dumps(clean, ensure_ascii=False, indent=2) + "\n"
    if a.out == "-":
        sys.stdout.write(out)
    else:
        Path(a.out).write_text(out)
        print(f"wrote {a.out} (id {clean.get('id')}, label {clean.get('label')})", file=sys.stderr)
    print(f"scrubbed: {', '.join(found) if found else 'nothing had a value'}", file=sys.stderr)
    return clean, found


def cmd_empty(a):
    if a.run:
        r = subprocess.run(["vastai", "show", "instances"], capture_output=True, text=True, timeout=120)
        if r.returncode != 0:
            raise SystemExit(f"vastai show instances failed (exit {r.returncode}): {r.stderr.strip()[:300]}")
        body = r.stdout
    else:
        body = sys.stdin.read() if a.input == "-" else Path(a.input).read_text()
    captured = a.captured_utc or utc_now()
    plain = ANSI.sub("", body)
    hits = [x for x in (a.label, a.instance_id) if x and str(x) in plain]
    try:                                # --raw JSON list: any instance with our label / id left?
        data = json.loads(plain)
        if isinstance(data, list):
            hits += [str(d.get("id")) for d in data if str(d.get("id")) == str(a.instance_id)
                     or (a.label and d.get("label") == a.label)]
    except ValueError:
        pass
    if hits:
        print(f"NOT EMPTY: still listed: {sorted(set(hits))}. Destroy it, then run this again.", file=sys.stderr)
        sys.exit(3)
    text = f"# captured_utc: {captured}\n# command: vastai show instances\n{plain.rstrip()}\n"
    if a.out == "-":
        sys.stdout.write(text)
    else:
        Path(a.out).write_text(text)
        print(f"wrote {a.out} (captured_utc {captured})", file=sys.stderr)
    return text


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("scrub", help="scrub vastai show instance --raw output")
    s.add_argument("input", help="saved JSON file, or - for stdin")
    s.add_argument("--out", default="-")
    s.add_argument("--captured-utc", help="time to record (default now, UTC)")
    e = sub.add_parser("empty", help="instances_empty.txt from vastai show instances")
    e.add_argument("input", nargs="?", default="-", help="saved output, or - for stdin (ignored with --run)")
    e.add_argument("--run", action="store_true", help="run `vastai show instances` now")
    e.add_argument("--label", help="this problem's tag / machine label (must be gone)")
    e.add_argument("--instance-id", help="the destroyed instance id (must be gone)")
    e.add_argument("--out", default="-")
    e.add_argument("--captured-utc", help="time to record (default now, UTC)")
    a = ap.parse_args(argv)
    return cmd_scrub(a) if a.cmd == "scrub" else cmd_empty(a)


if __name__ == "__main__":
    main()
