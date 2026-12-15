"""Quality run through NGINX (brief "การวัดคุณภาพบนชุดวัดผลลับ", ขั้น C2 and M3).

Every item is sent once to http://127.0.0.1:8080 (never to an upstream directly), in ORDER of the nonce,
4 requests in flight, and one line per item is appended at once in the brief's predictions schema:
tag,id,model,request_id,x_upstream,t_send,t_recv,status,raw,answer,[truth],error.
A failed item (not 200, > 60 s, answer not readable) gets answer null + error: never dropped, never resent.

Hidden set (phase eval):
    python -m ai.eval.run_eval --problem 07 --model baseline --hidden ~/hidden_eval
    python -m ai.eval.run_eval --problem 07 --model trained  --hidden ~/hidden_eval
    -> ~/hw/results/quality/baseline_predictions.jsonl · predictions.jsonl
    + ~/hw/results/quality/manifest.csv (byte copy of the teacher's file, brief L458: the only hidden_eval file
      that is committed; copied on the box during eval so its sha256 is in heartbeat · --no-manifest-copy skips)
Validation (with truth, both models into one file):
    python -m ai.eval.run_eval --problem 02 --model baseline --val --val-dir ~/data/val
    -> ~/hw/results/train/val_predictions.jsonl
Track B: --model-name picks the vLLM model (default: same as --model, i.e. "trained" LoRA / "baseline" base).
Track A: the cluster behind NGINX decides the weights (start it with baseline.pt or best.pt first).
"""
import argparse
import csv
import hashlib
import json
import os
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import aiclient, jsonl, nonce, phase, tag as tagmod  # noqa: E402
from ai.problems import get_problem, trackb  # noqa: E402

PARALLEL = 4
RESULTS = Path.home() / "hw" / "results"


def get_key(args):
    if args.key_file:
        return Path(args.key_file).expanduser().read_text().strip()
    key = os.environ.get("AI_API_KEY", "").strip()
    if not key:
        raise SystemExit("API key missing: set AI_API_KEY or pass --key-file")
    return key


def find_file(folder, item_id):
    folder = Path(folder)
    p = folder / item_id
    if p.is_file():
        return p
    hits = sorted(q for q in folder.glob(f"{item_id}.*") if q.is_file())
    if not hits:
        raise FileNotFoundError(f"no input file for id {item_id} in {folder}")
    return hits[0]


def hidden_items(folder, manifest=None):
    """[(id, path, None)] from manifest.csv (id, sha256); a sha256 mismatch is only a warning."""
    manifest = Path(manifest or Path(folder) / "manifest.csv")
    with open(manifest, newline="") as f:
        rows = list(csv.DictReader(f))
    items = []
    for r in rows:
        path = find_file(folder, r["id"])
        want = (r.get("sha256") or "").strip().lower()
        if want and hashlib.sha256(path.read_bytes()).hexdigest() != want:
            print(f"WARNING: sha256 of {path.name} differs from manifest.csv", file=sys.stderr)
        items.append({"id": r["id"], "path": path, "truth": None})
    return items


def copy_manifest(src, dest_dir):
    """Byte copy of manifest.csv into dest_dir (results/quality/). Same bytes there -> nothing to do; other bytes
    there -> stop (a second manifest would make the committed file disagree with the predictions)."""
    src = Path(src)
    dest = Path(dest_dir) / "manifest.csv"
    data = src.read_bytes()
    if dest.exists():
        if dest.read_bytes() == data:
            return dest, False
        raise SystemExit(f"{dest} exists with other content than {src}: check which manifest is the teacher's")
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(dest)
    return dest, True


def val_items(split_path, val_dir=None):
    """Validation entries of split.json: {id, sha256, truth?, text?}; inputs from val_dir/<id>.* or entry.text;
    truth from entry.truth or val_dir/truth.jsonl ({"id","truth"})."""
    split = json.loads(Path(split_path).read_text())
    truth = {}
    if val_dir and (Path(val_dir) / "truth.jsonl").exists():
        truth = {d["id"]: d["truth"] for d in jsonl.read(Path(val_dir) / "truth.jsonl")}
    items = []
    for e in split["val"]:
        iid = str(e["id"])
        t = e.get("truth", truth.get(iid))
        if t is None:
            raise SystemExit(f"no truth for validation id {iid} (split.json entry or truth.jsonl)")
        if "text" in e and e["text"] is not None:
            items.append({"id": iid, "text": e["text"], "truth": t})
        else:
            if not val_dir:
                raise SystemExit("--val-dir is required when split.json has no text")
            items.append({"id": iid, "path": find_file(val_dir, iid), "truth": t})
    return items


