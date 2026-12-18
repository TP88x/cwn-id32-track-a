"""B10 · contract test for ai/serve/server.py (stdlib only · runs against a live server or NGINX in front of it).

    python ai/serve/test_serve.py --url http://127.0.0.1:8101 --key "$AI_API_KEY" --images DIR [--weights yolo11s.pt]

Checks
  T1  /health 200 {"status":"ok","gpu":..,"port":..}
  T2  no key / wrong key -> 401 (body never processed)
  T3  trained + baseline: raw schema of track A (boxes cls/conf/xyxy · conf >= 0.10 · 4 decimals · conf_threshold · imgsz)
      and answer == boxes counted with conf >= conf_threshold (same rule as web/src/lib/dispatcher.ts toAnswer)
  T4  PNG input of the same picture works
  T5  bad requests -> 400 (invalid JSON · no image_b64 · not an image · unknown model)
  T6  burst of concurrent requests -> at least one X-Batch-Size > 1 (micro-batching) and every answer equals
      the answer of the same image sent alone
  T7  (--weights given) boxes of a single request == ultralytics predict() on the same file in this process
"""
from __future__ import annotations

import argparse
import base64
import json
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from pathlib import Path

CLASSES = {"car", "bus", "truck"}
FAILS: list[str] = []


def check(name: str, cond: bool, detail: str = "") -> None:
    print(f"{'PASS' if cond else 'FAIL'}  {name}{('  · ' + detail) if detail else ''}")
    if not cond:
        FAILS.append(name)


