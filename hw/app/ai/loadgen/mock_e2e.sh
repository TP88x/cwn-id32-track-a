#!/usr/bin/env bash
# RoadCount · ai/loadgen/mock_e2e.sh · B12 · end-to-end test of loadgen.py + failover.py + summarize.py with mocks.
#
#   bash ai/loadgen/mock_e2e.sh            (needs docker with image nginx:1.27, node 20+, python 3.11+; ~3 minutes)
#   KEEP=1 bash ai/loadgen/mock_e2e.sh     keep the work folder (/tmp/b12-e2e.*) for inspection
#
# Real NGINX = docker nginx:1.27 --network host running B10's ai/serve/nginx/nginx*.conf UNCHANGED (the work folder is
# mounted at /root/hw, the paths inside those files) · upstreams = mock-ai/server.js on 8101-8104 / 8201-8204
# (pid files in LOG_DIR, the layout of ai/serve/start.sh, so the failover stop uses the real `start.sh stop <port>`).
# Windows are shortened (warm-up 1 s + measure 3 s per level, failover x0.2 = 18 s, stop at 6 s) and everything is
# written to the work folder, never to ~/hw/results. The README ladder and the SLO (p95 <= 500 ms) are NOT changed:
#   c1   8101 answers after 600 ms  -> n=1, n=2 miss the SLO -> stop rule after 2 levels -> capacity 0
#   c2   8101 answers after 40 ms   -> whole ladder passes -> capacity 256
#   c3   8 ports, 40 ms             -> capacity 256 -> failover N_f = 128 users, GPU 1 ports stopped at 6 s
# Then summarize.py --strict (K7 1:1 request_id + x_upstream + |t_end - $msec| <= 2 s · K8 ports and >= 20 % per GPU)
# and the assertions at the end (ORDER rule per user, capacities, failover windows, timeline, nginx_error.log).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$(cd "$HERE/../.." && pwd)"
PY="${PYTHON:-python3}"
TAG="hw-32a-2cab5t"
WORK="$(mktemp -d /tmp/b12-e2e.XXXXXX)"
HWD="$WORK/hw"
SERV="$HWD/results/serving"
export LOG_DIR="$HWD/logs/serve"          # read by ai/serve/start.sh stop
NGX="b12-e2e-nginx-$$"
W=1; M=3; SCALE=0.2

