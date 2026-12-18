"""RoadCount · ai/eval/eval_quality.py · B11 · quality run on the hidden eval set + validation (track A).

README "การวัดคุณภาพบนชุดวัดผลลับ" + problem 01 sections 3 and 6:
  * runs ON THE RENTED MACHINE in phase `eval`; every request goes to NGINX http://127.0.0.1:8080 (config 3),
    never to an upstream port directly, and never to a host outside this machine (hidden images stay here)
  * order = ORDER = ids sorted by sha256(f"{NONCE}:{id}") · 1 request per item · 4 requests in flight
  * 2 runs with the same conf_threshold / imgsz: baseline -> baseline_predictions.jsonl, trained -> predictions.jsonl
  * one line per id of manifest.csv, no duplicates; a failed item (HTTP != 200 · > 60 s · unreadable reply) is
    written with `error` and `answer: null` — never dropped, never re-sent (no retry anywhere in this script)
  * request_id / x_upstream are copied from the X-Request-Id / X-Upstream headers NGINX returns, never invented
  * `answer` is recounted here from raw.boxes (conf >= conf_threshold) so it can always be recomputed from `raw`
  * validation (M3): the same thing over split.json `val` with a `truth` field -> results/train/val_predictions.jsonl

Commands
  python3 eval_quality.py hidden [--model both|baseline|trained]   -> ~/hw/results/quality/{baseline_,}predictions.jsonl
  python3 eval_quality.py val    [--model both|baseline|trained]   -> ~/hw/results/train/val_predictions.jsonl
  python3 eval_quality.py check                                    schema / completeness / answer-from-raw of the files
  python3 eval_quality.py order  [--limit 10]                      print ORDER (e.g. the 10 ids of step C1)

Inputs (defaults, all overridable)
  --hidden-dir ~/hw/hidden_eval        images named <id>.<ext> + manifest.csv (id, sha256)
  --data      ~/hw/data/vehicles-q0x2v images/val/<id>.<ext> + index.csv (answer key car/bus/truck from B09)
  --split     ~/hw/results/train/split.json
  --url       http://127.0.0.1:8080/v1/detect
  API key     env AI_API_KEY, else KEY_FILE (~/hw/secrets/ai_key.env, line AI_API_KEY=...) — never printed

Standard library only. Every log line starts with the tag.
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures as cf
import csv
import hashlib
import http.client
import ipaddress
import json
import os
import re
import shutil
import socket
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import metrics  # noqa: E402  (same folder)

TAG = "hw-32a-2cab5t"
NONCE = "2cab5tp5zu17"
SEED = int(hashlib.sha256(NONCE.encode()).hexdigest()[:8], 16)
assert SEED == 1980126940, SEED
assert metrics.TAG == TAG

CLASSES = metrics.CLASSES
MODELS = ("baseline", "trained")  # README step 3 order: baseline first
CONCURRENCY = 4
TIMEOUT_S = 60.0
HIDDEN_COUNT = 200  # problem 01 / DESIGN.md section 12
VAL_COUNT = 458  # problem 01 section 2
REQUEST_ID_RE = re.compile(r"^[0-9a-f]{32}$")
IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".JPG", ".JPEG", ".PNG")
RAW_KEYS = ("boxes", "conf_threshold", "imgsz")
LINE_KEYS = ("tag", "id", "model", "request_id", "x_upstream", "t_send", "t_recv", "status", "raw", "answer", "error")
ISO_MS_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")

HW = Path(os.environ.get("HW_HOME", "~/hw")).expanduser()
OUT_NAMES = {"baseline": "baseline_predictions.jsonl", "trained": "predictions.jsonl"}


# ───────────────────────── small helpers ─────────────────────────


def utc_ms(ts: float | None = None) -> str:
    dt = datetime.fromtimestamp(time.time() if ts is None else ts, tz=timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


_print_lock = threading.Lock()


def log(msg: str) -> None:
    with _print_lock:
        print(f"[{TAG}] {utc_ms()} {msg}", flush=True)


def die(msg: str) -> "None":
    raise SystemExit(f"[{TAG}] {utc_ms()} ERROR {msg}")


def order_of(ids: list[str], nonce: str = NONCE) -> list[str]:
    """README "ค่าที่ได้จาก nonce": ORDER = sorted(IDS, key=sha256(f"{NONCE}:{id}"))."""
    return sorted(ids, key=lambda i: hashlib.sha256(f"{nonce}:{i}".encode()).hexdigest())


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def find_image(folder: Path, item_id: str) -> Path:
    for ext in ("", *IMAGE_EXTS):
        p = folder / f"{item_id}{ext}"
        if p.is_file():
            return p
    die(f"image for id {item_id!r} not found in {folder}")


def check_phase(expected: str = "eval") -> None:
    phase_file = HW / "PHASE"
    if phase_file.is_file():
        phase = phase_file.read_text(encoding="utf-8").strip()
        if phase != expected:
            log(f"WARNING ~/hw/PHASE is {phase!r}, README expects {expected!r} for this step")
    else:
        log(f"WARNING {phase_file} not found (run `echo {expected} > ~/hw/PHASE` on the rented machine)")


def load_api_key(key_file: Path) -> str:
    key = (os.environ.get("AI_API_KEY") or "").strip()
    if not key and key_file.is_file():
        for line in key_file.read_text(encoding="utf-8").splitlines():
            k, _, v = line.strip().partition("=")
            if k.strip() == "AI_API_KEY":
                key = v.strip().strip('"').strip("'")
    if not key:
        die(f"no AI_API_KEY in the environment and none in {key_file}")
    return key


def check_local_url(url: str) -> tuple[str, int, str]:
    """Only loopback NGINX on this machine: hidden images must never leave the rented machine."""
    u = urlsplit(url)
    if u.scheme != "http" or not u.hostname:
        die(f"--url must be http://127.0.0.1:<port>/..., got {url!r}")
    host = u.hostname
    try:
        addrs = {ai[4][0] for ai in socket.getaddrinfo(host, None)}
    except socket.gaierror as exc:
        die(f"cannot resolve {host!r}: {exc}")
    if not addrs or not all(ipaddress.ip_address(a.split("%")[0]).is_loopback for a in addrs):
        die(f"--url host {host!r} -> {sorted(addrs)} is not loopback; refusing to send images off this machine")
    port = u.port or 80
    if port != 8080:
        log(f"WARNING --url port {port} is not 8080 (README: NGINX of config 3 on 127.0.0.1:8080, never an upstream)")
    return host, port, (u.path or "/") + (f"?{u.query}" if u.query else "")


# ───────────────────────── one request (no retry) ─────────────────────────


def parse_raw(body: bytes) -> tuple[dict, str | None]:
    """-> (raw with only boxes/conf_threshold/imgsz, error or None). Validates the track A raw schema."""
    try:
        obj = json.loads(body)
    except (ValueError, UnicodeDecodeError) as exc:
        return {}, f"unparsable reply: {type(exc).__name__}"
    if not isinstance(obj, dict):
        return {}, "unparsable reply: not a JSON object"
    raw = {k: obj[k] for k in RAW_KEYS if k in obj}
    err = raw_problem(raw)
    return raw, (f"unparsable reply: {err}" if err else None)


def raw_problem(raw) -> str | None:
    if not isinstance(raw, dict):
        return "raw is not an object"
    missing = [k for k in RAW_KEYS if k not in raw]
    if missing:
        return f"raw misses {missing}"
    th, imgsz, boxes = raw["conf_threshold"], raw["imgsz"], raw["boxes"]
    if isinstance(th, bool) or not isinstance(th, (int, float)) or not 0.10 <= th <= 0.90:
        return f"conf_threshold {th!r} not in 0.10-0.90"
    if isinstance(imgsz, bool) or not isinstance(imgsz, int) or imgsz <= 0:
        return f"imgsz {imgsz!r} is not a positive integer"
    if not isinstance(boxes, list):
        return "boxes is not a list"
    for i, b in enumerate(boxes):
        if not isinstance(b, dict) or b.get("cls") not in CLASSES:
            return f"box {i}: cls must be one of {CLASSES}"
        conf = b.get("conf")
        if isinstance(conf, bool) or not isinstance(conf, (int, float)) or not metrics.MIN_RAW_CONF <= conf <= 1:
            return f"box {i}: conf {conf!r} not in 0.10-1"
        if round(conf, 4) != conf:
            return f"box {i}: conf {conf!r} has more than 4 decimals"
        xyxy = b.get("xyxy")
        if (not isinstance(xyxy, list) or len(xyxy) != 4
                or not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in xyxy)):
            return f"box {i}: xyxy must be 4 numbers"
    return None


def detect_one(conn_info: tuple[str, int, str], key: str, item_id: str, image: Path, model: str) -> dict:
    """Send ONE request through NGINX and build ONE predictions line. Never retries."""
    host, port, path = conn_info
    body = json.dumps({"image_b64": base64.b64encode(image.read_bytes()).decode("ascii"), "model": model}).encode()
    headers = {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Connection": "close",  # fresh connection per item: no stale keep-alive -> no silent re-send by a client
        "X-Item-Id": item_id,
        "X-Item-Name": image.name,
        "X-Attempt": "1",
    }
    line = {"tag": TAG, "id": item_id, "model": model, "request_id": None, "x_upstream": None,
            "t_send": None, "t_recv": None, "status": 0, "raw": {}, "answer": None, "error": None}
    conn = http.client.HTTPConnection(host, port, timeout=TIMEOUT_S)
    t0 = time.time()
    line["t_send"] = utc_ms(t0)
    try:
        conn.request("POST", path, body=body, headers=headers)
        resp = conn.getresponse()
        data = resp.read()
        t1 = time.time()
        line["t_recv"] = utc_ms(t1)
        line["status"] = resp.status
        line["request_id"] = resp.getheader("X-Request-Id")
        line["x_upstream"] = resp.getheader("X-Upstream")
        if resp.status != 200:
            msg = ""
            try:
                msg = str(json.loads(data).get("error", ""))[:200]
            except (ValueError, AttributeError, UnicodeDecodeError):
                msg = data[:200].decode("utf-8", "replace")
            line["error"] = f"HTTP {resp.status}" + (f": {msg}" if msg else "")
            return line
        raw, err = parse_raw(data)
        line["raw"] = raw
        if t1 - t0 > TIMEOUT_S:
            line["error"] = f"timeout: reply after {t1 - t0:.3f} s (> {TIMEOUT_S:.0f} s)"
        elif err:
            line["error"] = err
        else:
            line["answer"] = metrics.count_from_raw(raw["boxes"], raw["conf_threshold"])
        return line
    except (socket.timeout, TimeoutError):
        line["t_recv"] = utc_ms()
        line["status"] = 0
        line["error"] = f"timeout: no reply within {TIMEOUT_S:.0f} s"
        return line
    except (OSError, http.client.HTTPException) as exc:
        line["t_recv"] = utc_ms()
        line["status"] = 0
        line["error"] = f"connection failed: {type(exc).__name__}: {exc}"[:300]
        return line
    finally:
        conn.close()


def run_model(conn_info, key: str, items: list[tuple[str, Path]], model: str, truth: dict | None = None) -> list[dict]:
    """All items in the given order, CONCURRENCY in flight, results returned in the same order."""
    log(f"{model}: sending {len(items)} items · {CONCURRENCY} in flight · 1 request per item · no retry")
    results: list[dict | None] = [None] * len(items)
    done = errors = 0
    t_start = time.time()
    with cf.ThreadPoolExecutor(max_workers=CONCURRENCY) as pool:
        # submit in ORDER; the pool picks them up in that order with 4 workers
        futs = {pool.submit(detect_one, conn_info, key, iid, img, model): i for i, (iid, img) in enumerate(items)}
        for fut in cf.as_completed(futs):
            i = futs[fut]
            line = fut.result()
            if truth is not None:
                line["truth"] = truth[line["id"]]
            results[i] = line
            done += 1
            if line["error"]:
                errors += 1
                log(f"{model}: {line['id']} FAILED status {line['status']} · {line['error']}")
            if done % 25 == 0 or done == len(items):
                log(f"{model}: {done}/{len(items)} done · errors {errors} · {time.time() - t_start:.1f} s")
    return [r for r in results if r is not None]


# ───────────────────────── output ─────────────────────────


def ordered_line(line: dict) -> dict:
    out = {k: line[k] for k in LINE_KEYS if k != "error"}
    if "truth" in line:
        out["truth"] = line["truth"]
    out["error"] = line["error"]
    return out


def write_jsonl(path: Path, lines: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        for line in lines:
            f.write(json.dumps(ordered_line(line), ensure_ascii=False, separators=(", ", ": ")) + "\n")
    os.replace(tmp, path)
    log(f"wrote {path} ({len(lines)} lines · sha256 {sha256_file(path)[:16]}…)")


def refuse_overwrite(paths: list[Path], force: bool) -> None:
    existing = [p for p in paths if p.exists()]
    if existing and not force:
        die(f"{', '.join(map(str, existing))} already exist; README forbids re-sending items. "
            "Pass --force only if the earlier run never reached NGINX.")


def check_lines(lines: list[dict], ids: list[str], model: str, need_truth: bool) -> list[str]:
    """Problems of one model's lines: schema, one line per id, answer recomputable from raw."""
    probs = []
    seen = {}
    for n, ln in enumerate(lines, 1):
        where = f"line {n} ({ln.get('id')})"
        for k in LINE_KEYS:
            if k not in ln:
                probs.append(f"{where}: missing {k}")
        if need_truth and not isinstance(ln.get("truth"), dict):
            probs.append(f"{where}: missing truth")
        if not need_truth and "truth" in ln:
            probs.append(f"{where}: truth must only appear in val_predictions.jsonl")
        if ln.get("tag") != TAG:
            probs.append(f"{where}: tag {ln.get('tag')!r} != {TAG}")
        if ln.get("model") != model:
            probs.append(f"{where}: model {ln.get('model')!r} != {model}")
        seen[ln.get("id")] = seen.get(ln.get("id"), 0) + 1
        st = ln.get("status")
        if not isinstance(st, int) or isinstance(st, bool):
            probs.append(f"{where}: status is not an integer")
        for k in ("t_send", "t_recv"):
            if ln.get(k) is not None and not ISO_MS_RE.match(str(ln.get(k))):
                probs.append(f"{where}: {k} {ln.get(k)!r} is not ISO 8601 UTC with ms")
        rid = ln.get("request_id")
        if st and st != 0 and (rid is None or not REQUEST_ID_RE.match(str(rid))):
            probs.append(f"{where}: request_id {rid!r} is not 32 hex chars")
        ans, err = ln.get("answer"), ln.get("error")
        if ans is None:
            if not err:
                probs.append(f"{where}: answer is null but error is empty")
            continue
        if err:
            probs.append(f"{where}: answer is set but error is {err!r}")
        if st != 200:
            probs.append(f"{where}: answer is set but status is {st}")
        rp = raw_problem(ln.get("raw"))
        if rp:
            probs.append(f"{where}: {rp}")
            continue
        if not (isinstance(ans, dict) and set(ans) == set(CLASSES)):
            probs.append(f"{where}: answer keys {sorted(ans) if isinstance(ans, dict) else ans!r} != {list(CLASSES)}")
            continue
        recount = metrics.count_from_raw(ln["raw"]["boxes"], ln["raw"]["conf_threshold"])
        if recount != ans:
            probs.append(f"{where}: answer {ans} != recount from raw {recount}")
    dup = [i for i, c in seen.items() if c > 1]
    if dup:
        probs.append(f"{len(dup)} ids appear more than once (first {dup[0]})")
    missing = sorted(set(ids) - set(seen))
    extra = sorted(set(seen) - set(ids))
    if missing:
        probs.append(f"{len(missing)} ids of the set have no line (first {missing[0]})")
    if extra:
        probs.append(f"{len(extra)} lines have ids outside the set (first {extra[0]})")
    return probs


