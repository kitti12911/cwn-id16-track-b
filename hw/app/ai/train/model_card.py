"""model-card.json (brief): tag · base_model · train_seconds · best_epoch · files [{name, sha256, bytes}] of every
Release asset (track A: best.pt + baseline.pt when the problem has one · track B: adapter.tar.gz).

    python -m ai.train.model_card --base-model yolo11s.pt --train-seconds 3300 --best-epoch 41 \
        ~/hw/results/train/weights/best.pt ~/hw/results/train/weights/baseline.pt
"""
import argparse
import gzip
import hashlib
import io
import os
import sys
import tarfile
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai.common.tag import get_tag  # noqa: E402
from ai.train.logging_cb import results_train_dir, write_json  # noqa: E402


def sha256_file(path, chunk=1 << 20):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(chunk), b""):
            h.update(b)
    return h.hexdigest()


def file_entry(path):
    p = Path(path)
    return {"name": p.name, "sha256": sha256_file(p), "bytes": p.stat().st_size}


def write_card(out, tag, base_model, train_seconds, best_epoch, assets, extra=None):
    card = {"tag": tag, "base_model": base_model, "train_seconds": round(float(train_seconds), 1),
            "best_epoch": best_epoch, "files": [file_entry(a) for a in assets]}
    if extra:
        card.update(extra)
    write_json(out, card)
    return card


def deterministic_tar_gz(src_dir, out_path, arcname="adapter"):
    """tar.gz of a folder with sorted names, mtime 0, uid/gid 0 and gzip mtime 0: the same files give the same sha256."""
    src_dir = Path(src_dir)
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w", format=tarfile.PAX_FORMAT) as tar:
        paths = [src_dir] + sorted(p for p in src_dir.rglob("*"))
        for p in paths:
            name = arcname if p == src_dir else f"{arcname}/{p.relative_to(src_dir).as_posix()}"
            ti = tar.gettarinfo(str(p), arcname=name)
            ti.mtime, ti.uid, ti.gid, ti.uname, ti.gname = 0, 0, 0, "", ""
            ti.mode = 0o755 if p.is_dir() else 0o644
            if p.is_file():
                with open(p, "rb") as f:
                    tar.addfile(ti, f)
            else:
                tar.addfile(ti)
    out_path = Path(out_path)
    tmp = out_path.with_name(out_path.name + ".tmp")
    with open(tmp, "wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as gz:
        gz.write(buf.getvalue())
    os.replace(tmp, out_path)
    return out_path


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("assets", nargs="+")
    ap.add_argument("--out", default=str(results_train_dir() / "model-card.json"))
    ap.add_argument("--tag")
    ap.add_argument("--base-model", required=True)
    ap.add_argument("--train-seconds", type=float, required=True)
    ap.add_argument("--best-epoch", type=int)
    a = ap.parse_args(argv)
    card = write_card(a.out, get_tag(a.tag), a.base_model, a.train_seconds, a.best_epoch, a.assets)
    print(card)


if __name__ == "__main__":
    main()
