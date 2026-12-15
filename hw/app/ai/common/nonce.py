"""Values derived from the nonce (brief "ค่าที่ได้จาก nonce").

    SEED  = int(sha256(NONCE)[:8], 16)                      seed of training and data split
    ORDER = sorted(ids, key=sha256(f"{NONCE}:{id}"))        order of eval and loadgen items
    loadgen item for simulated user u, request j = ORDER[(u + j) % len(ORDER)]

The nonce comes from --nonce, env NONCE, or the file ~/hw/NONCE (first line).
"""
import hashlib
import os
from pathlib import Path

NONCE_FILE = Path.home() / "hw" / "NONCE"


def get_nonce(explicit=None):
    nonce = explicit or os.environ.get("NONCE", "").strip()
    if not nonce and NONCE_FILE.exists():
        nonce = NONCE_FILE.read_text().strip().splitlines()[0].strip()
    if not nonce:
        raise SystemExit("nonce missing: pass --nonce, set NONCE, or write ~/hw/NONCE")
    return nonce


def seed(nonce):
    return int(hashlib.sha256(nonce.encode()).hexdigest()[:8], 16)


def order(nonce, ids):
    return sorted(ids, key=lambda i: hashlib.sha256(f"{nonce}:{i}".encode()).hexdigest())


def loadgen_item(order_list, user, request):
    """Item id that simulated user `user` (from 0) sends on its request number `request` (from 0)."""
    return order_list[(user + request) % len(order_list)]