def settings_of(lines: list[dict]) -> set[tuple]:
    return {(ln["raw"]["conf_threshold"], ln["raw"]["imgsz"]) for ln in lines
            if ln.get("answer") is not None and isinstance(ln.get("raw"), dict) and "conf_threshold" in ln["raw"]}


def check_same_settings(groups: dict[str, list[dict]], train_config: Path) -> list[str]:
    """README step 3: the same conf_threshold and imgsz in both runs (and = train-config.json when present)."""
    probs = []
    all_settings = set().union(*(settings_of(v) for v in groups.values())) if groups else set()
    if len(all_settings) > 1:
        probs.append(f"conf_threshold/imgsz differ between lines or models: {sorted(all_settings)}")
    if train_config.is_file() and all_settings:
        tc = json.loads(train_config.read_text(encoding="utf-8"))
        want = (round(float(tc["conf_threshold"]), 4) if tc.get("conf_threshold") is not None else None,
                int(tc["image_size"]) if tc.get("image_size") is not None else None)
        for th, imgsz in all_settings:
            if want[0] is not None and round(float(th), 4) != want[0]:
                probs.append(f"conf_threshold {th} in replies != {want[0]} in {train_config}")
            if want[1] is not None and imgsz != want[1]:
                probs.append(f"imgsz {imgsz} in replies != {want[1]} in {train_config}")
    return probs


