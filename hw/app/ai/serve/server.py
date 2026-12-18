"""RoadCount · ai/serve/server.py · B10 · track A serving on the rented GPU node (FastAPI + micro-batching).

API contract = the same one as mock-ai (mock-ai/server.js) and DESIGN.md section 5:

    POST /v1/detect
    Authorization: Bearer <AI_API_KEY>
    Content-Type: application/json
    X-Item-Id / X-Item-Name / X-Attempt          (the GPU side ignores these)
    {"image_b64": "<base64 of the original JPEG/PNG>", "model": "trained" | "baseline"}

    200 -> {"boxes": [{"cls": "car|bus|truck", "conf": 0.9134, "xyxy": [x1, y1, x2, y2]}, ...],
            "conf_threshold": 0.25, "imgsz": 640,
            "answer": {"car": n, "bus": n, "truck": n}}

    boxes            every box with conf >= 0.10 (conf rounded to 4 decimals, xyxy in pixels of the original image)
    conf_threshold   the single value chosen on validation (train-config.json), the same for both models
    answer           count per class of boxes with conf >= conf_threshold (same rounding as web/src/lib/dispatcher.ts)
    raw              (track A schema) = boxes + conf_threshold + imgsz; "answer" is an extra key the caller may drop

    GET /health -> {"status": "ok", "gpu": 0, "port": 8101, ...}       (no API key · used when starting up)

Models (field "model" of the request):
    trained   WEIGHTS (fine-tuned best.pt) · class names car / bus / truck are read from the checkpoint
    baseline  BASELINE_WEIGHTS (untrained yolo11s.pt, COCO) · COCO 2 -> car · 5 -> bus · 7 -> truck · others dropped
    Both use the same conf_threshold, imgsz and NMS settings (problem 01 section 3).

Micro-batching (README "2 tracks" · lab6_microbatch_lb): ONE inference thread per process owns the models.
Requests wait in an in-memory queue; the thread takes the first job, then everything already waiting, and waits
at most MAX_WAIT_MS for more until it has MAX_BATCH jobs. MAX_BATCH=1 = one image per model call (config c1).
Jobs of one batch are grouped by (model, image shape) so an image always gets the same letterbox as when it is
predicted alone -> the answer of an image does not depend on which other images shared its batch.

Environment (start.sh sets these; every value is also shown by GET /health):
    PORT (8101) · HOST (127.0.0.1) · GPU (index shown in /health; CUDA_VISIBLE_DEVICES picks the card)
    WEIGHTS (~/hw/results/train/weights/best.pt) · BASELINE_WEIGHTS (~/hw/models/yolo11s.pt)
    MODELS (trained,baseline) · models to load; a request for a model that is not loaded gets 400
    TRAIN_CONFIG (~/hw/results/train/train-config.json) · conf_threshold, image_size, predict.iou/max_det/agnostic_nms
    CONF_THRESHOLD · IMGSZ · IOU · MAX_DET     override train-config.json (CONF_THRESHOLD must be 0.10-0.90)
    MAX_BATCH (32) · MAX_WAIT_MS (5) · WARMUP (edges = batch 1 and MAX_BATCH · all = every size 1..MAX_BATCH)
    AI_API_KEY (required unless REQUIRE_KEY=0) · DEVICE (auto) · HALF (0) · GPU_MEM_FRACTION (0 = no limit)
    TORCH_THREADS (CPU only) · LOG_BATCHES (1) · STUDENT_TAG (hw-32a-2cab5t)

Every log line is one JSON object with "tag": "hw-32a-2cab5t" (uvicorn's own lines included).

CPU smoke test (no GPU, untrained yolo11s.pt for both models):
    WEIGHTS=yolo11s.pt BASELINE_WEIGHTS=yolo11s.pt CONF_THRESHOLD=0.25 AI_API_KEY=dev-only MAX_BATCH=4 \
        python ai/serve/server.py
"""
from __future__ import annotations

import asyncio
import base64
import binascii
import hashlib
import hmac
import json
import logging
import logging.config
import os
import queue
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np
import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

# ───────────────────────── configuration ─────────────────────────

