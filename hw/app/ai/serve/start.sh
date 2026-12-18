#!/usr/bin/env bash
# RoadCount · ai/serve/start.sh · B10 · start / stop the FastAPI micro-batching servers and NGINX on the rented node.
#
#   start.sh [c3]            4 processes per GPU: GPU 0 -> 8101-8104 (CUDA_VISIBLE_DEVICES=0)
#                                               GPU 1 -> 8201-8204 (CUDA_VISIBLE_DEVICES=1)   MAX_BATCH=32 · MAX_WAIT_MS=5
#   start.sh c1              1 process on GPU 0 port 8101 · MAX_BATCH=1 (one picture per model call)
#   start.sh c2              1 process on GPU 0 port 8101 · micro-batching (MAX_BATCH=32 · MAX_WAIT_MS=5)
#   start.sh start <port>..  start single ports (8101-8104 -> GPU 0 · 8201-8204 -> GPU 1) · e.g. after the failover stop
#   start.sh stop [all|gpu0|gpu1|<port>..]   stop processes (failover test: start.sh stop gpu1)
#   start.sh status          /health of every port
#   start.sh nginx <c1|c2|c3>   write the key include from KEY_FILE, nginx -t, then start NGINX or reload it
#                            (the running master always reads $RUN_DIR/nginx_active.conf -> switching c1/c2/c3 is a
#                            reload and the access log stays one continuous file)
#   start.sh nginx-stop
#
# Environment (all optional; passed through to server.py):
#   KEY_FILE (/root/hw/secrets/ai_key.env, chmod 600, never committed) - one line AI_API_KEY=<key>
#   WEIGHTS (~/hw/results/train/weights/best.pt) · BASELINE_WEIGHTS (~/hw/models/yolo11s.pt) · MODELS (trained,baseline)
#   TRAIN_CONFIG (~/hw/results/train/train-config.json) · CONF_THRESHOLD · IMGSZ · MAX_BATCH · MAX_WAIT_MS
#   PROCS_PER_GPU (4, 1-4) · GPUS ("0 1") · DEVICE (auto; cpu for a CPU test) · GPU_MEM_FRACTION · PYTHON (python3)
#   LOG_DIR (~/hw/logs/serve) · RUN_DIR (/root/hw/run) · HEALTH_TIMEOUT (300 s)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER="$HERE/server.py"
PYTHON="${PYTHON:-python3}"
HW="${HW_DIR:-/root/hw}"
KEY_FILE="${KEY_FILE:-$HW/secrets/ai_key.env}"
KEY_CONF="$HW/secrets/ai_key.conf"           # path is fixed inside nginx*.conf
RUN_DIR="${RUN_DIR:-$HW/run}"
LOG_DIR="${LOG_DIR:-$HOME/hw/logs/serve}"
SERVING_DIR="$HW/results/serving"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-300}"
PROCS_PER_GPU="${PROCS_PER_GPU:-4}"
GPUS="${GPUS:-0 1}"
TAG="hw-32a-2cab5t"

say() { printf '{"ts":"%s","tag":"%s","src":"start.sh","msg":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)" "$TAG" "$*"; }
die() { say "ERROR $*"; exit 1; }

load_key() {
  [ -n "${AI_API_KEY:-}" ] && return 0
  [ -f "$KEY_FILE" ] || die "no AI_API_KEY in env and no key file $KEY_FILE (one line AI_API_KEY=...; chmod 600)"
  set -a; . "$KEY_FILE"; set +a
  [ -n "${AI_API_KEY:-}" ] || die "$KEY_FILE has no AI_API_KEY"
  [[ "$AI_API_KEY" =~ ^[A-Za-z0-9._~+/=-]+$ ]] || die "AI_API_KEY may only use A-Z a-z 0-9 . _ ~ + / = -"
  export AI_API_KEY
}

gpu_of_port() {
  case "$1" in
    810[1-4]) echo 0 ;;
    820[1-4]) echo 1 ;;
    *) die "port $1 is not in the fixed table (8101-8104 GPU 0 · 8201-8204 GPU 1)" ;;
  esac
}

ports_of_gpu() {  # gpu index -> its first PROCS_PER_GPU ports
  local g=$1 i
  [[ "$PROCS_PER_GPU" =~ ^[1-4]$ ]] || die "PROCS_PER_GPU must be 1-4"
  for i in $(seq 1 "$PROCS_PER_GPU"); do echo "8$((g + 1))0$i"; done
}

all_ports() { echo 8101 8102 8103 8104 8201 8202 8203 8204; }

