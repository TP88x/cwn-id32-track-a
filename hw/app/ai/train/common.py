"""Shared constants and helpers for ai/train (prepare_data.py · train.py · train_callbacks.py).

Everything here is plain Python (no torch / ultralytics import) so prepare_data.py stays light.
Values come from /workspace/ref/hw/README.md (nonce section, result-file formats) and
problems/01_roadcount.md (dataset, class table, R1-R3 + G7, metric rounding).
"""
from __future__ import annotations

import hashlib
import json
import os
import random
import sys
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

# ---------------------------------------------------------------- identity (README: ค่าที่ได้จาก nonce)
TAG = "hw-32a-2cab5t"
NONCE = "2cab5tp5zu17"
SEED = int(hashlib.sha256(NONCE.encode()).hexdigest()[:8], 16)
assert SEED == 1980126940, SEED  # REQUIREMENTS.md: SEED = 1980126940

# ---------------------------------------------------------------- dataset (problem 01 section 2)
DATASET = "Francesco/vehicles-q0x2v"
DATASET_REVISION = "c8685b5cdb5d505fe9e79286a8c532729bcac470"  # pinned HF commit (checked 2026-12-18)
HF_SPLITS = (("train", "train"), ("validation", "val"))  # (HF split, short name used on disk / split.json)
FORBIDDEN_SPLIT = "test"  # never downloaded, never read
EXPECTED_IMAGES = {"train": 2634, "val": 458}
CLASS_NAMES = ["car", "bus", "truck"]
# problem 01 section 2: category -> training class. class-map.json must agree with this exactly.
PROBLEM_TABLE = {5: 0, 1: 1, 3: 1, 4: 1, 7: 1, 2: 2, 6: 2, 8: 2, 9: 2, 10: 2, 11: 2, 12: 2}

# ---------------------------------------------------------------- paths
TRAIN_DIR = Path(__file__).resolve().parent  # app/ai/train
HW_HOME = Path(os.environ.get("HW_HOME", "~/hw")).expanduser()
DEFAULT_OUT = HW_HOME / "results" / "train"  # watched by recorder.py on the rented machine
DEFAULT_DATA = HW_HOME / "data" / "vehicles-q0x2v"  # images + YOLO labels (NOT under results/)
DEFAULT_RUNS = HW_HOME / "runs"  # ultralytics run dirs (last.pt, plots ...) NOT under results/
# Smoke runs (--limit / --smoke) never touch ~/hw/results: recorder.py hashes everything there,
# and an 8-image split.json must never become the "latest" version of the real file.
SMOKE_ROOT = TRAIN_DIR / ".smoke"
SMOKE_OUT = SMOKE_ROOT / "results" / "train"
SMOKE_DATA = SMOKE_ROOT / "data" / "vehicles-q0x2v"
SMOKE_RUNS = SMOKE_ROOT / "runs"

CLASS_MAP_CANDIDATES = [
    TRAIN_DIR / "class-map.json",  # output of block B08
    Path("/workspace/.agent-team/roadcount-32a-20261218-211724/out/B08.md"),  # B08 answer (JSON after "คำตอบ:")
]


def check_tag() -> None:
    """Refuse to run with a different STUDENT_TAG in the environment (K2: tag of every log line)."""
    env_tag = os.environ.get("STUDENT_TAG")
    if env_tag and env_tag != TAG:
        sys.exit(f"[{TAG}] STUDENT_TAG={env_tag!r} in environment does not match {TAG!r}; refusing to run")


def utc_now() -> str:
    """UTC timestamp with milliseconds, e.g. 2026-12-18T21:40:01.123Z."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def log(msg: str) -> None:
    print(f"[{TAG}] {utc_now()} {msg}", flush=True)


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def sha256_file(path: Path, chunk: int = 1 << 20) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(chunk), b""):
            h.update(block)
    return h.hexdigest()


def write_json(path: Path, obj) -> None:
    """Write JSON atomically (tmp file + rename) so a watcher never hashes a half-written file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(obj, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def seed_everything(seed: int = SEED) -> None:
    """Seed python, numpy and torch (if installed). ultralytics also seeds via train(seed=...)."""
    os.environ["PYTHONHASHSEED"] = str(seed)  # inherited by DDP / dataloader subprocesses
    random.seed(seed)
    try:
        import numpy as np

        np.random.seed(seed)
    except ImportError:
        pass
    try:
        import torch

        torch.manual_seed(seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(seed)
    except ImportError:
        pass


# ---------------------------------------------------------------- rules (problem 01 section 5 + G7, no R4)
def status_of(car: int, bus: int, truck: int) -> str:
    """Status from counts with R1-R3 and G7 priority (ALERT > WARN > OK). R4 is not used for metrics."""
    total = car + bus + truck
    heavy = bus + truck
    if truck >= 8 or total >= 31:  # R3 · R1
        return "ALERT"
    if total >= 16 or (total >= 1 and heavy * 100 > 40 * total):  # R1 · R2 (integer test, 40% exactly is not >)
        return "WARN"
    return "OK"


def pct_1dp(num: int | float, den: int | float) -> float | None:
    """num / den x 100 rounded half-up to 1 decimal (problem 01 section 6). None when den == 0."""
    if not den:
        return None
    value = Decimal(str(num)) * Decimal(100) / Decimal(str(den))
    return float(value.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


# ---------------------------------------------------------------- class map (block B08)
def _read_class_map_file(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    if path.suffix == ".json":
        return json.loads(text)
    # B08.md: "คำตอบ: { ...json... }\nผู้ชนะ: ..." -> decode the first JSON object after the marker
    start = text.find("{", max(text.find("คำตอบ"), 0))
    if start < 0:
        raise ValueError(f"no JSON object in {path}")
    obj, _ = json.JSONDecoder().raw_decode(text[start:])
    return obj


def load_class_map(explicit: str | None = None) -> tuple[dict, dict[int, int], set[int], Path]:
    """Return (raw json, {category: class}, ignored categories, source path).

    Search order: --class-map, $RC_CLASS_MAP, ai/train/class-map.json, B08 answer file.
    The map must equal the problem table exactly; anything else stops the run.
    """
    candidates = [Path(p) for p in (explicit, os.environ.get("RC_CLASS_MAP")) if p] + CLASS_MAP_CANDIDATES
    for path in candidates:
        if path.is_file():
            raw = _read_class_map_file(path)
            break
    else:
        sys.exit(f"[{TAG}] class map not found; tried: " + ", ".join(str(p) for p in candidates))
    mapping = {int(k): int(v) for k, v in raw["map"].items()}
    ignore = {int(k) for k in raw.get("ignore", [])}
    if mapping != PROBLEM_TABLE:
        diff = sorted(set(mapping.items()) ^ set(PROBLEM_TABLE.items()))
        sys.exit(f"[{TAG}] class map {path} differs from problem 01 section 2 table: {diff}")
    if ignore & set(mapping):
        sys.exit(f"[{TAG}] class map {path}: categories both mapped and ignored: {sorted(ignore & set(mapping))}")
    names = raw.get("names") or [raw["classes"][str(i)] for i in range(len(CLASS_NAMES))]
    if list(names) != CLASS_NAMES:
        sys.exit(f"[{TAG}] class map {path}: names {names} != {CLASS_NAMES}")
    return raw, mapping, ignore, path