TAG = os.environ.get("STUDENT_TAG", "hw-32a-2cab5t")
CLASSES = ("car", "bus", "truck")
COCO_BASELINE = {2: "car", 5: "bus", 7: "truck"}  # problem 01 section 3
MIN_CONF = 0.10  # README track A raw schema: every box with conf >= 0.10
MAX_BODY_BYTES = 32 * 1024 * 1024  # same as client_max_body_size 32m in NGINX


def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


def _home(p: str) -> Path:
    return Path(os.path.expanduser(p))


HOST = _env("HOST", "127.0.0.1")
PORT = int(_env("PORT", "8101"))
_gpu = _env("GPU", _env("CUDA_VISIBLE_DEVICES", "0").split(",")[0])
GPU_LABEL = int(_gpu) if _gpu.isdigit() else 0
WEIGHTS = _home(_env("WEIGHTS", "~/hw/results/train/weights/best.pt"))
BASELINE_WEIGHTS = _home(_env("BASELINE_WEIGHTS", "~/hw/models/yolo11s.pt"))
TRAIN_CONFIG = _home(_env("TRAIN_CONFIG", "~/hw/results/train/train-config.json"))
MODELS = [m.strip() for m in _env("MODELS", "trained,baseline").split(",") if m.strip()]
MAX_BATCH = int(_env("MAX_BATCH", "32"))
MAX_WAIT_MS = float(_env("MAX_WAIT_MS", "5"))
WARMUP = _env("WARMUP", "edges").lower()
API_KEY = _env("AI_API_KEY", _env("API_KEY"))
REQUIRE_KEY = _env("REQUIRE_KEY", "1") != "0"
DEVICE = _env("DEVICE", "auto")
HALF = _env("HALF", "0") == "1"
GPU_MEM_FRACTION = float(_env("GPU_MEM_FRACTION", "0"))
TORCH_THREADS = int(_env("TORCH_THREADS", "0"))
LOG_BATCHES = _env("LOG_BATCHES", "1") == "1"


def _load_train_config() -> dict:
    if TRAIN_CONFIG.is_file():
        try:
            return json.loads(TRAIN_CONFIG.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise SystemExit(f"TRAIN_CONFIG {TRAIN_CONFIG} is not readable JSON: {exc}")
    return {}


_tc = _load_train_config()
_tc_predict = _tc.get("predict") or {}


def _pick(env_name: str, tc_value, default, cast):
    raw = _env(env_name)
    if raw:
        return cast(raw), "env"
    if tc_value is not None:
        return cast(tc_value), "train-config"
    return cast(default), "default"


CONF_THRESHOLD, CONF_SOURCE = _pick("CONF_THRESHOLD", _tc.get("conf_threshold"), 0, float)
IMGSZ, IMGSZ_SOURCE = _pick("IMGSZ", _tc.get("image_size"), 640, int)
IOU, _ = _pick("IOU", _tc_predict.get("iou"), 0.7, float)
MAX_DET, _ = _pick("MAX_DET", _tc_predict.get("max_det"), 300, int)
AGNOSTIC_NMS = bool(_tc_predict.get("agnostic_nms", False)) if not _env("AGNOSTIC_NMS") else _env("AGNOSTIC_NMS") == "1"

if CONF_SOURCE == "default":
    raise SystemExit(
        f"conf_threshold is not set: put it in TRAIN_CONFIG ({TRAIN_CONFIG}) or set CONF_THRESHOLD (0.10-0.90)"
    )
CONF_THRESHOLD = round(CONF_THRESHOLD, 4)
if not 0.10 <= CONF_THRESHOLD <= 0.90:
    raise SystemExit(f"conf_threshold must be 0.10-0.90, got {CONF_THRESHOLD}")
if not 1 <= MAX_BATCH <= 256:
    raise SystemExit(f"MAX_BATCH must be 1..256, got {MAX_BATCH}")
if MAX_WAIT_MS < 0:
    raise SystemExit(f"MAX_WAIT_MS must be >= 0, got {MAX_WAIT_MS}")
if IMGSZ % 32 or not 32 <= IMGSZ <= 2048:
    raise SystemExit(f"IMGSZ must be a multiple of 32 in 32..2048, got {IMGSZ}")
if not MODELS or any(m not in ("trained", "baseline") for m in MODELS):
    raise SystemExit(f"MODELS must be a list of trained,baseline - got {MODELS}")
if REQUIRE_KEY and not API_KEY:
    raise SystemExit("AI_API_KEY is not set (start.sh reads it from the key file that is never committed)")

# ultralytics: no console spam, no settings file writes in the hot path
os.environ.setdefault("YOLO_VERBOSE", "False")

# ───────────────────────── logging: one JSON object per line, always with tag ─────────────────────────


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        out = {
            "ts": datetime.fromtimestamp(record.created, timezone.utc).isoformat(timespec="milliseconds").replace(
                "+00:00", "Z"
            ),
            "tag": TAG,
            "src": "ai-serve",
            "port": PORT,
            "gpu": GPU_LABEL,
            "level": record.levelname.lower(),
            "logger": record.name,
        }
        fields = getattr(record, "fields", None)
        if isinstance(fields, dict):
            out["evt"] = record.getMessage()
            out.update(fields)
        else:
            out["msg"] = record.getMessage()
        if record.exc_info:
            out["exc"] = self.formatException(record.exc_info)
        return json.dumps(out, ensure_ascii=False, default=str)


LOG_CONFIG = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"json": {"()": JsonFormatter}},
    "handlers": {"stdout": {"class": "logging.StreamHandler", "formatter": "json", "stream": "ext://sys.stdout"}},
    "loggers": {
        "ai-serve": {"handlers": ["stdout"], "level": "INFO", "propagate": False},
        "uvicorn": {"handlers": ["stdout"], "level": "INFO", "propagate": False},
        "uvicorn.error": {"handlers": ["stdout"], "level": "INFO", "propagate": False},
        "uvicorn.access": {"handlers": ["stdout"], "level": "WARNING", "propagate": False},
    },
    "root": {"handlers": ["stdout"], "level": "WARNING"},
}
logging.config.dictConfig(LOG_CONFIG)
log = logging.getLogger("ai-serve")


