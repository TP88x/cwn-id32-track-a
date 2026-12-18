#!/usr/bin/env python3
"""RoadCount · ai/loadgen/loadgen.py · B12 · Serving load test, track A (README "การวัด Serving").

Run ON THE RENTED NODE during phase `load`, always through NGINX (http://127.0.0.1:8080), never an upstream port:

    echo load > ~/hw/PHASE
    bash ai/serve/start.sh c1 && bash ai/serve/start.sh nginx c1 && python3 ai/loadgen/loadgen.py --config c1
    bash ai/serve/start.sh c2 && bash ai/serve/start.sh nginx c2 && python3 ai/loadgen/loadgen.py --config c2
    bash ai/serve/start.sh c3 && bash ai/serve/start.sh nginx c3 && python3 ai/loadgen/loadgen.py --config c3
    (or: python3 ai/loadgen/loadgen.py --config c1 --setup   -> runs the two start.sh commands first)
    echo failover > ~/hw/PHASE && python3 ai/loadgen/failover.py
    python3 ai/loadgen/summarize.py

Protocol (fixed by README; only the SLO comes from problem 01 section 8):
    data         pictures of hidden_eval/ in ORDER, repeated · user u, request j (both from 0) sends ORDER[(u + j) % len]
                 ORDER = sorted(ids of manifest.csv, key=sha256(f"{NONCE}:{id}").hexdigest())
    users        closed loop: send -> wait for the answer -> send the next one at once (think time 0)
    levels       N = 1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256 in this order
    one level    warm-up 10 s (not counted) + measure 60 s; a user sends while now < level_start + 70 s, then the
                 level waits for every request still in flight before the next level starts
    stop rule    stop after 2 levels in a row miss the SLO, or after the last level
    timeout      60 s per request (connect + send + answer)
    error        HTTP status != 200 · timeout · cannot connect (also: connection lost before the whole answer)
    SLO          p95 of latency_ms <= 500 ms AND error rate < 1 %   (latency_ms = t_end - t_start)

loadgen_raw.jsonl (append only, one line per request, warm-up and errors included; written while running):
    tag config n run user item_id level_start t_start t_first t_end latency_ms status request_id x_upstream error
    · request_id / x_upstream are the X-Request-Id / X-Upstream headers exactly as NGINX sent them (null when no
      header came back) -> every request_id is a line of nginx_access.log (K7)
    · times are UTC ISO 8601 with milliseconds; t_end = the moment the caller finished with the request (answer read,
      or failure / timeout detected) and is compared with NGINX $msec (|diff| <= 2.0 s); t_first = first byte of
      the answer (null when no byte came back); latency_ms = t_end - t_start on those millisecond values
    · status 0 = no complete HTTP answer (cannot connect · timeout · connection lost); error is null <=> status 200
    · run = 1 + the number of earlier runs of the same (config, n) in the file (hw_checker uses run 1)

HTTP client: Python stdlib asyncio, one keep-alive connection per simulated user, no retries (a retry would be a
second NGINX request_id for one record). uvloop is used when installed. Library helpers here are shared by
summarize.py and failover.py (same counting code everywhere).
"""
from __future__ import annotations

import argparse
import asyncio
import base64
import calendar
import csv
import gzip
import hashlib
import http.client
import json
import math
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

# ───────────────────────── fixed values ─────────────────────────

TAG = "hw-32a-2cab5t"
NONCE = "2cab5tp5zu17"  # problem 01 · track A · examinee 32 (SEED 1980126940)
SEED = int(hashlib.sha256(NONCE.encode()).hexdigest()[:8], 16)
assert SEED == 1980126940, SEED

LADDER = (1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256)  # README track A
CONFIGS = ("c1", "c2", "c3")
WARMUP_S = 10
MEASURE_S = 60
TIMEOUT_S = 60
SLO_P95_MS = 500  # problem 01 section 8
SLO_ERROR_PCT = 1  # error rate must be < 1 %

FAILOVER_DURATION_S = 90
FAILOVER_STOP_S = 30
FAILOVER_BUCKETS = ((0, 30), (30, 40), (40, 90))

GPU0_PORTS = (8101, 8102, 8103, 8104)  # ai/serve/start.sh: GPU 0 -> 8101-8104
GPU1_PORTS = (8201, 8202, 8203, 8204)  # GPU 1 -> 8201-8204

