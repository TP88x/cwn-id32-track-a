"""RoadCount · ai/eval/test_eval.py · B11 · run: python3 -m pytest -q ai/eval/test_eval.py

A fake NGINX on 127.0.0.1 returns X-Request-Id / X-Upstream like the real one, so the whole flow
(ORDER · 4 in flight · no retry · schema · answer from raw · val truth · check) runs without a GPU.
"""

from __future__ import annotations

import base64
import csv
import hashlib
import json
import sys
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import eval_quality as eq  # noqa: E402
import metrics  # noqa: E402

KEY = "test-key-not-real"


# ───────────────────────── metrics (problem 01 section 6) ─────────────────────────


def test_hand_example_section6():
    m = metrics.selftest()
    assert (m["status_agreement"], m["wape_car"], m["wape_bus"], m["wape_truck"]) == (50.0, 7.5, 0.0, 9.1)
    assert m["n"] == 4 and m["matched"] == 2


def test_status_edges_r1_r3():
    s = metrics.status_of
    assert [s(15, 0, 0), s(16, 0, 0), s(17, 0, 0)] == ["OK", "WARN", "WARN"]
    assert [s(30, 0, 0), s(31, 0, 0), s(32, 0, 0)] == ["WARN", "ALERT", "ALERT"]
    assert [s(7, 3, 0), s(6, 4, 0), s(5, 5, 0)] == ["OK", "OK", "WARN"]
    assert [s(9, 0, 7), s(8, 0, 8), s(7, 0, 9)] == ["WARN", "ALERT", "ALERT"]
    assert s(0, 0, 0) == "OK"


def test_null_answer_counts_as_wrong_and_zero():
    m = metrics.compute([(None, {"car": 0, "bus": 0, "truck": 0}), (None, {"car": 4, "bus": 0, "truck": 0})])
    assert m["status_agreement"] == 0.0  # even when truth is all zero, null is a mismatch
    assert m["wape_car"] == 100.0 and m["wape_bus"] is None


def test_round_half_up():
    assert metrics.round1(1, 8) == 12.5 and metrics.round1(49, 400) == 12.3  # 12.25 -> 12.3
    assert metrics.round1(1, 11) == 9.1


def test_count_from_raw_threshold_inclusive():
    boxes = [{"cls": "car", "conf": 0.25}, {"cls": "car", "conf": 0.2499}, {"cls": "truck", "conf": 0.9},
             {"cls": "bus", "conf": 0.1}]
    assert metrics.count_from_raw(boxes, 0.25) == {"car": 1, "bus": 0, "truck": 1}


def test_order_formula():
    ids = ["a", "b", "c", "d"]
    want = sorted(ids, key=lambda i: hashlib.sha256(f"2cab5tp5zu17:{i}".encode()).hexdigest())
    assert eq.order_of(ids) == want
    assert eq.SEED == 1980126940


def test_refuses_non_loopback():
    with pytest.raises(SystemExit):
        eq.check_local_url("http://203.0.113.7:8080/v1/detect")
    assert eq.check_local_url("http://127.0.0.1:8080/v1/detect")[1] == 8080


# ───────────────────────── fake NGINX ─────────────────────────