def evt(name: str, level: int = logging.INFO, **fields) -> None:
    log.log(level, name, extra={"fields": fields})


# ───────────────────────── helpers shared with the web (dispatcher.ts toAnswer) ─────────────────────────


def round4(x: float) -> float:
    return round(float(x), 4)


def count_answer(boxes: list[dict], conf_threshold: float) -> dict:
    """answer = boxes per class with conf >= conf_threshold, compared at 4 decimals like web/src/lib/dispatcher.ts."""
    th = round4(conf_threshold)
    out = {c: 0 for c in CLASSES}
    for b in boxes:
        if b["cls"] in out and round4(b["conf"]) >= th:
            out[b["cls"]] += 1
    return out


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# ───────────────────────── models ─────────────────────────


class Engine:
    """One loaded checkpoint + the mapping of its class ids to car / bus / truck."""

    def __init__(self, name: str, path: Path, device: str):
        from ultralytics import YOLO

        if not path.is_file():
            raise FileNotFoundError(f"{name} weights not found: {path}")
        self.name = name
        self.path = path
        self.sha256 = sha256_of(path)
        self.model = YOLO(str(path))
        self.model.to(device)
        names = {int(k): str(v) for k, v in dict(self.model.names).items()}
        if name == "baseline":
            for cid, cls in COCO_BASELINE.items():
                if names.get(cid) != cls:
                    raise ValueError(f"baseline {path} is not a COCO model: class {cid} is {names.get(cid)!r}, want {cls!r}")
            self.class_map = dict(COCO_BASELINE)
        else:
            self.class_map = {cid: n for cid, n in names.items() if n in CLASSES}
            missing = set(CLASSES) - set(self.class_map.values())
            if missing:
                raise ValueError(f"trained {path} has no class {sorted(missing)} (names={names})")
        self.class_ids = sorted(self.class_map)

    def predict(self, images: list[np.ndarray], device: str):
        return self.model.predict(
            images,
            imgsz=IMGSZ,
            conf=MIN_CONF - 0.00005,  # keep boxes whose 4-decimal conf is 0.1000; filtered again below
            iou=IOU,
            max_det=MAX_DET,
            agnostic_nms=AGNOSTIC_NMS,
            classes=self.class_ids,
            device=device,
            half=HALF,
            batch=len(images),
            verbose=False,
        )

    def to_boxes(self, result) -> list[dict]:
        b = result.boxes
        if b is None or len(b) == 0:
            return []
        xyxy = b.xyxy.float().cpu().numpy()
        conf = b.conf.float().cpu().numpy()
        cls = b.cls.int().cpu().numpy()
        out = []
        for (x1, y1, x2, y2), p, c in zip(xyxy, conf, cls):
            name = self.class_map.get(int(c))
            p4 = round4(p)
            if name is None or p4 < MIN_CONF:
                continue
            out.append({"cls": name, "conf": p4, "xyxy": [round(float(v), 1) for v in (x1, y1, x2, y2)]})
        out.sort(key=lambda d: -d["conf"])
        return out