HERE = Path(__file__).resolve().parent
START_SH = HERE.parent / "serve" / "start.sh"
HW = Path(os.environ.get("HW_HOME", "~/hw")).expanduser()
HW_RESULTS = HW / "results"
DEFAULT_OUT_DIR = HW_RESULTS / "serving"
DEFAULT_EVAL_DIR = Path(os.environ.get("HIDDEN_EVAL_DIR", str(HW / "hidden_eval"))).expanduser()
DEFAULT_KEY_FILE = Path(os.environ.get("KEY_FILE", "/root/hw/secrets/ai_key.env"))  # same file as start.sh
DEFAULT_URL = "http://127.0.0.1:8080/v1/detect"
RAW_NAME = "loadgen_raw.jsonl"
TIMELINE_NAME = "failover_timeline.json"
SUMMARY_NAME = "summary.json"


# ───────────────────────── logging (every line carries the tag) ─────────────────────────


def log(event: str, src: str = "loadgen", **fields) -> None:
    line = {"ts": iso_ms(now_ms()), "tag": TAG, "src": src, "event": event}
    line.update(fields)
    print(json.dumps(line, ensure_ascii=False), flush=True)


def die(msg: str, src: str = "loadgen", code: int = 2) -> None:
    log("error", src=src, error=msg)
    sys.exit(code)


# ───────────────────────── time ─────────────────────────


def now_ms() -> int:
    return time.time_ns() // 1_000_000


def iso_ms(ms: int) -> str:
    s, r = divmod(ms, 1000)
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(s)) + f".{r:03d}Z"


def parse_ms(value: str | None) -> int | None:
    """ISO 8601 UTC string -> epoch milliseconds (exact integer arithmetic, no float rounding)."""
    if value is None:
        return None
    v = value.strip()
    if v.endswith("Z"):
        v = v[:-1] + "+00:00"
    dt = datetime.fromisoformat(v)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    dt = dt.astimezone(timezone.utc)
    return calendar.timegm(dt.utctimetuple()) * 1000 + dt.microsecond // 1000


# ───────────────────────── items: manifest + ORDER ─────────────────────────


def make_order(ids, nonce: str = NONCE) -> list[str]:
    return sorted(ids, key=lambda i: hashlib.sha256(f"{nonce}:{i}".encode()).hexdigest())


def item_for(order: list[str], user: int, j: int) -> str:
    return order[(user + j) % len(order)]


