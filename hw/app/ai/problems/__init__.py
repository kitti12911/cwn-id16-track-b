"""Problem modules on the GPU side. get_problem("07") -> ai.problems.p07 (env PROBLEM by default).

Every module has: ID, NAME, TRACK ("A"|"B"), ITEM_KIND, HIDDEN_COUNT, SLO, MAIN_METRIC, to_answer(raw),
load_item(path) (track B) and, for track A, status(answer). Track B adds MAIN_FIELD, MAX_TOKENS,
build_messages(item, image_size=None). Truth objects use the answer format of the problem.
Data prep (ai/train): BASE_MODEL, DATASET, TRAIN_SIZE, VAL_SIZE, prepare_data(data_dir, seed, limits=None,
results_dir=None, download_ok=True) -> {"train": [{id, sha256, ...}], "val": [{id, sha256, truth, ...}], "val_dir"}
(helpers in ai.problems.data); track B adds load_rows(data_dir, split) and train_example(row, image_size,
labels_path) -> (messages, target); track A adds BASELINE_EPOCH / MIN_EPOCHS (p07, p09) and status(answer);
p06 adds image_stats(bytes) + status(answer, stats) and prompt_md() (results/train/prompt.md, written by train_lora).
"""
import importlib
import os

KNOWN = ("07", "02", "04", "09", "06")


def get_problem(pid=None):
    pid = str(pid or os.environ.get("PROBLEM", "07")).strip()
    pid = pid.zfill(2)
    try:
        return importlib.import_module(f"{__name__}.p{pid}")
    except ModuleNotFoundError:
        raise SystemExit(f"no problem module ai/problems/p{pid}.py (known: {', '.join(KNOWN)})") from None