class FakeNginx(BaseHTTPRequestHandler):
    calls: dict = {}
    lock = threading.Lock()
    in_flight = 0
    max_in_flight = 0

    def log_message(self, *a):  # quiet
        pass

    def do_POST(self):
        cls = type(self)
        with cls.lock:
            cls.in_flight += 1
            cls.max_in_flight = max(cls.max_in_flight, cls.in_flight)
        try:
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            item = self.headers.get("X-Item-Id")
            with cls.lock:
                cls.calls[(item, body["model"])] = cls.calls.get((item, body["model"]), 0) + 1
            rid = uuid.uuid4().hex
            if self.headers.get("Authorization") != f"Bearer {KEY}":
                return self._send(401, {"error": "no key"}, rid)
            img = base64.b64decode(body["image_b64"])
            if b"FAIL" in img:
                return self._send(502, {"error": "bad gateway"}, rid)
            if b"GARBAGE" in img:
                return self._send(200, None, rid, raw_body=b"not json")
            n = img.count(b"C")
            boxes = [{"cls": "car", "conf": 0.9, "xyxy": [0, 0, 1, 1]} for _ in range(n)]
            boxes.append({"cls": "truck", "conf": 0.12, "xyxy": [1, 1, 2, 2]})  # below threshold 0.25
            if body["model"] == "trained":
                boxes.append({"cls": "bus", "conf": 0.5, "xyxy": [2, 2, 3, 3]})
            self._send(200, {"boxes": boxes, "conf_threshold": 0.25, "imgsz": 640,
                             "answer": {"car": 999, "bus": 0, "truck": 0}}, rid)  # server answer is ignored
        finally:
            with cls.lock:
                cls.in_flight -= 1

    def _send(self, status, obj, rid, raw_body=None):
        import time
        time.sleep(0.02)
        data = raw_body if raw_body is not None else json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Request-Id", rid)
        self.send_header("X-Upstream", "127.0.0.1:8201")
        self.end_headers()
        self.wfile.write(data)


@pytest.fixture()
def nginx():
    FakeNginx.calls = {}
    FakeNginx.max_in_flight = 0
    srv = ThreadingHTTPServer(("127.0.0.1", 0), FakeNginx)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{srv.server_address[1]}/v1/detect"
    srv.shutdown()