# ───────────────────────── sets ─────────────────────────


def read_manifest(path: Path) -> list[dict]:
    if not path.is_file():
        die(f"manifest not found: {path}")
    with open(path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    if not rows or "id" not in rows[0]:
        die(f"{path} has no `id` column")
    ids = [r["id"].strip() for r in rows]
    if len(set(ids)) != len(ids):
        die(f"{path} has duplicate ids")
    return rows


def hidden_items(hidden_dir: Path, verify_sha: bool) -> tuple[list[tuple[str, Path]], Path]:
    manifest = hidden_dir / "manifest.csv"
    rows = read_manifest(manifest)
    if len(rows) != HIDDEN_COUNT:
        log(f"WARNING manifest has {len(rows)} ids, problem 01 says {HIDDEN_COUNT}")
    paths = {}
    bad = []
    for r in rows:
        iid = r["id"].strip()
        p = find_image(hidden_dir, iid)
        paths[iid] = p
        if verify_sha and r.get("sha256") and sha256_file(p) != r["sha256"].strip().lower():
            bad.append(iid)
    if bad:
        die(f"{len(bad)} hidden images do not match manifest sha256 (first {bad[0]})")
    order = order_of(list(paths))
    return [(i, paths[i]) for i in order], manifest


def val_items(split: Path, data: Path) -> tuple[list[tuple[str, Path]], dict]:
    if not split.is_file():
        die(f"split.json not found: {split}")
    val = json.loads(split.read_text(encoding="utf-8"))["val"]
    ids = [e["id"] for e in val]
    if len(ids) != VAL_COUNT:
        log(f"WARNING split.json val has {len(ids)} ids, problem 01 says {VAL_COUNT}")
    index = data / "index.csv"
    if not index.is_file():
        die(f"answer key not found: {index} (written by ai/train/prepare_data.py)")
    truth, wanted = {}, set(ids)
    with open(index, newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r.get("split") in (None, "", "val") and r["id"] in wanted:
                truth[r["id"]] = {c: int(r[c]) for c in CLASSES}
    missing = [i for i in ids if i not in truth]
    if missing:
        die(f"{len(missing)} val ids have no answer key in {index} (first {missing[0]})")
    img_dir = data / "images" / "val"
    want_sha = {e["id"]: e["sha256"] for e in val}
    items, bad = [], []
    for iid in order_of(ids):
        p = find_image(img_dir, iid)
        if want_sha.get(iid) and sha256_file(p) != want_sha[iid]:
            bad.append(iid)
        # cross-check the answer key against the YOLO label file when it is there
        lab = data / "labels" / "val" / f"{iid}.txt"
        if lab.is_file():
            counts = {c: 0 for c in CLASSES}
            for row in lab.read_text().split("\n"):
                if row.strip():
                    counts[CLASSES[int(row.split()[0])]] += 1
            if counts != truth[iid]:
                die(f"{iid}: index.csv {truth[iid]} != labels {counts}")
        items.append((iid, p))
    if bad:
        die(f"{len(bad)} val images do not match split.json sha256 (first {bad[0]})")
    return items, truth


# ───────────────────────── commands ─────────────────────────


def pick_models(arg: str) -> list[str]:
    return list(MODELS) if arg == "both" else [arg]


def cmd_hidden(a) -> int:
    check_phase("eval")
    conn = check_local_url(a.url)
    key = load_api_key(a.key_file)
    items, manifest = hidden_items(a.hidden_dir, not a.no_sha)
    ids = [i for i, _ in items]
    out_dir = a.out_dir
    models = pick_models(a.model)
    refuse_overwrite([out_dir / OUT_NAMES[m] for m in models], a.force)
    out_dir.mkdir(parents=True, exist_ok=True)
    dst = out_dir / "manifest.csv"  # README step 1: commit manifest.csv (only) to results/quality/
    if not dst.exists() or sha256_file(dst) != sha256_file(manifest):
        shutil.copyfile(manifest, dst)
        log(f"copied {manifest} -> {dst}")
    log(f"hidden set: {len(ids)} ids · ORDER[0:3] = {ids[:3]} · url {a.url}")
    groups = {}
    for m in models:
        lines = run_model(conn, key, items, m)
        probs = check_lines(lines, ids, m, need_truth=False)
        for p in probs:
            log(f"{m}: CHECK {p}")
        write_jsonl(out_dir / OUT_NAMES[m], lines)
        groups[m] = lines
        n_err = sum(1 for ln in lines if ln["answer"] is None)
        log(f"{m}: {len(lines)} lines · answered {len(lines) - n_err} · errors {n_err}")
    for p in check_same_settings(groups, a.train_config):
        log(f"CHECK {p}")
    log("hidden run done; metrics are computed by hw_checker from the hidden answer key")
    return 0


def cmd_val(a) -> int:
    check_phase("eval")
    conn = check_local_url(a.url)
    key = load_api_key(a.key_file)
    items, truth = val_items(a.split, a.data)
    ids = [i for i, _ in items]
    out = a.val_out
    refuse_overwrite([out], a.force)
    log(f"validation: {len(ids)} ids · url {a.url}")
    all_lines, groups = [], {}
    for m in pick_models(a.model):
        lines = run_model(conn, key, items, m, truth=truth)
        for p in check_lines(lines, ids, m, need_truth=True):
            log(f"{m}: CHECK {p}")
        groups[m] = lines
        all_lines.extend(lines)
    for p in check_same_settings(groups, a.train_config):
        log(f"CHECK {p}")
    write_jsonl(out, all_lines)
    for m, lines in groups.items():
        r = metrics.compute((ln["answer"], ln["truth"]) for ln in lines)
        log(f"{m}: status_agreement {r['status_agreement']} · wape_car {r['wape_car']} · "
            f"wape_bus {r['wape_bus']} · wape_truck {r['wape_truck']} · n {r['n']}")
    return 0


def cmd_check(a) -> int:
    probs_total = 0
    groups = {}
    manifest = a.out_dir / "manifest.csv"
    if manifest.is_file():
        ids = [r["id"].strip() for r in read_manifest(manifest)]
        for m, name in OUT_NAMES.items():
            p = a.out_dir / name
            if not p.is_file():
                log(f"{p}: not found")
                probs_total += 1
                continue
            lines = metrics.read_jsonl(p)
            groups[m] = lines
            probs = check_lines(lines, ids, m, need_truth=False)
            if [ln["id"] for ln in lines] != order_of(ids):
                log(f"{p}: note · lines are not in ORDER (allowed, but this script writes them in ORDER)")
            for q in probs:
                log(f"{p}: {q}")
            probs_total += len(probs)
            log(f"{p}: {len(lines)} lines · {'OK' if not probs else f'{len(probs)} problems'}")
        for q in check_same_settings(groups, a.train_config):
            log(f"CHECK {q}")
            probs_total += 1
    else:
        log(f"{manifest} not found; skipping the hidden-set files")
    if a.val_out.is_file():
        rows = metrics.read_jsonl(a.val_out)
        val_ids = [e["id"] for e in json.loads(a.split.read_text())["val"]] if a.split.is_file() else None
        vgroups = metrics.by_model(rows)
        for m, lines in vgroups.items():
            probs = check_lines(lines, val_ids if val_ids is not None else [ln["id"] for ln in lines], m, True)
            for q in probs:
                log(f"{a.val_out} [{m}]: {q}")
            probs_total += len(probs)
            r = metrics.score_rows(lines)
            log(f"{a.val_out} [{m}]: {len(lines)} lines · status_agreement {r['status_agreement']} · "
                f"wape_car {r['wape_car']} · wape_bus {r['wape_bus']} · wape_truck {r['wape_truck']}")
        for q in check_same_settings(vgroups, a.train_config):
            log(f"CHECK {q}")
            probs_total += 1
    else:
        log(f"{a.val_out} not found; skipping validation")
    log("check " + ("PASS" if probs_total == 0 else f"FAIL · {probs_total} problems"))
    return 0 if probs_total == 0 else 1


def cmd_order(a) -> int:
    if a.split_val:
        ids = [e["id"] for e in json.loads(a.split.read_text())["val"]]
    else:
        ids = [r["id"].strip() for r in read_manifest(a.manifest or (a.hidden_dir / "manifest.csv"))]
    for i in order_of(ids)[: a.limit or None]:
        print(i)
    return 0


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=f"[{TAG}] RoadCount quality run through NGINX (README · problem 01 §6)")
    ap.add_argument("--url", default=os.environ.get("EVAL_URL", "http://127.0.0.1:8080/v1/detect"))
    ap.add_argument("--key-file", type=Path, default=HW / "secrets" / "ai_key.env")
    ap.add_argument("--hidden-dir", type=Path, default=HW / "hidden_eval")
    ap.add_argument("--out-dir", type=Path, default=HW / "results" / "quality")
    ap.add_argument("--data", type=Path, default=HW / "data" / "vehicles-q0x2v")
    ap.add_argument("--split", type=Path, default=HW / "results" / "train" / "split.json")
    ap.add_argument("--val-out", type=Path, default=HW / "results" / "train" / "val_predictions.jsonl")
    ap.add_argument("--train-config", type=Path, default=HW / "results" / "train" / "train-config.json")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("hidden", "val"):
        p = sub.add_parser(name)
        p.add_argument("--model", choices=("both", *MODELS), default="both")
        p.add_argument("--force", action="store_true", help="overwrite existing output (only if nothing was sent)")
        if name == "hidden":
            p.add_argument("--no-sha", action="store_true", help="skip the manifest sha256 check")
    sub.add_parser("check")
    p = sub.add_parser("order")
    p.add_argument("--limit", type=int, default=0)
    p.add_argument("--manifest", type=Path)
    p.add_argument("--val", dest="split_val", action="store_true", help="ORDER of split.json val ids")
    return ap


def main(argv: list[str] | None = None) -> int:
    env_tag = os.environ.get("STUDENT_TAG")
    if env_tag and env_tag != TAG:
        die(f"STUDENT_TAG={env_tag!r} does not match {TAG!r}")
    a = build_parser().parse_args(argv)
    return {"hidden": cmd_hidden, "val": cmd_val, "check": cmd_check, "order": cmd_order}[a.cmd](a)


if __name__ == "__main__":
    sys.exit(main())
