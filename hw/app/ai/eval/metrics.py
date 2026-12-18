"""RoadCount · ai/eval/metrics.py · B11 · quality metrics of problem 01 section 6 (track A).

No IoU matching: compare the number of boxes per class of each image with the answer key.

    status_agreement = images whose status(answer) == status(truth) / N x 100           (1 decimal)
    wape_<cls>       = sum |answer_cls - truth_cls| / sum truth_cls x 100  over all images (1 decimal)

    status = R1-R3 with G7 priority (ALERT > WARN > OK) · R4 is NOT used
    a line whose answer is null counts as a status mismatch and as 0 of every class in WAPE
    N = every image of the measured set (nothing is dropped)

Rounding = half-up to 1 decimal on the exact decimal value (Decimal), so 9.0909... -> 9.1 and 12.25 -> 12.3.
Standard library only (runs on the rented machine and on the dev machine).

CLI
    python3 metrics.py selftest                          hand-worked example of section 6 -> 50.0 · 7.5 · 0.0 · 9.1
    python3 metrics.py score  <val_predictions.jsonl>    metrics per model from the `truth` field of each line
    python3 metrics.py sweep  <val_predictions.jsonl>    status_agreement per conf_threshold, answers recounted
                                                         from raw.boxes (only valid because raw keeps conf >= 0.10)
"""

from __future__ import annotations

import argparse
import json
import sys
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from typing import Iterable, Mapping

TAG = "hw-32a-2cab5t"
CLASSES = ("car", "bus", "truck")
STATUSES = ("OK", "WARN", "ALERT")
MIN_RAW_CONF = 0.10  # README track A: raw.boxes holds every box with conf >= 0.10


# ───────────────────────── rules (problem 01 section 5, no R4) ─────────────────────────


def status_of(car: int, bus: int, truck: int) -> str:
    """R1-R3 + G7. Same as ai/train/common.py status_of and web/src/lib/rules.ts without R4."""
    total = car + bus + truck
    heavy = bus + truck
    if truck >= 8 or total >= 31:  # R3 · R1
        return "ALERT"
    if total >= 16 or (total >= 1 and heavy * 100 > 40 * total):  # R1 · R2 (integers: exactly 40 % is not >)
        return "WARN"
    return "OK"


def status_of_answer(ans: Mapping | None) -> str | None:
    if ans is None:
        return None
    return status_of(int(ans["car"]), int(ans["bus"]), int(ans["truck"]))