stop_port() {
  local port=$1 pidf="$LOG_DIR/server_$1.pid" pid
  [ -f "$pidf" ] || return 0
  pid="$(cat "$pidf")"
  if kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null || true
    for _ in $(seq 1 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
    kill -9 "$pid" 2>/dev/null || true
    say "stopped port=$port pid=$pid"
  fi
  rm -f "$pidf"
}

launch_port() {  # port [max_batch]
  local port=$1 mb=${2:-${MAX_BATCH:-32}} gpu
  gpu="$(gpu_of_port "$port")"
  stop_port "$port"
  mkdir -p "$LOG_DIR"
  (
    export CUDA_VISIBLE_DEVICES="$gpu" GPU="$gpu" PORT="$port" HOST=127.0.0.1 \
           MAX_BATCH="$mb" MAX_WAIT_MS="${MAX_WAIT_MS:-5}" STUDENT_TAG="$TAG" YOLO_VERBOSE=False
    nohup "$PYTHON" "$SERVER" >> "$LOG_DIR/server_$port.log" 2>&1 &
    echo $! > "$LOG_DIR/server_$port.pid"
  )
  say "launched port=$port gpu=$gpu max_batch=$mb max_wait_ms=${MAX_WAIT_MS:-5} pid=$(cat "$LOG_DIR/server_$port.pid")"
}

wait_ready() {  # ports...
  local t0 now port pending=("$@") left
  t0=$(date +%s)
  while [ ${#pending[@]} -gt 0 ]; do
    left=()
    for port in "${pending[@]}"; do
      if curl -fsS -m 2 -o /dev/null "http://127.0.0.1:$port/health" 2>/dev/null; then
        say "ready port=$port after $(( $(date +%s) - t0 ))s"
      elif ! kill -0 "$(cat "$LOG_DIR/server_$port.pid" 2>/dev/null || echo 0)" 2>/dev/null; then
        tail -n 20 "$LOG_DIR/server_$port.log" >&2 || true
        die "server on port $port died during startup (log $LOG_DIR/server_$port.log)"
      else
        left+=("$port")
      fi
    done
    pending=("${left[@]+"${left[@]}"}")
    [ ${#pending[@]} -eq 0 ] && break
    now=$(date +%s)
    [ $((now - t0)) -lt "$HEALTH_TIMEOUT" ] || die "timeout ${HEALTH_TIMEOUT}s waiting for /health of ${pending[*]}"
    sleep 1
  done
}

start_ports() {  # max_batch ports...
  local mb=$1; shift
  load_key
  for p in "$@"; do launch_port "$p" "$mb"; done
  wait_ready "$@"
}

cmd_status() {
  local port
  for port in $(all_ports); do
    printf '%s ' "$port"
    curl -sS -m 2 "http://127.0.0.1:$port/health" 2>/dev/null \
      | "$PYTHON" -c 'import json,sys; h=json.load(sys.stdin); print(h["status"], "gpu", h["gpu"], "max_batch", h["max_batch"], "queue", h["queue_len"], "images", h["images"])' 2>/dev/null \
      || echo down
  done
}

nginx_running() {  # pid file exists AND that pid really is an nginx master (a stale pid may belong to anything)
  local pid
  pid="$(cat "$RUN_DIR/nginx.pid" 2>/dev/null)" || return 1
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && grep -q nginx "/proc/$pid/cmdline" 2>/dev/null
}

cmd_nginx() {
  local cfg=${1:-c3} src active="$RUN_DIR/nginx_active.conf"
  case "$cfg" in
    c3) src="$HERE/nginx/nginx.conf" ;;
    c1|c2) src="$HERE/nginx/nginx_$cfg.conf" ;;
    *) die "nginx config must be c1, c2 or c3" ;;
  esac
  command -v nginx >/dev/null || die "nginx is not installed (apt-get install -y nginx)"
  load_key
  mkdir -p "$(dirname "$KEY_CONF")" "$RUN_DIR" "$SERVING_DIR"
  ( umask 077; printf '"Bearer %s" 1;\n' "$AI_API_KEY" > "$KEY_CONF" )
  # the 3 committed configs go to results/serving as they are (no key inside: the key is only in $KEY_CONF)
  cp "$HERE/nginx/nginx.conf" "$HERE/nginx/nginx_c1.conf" "$HERE/nginx/nginx_c2.conf" "$SERVING_DIR/"
  cp "$src" "$active.new"
  nginx -t -q -c "$active.new" || die "nginx -t failed for $src"
  mv "$active.new" "$active"
  if nginx_running; then
    nginx -c "$active" -s reload
    say "nginx reloaded with $cfg ($src)"
  else
    rm -f "$RUN_DIR/nginx.pid"
    nginx -c "$active"
    say "nginx started with $cfg ($src) on :8080"
  fi
}

cmd_nginx_stop() {
  if nginx_running; then nginx -c "$RUN_DIR/nginx_active.conf" -s quit; say "nginx stopped"; else say "nginx not running"; fi
}

cmd=${1:-c3}; shift || true
case "$cmd" in c1|c2|c3|start) load_key ;; esac   # no key -> stop nothing, start nothing
case "$cmd" in
  c3)
    for p in $(all_ports); do stop_port "$p"; done
    ports=(); for g in $GPUS; do ports+=($(ports_of_gpu "$g")); done
    start_ports "${MAX_BATCH:-32}" "${ports[@]}"
    ;;
  c1)
    for p in $(all_ports); do stop_port "$p"; done
    start_ports 1 8101
    ;;
  c2)
    for p in $(all_ports); do stop_port "$p"; done
    start_ports "${MAX_BATCH:-32}" 8101
    ;;
  start)
    [ $# -gt 0 ] || die "usage: start.sh start <port>..."
    start_ports "${MAX_BATCH:-32}" "$@"
    ;;
  stop)
    sel=${1:-all}
    case "$sel" in
      all) for p in $(all_ports); do stop_port "$p"; done ;;
      gpu0) for p in 8101 8102 8103 8104; do stop_port "$p"; done ;;
      gpu1) for p in 8201 8202 8203 8204; do stop_port "$p"; done ;;
      *) for p in "$@"; do gpu_of_port "$p" >/dev/null; stop_port "$p"; done ;;
    esac
    ;;
  status) cmd_status ;;
  nginx) cmd_nginx "${1:-c3}" ;;
  nginx-stop) cmd_nginx_stop ;;
  *) sed -n '2,25p' "$0"; exit 2 ;;
esac