def read_manifest(path: Path) -> list[dict]:
    with open(path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    if not rows or "id" not in rows[0]:
        raise ValueError(f"{path}: needs a header with column id (and sha256)")
    ids = [r["id"].strip() for r in rows]
    if len(set(ids)) != len(ids):
        raise ValueError(f"{path}: duplicate id")
    return [{"id": r["id"].strip(), "sha256": (r.get("sha256") or "").strip().lower()} for r in rows]


def find_files(eval_dir: Path, ids: list[str]) -> dict[str, Path]:
    by_stem: dict[str, set[Path]] = {}
    for p in eval_dir.iterdir():
        if p.is_file() and p.name != "manifest.csv":
            by_stem.setdefault(p.stem, set()).add(p)
            by_stem.setdefault(p.name, set()).add(p)
    out, missing = {}, []
    for i in ids:
        cands = sorted(by_stem.get(i, ()))
        if len(cands) == 1:
            out[i] = cands[0]
        elif not cands:
            missing.append(i)
        else:
            raise ValueError(f"id {i}: more than one file in {eval_dir}: {[c.name for c in cands]}")
    if missing:
        raise ValueError(f"{len(missing)} id(s) of manifest.csv have no file in {eval_dir}, e.g. {missing[:3]}")
    return out


class Target:
    def __init__(self, url: str):
        u = urlsplit(url)
        if u.scheme != "http" or not u.hostname:
            raise ValueError(f"url must be http://host:port/path, got {url!r}")
        self.url = url
        self.host = u.hostname
        self.port = u.port or 80
        self.path = u.path or "/v1/detect"
        self.hostport = f"{self.host}:{self.port}" if u.port else self.host


class Items:
    """Request bytes for every id, built once: (head, body) per id. The key lives only in memory."""

    def __init__(self, order: list[str], reqs: dict[str, tuple[bytes, bytes]], body_bytes: int):
        self.order = order
        self.reqs = reqs
        self.body_bytes = body_bytes


def load_items(eval_dir: Path, manifest: Path, target: Target, key: str, model: str, verify: bool = True) -> Items:
    rows = read_manifest(manifest)
    ids = [r["id"] for r in rows]
    files = find_files(eval_dir, ids)
    reqs, total = {}, 0
    for r in rows:
        data = files[r["id"]].read_bytes()
        if verify and r["sha256"] and hashlib.sha256(data).hexdigest() != r["sha256"]:
            raise ValueError(f"sha256 of {files[r['id']]} does not match manifest.csv")
        body = json.dumps(
            {"image_b64": base64.b64encode(data).decode("ascii"), "model": model}, separators=(",", ":")
        ).encode()
        head = (
            f"POST {target.path} HTTP/1.1\r\n"
            f"Host: {target.hostport}\r\n"
            f"Authorization: Bearer {key}\r\n"
            "Content-Type: application/json\r\n"
            "Accept: application/json\r\n"
            f"Content-Length: {len(body)}\r\n"
            f"X-Item-Id: {r['id']}\r\n"
            f"User-Agent: roadcount-loadgen/1 ({TAG})\r\n"
            "\r\n"
        ).encode("latin-1")
        reqs[r["id"]] = (head, body)
        total += len(body)
    return Items(make_order(ids), reqs, total)


def load_key(key_file: Path) -> str:
    key = os.environ.get("AI_API_KEY", "").strip()
    if not key and key_file.is_file():
        for line in key_file.read_text().splitlines():
            line = line.strip()
            if line.startswith("export "):
                line = line[7:].strip()
            if line.startswith("AI_API_KEY="):
                key = line.split("=", 1)[1].strip().strip('"').strip("'")
    if not key:
        raise ValueError(f"no AI_API_KEY in the environment and none in {key_file}")
    if any(c in key for c in "\r\n "):
        raise ValueError("AI_API_KEY contains whitespace")
    return key


# ───────────────────────── HTTP/1.1 client (one keep-alive connection per user) ─────────────────────────


class Conn:
    __slots__ = ("reader", "writer")

    def __init__(self):
        self.reader = None
        self.writer = None

    def close(self) -> None:
        if self.writer is not None:
            try:
                self.writer.close()
            except Exception:
                pass
        self.reader = self.writer = None


async def _read_body(r: asyncio.StreamReader, headers: dict, code: int) -> bool:
    """Read the whole body. Returns True when the connection must be closed afterwards."""
    if "chunked" in headers.get("transfer-encoding", "").lower():
        while True:
            line = await r.readuntil(b"\r\n")
            size = int(line.split(b";", 1)[0].strip(), 16)
            if size == 0:
                while await r.readuntil(b"\r\n") != b"\r\n":  # trailers
                    pass
                return False
            await r.readexactly(size + 2)
    if "content-length" in headers:
        await r.readexactly(int(headers["content-length"]))
        return False
    if code in (204, 304) or 100 <= code < 200:
        return False
    await r.read()  # body ends when the server closes the connection
    return True


async def _exchange(conn: Conn, target: Target, head: bytes, body: bytes, st: dict) -> tuple[int, bool]:
    if conn.writer is None:
        st["phase"] = "connect"
        conn.reader, conn.writer = await asyncio.open_connection(target.host, target.port, limit=1 << 20)
    st["phase"] = "send"
    conn.writer.write(head)
    conn.writer.write(body)
    await conn.writer.drain()
    st["phase"] = "wait"
    r = conn.reader
    first = await r.readexactly(1)
    st["t_first"] = now_ms()
    st["phase"] = "read"
    raw = first + await r.readuntil(b"\r\n\r\n")
    lines = raw.decode("latin-1").split("\r\n")
    parts = lines[0].split(" ", 2)
    if len(parts) < 2 or not parts[0].startswith("HTTP/") or not parts[1].isdigit():
        raise ValueError(f"bad status line {lines[0][:80]!r}")
    version, code = parts[0], int(parts[1])
    headers: dict[str, str] = {}
    for line in lines[1:]:
        if line:
            k, _, v = line.partition(":")
            k = k.strip().lower()
            headers[k] = f"{headers[k]}, {v.strip()}" if k in headers else v.strip()
    st["request_id"] = headers.get("x-request-id")
    st["x_upstream"] = headers.get("x-upstream")
    must_close = await _read_body(r, headers, code)
    st["t_end"] = now_ms()
    conn_hdr = headers.get("connection", "").lower()
    if "close" in conn_hdr or (version == "HTTP/1.0" and "keep-alive" not in conn_hdr):
        must_close = True
    return code, must_close


async def send_one(conn: Conn, target: Target, head: bytes, body: bytes, t_start: int, timeout_s: float) -> dict:
    """One request; never raises (except cancellation). Returns status/error/headers/times (ms ints)."""
    st = {"phase": "connect", "t_first": None, "t_end": None, "request_id": None, "x_upstream": None}
    status, error, close = 0, None, False
    try:
        code, close = await asyncio.wait_for(_exchange(conn, target, head, body, st), timeout_s)
        status = code
        if code != 200:
            error = f"http {code}"
    except asyncio.TimeoutError:
        error, close = f"timeout {timeout_s:g}s ({st['phase']})", True
    except asyncio.IncompleteReadError:
        error, close = f"connection closed by peer ({st['phase']})", True
    except (ConnectionError, OSError) as exc:
        error, close = f"{type(exc).__name__} ({st['phase']}): {exc}", True
    except (ValueError, asyncio.LimitOverrunError) as exc:
        error, close = f"bad response ({st['phase']}): {exc}", True
    if error is not None and status == 200:  # cannot happen; keeps the rule error != null <=> status != 200
        status = 0
    if st["t_end"] is None:
        st["t_end"] = now_ms()  # the moment the caller gave up / saw the failure
    if close:
        conn.close()
    return {
        "status": status,
        "error": error,
        "t_first": st["t_first"],
        "t_end": st["t_end"],
        "request_id": st["request_id"],
        "x_upstream": st["x_upstream"],
    }


def make_record(config, n, run, user, item_id, level_start_ms, t_start, res) -> dict:
    return {
        "tag": TAG,
        "config": config,
        "n": n,
        "run": run,
        "user": user,
        "item_id": item_id,
        "level_start": iso_ms(level_start_ms),
        "t_start": iso_ms(t_start),
        "t_first": iso_ms(res["t_first"]) if res["t_first"] is not None else None,
        "t_end": iso_ms(res["t_end"]) if res["t_end"] is not None else None,
        "latency_ms": (res["t_end"] - t_start) if res["t_end"] is not None else None,
        "status": res["status"],
        "request_id": res["request_id"],
        "x_upstream": res["x_upstream"],
        "error": res["error"],
    }


class Sink:
    """Appends records to loadgen_raw.jsonl while the test runs (line buffered: every line reaches the file)."""

    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        self.f = open(path, "a", encoding="utf-8", buffering=1)

    def write(self, rec: dict) -> None:
        self.f.write(json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n")

    def close(self) -> None:
        self.f.flush()
        os.fsync(self.f.fileno())
        self.f.close()


async def _loop_lag(stop: asyncio.Event, out: list) -> None:
    """Event-loop lag of the load generator itself (a saturated client would inflate latency)."""
    loop = asyncio.get_running_loop()
    while not stop.is_set():
        t = loop.time()
        await asyncio.sleep(0.1)
        out.append(max(0.0, (loop.time() - t - 0.1) * 1000))


async def run_level(
    *, config: str, n: int, run: int, duration_s: float, target: Target, items: Items, sink: Sink,
    timeout_s: float, side_task=None,
) -> tuple[int, list[dict], dict]:
    """n closed-loop users for duration_s from level_start. Returns (level_start_ms, records, info)."""
    level_start = now_ms()
    end_ms = level_start + int(round(duration_s * 1000))
    records: list[dict] = []
    order = items.order

    async def user_loop(u: int) -> None:
        conn = Conn()
        j = 0
        try:
            while True:
                t_start = now_ms()
                if t_start >= end_ms:
                    break
                item_id = item_for(order, u, j)
                j += 1
                head, body = items.reqs[item_id]
                res = await send_one(conn, target, head, body, t_start, timeout_s)
                rec = make_record(config, n, run, u, item_id, level_start, t_start, res)
                sink.write(rec)
                records.append(rec)
        finally:
            conn.close()

    lag: list[float] = []
    lag_stop = asyncio.Event()
    lag_task = asyncio.create_task(_loop_lag(lag_stop, lag))
    side = asyncio.create_task(side_task(level_start)) if side_task else None
    try:
        await asyncio.gather(*(user_loop(u) for u in range(n)))
        side_result = await side if side else None
    finally:
        lag_stop.set()
        await lag_task
        if side and not side.done():
            side.cancel()
    lag.sort()
    info = {
        "loop_lag_p99_ms": round(lag[min(len(lag) - 1, math.ceil(0.99 * len(lag)) - 1)], 1) if lag else None,
        "loop_lag_max_ms": round(lag[-1], 1) if lag else None,
        "drain_ms": now_ms() - end_ms,
        "side": side_result,
    }
    return level_start, records, info


# ───────────────────────── statistics (the same code for loadgen, summarize and failover) ─────────────────────────


def is_error(rec: dict) -> bool:
    return rec.get("status") != 200 or rec.get("error") is not None


def latency_of(rec: dict) -> int | None:
    a, b = parse_ms(rec.get("t_start")), parse_ms(rec.get("t_end"))
    return None if a is None or b is None else b - a


def nearest_rank(xs_sorted: list, q: float):
    """README: p(q) = xs[ceil(q * len(xs)) - 1] on ascending values (literal formula)."""
    if not xs_sorted:
        return None
    return xs_sorted[max(0, math.ceil(q * len(xs_sorted)) - 1)]


def upstream_group(addr: str | None) -> str:
    if not addr:
        return "none"
    last = addr.split(",")[-1].strip()  # NGINX retried -> "a, b": the last address answered
    port = last.rsplit(":", 1)[-1]
    if port.isdigit() and int(port) in GPU0_PORTS:
        return "gpu0"
    if port.isdigit() and int(port) in GPU1_PORTS:
        return "gpu1"
    return "other"


def level_stats(
    records: list[dict], level_start_ms: int, warmup_s: float = WARMUP_S, measure_s: float = MEASURE_S,
    slo_p95_ms: float = SLO_P95_MS, slo_error_pct: float = SLO_ERROR_PCT,
) -> dict:
    lo = level_start_ms + int(round(warmup_s * 1000))
    hi = lo + int(round(measure_s * 1000))
    counted = [r for r in records if lo <= parse_ms(r["t_start"]) < hi]
    errs = [r for r in counted if is_error(r)]
    ok = [r for r in counted if not is_error(r)]
    lat = sorted(latency_of(r) for r in ok)
    p95 = nearest_rank(lat, 0.95)
    n_req, n_err = len(counted), len(errs)
    err_pct = (n_err * 100 / n_req) if n_req else 0.0
    passed = bool(ok) and p95 <= slo_p95_ms and n_err * 100 < slo_error_pct * n_req
    groups: dict[str, int] = {}
    addrs: dict[str, int] = {}
    for r in ok:
        g = upstream_group(r.get("x_upstream"))
        groups[g] = groups.get(g, 0) + 1
        a = r.get("x_upstream") or "none"
        addrs[a] = addrs.get(a, 0) + 1
    err_kinds: dict[str, int] = {}
    for r in errs:
        k = (r.get("error") or f"status {r.get('status')}").split(" (")[0].split(":")[0]
        err_kinds[k] = err_kinds.get(k, 0) + 1
    return {
        "requests": n_req,
        "errors": n_err,
        "ok": len(ok),
        "error_rate_pct": round(err_pct, 4),
        "throughput_rps": round(len(ok) / measure_s, 4),
        "p95_ms": p95,
        "p50_ms": nearest_rank(lat, 0.50),
        "p99_ms": nearest_rank(lat, 0.99),
        "max_ms": lat[-1] if lat else None,
        "pass": passed,
        "sent_total": len(records),
        "per_gpu_ok": dict(sorted(groups.items())),
        "per_upstream_ok": dict(sorted(addrs.items())),
        "error_kinds": err_kinds,
    }


def failover_counts(records: list[dict], t0_ms: int, stop_ms: int | None, scale: float = 1.0) -> dict:
    """README Failover: errors by t_start in [0,30) · [30,40) · [40,90) s from t0. A request that started before
    second 30 and had not finished when the upstream was stopped belongs to [30,40).
    scale != 1 only for shortened mock tests (every edge is multiplied by it)."""
    edges = [(a * scale, b * scale) for a, b in FAILOVER_BUCKETS]
    names = [f"{a}_{b}" for a, b in FAILOVER_BUCKETS]
    out = {f"errors_{x}": 0 for x in names}
    out.update({f"requests_{x}": 0 for x in names})
    out["requests_outside"] = 0
    for r in records:
        ts = parse_ms(r["t_start"])
        off = ts - t0_ms
        bucket = None
        for (a, b), name in zip(edges, names):
            if a * 1000 <= off < b * 1000:
                bucket = name
                break
        if bucket is None:
            out["requests_outside"] += 1
            continue
        if bucket == names[0] and stop_ms is not None and ts <= stop_ms:
            te = parse_ms(r.get("t_end"))
            if te is None or te > stop_ms:
                bucket = names[1]
        out[f"requests_{bucket}"] += 1
        if is_error(r):
            out[f"errors_{bucket}"] += 1
    out["pass"] = out[f"errors_{names[2]}"] == 0
    return out


def read_raw(path: Path):
    """Yield records of loadgen_raw.jsonl (or .jsonl.gz)."""
    if not path.exists() and path.with_name(path.name + ".gz").exists():
        path = path.with_name(path.name + ".gz")
    if not path.exists():
        return
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8") as f:
        for no, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                yield json.loads(line)
            except json.JSONDecodeError:
                log("warn", bad_line=no, file=str(path))


def group_runs(records) -> dict:
    """(config, n, run) -> {"level_start": ms, "records": [...]}"""
    runs: dict[tuple, dict] = {}
    for r in records:
        key = (r["config"], int(r["n"]), int(r["run"]))
        g = runs.get(key)
        if g is None:
            g = runs[key] = {"level_start": parse_ms(r["level_start"]), "records": []}
        g["records"].append(r)
    return runs


def capacity_of(config: str, runs: dict, **kw) -> tuple[int, list[dict]]:
    """Capacity = largest N whose FIRST run passed the SLO (0 when none). Returns (capacity, per-run level rows)."""
    rows, cap = [], 0
    keys = sorted((k for k in runs if k[0] == config), key=lambda k: (k[1], k[2]))
    for _, n, run in keys:
        g = runs[(config, n, run)]
        st = level_stats(g["records"], g["level_start"], **kw)
        rows.append({"n": n, "run": run, "level_start": iso_ms(g["level_start"]), **st})
        if run == 1 and st["pass"]:
            cap = max(cap, n)
    return cap, rows


# ───────────────────────── checks before a run ─────────────────────────


def health(port: int, timeout: float = 2.0) -> dict | None:
    """GET /health of one upstream process directly (no API key, not a detect request)."""
    try:
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
        c.request("GET", "/health")
        resp = c.getresponse()
        data = resp.read()
        c.close()
        if resp.status != 200:
            return {"status": f"http {resp.status}"}
        return json.loads(data)
    except Exception:
        return None


def check_upstreams(config: str) -> tuple[bool, dict]:
    up = {p: health(p) for p in GPU0_PORTS + GPU1_PORTS}
    alive = {p: h for p, h in up.items() if h and h.get("status") == "ok"}
    problems = []
    mb = {p: h.get("max_batch") for p, h in alive.items() if "max_batch" in h}
    if config in ("c1", "c2"):
        if 8101 not in alive:
            problems.append("127.0.0.1:8101 is not up")
        elif 8101 in mb:
            if config == "c1" and mb[8101] != 1:
                problems.append(f"c1 needs MAX_BATCH=1 on 8101, /health says {mb[8101]}")
            if config == "c2" and not (mb[8101] or 0) > 1:
                problems.append(f"c2 needs micro-batching (MAX_BATCH>1) on 8101, /health says {mb[8101]}")
    elif config == "c3":
        if not any(p in alive for p in GPU0_PORTS):
            problems.append("no process of GPU 0 (8101-8104) is up")
        if not any(p in alive for p in GPU1_PORTS):
            problems.append("no process of GPU 1 (8201-8204) is up")
    return not problems, {"alive": sorted(alive), "max_batch": mb, "problems": problems}


async def preflight(target: Target, items: Items, config: str, timeout_s: float) -> dict:
    """A few sequential requests through NGINX before the first level (NOT written to loadgen_raw.jsonl). A wrong key,
    NGINX down or NGINX still on another config would otherwise become run 1 of the first levels, which hw_checker
    keeps. c1/c2: 4 requests, all must be answered by 127.0.0.1:8101 · c3: up to 8 requests until both GPU groups
    answered (least_conn ties rotate, so sequential requests visit the servers in turn)."""
    conn = Conn()
    seen: list[str] = []
    res: dict = {}
    count = 4 if config in ("c1", "c2") else 8
    for k in range(count):
        head, body = items.reqs[items.order[k % len(items.order)]]
        t_start = now_ms()
        res = await send_one(conn, target, head, body, t_start, timeout_s)
        res["latency_ms"] = res["t_end"] - t_start
        if res["status"] != 200 or not res["request_id"] or not res["x_upstream"]:
            if res["status"] and not res["request_id"]:
                res["error"] = (res["error"] or "") + " · no X-Request-Id header (is this NGINX?)"
            res["ok"] = False
            break
        seen.append(res["x_upstream"])
        groups = {upstream_group(a) for a in seen}
        if config == "c3" and {"gpu0", "gpu1"} <= groups:
            break
    else:
        groups = {upstream_group(a) for a in seen}
    conn.close()
    res["upstreams_seen"] = sorted(set(seen))
    if "ok" not in res:
        if config in ("c1", "c2"):
            res["ok"] = set(seen) == {"127.0.0.1:8101"}
            if not res["ok"]:
                res["error"] = f"{config} must be served by 127.0.0.1:8101 only (start.sh nginx {config}); saw {sorted(set(seen))}"
        else:
            res["ok"] = {"gpu0", "gpu1"} <= {upstream_group(a) for a in seen}
            if not res["ok"]:
                res["error"] = f"c3 must reach both GPU groups through NGINX (start.sh nginx c3); saw {sorted(set(seen))}"
    return res


def check_phase(expect: str, src: str) -> None:
    pf = HW / "PHASE"
    if not pf.exists():
        log("warn", src=src, msg=f"{pf} does not exist (fine for a mock test; on the rented node write it first)")
        return
    cur = pf.read_text().strip()
    if cur != expect:
        die(f"~/hw/PHASE is {cur!r}, expected {expect!r} (echo {expect} > ~/hw/PHASE) or pass --no-phase-check", src)


def is_real_results(out_dir: Path) -> bool:
    try:
        out_dir.resolve().relative_to(HW_RESULTS.resolve())
        return True
    except ValueError:
        return False


def run_counter(raw_path: Path) -> dict:
    """(config, n) -> number of runs already in the file."""
    seen: dict[tuple, int] = {}
    for r in read_raw(raw_path):
        k = (r.get("config"), int(r.get("n", 0)))
        seen[k] = max(seen.get(k, 0), int(r.get("run", 0)))
    return seen


def common_args(p: argparse.ArgumentParser) -> None:
    p.add_argument("--url", default=os.environ.get("LOADGEN_URL", DEFAULT_URL), help="NGINX detect URL (%(default)s)")
    p.add_argument("--eval-dir", type=Path, default=DEFAULT_EVAL_DIR, help="hidden_eval/ folder (%(default)s)")
    p.add_argument("--manifest", type=Path, default=None, help="manifest.csv (default <eval-dir>/manifest.csv)")
    p.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR, help="results folder (%(default)s)")
    p.add_argument("--key-file", type=Path, default=DEFAULT_KEY_FILE, help="AI_API_KEY=... file (env AI_API_KEY wins)")
    p.add_argument("--model", default="trained", choices=("trained", "baseline"))
    p.add_argument("--timeout", type=float, default=TIMEOUT_S, help="seconds per request (%(default)s)")
    p.add_argument("--no-verify", action="store_true", help="skip sha256 check of the pictures against manifest.csv")
    p.add_argument("--no-preflight", action="store_true", help="skip the one request through NGINX before starting")
    p.add_argument("--no-health-check", action="store_true", help="skip GET /health of the upstream ports")
    p.add_argument("--no-phase-check", action="store_true", help="do not compare ~/hw/PHASE")
    p.add_argument("--force", action="store_true", help="run even when a check fails")


def prepare(args, src: str) -> tuple[Target, Items]:
    target = Target(args.url)
    if target.host not in ("127.0.0.1", "localhost") or target.port != 8080:
        log("warn", src=src, msg=f"README: loadgen must call http://127.0.0.1:8080 (NGINX); url is {args.url}")
    manifest = args.manifest or (args.eval_dir / "manifest.csv")
    try:
        key = load_key(args.key_file)
        items = load_items(args.eval_dir, manifest, target, key, args.model, verify=not args.no_verify)
    except (OSError, ValueError) as exc:
        die(str(exc), src)
    log("items", src=src, count=len(items.order), body_mb=round(items.body_bytes / 1e6, 2),
        order_first=items.order[:3], manifest=str(manifest))
    return target, items


def use_uvloop() -> str:
    try:
        import uvloop  # type: ignore

        asyncio.set_event_loop_policy(uvloop.EventLoopPolicy())
        return "uvloop"
    except ImportError:
        return "asyncio"


# ───────────────────────── the ladder ─────────────────────────


async def run_ladder(args, target: Target, items: Items) -> int:
    out_dir: Path = args.out_dir
    raw_path = out_dir / RAW_NAME
    levels = [int(x) for x in args.levels.split(",")] if args.levels else list(LADDER)
    runs_before = run_counter(raw_path)
    done_first: dict[int, bool] = {}
    if args.resume:
        old = group_runs(r for r in read_raw(raw_path) if r.get("config") == args.config and int(r.get("run", 0)) == 1)
        for (_, n, _), g in old.items():
            done_first[n] = level_stats(g["records"], g["level_start"], args.warmup, args.measure, args.slo_p95_ms)["pass"]

    if not args.no_preflight:
        res = await preflight(target, items, args.config, args.timeout)
        log("preflight", ok=res["ok"], status=res["status"], request_id=res["request_id"],
            upstreams_seen=res["upstreams_seen"], error=res["error"], latency_ms=res["latency_ms"],
            note="not written to loadgen_raw.jsonl")
        if not res["ok"] and not args.force:
            die("preflight through NGINX failed; fix the system first (or --force)")

    sink = Sink(raw_path)
    fails, stopped_by, capacity = 0, "ladder complete", 0
    try:
        for n in levels:
            if n in done_first:
                passed = done_first[n]
                log("level_skip", config=args.config, n=n, first_run_pass=passed, reason="--resume: run 1 exists")
            else:
                run = runs_before.get((args.config, n), 0) + 1
                if run > 1:
                    log("warn", msg=f"({args.config}, n={n}) already has {run - 1} run(s); this is run {run}, "
                                    "hw_checker uses run 1")
                log("level_start", config=args.config, n=n, run=run, warmup_s=args.warmup, measure_s=args.measure)
                start, recs, info = await run_level(
                    config=args.config, n=n, run=run, duration_s=args.warmup + args.measure, target=target,
                    items=items, sink=sink, timeout_s=args.timeout,
                )
                st = level_stats(recs, start, args.warmup, args.measure, args.slo_p95_ms)
                passed = st["pass"]
                log("level_done", config=args.config, n=n, run=run, level_start=iso_ms(start), **st, **{
                    k: v for k, v in info.items() if k != "side"})
            if passed:
                fails = 0
                capacity = max(capacity, n)
            else:
                fails += 1
            if fails >= 2:
                stopped_by = f"2 levels in a row missed the SLO (last n={n})"
                break
    finally:
        sink.close()
    log("config_done", config=args.config, capacity=capacity, stopped_by=stopped_by, raw=str(raw_path))
    return capacity


def setup_config(config: str, start_sh: Path) -> None:
    for cmd in (["bash", str(start_sh), config], ["bash", str(start_sh), "nginx", config]):
        log("setup", cmd=" ".join(cmd))
        if subprocess.run(cmd).returncode != 0:
            die(f"{' '.join(cmd)} failed")


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--config", required=True, choices=CONFIGS)
    common_args(p)
    p.add_argument("--levels", default=None, help="comma list instead of the README ladder (tests only)")
    p.add_argument("--warmup", type=float, default=WARMUP_S, help="seconds (%(default)s; other values = tests only)")
    p.add_argument("--measure", type=float, default=MEASURE_S, help="seconds (%(default)s; other values = tests only)")
    p.add_argument("--slo-p95-ms", type=float, default=SLO_P95_MS, help="(%(default)s ms, problem 01 section 8)")
    p.add_argument("--resume", action="store_true", help="skip levels whose run 1 is already in loadgen_raw.jsonl")
    p.add_argument("--setup", action="store_true", help="first run start.sh <config> and start.sh nginx <config>")
    p.add_argument("--start-sh", type=Path, default=START_SH)
    args = p.parse_args(argv)

    off_protocol = (args.levels is not None or (args.warmup, args.measure) != (WARMUP_S, MEASURE_S)
                    or args.slo_p95_ms != SLO_P95_MS or args.timeout != TIMEOUT_S)
    if off_protocol and is_real_results(args.out_dir) and not args.force:
        die(f"--levels/--warmup/--measure/--slo-p95-ms/--timeout differ from the protocol: write to a test folder "
            f"with --out-dir, not {args.out_dir} (recorder.py hashes ~/hw/results)")
    if not args.no_phase_check:
        check_phase("load", "loadgen")
    if args.setup:
        setup_config(args.config, args.start_sh)
    if not args.no_health_check:
        ok, info = check_upstreams(args.config)
        log("upstreams", config=args.config, ok=ok, **info)
        if not ok and not args.force:
            die(f"upstreams do not look like {args.config}: {info['problems']} (start.sh {args.config}; or --force)")
    loop_kind = use_uvloop()
    target, items = prepare(args, "loadgen")
    log("start", config=args.config, url=args.url, loop=loop_kind, out=str(args.out_dir / RAW_NAME),
        levels=args.levels or ",".join(map(str, LADDER)), python=sys.version.split()[0])
    asyncio.run(run_ladder(args, target, items))
    return 0


if __name__ == "__main__":
    sys.exit(main())