def _convert(prob, res):
    """Response -> (raw, answer, error). Track A raw = the JSON body; track B raw = brief schema."""
    if prob.TRACK == "A":
        raw = res.body if isinstance(res.body, dict) else {}
    else:
        # brief schema: raw.logprobs = the tokens that make up the main-field value, in order
        sel = trackb.main_tokens(res.text, res.logprobs, prob.MAIN_FIELD)
        raw = {"text": res.text, "logprobs": sel if sel is not None else res.logprobs,
               "completion_tokens": res.completion_tokens}
    answer = prob.to_answer(raw)
    return raw, answer, None if answer is not None else "answer could not be read from raw"


def prepare_one(prob, it, args, key):
    """Everything before the HTTP call (read the file, build the prompt) -> send(on_sent) callable.
    Done in ORDER by the caller's thread, so preparation time can never reorder the requests."""
    if prob.TRACK == "A":
        data = Path(it["path"]).read_bytes()
        name = Path(it["path"]).name
        return lambda on_sent=None: aiclient.detect(args.url, key, name, data, timeout=args.timeout, on_sent=on_sent)
    item = it["text"] if "text" in it else prob.load_item(it["path"])
    if "text" in it and hasattr(prob, "prepare_text"):
        item = prob.prepare_text(item)
    kwargs = {"image_size": args.image_size} if args.image_size else {}
    msgs = prob.build_messages(item, **kwargs)
    payload = aiclient.chat_payload(args.model_name or args.model, msgs, prob.MAX_TOKENS)
    name = Path(it["path"]).name if "path" in it else it["id"]
    return lambda on_sent=None: aiclient.chat(args.url, key, payload, timeout=args.timeout, item_name=name,
                                              on_sent=on_sent)


def _raiser(exc):
    def send(on_sent=None):
        raise exc
    return send


