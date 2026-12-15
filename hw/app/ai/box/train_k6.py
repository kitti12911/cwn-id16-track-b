"""K6 gate inside the training run (brief K6, owner decision 1): runs ai.train.train_lora unchanged, but the moment
train_lora has written results/train/split.json (its own write_split call, before it loads the model or runs any
step) ai.box.k6.check runs on that file. A FAIL stops the process with exit 6, so no step trains on an unchecked split.
A resume or a --fresh retry writes the split again and is checked again.

    python -u -m ai.box.train_k6 --hidden ~/hidden_eval --forbidden ~/hw/data/06/forbidden \
        --k6-log ~/hw/run/logs/k6_check.txt -- --problem 06 --method lora ...   # args after -- go to train_lora

Prints the K6 result line only (counts and ids, never image bytes).
"""
import argparse
import json
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.box import k6  # noqa: E402

K6_FAIL_RC = 6


def gate(write_split, hidden, forbidden, log=None):
    """write_split wrapped: write the split as train_lora does, then K6 on that exact file; FAIL -> SystemExit(6)."""
    def checked(path, *args, **kw):
        out = write_split(path, *args, **kw)
        r = k6.check(path, hidden, forbidden)
        line = "K6 OK" if r["ok"] else "K6 FAIL: " + " · ".join(r["fail"])
        if log:
            Path(log).expanduser().parent.mkdir(parents=True, exist_ok=True)
            Path(log).expanduser().write_text(json.dumps(r, ensure_ascii=False) + "\n" + line + "\n", encoding="utf-8")
        print(f"{line} (split.json written by train_lora, checked before training)", flush=True)
        if not r["ok"]:
            raise SystemExit(K6_FAIL_RC)
        return out
    return checked


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    rest = argv[argv.index("--") + 1:] if "--" in argv else []
    own = argv[:argv.index("--")] if "--" in argv else argv
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--hidden", required=True)
    ap.add_argument("--forbidden", required=True)
    ap.add_argument("--k6-log")
    a = ap.parse_args(own)
    from ai.train import train_lora
    train_lora.write_split = gate(train_lora.write_split, a.hidden, a.forbidden, a.k6_log)
    return train_lora.main(rest)


if __name__ == "__main__":
    sys.exit(main())