def post(url: str, key: str | None, body: bytes, timeout: float = 120) -> tuple[int, dict, dict]:
    headers = {"Content-Type": "application/json", "X-Item-Name": "test.jpg", "X-Attempt": "1"}
    if key is not None:
        headers["Authorization"] = f"Bearer {key}"
    req = urllib.request.Request(url + "/v1/detect", data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, dict(r.headers), json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            data = json.loads(raw or b"{}")
        except ValueError:
            data = {"_raw": raw[:200].decode("latin-1")}
        return e.code, dict(e.headers), data


def detect(url: str, key: str, data: bytes, model: str = "trained") -> tuple[int, dict, dict]:
    return post(url, key, json.dumps({"image_b64": base64.b64encode(data).decode(), "model": model}).encode())


def schema_errors(raw: dict) -> list[str]:
    errs = []
    if set(raw) - {"boxes", "conf_threshold", "imgsz", "answer"}:
        errs.append(f"unexpected keys {sorted(set(raw) - {'boxes', 'conf_threshold', 'imgsz', 'answer'})}")
    th = raw.get("conf_threshold")
    if not isinstance(th, (int, float)) or not 0.10 <= th <= 0.90:
        errs.append(f"conf_threshold {th!r}")
    if not isinstance(raw.get("imgsz"), int):
        errs.append(f"imgsz {raw.get('imgsz')!r}")
    boxes = raw.get("boxes")
    if not isinstance(boxes, list):
        return errs + ["boxes not a list"]
    for b in boxes:
        if b.get("cls") not in CLASSES:
            errs.append(f"cls {b.get('cls')!r}")
        c = b.get("conf")
        if not isinstance(c, (int, float)) or not 0.10 <= c <= 1 or round(c, 4) != c:
            errs.append(f"conf {c!r}")
        xy = b.get("xyxy")
        if not (isinstance(xy, list) and len(xy) == 4 and xy[0] <= xy[2] and xy[1] <= xy[3]):
            errs.append(f"xyxy {xy!r}")
    if isinstance(th, (int, float)):
        want = {c: sum(1 for b in boxes if b.get("cls") == c and round(b["conf"], 4) >= round(th, 4)) for c in CLASSES}
        if raw.get("answer") != want:
            errs.append(f"answer {raw.get('answer')} != recomputed {want}")
    return errs


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:8101")
    ap.add_argument("--key", required=True)
    ap.add_argument("--images", required=True, help="folder of .jpg/.png test pictures")
    ap.add_argument("--n", type=int, default=12, help="images in the concurrent burst")
    ap.add_argument("--weights", help="weights of the trained model on that server (enables T7)")
    ap.add_argument("--no-baseline", action="store_true", help="server runs with MODELS=trained")
    a = ap.parse_args()
    url = a.url.rstrip("/")
    imgs = sorted(p for p in Path(a.images).iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png"))[: max(a.n, 1)]
    if not imgs:
        print("no images", file=sys.stderr)
        return 2
    first = imgs[0].read_bytes()

    # T1
    try:
        with urllib.request.urlopen(url + "/health", timeout=10) as r:
            h = json.loads(r.read())
            check("T1 health", r.status == 200 and h.get("status") == "ok" and "gpu" in h and "port" in h, json.dumps(
                {k: h.get(k) for k in ("status", "gpu", "port", "max_batch", "conf_threshold", "imgsz")}))
    except Exception as exc:  # NGINX in front has no /health
        print(f"SKIP  T1 health ({exc})")

    # T2
    body = json.dumps({"image_b64": base64.b64encode(first).decode(), "model": "trained"}).encode()
    check("T2 no key -> 401", post(url, None, body)[0] == 401)
    check("T2 wrong key -> 401", post(url, a.key + "x", body)[0] == 401)

    # T3
    singles: dict[str, dict] = {}
    for model in ["trained"] + ([] if a.no_baseline else ["baseline"]):
        st, hd, raw = detect(url, a.key, first, model)
        errs = schema_errors(raw) if st == 200 else [f"HTTP {st} {raw}"]
        check(f"T3 {model} raw schema + answer", not errs,
              "; ".join(errs[:3]) or f"{len(raw['boxes'])} boxes · answer {raw['answer']} · X-Upstream {hd.get('X-Upstream') or hd.get('x-upstream')}")
        singles[model] = raw

    # T4 PNG of the same picture
    try:
        import cv2  # noqa: PLC0415

        im = cv2.imread(str(imgs[0]))
        ok, png = cv2.imencode(".png", im)
        st, _, raw = detect(url, a.key, png.tobytes())
        check("T4 PNG input", st == 200 and not schema_errors(raw), f"answer {raw.get('answer')}")
    except ImportError:
        print("SKIP  T4 (no cv2)")

    # T5
    check("T5 invalid JSON -> 400", post(url, a.key, b"{not json")[0] == 400)
    check("T5 no image_b64 -> 400", post(url, a.key, b'{"model":"trained"}')[0] == 400)
    check("T5 not an image -> 400", detect(url, a.key, b"hello, not a picture")[0] == 400)
    check("T5 unknown model -> 400", detect(url, a.key, first, "yolo-x")[0] == 400)

    # T6 burst: alone first, then all at once
    alone = []
    for p in imgs:
        st, _, raw = detect(url, a.key, p.read_bytes())
        alone.append(raw if st == 200 else None)
    results: list = [None] * len(imgs)

    def fire(i: int, p: Path) -> None:
        results[i] = detect(url, a.key, p.read_bytes())

    threads = [threading.Thread(target=fire, args=(i, p)) for i, p in enumerate(imgs)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    sizes = [int((r[1].get("X-Batch-Size") or r[1].get("x-batch-size") or 0)) for r in results]
    same = all(r[0] == 200 and r[2]["answer"] == al["answer"] for r, al in zip(results, alone) if al)
    check("T6 burst all 200", all(r[0] == 200 for r in results), f"{len(results)} requests")
    check("T6 micro-batching seen (X-Batch-Size > 1)", max(sizes) > 1, f"batch sizes {sizes}")
    check("T6 batched answer == alone answer", same)
    same_boxes = all(r[2]["boxes"] == al["boxes"] for r, al in zip(results, alone) if al)
    print(f"INFO  T6 batched boxes identical to alone: {same_boxes}")

    # T7 direct ultralytics on the same file
    if a.weights:
        from ultralytics import YOLO  # noqa: PLC0415

        raw = singles["trained"]
        m = YOLO(a.weights)
        r = m.predict(str(imgs[0]), imgsz=raw["imgsz"], conf=0.09995, iou=0.7, max_det=300, verbose=False)[0]
        names = m.names
        direct = sorted(
            (names[int(c)], round(float(p), 4))
            for c, p in zip(r.boxes.cls.tolist(), r.boxes.conf.tolist())
            if names[int(c)] in CLASSES and round(float(p), 4) >= 0.10
        )
        served = sorted((b["cls"], b["conf"]) for b in raw["boxes"])
        check("T7 served boxes == ultralytics predict()", direct == served, f"{len(served)} boxes")

    print(f"\n{'ALL PASS' if not FAILS else 'FAILED: ' + ', '.join(FAILS)}")
    return 0 if not FAILS else 1


if __name__ == "__main__":
    sys.exit(main())
