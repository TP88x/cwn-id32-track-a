#!/usr/bin/env python3
"""RoadCount · ai/loadgen/failover.py · B12 · Failover test on config c3 (README "การวัด Serving" -> Failover).

Run ON THE RENTED NODE after the c3 ladder, with config c3 still up (start.sh c3 + start.sh nginx c3):

    echo failover > ~/hw/PHASE
    python3 ai/loadgen/failover.py            # N_f from the c3 capacity in loadgen_raw.jsonl
    python3 ai/loadgen/summarize.py

What it does (README table):
    users     N_f = max(1, floor(capacity of c3 x 0.5)) closed-loop users, think time 0, same ORDER rule as the ladder
    time      90 s, no warm-up; second 0 = t0 = when the users start (= level_start of the records)
    stop      at second 30 every process of GPU group 1 (ports 8201-8204 that answered /health before t0) is stopped:
              by default `bash ai/serve/start.sh stop <port>` for every port AT THE SAME TIME (B10's script:
              SIGTERM, then SIGKILL after 5 s) · they stay down until the 90 s are over
    restart   after the 90 s (and after the last in-flight request) `bash ai/serve/start.sh start <ports>`
              (--no-restart to skip)
    records   appended to loadgen_raw.jsonl with config "failover", n = N_f (one line per request, as in loadgen.py)
    timeline  failover_timeline.json: tag · t0_utc · stop_utc · restart_utc · stopped_upstreams · n_users (+ details);
              written right after the stop and again after the restart
    checks    errors by t_start in [0,30) · [30,40) · [40,90) (pass = 0 errors in [40,90)) and whether
              nginx_error.log has a line about a stopped upstream within 10 s after stop_utc (K11)
"""
from __future__ import annotations

import argparse
import asyncio
import calendar
import json
import math
import os
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import loadgen as lg  # noqa: E402

SRC = "failover"


def write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    os.replace(tmp, path)


async def port_open(port: int, timeout: float = 0.5) -> bool:
    try:
        _, w = await asyncio.wait_for(asyncio.open_connection("127.0.0.1", port), timeout)
        w.close()
        return True
    except (OSError, asyncio.TimeoutError):
        return False