def round1(num: int | float, den: int | float) -> float | None:
    """num / den x 100, half-up to 1 decimal. None when den == 0 (metric undefined)."""
    if not den:
        return None
    value = Decimal(str(num)) * Decimal(100) / Decimal(str(den))
    return float(value.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


# ───────────────────────── answer from raw ─────────────────────────


def round4(x: float) -> float:
    return round(float(x), 4)


def count_from_raw(boxes: Iterable[Mapping], conf_threshold: float) -> dict:
    """answer = boxes per class with conf >= conf_threshold (both compared at 4 decimals, like the server)."""
    th = round4(conf_threshold)
    out = {c: 0 for c in CLASSES}
    for b in boxes:
        if b.get("cls") in out and round4(b["conf"]) >= th:
            out[b["cls"]] += 1
    return out


# ───────────────────────── metrics ─────────────────────────


def compute(pairs: Iterable[tuple[Mapping | None, Mapping]]) -> dict:
    """pairs = (answer or None, truth) for every image of the set. Returns n, matched, the 4 metrics and sums."""
    n = matched = 0
    abs_err = {c: 0 for c in CLASSES}
    truth_sum = {c: 0 for c in CLASSES}
    confusion = {t: {p: 0 for p in (*STATUSES, "null")} for t in STATUSES}
    for answer, truth in pairs:
        n += 1
        t_status = status_of_answer(truth)
        p_status = status_of_answer(answer)
        confusion[t_status][p_status or "null"] += 1
        if p_status is not None and p_status == t_status:
            matched += 1
        for c in CLASSES:
            a = int(answer[c]) if answer is not None else 0
            t = int(truth[c])
            abs_err[c] += abs(a - t)
            truth_sum[c] += t
    out = {"n": n, "matched": matched, "status_agreement": round1(matched, n)}
    for c in CLASSES:
        out[f"wape_{c}"] = round1(abs_err[c], truth_sum[c])
    out["abs_err"] = abs_err
    out["truth_sum"] = truth_sum
    out["confusion"] = confusion  # truth status -> predicted status (null = no answer)
    return out


HAND_EXAMPLE = [  # problem 01 section 6 · (truth, answer) as car, bus, truck
    ((12, 1, 2), (13, 1, 2)),
    ((20, 0, 1), (18, 0, 1)),
    ((3, 1, 8), (3, 1, 7)),
    ((5, 0, 0), (5, 0, 0)),
]
HAND_EXPECTED = {"status_agreement": 50.0, "wape_car": 7.5, "wape_bus": 0.0, "wape_truck": 9.1}


def _ans(t: tuple[int, int, int]) -> dict:
    return dict(zip(CLASSES, t))


def selftest() -> dict:
    got = compute((_ans(a), _ans(t)) for t, a in HAND_EXAMPLE)
    for k, v in HAND_EXPECTED.items():
        if got[k] != v:
            raise AssertionError(f"{k}: expected {v}, got {got[k]}")
    return got


# ───────────────────────── reading val_predictions.jsonl ─────────────────────────


def read_jsonl(path: Path) -> list[dict]:
    rows = []
    with open(path, encoding="utf-8") as f:
        for i, line in enumerate(f, 1):
            if line.strip():
                try:
                    rows.append(json.loads(line))
                except ValueError as exc:
                    raise SystemExit(f"[{TAG}] {path}:{i} is not JSON: {exc}")
    return rows


def by_model(rows: list[dict]) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {}
    for r in rows:
        out.setdefault(r["model"], []).append(r)
    return out


def score_rows(rows: list[dict]) -> dict:
    missing = [r["id"] for r in rows if not isinstance(r.get("truth"), dict)]
    if missing:
        raise SystemExit(f"[{TAG}] {len(missing)} lines have no truth (first: {missing[0]}); score needs val_predictions")
    return compute((r.get("answer"), r["truth"]) for r in rows)


def sweep_rows(rows: list[dict], thresholds: list[float]) -> list[dict]:
    """Recount answers from raw.boxes at each threshold (lines without an answer stay null)."""
    out = []
    for th in thresholds:
        pairs = []
        for r in rows:
            raw = r.get("raw") or {}
            ans = count_from_raw(raw.get("boxes") or [], th) if r.get("answer") is not None else None
            pairs.append((ans, r["truth"]))
        m = compute(pairs)
        out.append({"conf_threshold": th, **{k: m[k] for k in ("n", "status_agreement", "wape_car", "wape_bus", "wape_truck")}})
    return out


def _fmt(m: dict) -> str:
    return " · ".join(f"{k} {m[k]}" for k in ("n", "status_agreement", "wape_car", "wape_bus", "wape_truck"))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=f"[{TAG}] RoadCount quality metrics (problem 01 section 6)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("selftest", help="hand-worked example of section 6")
    p = sub.add_parser("score", help="metrics per model of a val_predictions.jsonl")
    p.add_argument("file", type=Path)
    p.add_argument("--json", action="store_true", help="print JSON instead of text")
    p = sub.add_parser("sweep", help="status_agreement per conf_threshold, recounted from raw.boxes")
    p.add_argument("file", type=Path)
    p.add_argument("--model", default="trained")
    p.add_argument("--start", type=float, default=0.10)
    p.add_argument("--stop", type=float, default=0.90)
    p.add_argument("--step", type=float, default=0.05)
    a = ap.parse_args(argv)

    if a.cmd == "selftest":
        m = selftest()
        print(f"[{TAG}] selftest PASS · {_fmt(m)}")
        return 0
    rows = read_jsonl(a.file)
    groups = by_model(rows)
    if a.cmd == "score":
        res = {model: score_rows(rs) for model, rs in sorted(groups.items())}
        if "trained" in res and "baseline" in res and None not in (
            res["trained"]["status_agreement"], res["baseline"]["status_agreement"]):
            diff = Decimal(str(res["trained"]["status_agreement"])) - Decimal(str(res["baseline"]["status_agreement"]))
            res["trained_minus_baseline"] = float(diff)
        if a.json:
            print(json.dumps({"tag": TAG, "file": str(a.file), **res}, ensure_ascii=False, indent=2))
        else:
            for model, m in res.items():
                if isinstance(m, dict):
                    print(f"[{TAG}] {model}: {_fmt(m)}")
            if "trained_minus_baseline" in res:
                print(f"[{TAG}] trained - baseline (status_agreement) = {res['trained_minus_baseline']:.1f}")
        return 0
    # sweep
    rows = groups.get(a.model) or []
    if not rows:
        raise SystemExit(f"[{TAG}] no lines with model={a.model!r} in {a.file}")
    n_steps = int(round((a.stop - a.start) / a.step))
    ths = [round(a.start + i * a.step, 4) for i in range(n_steps + 1)]
    if min(ths) < MIN_RAW_CONF:
        raise SystemExit(f"[{TAG}] raw keeps only conf >= {MIN_RAW_CONF}; thresholds below that cannot be recounted")
    results = sweep_rows(rows, ths)
    for r in results:
        print(f"[{TAG}] {a.model} conf_threshold {r['conf_threshold']:.2f}: {_fmt(r)}")
    best = max(results, key=lambda r: (r["status_agreement"] or 0, -r["conf_threshold"]))
    print(f"[{TAG}] best status_agreement {best['status_agreement']} at conf_threshold {best['conf_threshold']:.2f}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