# ───────────────────────── micro-batching worker ─────────────────────────


class Job:
    __slots__ = ("model", "image", "loop", "future", "t_enqueue", "request_id")

    def __init__(self, model: str, image: np.ndarray, loop: asyncio.AbstractEventLoop, request_id: str):
        self.model = model
        self.image = image
        self.loop = loop
        self.future: asyncio.Future = loop.create_future()
        self.t_enqueue = time.perf_counter()
        self.request_id = request_id


def _resolve(future: asyncio.Future, value, exc) -> None:
    if future.done():  # caller went away (NGINX timeout / client closed)
        return
    if exc is not None:
        future.set_exception(exc)
    else:
        future.set_result(value)


class InferenceWorker(threading.Thread):
    """The only thread that touches the models: load, warm-up and every predict call."""

    def __init__(self):
        super().__init__(name="inference-worker", daemon=True)
        self.jobs: "queue.Queue[Job | None]" = queue.Queue()
        self.ready = threading.Event()
        self.error: str | None = None
        self.device = "cpu"
        self.engines: dict[str, Engine] = {}
        self.warmup_ms: dict[str, dict[int, float]] = {}
        self.batches = 0
        self.images = 0

    # ---- startup ----
    def _load_and_warmup(self) -> None:
        import torch

        if TORCH_THREADS > 0:
            torch.set_num_threads(TORCH_THREADS)
        if DEVICE == "auto":
            self.device = "cuda:0" if torch.cuda.is_available() else "cpu"
        else:
            self.device = DEVICE
        if self.device.startswith("cuda") and 0 < GPU_MEM_FRACTION < 1:
            torch.cuda.set_per_process_memory_fraction(GPU_MEM_FRACTION, 0)
        if HALF and not self.device.startswith("cuda"):
            raise ValueError("HALF=1 needs a CUDA device")
        paths = {"trained": WEIGHTS, "baseline": BASELINE_WEIGHTS}
        for name in MODELS:
            eng = Engine(name, paths[name], self.device)
            self.engines[name] = eng
            evt("model_loaded", model=name, weights=str(eng.path), sha256=eng.sha256, classes=eng.class_map,
                device=self.device)
        sizes = range(1, MAX_BATCH + 1) if WARMUP == "all" else sorted({1, MAX_BATCH})
        dummy = np.random.default_rng(0).integers(0, 255, (IMGSZ, IMGSZ, 3), dtype=np.uint8)
        for name, eng in self.engines.items():
            eng.predict([dummy], self.device)  # first call builds the predictor (CUDA init, fuse)
            self.warmup_ms[name] = {}
            for n in sizes:
                t0 = time.perf_counter()
                eng.predict([dummy] * n, self.device)
                self.warmup_ms[name][n] = round((time.perf_counter() - t0) * 1000, 1)
        evt("warmup_done", warmup_ms=self.warmup_ms)

    # ---- queue ----
    def _take_batch(self) -> list[Job] | None:
        first = self.jobs.get()  # block until there is work
        if first is None:
            return None
        batch = [first]
        if MAX_BATCH > 1:
            deadline = time.perf_counter() + MAX_WAIT_MS / 1000.0
            while len(batch) < MAX_BATCH:
                remaining = deadline - time.perf_counter()
                try:  # everything already waiting comes out at once, then wait up to the deadline
                    job = self.jobs.get_nowait() if remaining <= 0 else self.jobs.get(timeout=remaining)
                except queue.Empty:
                    break
                if job is None:
                    self.jobs.put(None)
                    break
                batch.append(job)
        return batch

    def _run_batch(self, batch: list[Job]) -> None:
        t0 = time.perf_counter()
        groups: dict[tuple, list[Job]] = {}
        for job in batch:
            groups.setdefault((job.model, job.image.shape), []).append(job)
        calls = 0
        for (model, _shape), jobs in groups.items():
            eng = self.engines[model]
            try:
                results = eng.predict([j.image for j in jobs], self.device)
                calls += 1
                outs = []
                for job, res in zip(jobs, results):
                    boxes = eng.to_boxes(res)
                    outs.append(
                        {
                            "boxes": boxes,
                            "conf_threshold": CONF_THRESHOLD,
                            "imgsz": IMGSZ,
                            "answer": count_answer(boxes, CONF_THRESHOLD),
                        }
                    )
                if len(outs) != len(jobs):
                    raise RuntimeError(f"model returned {len(outs)} results for {len(jobs)} images")
                for job, out in zip(jobs, outs):
                    job.loop.call_soon_threadsafe(_resolve, job.future, (out, len(batch), t0), None)
            except Exception as exc:  # one failed group fails only its own jobs
                evt("predict_failed", logging.ERROR, model=model, n=len(jobs), error=f"{type(exc).__name__}: {exc}")
                for job in jobs:
                    job.loop.call_soon_threadsafe(_resolve, job.future, None, exc)
        self.batches += 1
        self.images += len(batch)
        if LOG_BATCHES:
            evt(
                "batch",
                n=len(batch),
                calls=calls,
                models={m: sum(1 for j in batch if j.model == m) for m in {j.model for j in batch}},
                queue_ms=round((t0 - min(j.t_enqueue for j in batch)) * 1000, 2),
                model_ms=round((time.perf_counter() - t0) * 1000, 2),
                waiting=self.jobs.qsize(),
                request_ids=[j.request_id for j in batch],
            )

    def run(self) -> None:
        try:
            self._load_and_warmup()
        except Exception as exc:  # reported by lifespan -> process exits, start.sh sees it
            self.error = f"{type(exc).__name__}: {exc}"
            self.ready.set()
            return
        self.ready.set()
        while True:
            batch = self._take_batch()
            if batch is None:
                return
            self._run_batch(batch)


