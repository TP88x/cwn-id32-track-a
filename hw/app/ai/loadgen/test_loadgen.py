#!/usr/bin/env python3
"""RoadCount · ai/loadgen/test_loadgen.py · B12 · unit tests (stdlib unittest; pytest also collects them).

    python3 ai/loadgen/test_loadgen.py -v

The end-to-end test with real NGINX + mock-ai is ai/loadgen/mock_e2e.sh.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import loadgen as lg  # noqa: E402
import summarize  # noqa: E402

T0 = lg.parse_ms("2026-12-20T08:00:00.000Z")


def rec(cfg="c1", n=1, run=1, start=T0, t=0, lat=10, status=200, level_start=None, rid=None, up="127.0.0.1:8101"):
    ls = T0 if level_start is None else level_start
    ts = start + t
    return {
        "tag": lg.TAG, "config": cfg, "n": n, "run": run, "user": 0, "item_id": "x",
        "level_start": lg.iso_ms(ls), "t_start": lg.iso_ms(ts), "t_first": lg.iso_ms(ts + lat),
        "t_end": None if lat is None else lg.iso_ms(ts + lat), "latency_ms": lat, "status": status,
        "request_id": rid, "x_upstream": up, "error": None if status == 200 else f"http {status}",
    }


class Identity(unittest.TestCase):
    def test_seed(self):
        self.assertEqual(lg.SEED, 1980126940)
        self.assertEqual(lg.TAG, "hw-32a-2cab5t")

    def test_order_formula(self):
        ids = [f"id{i:03d}" for i in range(50)]
        want = sorted(ids, key=lambda i: hashlib.sha256(f"2cab5tp5zu17:{i}".encode()).hexdigest())
        self.assertEqual(lg.make_order(ids), want)
        self.assertEqual(lg.make_order(list(reversed(ids))), want)

    def test_item_for_wraps(self):
        order = ["a", "b", "c"]
        self.assertEqual([lg.item_for(order, 0, j) for j in range(4)], ["a", "b", "c", "a"])
        self.assertEqual(lg.item_for(order, 2, 2), "b")  # ORDER[(2+2) % 3]


class Time(unittest.TestCase):
    def test_roundtrip(self):
        for s in ("2026-12-20T08:15:30.123Z", "2026-12-20T08:15:30.000Z", "2026-12-31T23:59:59.999Z"):
            self.assertEqual(lg.iso_ms(lg.parse_ms(s)), s)
        self.assertEqual(lg.parse_ms("2026-12-20T08:15:30.123Z") - lg.parse_ms("2026-12-20T08:15:29.999Z"), 124)
        self.assertIsNone(lg.parse_ms(None))


class Stats(unittest.TestCase):
    def test_nearest_rank_readme_example(self):
        xs = list(range(1, 21))  # 20 values -> p95 = 19th value, p5 = 1st value
        self.assertEqual(lg.nearest_rank(xs, 0.95), 19)
        self.assertEqual(lg.nearest_rank(xs, 0.05), 1)
        self.assertIsNone(lg.nearest_rank([], 0.95))
        self.assertEqual(lg.nearest_rank([7], 0.95), 7)

    def test_window_edges(self):
        recs = [rec(t=9_999), rec(t=10_000), rec(t=69_999, lat=900), rec(t=70_000), rec(t=-1)]
        st = lg.level_stats(recs, T0)
        self.assertEqual(st["requests"], 2)  # only 10.000 s and 69.999 s are inside [10 s, 70 s)
        self.assertEqual(st["sent_total"], 5)
        self.assertEqual(st["p95_ms"], 900)  # the request that ends after the window still counts
        self.assertFalse(st["pass"])  # 900 > 500
        self.assertAlmostEqual(st["throughput_rps"], 2 / 60, places=4)

    def test_error_rate_must_be_below_one_percent(self):
        ok = [rec(t=10_000 + i) for i in range(99)]
        st = lg.level_stats(ok + [rec(t=20_000, status=502)], T0)
        self.assertEqual((st["requests"], st["errors"]), (100, 1))
        self.assertEqual(st["error_rate_pct"], 1.0)
        self.assertFalse(st["pass"])  # 1 % is not < 1 %
        st = lg.level_stats(ok + [rec(t=10_000 + 99 + i) for i in range(2)] + [rec(t=20_000, status=0)], T0)
        self.assertEqual(st["requests"], 102)
        self.assertTrue(st["pass"])  # 1/102 < 1 %
        self.assertEqual(st["throughput_rps"], round(101 / 60, 4))

    def test_errors_do_not_enter_p95(self):
        recs = [rec(t=10_000 + i, lat=10) for i in range(200)] + [rec(t=30_000, lat=59_000, status=504)]
        st = lg.level_stats(recs, T0)
        self.assertEqual(st["p95_ms"], 10)
        self.assertEqual(st["errors"], 1)
        self.assertTrue(st["pass"])

    def test_no_success_is_a_fail(self):
        self.assertFalse(lg.level_stats([], T0)["pass"])
        self.assertFalse(lg.level_stats([rec(t=10_000, status=502)], T0)["pass"])

    def test_capacity_uses_first_run(self):
        runs = {}
        b = T0
        for n, run, lat in ((1, 1, 10), (2, 1, 900), (2, 2, 10), (4, 1, 10), (8, 1, 900), (16, 1, 900)):
            ls = b + 100_000 * len(runs)
            runs[("c1", n, run)] = {"level_start": ls,
                                    "records": [rec(n=n, run=run, start=ls, t=10_000 + i, lat=lat, level_start=ls)
                                                for i in range(20)]}
        cap, rows = lg.capacity_of("c1", runs)
        self.assertEqual(cap, 4)  # run 2 of n=2 passed but run 1 counts; n=4 passed
        self.assertEqual([(r["n"], r["run"], r["pass"]) for r in rows],
                         [(1, 1, True), (2, 1, False), (2, 2, True), (4, 1, True), (8, 1, False), (16, 1, False)])

    def test_upstream_group(self):
        self.assertEqual(lg.upstream_group("127.0.0.1:8103"), "gpu0")
        self.assertEqual(lg.upstream_group("127.0.0.1:8201, 127.0.0.1:8102"), "gpu0")  # retried, 8102 answered
        self.assertEqual(lg.upstream_group(None), "none")


class Failover(unittest.TestCase):
    def test_buckets(self):
        stop = T0 + 30_005
        recs = [
            rec(cfg="failover", t=0, lat=5),  # [0,30)
            rec(cfg="failover", t=29_000, lat=500),  # ended 29.5 s, before the stop -> [0,30)
            rec(cfg="failover", t=29_900, lat=600, status=502),  # in flight at the stop -> [30,40)
            rec(cfg="failover", t=30_000, lat=5),  # [30,40)
            rec(cfg="failover", t=39_999, lat=5, status=0),  # [30,40)
            rec(cfg="failover", t=40_000, lat=5),  # [40,90)
            rec(cfg="failover", t=89_999, lat=5),  # [40,90)
        ]
        fc = lg.failover_counts(recs, T0, stop)
        self.assertEqual((fc["requests_0_30"], fc["requests_30_40"], fc["requests_40_90"]), (2, 3, 2))
        self.assertEqual((fc["errors_0_30"], fc["errors_30_40"], fc["errors_40_90"]), (0, 2, 0))
        self.assertTrue(fc["pass"])
        fc = lg.failover_counts(recs + [rec(cfg="failover", t=45_000, status=502)], T0, stop)
        self.assertEqual(fc["errors_40_90"], 1)
        self.assertFalse(fc["pass"])

    def test_scaled(self):
        fc = lg.failover_counts([rec(cfg="failover", t=8_000)], T0, T0 + 6_000, scale=0.2)  # edges 0/6/8/18 s
        self.assertEqual(fc["requests_40_90"], 1)


class Summary(unittest.TestCase):
    def test_summary_and_nginx_check(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            recs = [rec(t=10_000 + i * 10, rid=f"{i:032x}") for i in range(30)]
            fo_t0 = T0 + 1_000_000
            recs += [rec(cfg="failover", n=4, start=fo_t0, level_start=fo_t0, t=i * 3000, rid=f"f{i:031x}",
                         up="127.0.0.1:8201") for i in range(30)]
            (d / lg.RAW_NAME).write_text("".join(json.dumps(r) + "\n" for r in recs))
            (d / lg.TIMELINE_NAME).write_text(json.dumps(
                {"t0_utc": lg.iso_ms(fo_t0), "stop_utc": lg.iso_ms(fo_t0 + 30_010)}))
            lines = []
            for r in recs:
                te = lg.parse_ms(r["t_end"]) / 1000
                lines.append(f"{r['request_id']}|{te:.3f}|{r['x_upstream']}|0.010|0.010|200|POST|/v1/detect|{lg.TAG}")
            lines.append(f"{'e' * 32}|{T0 / 1000:.3f}|-|-|0.000|401|POST|/v1/detect|{lg.TAG}")
            (d / "nginx_access.log").write_text("\n".join(lines) + "\n")
            out, warnings = summarize.summarize(d / lg.RAW_NAME, d / lg.TIMELINE_NAME, 10, 60, 500, 1.0)
            self.assertEqual(out["c1"]["capacity"], 1)
            self.assertEqual(out["c1"]["levels"][0]["requests"], 30)
            self.assertEqual(out["c2"]["capacity"], 0)
            self.assertEqual(out["failover"]["n_users"], 4)
            self.assertEqual(out["failover"]["requests_0_30"] + out["failover"]["requests_30_40"]
                             + out["failover"]["requests_40_90"], 30)
            self.assertTrue(out["failover"]["pass"])
            chk = summarize.nginx_check(d / lg.RAW_NAME, d / "nginx_access.log")
            self.assertTrue(chk["k7_ok"], chk)
            self.assertEqual(chk["with_request_id"], 60)
            # one record that NGINX never saw -> K7 fails
            with open(d / lg.RAW_NAME, "a") as f:
                f.write(json.dumps(rec(t=20_000, rid="9" * 32)) + "\n")
            chk = summarize.nginx_check(d / lg.RAW_NAME, d / "nginx_access.log")
            self.assertEqual(chk["missing_in_log"], 1)
            self.assertFalse(chk["k7_ok"])


class HttpClient(unittest.TestCase):
    """send_one against a tiny local server: keep-alive reuse, chunked, Connection: close, 502, timeout, refused."""

    def test_client(self):
        asyncio.run(self._run())

    async def _run(self):
        conns = []

        async def handle(reader, writer):
            conns.append(1)
            try:
                while True:
                    head = await reader.readuntil(b"\r\n\r\n")
                    length = int([ln.split(b":")[1] for ln in head.split(b"\r\n")
                                  if ln.lower().startswith(b"content-length")][0])
                    body = json.loads(await reader.readexactly(length))
                    mode = body["mode"]
                    if mode == "slow":
                        await asyncio.sleep(2)
                    if mode == "chunked":
                        writer.write(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nX-Request-Id: " + b"c" * 32 +
                                     b"\r\nX-Upstream: 127.0.0.1:8201\r\n\r\n5\r\nhello\r\n0\r\n\r\n")
                    elif mode == "close":
                        writer.write(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\nX-Request-Id: "
                                     + b"d" * 32 + b"\r\n\r\n{}")
                        await writer.drain()
                        writer.close()
                        return
                    elif mode == "502":
                        writer.write(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 3\r\nX-Request-Id: " + b"e" * 32 +
                                     b"\r\nX-Upstream: 127.0.0.1:8201, 127.0.0.1:8101\r\n\r\nbad")
                    else:
                        writer.write(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nX-Request-Id: " + b"a" * 32 +
                                     b"\r\nX-Upstream: 127.0.0.1:8101\r\n\r\n{}")
                    await writer.drain()
            except (asyncio.IncompleteReadError, ConnectionError):
                pass
            finally:
                writer.close()

        server = await asyncio.start_server(handle, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        target = lg.Target(f"http://127.0.0.1:{port}/v1/detect")

        def req(mode):
            body = json.dumps({"mode": mode}).encode()
            head = (f"POST /v1/detect HTTP/1.1\r\nHost: x\r\nContent-Length: {len(body)}\r\n\r\n").encode()
            return head, body

        conn = lg.Conn()
        r1 = await lg.send_one(conn, target, *req("ok"), lg.now_ms(), 5)
        r2 = await lg.send_one(conn, target, *req("chunked"), lg.now_ms(), 5)
        self.assertEqual((r1["status"], r1["error"], r1["request_id"], r1["x_upstream"]),
                         (200, None, "a" * 32, "127.0.0.1:8101"))
        self.assertEqual((r2["status"], r2["request_id"], r2["x_upstream"]), (200, "c" * 32, "127.0.0.1:8201"))
        self.assertEqual(len(conns), 1)  # keep-alive: one connection for both
        r3 = await lg.send_one(conn, target, *req("close"), lg.now_ms(), 5)
        self.assertEqual(r3["status"], 200)
        self.assertIsNone(conn.writer)  # Connection: close -> dropped
        r4 = await lg.send_one(conn, target, *req("502"), lg.now_ms(), 5)
        self.assertEqual((r4["status"], r4["error"], r4["x_upstream"]),
                         (502, "http 502", "127.0.0.1:8201, 127.0.0.1:8101"))
        self.assertEqual(len(conns), 2)
        t = lg.now_ms()
        r5 = await lg.send_one(conn, target, *req("slow"), t, 0.3)
        self.assertEqual(r5["status"], 0)
        self.assertTrue(r5["error"].startswith("timeout"))
        self.assertIsNone(r5["t_first"])
        self.assertGreaterEqual(r5["t_end"] - t, 300)
        self.assertIsNone(conn.writer)
        server.close()
        await server.wait_closed()
        r6 = await lg.send_one(lg.Conn(), target, *req("ok"), lg.now_ms(), 2)
        self.assertEqual(r6["status"], 0)
        self.assertIn("connect", r6["error"])
        rec6 = lg.make_record("c1", 1, 1, 0, "x", T0, lg.now_ms(), r6)
        self.assertEqual((rec6["request_id"], rec6["x_upstream"], rec6["t_first"]), (None, None, None))
        self.assertIsNotNone(rec6["t_end"])


if __name__ == "__main__":
    unittest.main()