async def run_cmd(cmd: str) -> tuple[int, str]:
    proc = await asyncio.create_subprocess_shell(cmd, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
    out, _ = await proc.communicate()
    return proc.returncode, out.decode("utf-8", "replace").strip()


def error_log_check(path: Path, stop_ms: int, addrs: list[str], tz: str) -> dict:
    """K11: a line of nginx_error.log that names a stopped upstream within 10 s after the stop (1 s slack because
    error_log has whole seconds). NGINX writes the local time of the node (Vast.ai nodes run in UTC)."""
    res = {"error_log": str(path), "found": False, "lines_in_window": 0, "first_line": None}
    if not path.exists():
        res["note"] = "file not found"
        return res
    pat = re.compile(r"^(\d{4}/\d{2}/\d{2} \d{2}:\d{2}:\d{2}) \[(\w+)\]")
    lo, hi = stop_ms - 1000, stop_ms + 10_000
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            m = pat.match(line)
            if not m or not any(a in line for a in addrs):
                continue
            dt = datetime.strptime(m.group(1), "%Y/%m/%d %H:%M:%S")
            sec = (calendar.timegm(dt.timetuple()) if tz == "utc" else time.mktime(dt.timetuple()))
            ms = int(sec * 1000)
            if lo <= ms <= hi:
                res["lines_in_window"] += 1
                if not res["found"]:
                    res["found"] = True
                    res["first_line"] = line.strip()[:300]
                    res["first_offset_s"] = round((ms - stop_ms) / 1000, 3)
    return res


def n_users_from_capacity(raw: Path, warmup: float, measure: float) -> tuple[int | None, int]:
    runs = lg.group_runs(r for r in lg.read_raw(raw) if r.get("config") == "c3")
    if not runs:
        return None, 1
    cap, _ = lg.capacity_of("c3", runs, warmup_s=warmup, measure_s=measure)
    return cap, max(1, math.floor(cap * 0.5))


async def run_failover(args, target, items, sink, n_users: int, run: int, gpu1_ports: list[int],
                       gpu1_up: list[int], timeline: dict, timeline_path: Path) -> tuple[int, list[dict], dict]:
    scale = args.time_scale
    stop_after_ms = int(round(lg.FAILOVER_STOP_S * scale * 1000))
    addrs = [f"127.0.0.1:{p}" for p in gpu1_up]

    async def stopper(level_start: int) -> dict:
        timeline["t0_utc"] = lg.iso_ms(level_start)  # t0 = the moment the users start
        write_json(timeline_path, timeline)
        await asyncio.sleep(max(0.0, (level_start + stop_after_ms - lg.now_ms()) / 1000))
        if "{port}" in args.stop_cmd:
            cmds = [args.stop_cmd.format(port=p, ports=" ".join(map(str, gpu1_ports)), start_sh=args.start_sh)
                    for p in gpu1_ports]
        else:
            cmds = [args.stop_cmd.format(ports=" ".join(map(str, gpu1_ports)), start_sh=args.start_sh)]
        stop_ms = lg.now_ms()
        tasks = [asyncio.create_task(run_cmd(c)) for c in cmds]  # every port gets its signal at the same moment
        timeline.update(stop_utc=lg.iso_ms(stop_ms), stop_offset_s=round((stop_ms - level_start) / 1000, 3),
                        stopped_upstreams=addrs, stop_cmd=cmds)
        write_json(timeline_path, timeline)
        lg.log("stop", src=SRC, stop_utc=timeline["stop_utc"], offset_s=timeline["stop_offset_s"], cmds=cmds)
        results = await asyncio.gather(*tasks)
        done_ms = lg.now_ms()
        still = [p for p in gpu1_ports if await port_open(p)]
        timeline.update(stop_done_utc=lg.iso_ms(done_ms),
                        stop_exit_codes=[rc for rc, _ in results],
                        stop_output=" | ".join(o for _, o in results if o)[-2000:],
                        still_up_after_stop=[f"127.0.0.1:{p}" for p in still])
        write_json(timeline_path, timeline)
        lg.log("stopped", src=SRC, done_utc=timeline["stop_done_utc"], took_ms=done_ms - stop_ms,
               exit_codes=timeline["stop_exit_codes"], still_up=timeline["still_up_after_stop"])
        if still:
            lg.log("warn", src=SRC, msg=f"ports still accept connections after the stop: {still}")
        return {"stop_ms": stop_ms}

    return await lg.run_level(
        config="failover", n=n_users, run=run, duration_s=lg.FAILOVER_DURATION_S * scale, target=target,
        items=items, sink=sink, timeout_s=args.timeout, side_task=stopper,
    )


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], formatter_class=argparse.RawDescriptionHelpFormatter)
    lg.common_args(p)
    p.add_argument("--n-users", type=int, default=None, help="override N_f (default max(1, floor(c3 capacity x 0.5)))")
    p.add_argument("--warmup", type=float, default=lg.WARMUP_S, help="window used to recompute the c3 capacity")
    p.add_argument("--measure", type=float, default=lg.MEASURE_S, help="window used to recompute the c3 capacity")
    p.add_argument("--gpu1-ports", default=None, help="GPU 1 ports to stop (default 8201,8202,8203,8204)")
    p.add_argument("--start-sh", type=Path, default=lg.START_SH)
    p.add_argument("--stop-cmd", default="bash {start_sh} stop {port}",
                   help="shell template; with {port} it runs once per port in parallel, else once with {ports}")
    p.add_argument("--restart-cmd", default="bash {start_sh} start {ports}", help="shell template ({ports})")
    p.add_argument("--no-restart", action="store_true", help="leave GPU 1 down after the test")
    p.add_argument("--nginx-error-log", type=Path, default=None, help="default <out-dir>/nginx_error.log")
    p.add_argument("--nginx-tz", choices=("local", "utc"), default="local", help="time zone of error_log lines")
    p.add_argument("--time-scale", type=float, default=1.0, help="90 s / 30 s x this (mock tests only)")
    args = p.parse_args(argv)

    out_dir: Path = args.out_dir
    raw = out_dir / lg.RAW_NAME
    timeline_path = out_dir / lg.TIMELINE_NAME
    if args.time_scale != 1.0 and lg.is_real_results(out_dir) and not args.force:
        lg.die("--time-scale is for mock tests: use --out-dir outside ~/hw/results", SRC)
    if not args.no_phase_check:
        lg.check_phase("failover", SRC)

    cap, n_rule = n_users_from_capacity(raw, args.warmup, args.measure)
    if args.n_users is not None:
        n_users = args.n_users
        if cap is not None and n_users != n_rule:
            lg.log("warn", src=SRC, msg=f"--n-users {n_users} but the README rule gives {n_rule} (c3 capacity {cap})")
    elif cap is None:
        lg.die(f"no c3 records in {raw}: run the c3 ladder first, or pass --n-users", SRC)
    else:
        n_users = n_rule
    if n_users < 1:
        lg.die("n_users must be >= 1", SRC)

    old = lg.run_counter(raw)
    previous = sum(v for (cfg, _), v in old.items() if cfg == "failover")
    if previous and not args.force:
        lg.die(f"loadgen_raw.jsonl already has {previous} failover run(s); hw_checker uses the first one "
               "(--force to add another run anyway)", SRC)
    run = old.get(("failover", n_users), 0) + 1

    # every GPU-1 port gets the stop command (start.sh stop <port> is a no-op without a pid file); the timeline
    # lists the ones that were really serving before t0
    gpu1 = [int(x) for x in args.gpu1_ports.split(",")] if args.gpu1_ports else list(lg.GPU1_PORTS)
    gpu1_up = [port for port in gpu1 if (lg.health(port) or {}).get("status") == "ok"]
    gpu0 = [port for port in lg.GPU0_PORTS if (lg.health(port) or {}).get("status") == "ok"]
    lg.log("upstreams", src=SRC, gpu0_up=gpu0, gpu1_up=gpu1_up, gpu1_stop_cmd_for=gpu1)
    if (not gpu1_up or not gpu0) and not args.force:
        lg.die("failover needs config c3: at least one process up on GPU 0 and on GPU 1 (start.sh c3)", SRC)

    loop_kind = lg.use_uvloop()
    target, items = lg.prepare(args, SRC)

    async def go():
        if not args.no_preflight:
            res = await lg.preflight(target, items, "c3", args.timeout)
            lg.log("preflight", src=SRC, ok=res["ok"], status=res["status"], request_id=res["request_id"],
                   upstreams_seen=res["upstreams_seen"], error=res["error"], note="not written to loadgen_raw.jsonl")
            if not res["ok"] and not args.force:
                lg.die("preflight through NGINX failed", SRC)
        timeline = {"tag": lg.TAG, "t0_utc": None, "stop_utc": None, "restart_utc": None,
                    "stopped_upstreams": [f"127.0.0.1:{p}" for p in gpu1_up], "n_users": n_users,
                    "config": "failover", "run": run, "capacity_c3": cap,
                    "n_users_rule": "max(1, floor(capacity_c3 * 0.5))",
                    "duration_s": lg.FAILOVER_DURATION_S * args.time_scale,
                    "stop_at_s": lg.FAILOVER_STOP_S * args.time_scale}
        if args.time_scale != 1.0:
            timeline["time_scale"] = args.time_scale
        lg.log("start", src=SRC, n_users=n_users, run=run, url=args.url, loop=loop_kind,
               duration_s=timeline["duration_s"], stop_at_s=timeline["stop_at_s"], gpu1=gpu1)
        sink = lg.Sink(raw)
        try:
            t0, recs, info = await run_failover(args, target, items, sink, n_users, run, gpu1, gpu1_up,
                                                timeline, timeline_path)
        finally:
            sink.close()
        end_ms = lg.now_ms()
        timeline["end_utc"] = lg.iso_ms(end_ms)
        stop_ms = lg.parse_ms(timeline["stop_utc"])
        fc = lg.failover_counts(recs, t0, stop_ms, scale=args.time_scale)
        lg.log("result", src=SRC, t0_utc=lg.iso_ms(t0), stop_utc=timeline["stop_utc"], n_users=n_users, **fc,
               loop_lag_max_ms=info["loop_lag_max_ms"])
        write_json(timeline_path, timeline)
        return stop_ms

    stop_ms = asyncio.run(go())
    timeline = json.loads(timeline_path.read_text())

    if not args.no_restart:
        ports = " ".join(map(str, gpu1_up or gpu1))
        cmd = args.restart_cmd.format(ports=ports, start_sh=args.start_sh)
        restart_ms = lg.now_ms()
        timeline.update(restart_utc=lg.iso_ms(restart_ms), restart_cmd=cmd)
        write_json(timeline_path, timeline)
        lg.log("restart", src=SRC, restart_utc=timeline["restart_utc"], cmd=cmd)
        rc = subprocess.run(cmd, shell=True).returncode
        timeline.update(restart_exit_code=rc, restart_done_utc=lg.iso_ms(lg.now_ms()))
        write_json(timeline_path, timeline)
        lg.log("restarted", src=SRC, exit_code=rc, done_utc=timeline["restart_done_utc"])

    chk = error_log_check(args.nginx_error_log or (out_dir / "nginx_error.log"), stop_ms,
                          timeline["stopped_upstreams"], args.nginx_tz)
    lg.log("error_log_check", src=SRC, **chk)
    lg.log("done", src=SRC, timeline=str(timeline_path), next="python3 ai/loadgen/summarize.py")
    return 0


if __name__ == "__main__":
    sys.exit(main())