worker = InferenceWorker()

# ───────────────────────── HTTP ─────────────────────────


@asynccontextmanager
async def lifespan(_app: FastAPI):
    evt(
        "starting",
        models=MODELS,
        max_batch=MAX_BATCH,
        max_wait_ms=MAX_WAIT_MS,
        conf_threshold=CONF_THRESHOLD,
        conf_source=CONF_SOURCE,
        imgsz=IMGSZ,
        iou=IOU,
        max_det=MAX_DET,
        train_config=str(TRAIN_CONFIG) if _tc else None,
        cuda_visible_devices=os.environ.get("CUDA_VISIBLE_DEVICES"),
    )
    worker.start()
    await asyncio.to_thread(worker.ready.wait)  # the port opens only after load + warm-up
    if worker.error:
        evt("startup_failed", logging.ERROR, error=worker.error)
        raise RuntimeError(f"model startup failed: {worker.error}")
    evt("ready", device=worker.device)
    yield
    worker.jobs.put(None)


app = FastAPI(title="RoadCount detect (track A)", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


def _err(status: int, message: str, **headers) -> JSONResponse:
    return JSONResponse({"error": message}, status_code=status, headers=headers or None)


def _key_ok(request: Request) -> bool:
    if not REQUIRE_KEY:
        return True
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    return scheme.lower() == "bearer" and hmac.compare_digest(token.strip().encode(), API_KEY.encode())


@app.middleware("http")
async def auth_before_body(request: Request, call_next):
    # a wrong key is refused before the (up to 32 MB) body is read
    if request.url.path.startswith("/v1/") and not _key_ok(request):
        return _err(401, "missing or invalid API key", **{"WWW-Authenticate": "Bearer"})
    return await call_next(request)


@app.get("/health")
async def health():
    ok = worker.ready.is_set() and worker.error is None and worker.is_alive()
    body = {
        "status": "ok" if ok else "not_ready",
        "gpu": GPU_LABEL,
        "port": PORT,
        "tag": TAG,
        "device": worker.device,
        "models": {n: {"weights": str(e.path), "sha256": e.sha256} for n, e in worker.engines.items()},
        "conf_threshold": CONF_THRESHOLD,
        "imgsz": IMGSZ,
        "iou": IOU,
        "max_det": MAX_DET,
        "max_batch": MAX_BATCH,
        "max_wait_ms": MAX_WAIT_MS if MAX_BATCH > 1 else 0,
        "queue_len": worker.jobs.qsize(),
        "batches": worker.batches,
        "images": worker.images,
    }
    return JSONResponse(body, status_code=200 if ok else 503)


def _decode_image(b64: str) -> np.ndarray | None:
    if b64.startswith("data:") and "," in b64[:100]:
        b64 = b64.split(",", 1)[1]
    try:
        data = base64.b64decode("".join(b64.split()), validate=True)
    except (binascii.Error, ValueError):
        return None
    if not data:
        return None
    # IMREAD_COLOR = 3-channel BGR 8-bit with EXIF orientation applied, the same as ultralytics' own imread
    im = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if im is None or im.ndim != 3 or im.shape[0] < 1 or im.shape[1] < 1:
        return None
    return im


@app.post("/v1/detect")
async def detect(request: Request):
    request_id = request.headers.get("x-request-id", "")
    length = request.headers.get("content-length")
    if length and length.isdigit() and int(length) > MAX_BODY_BYTES:
        return _err(413, "body larger than 32 MiB")
    raw_body = await request.body()
    if len(raw_body) > MAX_BODY_BYTES:
        return _err(413, "body larger than 32 MiB")
    try:
        body = json.loads(raw_body)
    except (ValueError, UnicodeDecodeError):
        return _err(400, "invalid JSON")
    if not isinstance(body, dict):
        return _err(400, "body must be a JSON object")
    model = body.get("model", "trained")
    if model not in ("trained", "baseline"):
        return _err(400, 'model must be "trained" or "baseline"')
    if model not in worker.engines:
        return _err(400, f'model "{model}" is not loaded on this server (MODELS={",".join(MODELS)})')
    b64 = body.get("image_b64")
    if not isinstance(b64, str) or not b64:
        return _err(400, "image_b64 is required")
    image = await asyncio.to_thread(_decode_image, b64)
    if image is None:
        return _err(400, "image_b64 is not a readable image")
    if not (worker.ready.is_set() and worker.error is None and worker.is_alive()):
        return _err(503, "model worker is not running")

    job = Job(model, image, asyncio.get_running_loop(), request_id)
    worker.jobs.put(job)
    try:
        out, batch_size, t_start = await job.future
    except Exception as exc:
        return _err(500, f"inference failed: {type(exc).__name__}")
    return JSONResponse(
        out,
        headers={
            "X-Model": model,
            "X-Batch-Size": str(batch_size),
            "X-Queue-Ms": f"{(t_start - job.t_enqueue) * 1000:.2f}",
            "X-Served-By": f"gpu{GPU_LABEL}:{PORT}",
        },
    )


@app.exception_handler(404)
async def not_found(_request: Request, _exc):
    return _err(404, "not found")


if __name__ == "__main__":
    uvicorn.run(
        app,
        host=HOST,
        port=PORT,
        workers=1,  # one process = one inference thread; start.sh starts several processes per GPU
        log_config=LOG_CONFIG,
        access_log=False,  # NGINX writes the access log (request_id · upstream · times)
        timeout_keep_alive=75,  # longer than NGINX's upstream keepalive_timeout (60s) -> no reset races
        limit_concurrency=None,
    )
