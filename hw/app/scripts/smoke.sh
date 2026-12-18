#!/usr/bin/env bash
# B13 · smoke test รวมระบบ RoadCount โหมดจำลอง (V1–V16 · และ V17 ด้วย --v17)
#   scripts/smoke.sh               ตรวจ V1–V16 กับเว็บที่เปิดอยู่ (ต้อง BUG_MODE=0 → ผ่านครบ)
#   scripts/smoke.sh V2 V8         ตรวจเฉพาะบางข้อ
#   scripts/smoke.sh --up          docker compose up -d --build ก่อน แล้วรอ /api/health 200 (≤ 600 s)
#   scripts/smoke.sh --v17         เปิดเว็บใหม่ด้วย BUG_MODE=1 → รัน V1–V15 → ต้องไม่ผ่าน ≥ 3 กติกาใน R1–R4/G3–G6
#                                  แล้วเปิดเว็บกลับเป็น BUG_MODE=0
# env: BASE (ค่าเริ่ม http://127.0.0.1:3430) · TEST_KEY · SKIP_V16=1
set -uo pipefail
cd "$(dirname "$0")/.."
BASE="${BASE:-http://127.0.0.1:3430}"; export BASE
[ -f .env ] || cp .env.example .env

wait_health() {
  local t0=$SECONDS
  until [ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/health")" = 200 ]; do
    if (( SECONDS - t0 > 600 )); then echo "FAIL health ไม่ตอบ 200 ใน 600 s"; return 1; fi
    sleep 2
  done
  echo "health 200 ใน $((SECONDS - t0)) s · $(curl -s "$BASE/api/health")"
}

UP=0; V17=0; ARGS=()
for a in "$@"; do
  case "$a" in
    --up) UP=1 ;;
    --v17) V17=1 ;;
    *) ARGS+=("$a") ;;
  esac
done

if (( UP )); then docker compose up -d --build || exit 1; fi
wait_health || exit 1

if (( V17 )); then
  echo "== V17: เปิดเว็บด้วย BUG_MODE=1 (ไม่ build ใหม่ · ค่าอ่านจาก process.env ตอนรัน)"
  BUG_MODE=1 docker compose up -d web >/dev/null 2>&1 || exit 1
  sleep 3; wait_health || exit 1
  docker compose exec -T web printenv BUG_MODE | sed 's/^/BUG_MODE ใน container = /'
  out=$(SKIP_V16=1 node scripts/smoke.mjs V1 V2 V3 V4 V5 V6 V7 V8 V9 V10 V11 V12 V13 V14 V15)
  echo "$out"
  echo "== คืนเว็บเป็น BUG_MODE=0"
  docker compose up -d web >/dev/null 2>&1; sleep 3; wait_health
  rules=$(echo "$out" | sed -n 's/^SUMMARY .*failed_rules=\([^ ]*\).*/\1/p' | tr ',' '\n' | grep -E '^(R[1-4]|G[3-6])$' | sort -u)
  n=$(echo "$rules" | grep -c . || true)
  echo "V17 กติกาที่ไม่ผ่าน (R1–R4 · G3–G6): $(echo $rules | tr ' ' ',') → $n กติกา"
  if (( n >= 3 )); then echo "PASS V17 BUG_MODE=1 ไม่ผ่าน $n กติกา (≥ 3)"; exit 0; fi
  echo "FAIL V17 BUG_MODE=1 ไม่ผ่านเพียง $n กติกา"; exit 1
fi

node scripts/smoke.mjs "${ARGS[@]}"