def _hidden_set(tmp: Path, n: int = 12) -> Path:
    d = tmp / "hidden_eval"
    d.mkdir()
    rows = []
    for i in range(n):
        iid = f"{i:08x}"
        content = b"\xff\xd8" + b"C" * i + (b"FAIL" if i == 3 else b"") + (b"GARBAGE" if i == 5 else b"")
        (d / f"{iid}.jpg").write_bytes(content)
        rows.append({"id": iid, "sha256": hashlib.sha256(content).hexdigest()})
    with open(d / "manifest.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["id", "sha256"])
        w.writeheader()
        w.writerows(rows)
    return d


def _base_args(tmp: Path, url: str) -> list[str]:
    return ["--url", url, "--key-file", str(tmp / "nokey"), "--hidden-dir", str(tmp / "hidden_eval"),
            "--out-dir", str(tmp / "quality"), "--data", str(tmp / "data"), "--split", str(tmp / "split.json"),
            "--val-out", str(tmp / "val_predictions.jsonl"), "--train-config", str(tmp / "train-config.json")]


def test_hidden_run_end_to_end(tmp_path, nginx, monkeypatch):
    monkeypatch.setenv("AI_API_KEY", KEY)
    monkeypatch.setattr(eq, "HW", tmp_path)
    _hidden_set(tmp_path)
    (tmp_path / "train-config.json").write_text(json.dumps({"conf_threshold": 0.25, "image_size": 640}))
    assert eq.main([*_base_args(tmp_path, nginx), "hidden"]) == 0

    ids = [r["id"] for r in csv.DictReader(open(tmp_path / "hidden_eval" / "manifest.csv"))]
    q = tmp_path / "quality"
    assert (q / "manifest.csv").read_bytes() == (tmp_path / "hidden_eval" / "manifest.csv").read_bytes()
    for model, name in (("baseline", "baseline_predictions.jsonl"), ("trained", "predictions.jsonl")):
        lines = [json.loads(x) for x in (q / name).read_text().splitlines()]
        assert [ln["id"] for ln in lines] == eq.order_of(ids)  # one line per id, in ORDER
        assert all(list(ln) == [*eq.LINE_KEYS] for ln in lines)  # schema keys, truth absent
        for ln in lines:
            assert ln["tag"] == "hw-32a-2cab5t" and ln["model"] == model
            assert eq.REQUEST_ID_RE.match(ln["request_id"]) and ln["x_upstream"] == "127.0.0.1:8201"
            assert eq.ISO_MS_RE.match(ln["t_send"]) and eq.ISO_MS_RE.match(ln["t_recv"])
            i = int(ln["id"], 16)
            if i == 3:
                assert ln["status"] == 502 and ln["answer"] is None and ln["error"].startswith("HTTP 502")
            elif i == 5:
                assert ln["status"] == 200 and ln["answer"] is None and "unparsable" in ln["error"]
            else:
                assert ln["error"] is None and set(ln["raw"]) == {"boxes", "conf_threshold", "imgsz"}
                want = {"car": i, "bus": 1 if model == "trained" else 0, "truck": 0}
                assert ln["answer"] == want  # recounted from raw, not the server's 999
        # every item sent exactly once (no retry, even after the 502)
        assert all(FakeNginx.calls[(iid, model)] == 1 for iid in ids)
    assert FakeNginx.max_in_flight <= 4
    assert eq.main([*_base_args(tmp_path, nginx), "check"]) == 0
    # a second run must refuse (README: never re-send)
    with pytest.raises(SystemExit):
        eq.main([*_base_args(tmp_path, nginx), "hidden"])


def test_check_catches_tampered_answer(tmp_path, nginx, monkeypatch):
    monkeypatch.setenv("AI_API_KEY", KEY)
    monkeypatch.setattr(eq, "HW", tmp_path)
    _hidden_set(tmp_path, 6)
    assert eq.main([*_base_args(tmp_path, nginx), "hidden"]) == 0
    p = tmp_path / "quality" / "predictions.jsonl"
    lines = p.read_text().splitlines()
    ln = json.loads(lines[0])
    if ln["answer"] is None:
        ln = json.loads(lines[1])
        idx = 1
    else:
        idx = 0
    ln["answer"]["car"] += 1
    lines[idx] = json.dumps(ln)
    p.write_text("\n".join(lines[:-1]) + "\n")  # also drop the last line
    assert eq.main([*_base_args(tmp_path, nginx), "check"]) == 1


def test_val_run_with_truth(tmp_path, nginx, monkeypatch):
    monkeypatch.setenv("AI_API_KEY", KEY)
    monkeypatch.setattr(eq, "HW", tmp_path)
    data = tmp_path / "data"
    (data / "images" / "val").mkdir(parents=True)
    (data / "labels" / "val").mkdir(parents=True)
    split, idx = [], []
    for i in range(8):
        iid = f"val_{i:04d}"
        content = b"\x89PNG" + b"C" * (i * 3)
        (data / "images" / "val" / f"{iid}.png").write_bytes(content)
        truth = (i * 3, 0, 0)
        (data / "labels" / "val" / f"{iid}.txt").write_text("".join("0 0.5 0.5 0.1 0.1\n" for _ in range(truth[0])))
        split.append({"id": iid, "sha256": hashlib.sha256(content).hexdigest()})
        idx.append({"tag": eq.TAG, "id": iid, "split": "val", "car": truth[0], "bus": 0, "truck": 0, "status": ""})
    (tmp_path / "split.json").write_text(json.dumps({"train": [], "val": split}))
    with open(data / "index.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(idx[0]))
        w.writeheader()
        w.writerows(idx)
    assert eq.main([*_base_args(tmp_path, nginx), "val"]) == 0
    rows = metrics.read_jsonl(tmp_path / "val_predictions.jsonl")
    assert len(rows) == 16 and {r["model"] for r in rows} == {"baseline", "trained"}
    assert all(r["truth"]["car"] == int(r["id"][-4:]) * 3 for r in rows)
    by = metrics.by_model(rows)
    assert metrics.score_rows(by["baseline"])["status_agreement"] == 100.0  # exact counts
    assert metrics.score_rows(by["baseline"])["wape_car"] == 0.0
    # trained adds one bus per image: status differs where R1/R2 flips
    m = metrics.score_rows(by["trained"])
    assert m["wape_bus"] is None and m["n"] == 8
    assert eq.main([*_base_args(tmp_path, nginx), "check"]) == 0
    assert metrics.main(["score", str(tmp_path / "val_predictions.jsonl")]) == 0
    assert metrics.main(["sweep", str(tmp_path / "val_predictions.jsonl"), "--model", "baseline"]) == 0
