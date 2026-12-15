"""Current work phase in ~/hw/PHASE (read by recorder.py and stats_server).

python -m ai.common.phase            print the phase
python -m ai.common.phase eval       set the phase
"""
import sys
from pathlib import Path

PHASE_FILE = Path.home() / "hw" / "PHASE"
PHASES = ("setup", "train", "eval", "serve", "load", "failover", "teardown")


def read_phase(path=PHASE_FILE):
    try:
        return Path(path).read_text().strip() or None
    except FileNotFoundError:
        return None


def write_phase(phase, path=PHASE_FILE):
    if phase not in PHASES:
        raise ValueError(f"unknown phase {phase!r}, use one of {PHASES}")
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(phase + "\n")
    tmp.replace(path)


def warn_unless(*expected, path=PHASE_FILE):
    """Print a warning (never stop) when ~/hw/PHASE is not one of `expected`."""
    cur = read_phase(path)
    if cur not in expected:
        print(f"WARNING: ~/hw/PHASE is {cur!r}, expected {' or '.join(expected)} "
              f"(echo {expected[0]} > ~/hw/PHASE)", file=sys.stderr)
    return cur


if __name__ == "__main__":
    if len(sys.argv) > 1:
        write_phase(sys.argv[1])
    print(read_phase())