say() { printf '{"ts":"%s","tag":"%s","src":"mock_e2e","msg":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)" "$TAG" "$*"; }

cleanup() {
  docker rm -f "$NGX" >/dev/null 2>&1 || true
  for f in "$LOG_DIR"/server_*.pid; do [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null || true; done
  if [ "${KEEP:-0}" = 1 ]; then say "kept $WORK"; else rm -rf "$WORK"; fi
}
trap cleanup EXIT

for port in 8080 8101 8102 8103 8104 8201 8202 8203 8204; do
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then say "port $port is busy - stop whatever uses it first"; exit 2; fi
done

mkdir -p "$SERV" "$HWD/secrets" "$HWD/run" "$LOG_DIR" "$HWD/hidden_eval"
KEY="e2e-test-$(head -c 9 /dev/urandom | od -An -tx1 | tr -d ' \n')"   # throw-away key of this test only
printf 'AI_API_KEY=%s\n' "$KEY" > "$HWD/secrets/ai_key.env"
printf '"Bearer %s" 1;\n' "$KEY" > "$HWD/secrets/ai_key.conf"           # what start.sh nginx writes
chmod 600 "$HWD/secrets/"*

# fake hidden_eval: 12 files + manifest.csv (the mock does not decode pictures; sha256 must still match)
"$PY" - "$HWD/hidden_eval" <<'EOF'
import hashlib, os, sys
d = sys.argv[1]
rows = []
for i in range(12):
    i_d = hashlib.sha256(f"e2e{i}".encode()).hexdigest()[:8]
    data = os.urandom(30_000)
    open(os.path.join(d, i_d + ".jpg"), "wb").write(data)
    rows.append(f"{i_d},{hashlib.sha256(data).hexdigest()}")
open(os.path.join(d, "manifest.csv"), "w").write("id,sha256\n" + "\n".join(rows) + "\n")
EOF

start_mock() {  # port delay_ms
  PORT=$1 MOCK_DELAY_MS=$2 nohup node "$APP/mock-ai/server.js" >> "$LOG_DIR/server_$1.log" 2>&1 &
  echo $! > "$LOG_DIR/server_$1.pid"
  for _ in $(seq 1 50); do (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null && return 0; sleep 0.1; done
  say "mock on $1 did not start"; exit 1
}
nginx_use() {  # c1|c2|c3 -> same as start.sh nginx <cfg>: copy to nginx_active.conf, test, reload (one log file)
  local src="$APP/ai/serve/nginx/nginx.conf"
  [ "$1" = c3 ] || src="$APP/ai/serve/nginx/nginx_$1.conf"
  cp "$src" "$HWD/run/nginx_active.conf"
  if docker ps --format '{{.Names}}' | grep -qx "$NGX"; then
    docker exec "$NGX" nginx -t -q -c /root/hw/run/nginx_active.conf
    docker exec "$NGX" nginx -c /root/hw/run/nginx_active.conf -s reload
  else
    docker run -d --name "$NGX" --network host -v "$HWD:/root/hw" nginx:1.27 \
      nginx -g 'daemon off;' -c /root/hw/run/nginx_active.conf >/dev/null
  fi
  sleep 1.5
  say "nginx $1 ($(basename "$src"))"
}

LG=("$PY" "$HERE/loadgen.py" --eval-dir "$HWD/hidden_eval" --out-dir "$SERV" --key-file "$HWD/secrets/ai_key.env"
    --warmup "$W" --measure "$M" --no-phase-check)

# ── c1: 1 process, slow (600 ms) -> 2 failing levels -> stop
start_mock 8101 600
nginx_use c1
"${LG[@]}" --config c1
# ── c2: 1 process, 40 ms
bash "$APP/ai/serve/start.sh" stop 8101 >/dev/null
start_mock 8101 40
nginx_use c2
"${LG[@]}" --config c2
# ── c3: 8 processes, 40 ms
for p in 8102 8103 8104 8201 8202 8203 8204; do start_mock "$p" 40; done
# negative: NGINX still on c2 -> the c3 preflight must refuse and write nothing
before=$(wc -l < "$SERV/loadgen_raw.jsonl")
if "${LG[@]}" --config c3 > "$WORK/neg.log" 2>&1; then say "FAIL: c3 ran while NGINX was on c2"; exit 1; fi
grep -q 'both GPU groups' "$WORK/neg.log" || { cat "$WORK/neg.log"; say "FAIL: unexpected refusal reason"; exit 1; }
[ "$(wc -l < "$SERV/loadgen_raw.jsonl")" = "$before" ] || { say "FAIL: refused run wrote records"; exit 1; }
say "PASS c3 on an NGINX still configured for c2 is refused at preflight (no records written)"
nginx_use c3
"${LG[@]}" --config c3
# ── failover (start.sh stop <port> for 8201-8204 at the same time; restart = the mocks again)
RESTART="for p in {ports}; do PORT=\$p MOCK_DELAY_MS=40 nohup node $APP/mock-ai/server.js >> $LOG_DIR/server_\$p.log 2>&1 & echo \$! > $LOG_DIR/server_\$p.pid; done; sleep 1"
"$PY" "$HERE/failover.py" --eval-dir "$HWD/hidden_eval" --out-dir "$SERV" --key-file "$HWD/secrets/ai_key.env" \
  --warmup "$W" --measure "$M" --time-scale "$SCALE" --no-phase-check --nginx-tz utc --restart-cmd "$RESTART"
# ── summary + K7/K8 cross-check
"$PY" "$HERE/summarize.py" --dir "$SERV" --warmup "$W" --measure "$M" --time-scale "$SCALE" --strict

# ── assertions
"$PY" - "$SERV" "$HWD/hidden_eval/manifest.csv" "$SCALE" "$HERE" <<'EOF'
import csv, json, sys
from pathlib import Path
serv, manifest, scale = Path(sys.argv[1]), sys.argv[2], float(sys.argv[3])
sys.path.insert(0, sys.argv[4])
import loadgen as lg
fails = []
def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond: fails.append(msg)

order = lg.make_order([r["id"] for r in csv.DictReader(open(manifest))])
recs = list(lg.read_raw(serv / "loadgen_raw.jsonl"))
by_user = {}
for r in recs:
    by_user.setdefault((r["config"], r["n"], r["run"], r["user"]), []).append(r)
bad = 0
for (cfg, n, run, u), rs in by_user.items():
    rs.sort(key=lambda r: lg.parse_ms(r["t_start"]))
    bad += sum(1 for j, r in enumerate(rs) if r["item_id"] != order[(u + j) % len(order)])
check(bad == 0, f"every request j of user u sent ORDER[(u+j)%len] ({len(recs)} records, {bad} wrong)")
check(all(r["tag"] == lg.TAG for r in recs), "every record has tag hw-32a-2cab5t")
check(all(r["request_id"] and len(r["request_id"]) == 32 for r in recs if r["status"]), "request_id = 32 hex")
check(all((r["error"] is None) == (r["status"] == 200) for r in recs), "error is null <=> status 200")
check(len({r["request_id"] for r in recs if r["request_id"]}) == sum(1 for r in recs if r["request_id"]),
      "request_id unique")

s = json.load(open(serv / "summary.json"))
check(s["c1"]["capacity"] == 0 and [l["n"] for l in s["c1"]["levels"]] == [1, 2], "c1: 2 failing levels -> stop, capacity 0")
check(s["c2"]["capacity"] == 256 and len(s["c2"]["levels"]) == 12, "c2: full ladder, capacity 256")
check(s["c3"]["capacity"] == 256 and len(s["c3"]["levels"]) == 12, "c3: full ladder, capacity 256")
check(all(s[c]["ladder_complete"] for c in ("c1", "c2", "c3")), "ladder + stop rule respected for c1 c2 c3")
c3 = s["c3"]["levels"][-1]
check(c3["per_gpu_ok"].get("gpu0", 0) > 0 and c3["per_gpu_ok"].get("gpu1", 0) > 0, "c3 n=256 used both GPU groups")
fo = s["failover"]
check(fo and fo["n_users"] == 128, "failover N_f = max(1, floor(256 x 0.5)) = 128")
check(fo["pass"] and fo["errors_40_90"] == 0, f"failover errors 0-30/30-40/40-90 = {fo['errors_0_30']}/{fo['errors_30_40']}/{fo['errors_40_90']}")
tl = json.load(open(serv / "failover_timeline.json"))
for k in ("tag", "t0_utc", "stop_utc", "restart_utc", "stopped_upstreams", "n_users"):
    check(tl.get(k) is not None, f"failover_timeline.json has {k}")
off = (lg.parse_ms(tl["stop_utc"]) - lg.parse_ms(tl["t0_utc"])) / 1000
check(abs(off - 30 * scale) <= 2 * scale, f"stop at {off:.3f} s (30 s x {scale} +- 2 s x {scale})")
check(lg.parse_ms(tl["restart_utc"]) >= lg.parse_ms(tl["t0_utc"]) + 90_000 * scale, "restart only after the 90 s")
check(tl["stopped_upstreams"] == [f"127.0.0.1:{p}" for p in lg.GPU1_PORTS] and not tl["still_up_after_stop"],
      "all 4 GPU-1 ports stopped")
after = [r for r in recs if r["config"] == "failover" and lg.parse_ms(r["t_start"]) > lg.parse_ms(tl["stop_done_utc"]) + 200]
check(after and all(lg.upstream_group(r["x_upstream"]) == "gpu0" for r in after if r["status"] == 200),
      f"after the stop only GPU 0 answers ({len(after)} requests)")
err_lines = [l for l in open(serv / "nginx_error.log") if "127.0.0.1:820" in l]
check(bool(err_lines), f"nginx_error.log names a stopped upstream ({len(err_lines)} lines), e.g. {err_lines[0][:160] if err_lines else ''}")
print("RESULT", "PASS" if not fails else f"FAIL {len(fails)}")
sys.exit(1 if fails else 0)
EOF
say "mock e2e PASS"
