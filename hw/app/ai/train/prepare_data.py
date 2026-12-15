"""Setup phase (M1): download the problem's dataset and write results/train/split.json (+ data.yaml for p07 / p09,
labels.json for p04, prompt.md for p06) exactly as the problem file says. train_yolo / train_lora call the same
code and rewrite the same split.json (deterministic: same nonce -> same bytes).

    echo setup > ~/hw/PHASE
    ROBOFLOW_API_KEY=... python -m ai.train.prepare_data --problem 07       # track A (key from env, never printed)
    HF_TOKEN=... python -m ai.train.prepare_data --problem 02               # track B
Then run_eval --val uses split.json (p02 texts are inside it; p07 / p04 / p09 / p06 need --val-dir = the printed val_dir).
"""
import argparse
import json
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common import nonce as nonce_mod, phase  # noqa: E402
from ai.problems import get_problem  # noqa: E402
from ai.problems.data import write_split  # noqa: E402
from ai.train.logging_cb import hw_home, results_train_dir  # noqa: E402


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--problem")
    ap.add_argument("--data-dir")
    ap.add_argument("--results")
    ap.add_argument("--nonce")
    a = ap.parse_args(argv)
    problem = get_problem(a.problem)
    phase.warn_unless("setup", "train")
    seed = nonce_mod.seed(nonce_mod.get_nonce(a.nonce))
    results = Path(a.results).expanduser() if a.results else results_train_dir()
    data_dir = Path(a.data_dir).expanduser() if a.data_dir else hw_home() / "data" / problem.ID
    prep = problem.prepare_data(data_dir, seed, results_dir=results)
    extra = {"dataset": problem.DATASET}
    write_split(results / "split.json", problem.ID, seed, prep["train"], prep["val"], extra)
    print(json.dumps({"problem": problem.ID, "seed": seed, "train": len(prep["train"]), "val": len(prep["val"]),
                      "split": str(results / "split.json"), "data_dir": str(data_dir),
                      "val_dir": prep.get("val_dir")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