def eval_one(prob, it, args, key, tag, send=None, on_sent=None):
    """One predictions line. `send` = prepare_one(...) result (prepared here when None); on_sent() is called once
    the request is written, or at once when nothing is sent."""
    line = {"tag": tag, "id": it["id"], "model": args.model}
    raw, answer, error, res = {}, None, None, None
    try:
        if send is None:
            send = prepare_one(prob, it, args, key)
        res = send(on_sent)
    except Exception as e:  # input problem before anything was sent: still one line, never dropped
        error = f"{type(e).__name__}: {e}"[:300]
    finally:
        if res is None and on_sent is not None:
            on_sent()
    if res is None:
        now = jsonl.utc_iso()
        line.update({"request_id": None, "x_upstream": None, "t_send": now, "t_recv": now, "status": 0})
    else:
        # kept whatever happens next, so the line always matches its NGINX log record
        line.update({"request_id": res.request_id, "x_upstream": res.x_upstream,
                     "t_send": jsonl.utc_iso(res.t_start), "t_recv": jsonl.utc_iso(res.t_end),
                     "status": res.status if res.error != "timeout" else 0})
        if res.error is not None:
            error = res.error
        else:
            try:
                raw, answer, error = _convert(prob, res)
            except Exception as e:  # a bad answer body is a failed item, not a lost request
                answer, error = None, f"answer conversion failed: {type(e).__name__}: {e}"[:300]
    line.update({"raw": raw, "answer": answer})
    if it.get("truth") is not None:
        line["truth"] = it["truth"]
    line["error"] = error
    return line


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--problem", default=None, help="07 · 02 · 04 (default env PROBLEM)")
    ap.add_argument("--model", required=True, choices=["baseline", "trained"])
    ap.add_argument("--model-name", help="track B: model field sent to vLLM (default: --model)")
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--hidden", help="hidden_eval/ folder (files named by id + manifest.csv)")
    src.add_argument("--val", action="store_true", help="validation set from split.json")
    ap.add_argument("--manifest", help="manifest.csv (default <hidden>/manifest.csv)")
    ap.add_argument("--split", default=str(RESULTS / "train" / "split.json"))
    ap.add_argument("--val-dir", help="validation inputs <id>.* (+ optional truth.jsonl)")
    ap.add_argument("--out", help="output jsonl (default from the brief's file names)")
    ap.add_argument("--url", default=os.environ.get("EVAL_URL", "http://127.0.0.1:8080"))
    ap.add_argument("--key-file", help="file with the API key (default env AI_API_KEY)")
    ap.add_argument("--image-size", type=int, default=None, help="track B images: short side sent to the model")
    ap.add_argument("--timeout", type=float, default=60.0)
    ap.add_argument("--resume", action="store_true", help="skip ids of this model already in --out")
    ap.add_argument("--no-manifest-copy", action="store_true",
                    help="hidden set: do not copy manifest.csv next to the output (default: copy, brief L458)")
    ap.add_argument("--nonce")
    ap.add_argument("--tag")
    args = ap.parse_args(argv)

    prob = get_problem(args.problem)
    tag = tagmod.get_tag(args.tag)
    nc = nonce.get_nonce(args.nonce)
    key = get_key(args)
    phase.warn_unless("eval")
    if args.val:
        items = val_items(args.split, args.val_dir)
        out = Path(args.out or RESULTS / "train" / "val_predictions.jsonl")
    else:
        items = hidden_items(args.hidden, args.manifest)
        out = Path(args.out or RESULTS / "quality" / ("predictions.jsonl" if args.model == "trained"
                                                     else "baseline_predictions.jsonl"))
        if not args.no_manifest_copy:
            dest, new = copy_manifest(args.manifest or Path(args.hidden) / "manifest.csv", out.parent)
            print(f"manifest.csv -> {dest}" + ("" if new else " (already there, same bytes)"), file=sys.stderr)
    by_id = {it["id"]: it for it in items}
    if len(by_id) != len(items):
        raise SystemExit("duplicate ids in the input list")
    ids = nonce.order(nc, list(by_id))

    done = set()
    if out.exists():
        done = {d["id"] for d in jsonl.read(out) if d.get("model") == args.model}
        if done and not args.resume:
            raise SystemExit(f"{out} already has {len(done)} lines of model {args.model}: "
                             "items are never resent (use --resume to send only the missing ids)")
    todo = [i for i in ids if i not in done]
    print(f"{prob.ID} {args.model}: {len(todo)} items -> {out} via {args.url} ({PARALLEL} in flight)", file=sys.stderr)

    lock = threading.Lock()
    stats = {"n": 0, "err": 0}
    slots = threading.Semaphore(PARALLEL)
    with jsonl.JsonlWriter(out) as w, ThreadPoolExecutor(PARALLEL) as pool:
        def job(iid, send, sent):
            try:
                line = eval_one(prob, by_id[iid], args, key, tag, send=send, on_sent=sent.set)
                w.write(line)
                with lock:
                    stats["n"] += 1
                    stats["err"] += line["error"] is not None
                    if stats["n"] % 10 == 0 or stats["n"] == len(todo):
                        print(f"  {stats['n']}/{len(todo)} done · errors {stats['err']}", file=sys.stderr)
            finally:
                sent.set()
                slots.release()

        # requests leave in ORDER: item k is prepared here, then handed out only after item k-1's request was
        # written (its answer is not awaited), with at most PARALLEL in flight
        futures, prev = [], None
        for iid in todo:
            try:
                send = prepare_one(prob, by_id[iid], args, key)
            except Exception as e:  # eval_one turns it into the item's error line
                send = _raiser(e)
            slots.acquire()
            if prev is not None:
                prev.wait()
            sent = threading.Event()
            futures.append(pool.submit(job, iid, send, sent))
            prev = sent
        for f in futures:
            f.result()
    print(json.dumps({"out": str(out), "lines": stats["n"], "errors": stats["err"]}))
    return stats


if __name__ == "__main__":
    main()
