# INTEGRATION · B13 · รวมระบบ + ทดสอบ V1–V17 อัตโนมัติ

RoadCount · โจทย์ 1 · แทร็ก A · tag `hw-32a-2cab5t` · ตรวจเมื่อ 2026-12-18 (UTC) ใน Docker-in-Docker (Docker 29.10 · Compose v5.8)

## 1. สรุปผล

| เกณฑ์เสร็จ | ผล |
|---|---|
| `cp .env.example .env && docker compose up -d --build` → `GET /api/health` = 200 `{"status":"ok"}` | **ผ่าน** · เริ่มจากศูนย์ (`docker compose down -v`) แล้วได้ 200 ใน 8 วินาที (มี build cache) · service: `web` `db` `nginx` `mock-ai-0` `mock-ai-1` |
| `scripts/smoke.sh` กับ `BUG_MODE=0` ผ่าน V1 · V2–V5 · V6–V16 | **ผ่าน 16/16** (`scripts/evidence/smoke-bugmode0.txt`) |
| `scripts/smoke.sh --v17` (`BUG_MODE=1`) ไม่ผ่าน ≥ 3 กติกา | **ผ่าน** · ไม่ผ่าน 3 กติกา: R1 (V2) · R2 (V3) · G3 (V8) ตรงกับ `BUGS-SECRET.md` · ข้ออื่นผ่าน (`scripts/evidence/smoke-v17-bugmode1.txt`) |
| `npx tsc --noEmit` (ใน `web/`) | **ผ่าน** (exit 0) |
| `npx vitest run` (ใน `web/`) | **ผ่าน** 142 ข้อ · ข้าม 3 ข้อ (ข้อที่ต้องใช้ PG จริง) · เมื่อตั้ง `TEST_DATABASE_URL` (PG16) และ `TEST_MOCK_AI_URL` (mock-ai) แล้ว**ผ่าน 145/145** |

## 2. ผลรายข้อ (V1–V17)

ผลรอบสุดท้าย (`BUG_MODE=0` · เปิดหน้า `/telemetry` ของ admin1 ค้างไว้ในเบราว์เซอร์ระหว่างรันด้วย)

| รหัส | กติกา | สิ่งที่สคริปต์ตรวจ | BUG_MODE=0 | BUG_MODE=1 |
|---|---|---|---|---|
| V1 | — | `/api/health` 200 `{"status":"ok"}` · ล็อกอินครบ 4 บัญชี · รหัสผิดได้ 401 ทั้ง 4 บัญชี · `/login` มี `login-*` และ `build-stamp` แสดง tag · `c5_b0_t0` (PNG) และ `photo.jpg` (JPEG · TC-MOCK-1) → `OK` | PASS | PASS |
| V2 | R1 | `c15/16/17/30/31/32_b0_t0` → OK WARN WARN WARN ALERT ALERT (ตรวจจาก `data-status` ใน HTML ของ `/results`) | PASS | **FAIL** `c31_b0_t0` → WARN |
| V3 | R2 | `c7_b3_t0` OK · `c6_b4_t0` OK · `c5_b5_t0` WARN · `c0_b0_t0` OK | PASS | **FAIL** `c6_b4_t0` → WARN |
| V4 | R3 | `c9_b0_t7` WARN · `c8_b0_t8` ALERT · `c7_b0_t9` ALERT | PASS | PASS |
| V5 | R4 | ภาพจริง 640×319 INVALID · 640×320 OK · 640×321 OK · 319×640 INVALID | PASS | PASS |
| V6 | G7 | 640×319 `c2_b0_t8` → INVALID · R3+R2 → ALERT · R1 WARN+R3 → ALERT · R1 ALERT+R4 → INVALID · R2+R1 → WARN | PASS | PASS |
| V7 | G1 G2 | 30 → 201 · 31 → 400 · 0 → 400 · 5 MiB พอดี → 201 · 5 MiB+1 → 400 · ไฟล์ผิดชนิด → 400 · ชุดที่ถูกปฏิเสธไม่ถูกบันทึกเลย (นับแถว = 31) | PASS | PASS |
| V8 | G3 | ด่วน 4 และ 5 → 201 · ด่วน 6 → 400 ไม่บันทึก · `data-urgent` ถูกทุกแถว | PASS | **FAIL** ด่วน 6 → 201 บันทึก 6 รายการ |
| V9 | G4 | หยุด → ปกติ 10 + ด่วน 5 + 5 → เปิด · `data-seq` = 1..20 · ลำดับ `UUUUNUUUUNUUNNNNNNNN` · ด่วนติดกันไม่เกิน 4 ขณะปกติรอ · ด่วนทุกรายการก่อนปกติรายการที่ 3 · เรียงตามเวลารับในกลุ่ม | PASS | PASS |
| V10 | G5 | `c3_b0_t0_fail2` → OK `data-attempts`=3 · `poison` → ERROR attempts 3 · รายการอื่นในชุดได้ผล attempts 1 | PASS | PASS |
| V11 | G6 | หยุด → 30×6 + 19 (P+n=199) รับ · +1 (200) รับ · +1 (201) → 429 `Retry-After: 60` · P+n=230 → 429 `Retry-After: 240` · ชุดด่วนยังรับ · `telemetry` pending = 200 | PASS | PASS |
| V12 | G8 | staff1/admin1 แก้ผล → 403 · เหตุผล 9 ตัว (และ 9 ตัว+ช่องว่างหัวท้าย) → 400 · 10 → 200 · 11 → 200 · `data-original-status` ยังเป็น WARN · `override-open` เห็นเฉพาะ reviewer | PASS | PASS |
| V13 | G9 G10 G11 | U1 7 OK + 3 WARN + 1 INVALID → `70.0` none · total 11 · invalid 1 · U2 51/73 → `69.9` red · แก้ผล WARN→OK → `71.2` none · 47/67 → `70.1` none · ไม่มีรายการ → `NA` · CSV หัวตาราง `date,unit,total,ok,warn,alert,invalid,error,ok_rate` และตัวเลขตรงกับ `report-row` | PASS | PASS |
| V14 | G12 | staff2 ไม่เห็นรายการ U1 (หน้า · API · ภาพ 403) · admin1 ส่งงาน 403 · แก้ผล 403 · เปิด `/submit` `/results` ไม่ได้ · reviewer1 ส่งงาน 403 · staff1 เปิด `/telemetry` → redirect `/login` · `/api/telemetry` 403 · `/report` ไม่ได้ · ไม่ล็อกอินเปิด `/results` ไม่ได้ | PASS | PASS |
| V15 | — | 30 รายการเสร็จใน 1.9 s (< 60 s) · `upstream-row` 2 แถว `data-count` 15/15 · `logs/nginx_access.log` มี upstream ≥ 2 ที่อยู่ ทุกบรรทัดลงท้าย `hw-32a-2cab5t` · `data-upstream` ตรงกับที่อยู่ในล็อก | PASS | PASS |
| V16 | — | `docker compose stop mock-ai-1` → รอ 10 s → ส่ง 20 → OK ครบ 20 ใน 2.5 s (ไม่มี ERROR) · telemetry: mock-ai-1 `down` · mock-ai-0 `up` count 20 · จบแล้ว `start mock-ai-1` คืน | PASS | (ข้ามใน V17) |
| V17 | — | `BUG_MODE=1 docker compose up -d web` (ไม่ build ใหม่) → V1–V15 ไม่ผ่าน R1 R2 G3 = 3 กติกา → คืน `BUG_MODE=0` | — | **PASS** (3 ≥ 3) |

ตรวจด้วยเบราว์เซอร์จริง (Playwright MCP) เพิ่มเติม: login ผิด → `login-error` · login staff1 → `/submit` · อัปโหลด 6 ไฟล์ + ติ๊กด่วน → `submit-error` "ชุดด่วนต้องมีไม่เกิน 5 ภาพ" · ส่งแบบปกติ → รับ 6 · reviewer1 → `/results` มี `result-row` ครบ data-* และ `override-open` · กล่องแก้ผล เหตุผล 9 ตัว → `override-error` · 10 ตัว → สถานะเปลี่ยน `data-original-status` คงเดิม · `/report` เปิดเป็นวันนี้ (Asia/Bangkok) · `report-date` type=date เปลี่ยนวันแล้วแถวและลิงก์ CSV เปลี่ยนตาม · admin1 → `/telemetry` มี `telemetry-pending` และ `upstream-row` 2 แถว

## 3. สิ่งที่แก้ (ไฟล์ของบล็อกอื่น)

| # | ไฟล์ | ปัญหา | การแก้ |
|---|---|---|---|
| 1 | `web/src/instrumentation.ts` (B01) | `return` ก่อนด้วย `!== "nodejs"` ทำให้ bundle edge ดึง `pg` มาด้วย (`next dev` ตอบ 500 ทุกคำขอ · แจ้งไว้ใน board โดย B06) | ย้าย `await import(...)` เข้าไปใน `if (process.env.NEXT_RUNTIME === "nodejs") { ... }` |
| 2 | `web/src/lib/dispatcher.ts` (B04) · `resetAll()` | `POST /api/test/reset` ได้ 500 เป็นระยะ: **deadlock** — reset ล็อก `attempts → items → dispatcher_state` แต่ worker ล็อก `dispatcher_state → items` (หยิบ) และ `items → attempts` (`beginAttempt`) | reset ล็อกตามลำดับเดียวกับ worker ก่อน TRUNCATE: `SELECT … FROM dispatcher_state FOR UPDATE` → `LOCK TABLE items, batches, attempts, overrides IN ACCESS EXCLUSIVE MODE` (SQL ใหม่ `resetLockState` `resetLockTables`) · ปรับ FakeDb และเทสต์ใน `dispatcher.test.ts` ให้ตรง · หลังแก้ reset ผ่านทุกครั้ง (รวมขณะมีงานค้าง 200 รายการ) |
| 3 | `web/src/lib/report.ts` (B07) · `refreshKnownUpstreams()` | **V16 ล้มเมื่อเปิดหน้า `/telemetry` ค้างไว้**: `dns.lookup("mock-ai-1")` ขณะ container หยุดค้างหลายวินาทีใน libuv threadpool (4 เธรด) · หน้าดึงทุก 1 วินาทีจึงกินเธรดหมด → Dispatcher resolve `nginx` ไม่ได้ → `UND_ERR_CONNECT_TIMEOUT` ทุกครั้ง → รายการเป็น ERROR (พิสูจน์แล้วว่าไม่มี SYN ออกจาก web เลย) | ใช้ `dns.Resolver` (c-ares ไม่ใช้ threadpool) `timeout 500 ms · tries 1` · ถามซ้ำไม่เกินทุก 10 วินาที · มีคำถามค้างได้ครั้งละ 1 · ครั้งแรกรอไม่เกิน 1.5 s · ทดสอบซ้ำโดยเปิด `/telemetry` ค้างไว้ → V16 ผ่าน 3 รอบติด |
| 4 | `web/src/lib/report.ts` · `getTelemetry()` | `telemetry-pending` นับรวมรายการด่วน (ข้อกำหนดคือ "รายการ**ปกติ**ที่ QUEUED + PROCESSING") | เพิ่ม `NOT urgent` |
| 5 | ใหม่: `web/src/app/report/page.tsx` · `web/src/components/ReportView.tsx` · `web/src/app/api/report/route.ts` · `web/src/app/api/report/csv/route.ts` | B07 ทำเฉพาะ lib · ยังไม่มีหน้า/API | หน้า `/report` (reviewer · วันนี้ตาม Asia/Bangkok · `?date=`) มี `report-date` `report-row` (data-* ครบ) `report-export-csv` (ลิงก์ `download` ไป `/api/report/csv?date=`) · รีเฟรชทุก 2 s · ไม่ให้ผลของวันเก่าที่มาช้าทับวันใหม่ · CSV `Content-Disposition: attachment` จาก `getReport()` เดียวกับ `report-row` |
| 6 | ใหม่: `web/src/app/telemetry/page.tsx` · `web/src/components/TelemetryView.tsx` · `web/src/app/api/telemetry/route.ts` | ยังไม่มีหน้า/API | หน้า `/telemetry` (admin เท่านั้น) `telemetry-pending` + `upstream-row` (`data-upstream` `data-state` `data-count`) · ดึง `/api/telemetry` ทุก 1 s |
| 7 | `web/src/app/api/batches/route.ts` (B03) | มีตัวอ่าน JWT ซ้ำซ้อนกับ `lib/auth` (B03 ขอให้ B13 เปลี่ยน) | ใช้ `requireApi("staff")` ของ `lib/auth` · 401/403 เหมือนเดิม |

ไม่ได้แก้: `rules.ts` `admission.ts` (BUG_MODE ยังใช้ 3 จุดตาม BUGS-SECRET: 2 ใน rules · 1 ใน admission) · `mock-ai/server.js` · `nginx/default.conf.template` · `docker-compose.yml` · `.env.example`

## 4. ไฟล์ของ B13

| ไฟล์ | หน้าที่ |
|---|---|
| `scripts/smoke.sh` | ตัวเรียก: รอ health (≤ 600 s) → รัน `smoke.mjs` · `--up` build+เปิดก่อน · `--v17` สลับ `BUG_MODE=1` → รัน V1–V15 → นับกติกาที่ไม่ผ่านในกลุ่ม R1–R4/G3–G6 (ต้อง ≥ 3) → คืน `BUG_MODE=0` · exit 0 = ผ่าน |
| `scripts/smoke.mjs` | ชุดทดสอบ V1–V16 (Node 20+ ไม่มี dependency) · สร้าง PNG จริงตามขนาดที่ต้องการ (IHDR + IDAT · CRC ถูก) · PNG ขนาดพอดี N ไบต์ด้วย chunk เสริม · JPEG ขั้นต่ำ (SOF0) · ล็อกอินผ่าน `/api/auth/login` · ตรวจ `data-*` จาก HTML ที่เซิร์ฟเวอร์เรนเดอร์ของ `/results` `/report` `/telemetry` · ใช้ `/api/test/reset` และ `/api/test/dispatcher` · เลือกบางข้อได้ `node scripts/smoke.mjs V9 V11` · `SKIP_V16=1` |
| `scripts/evidence/smoke-bugmode0.txt` · `smoke-v17-bugmode1.txt` | ผลรอบสุดท้าย |
| `.env` (สร้างจาก `.env.example` · อยู่ใน `.gitignore`) | ตามขั้นตอนในโจทย์ |

วิธีรัน

```bash
cd app
cp .env.example .env
docker compose up -d --build
scripts/smoke.sh            # V1–V16 · ราว 60 วินาที (V16 ~25 s)
scripts/smoke.sh --v17      # V17 · คืน BUG_MODE=0 ให้เองเมื่อจบ
(cd web && npx tsc --noEmit && npx vitest run)
```

## 5. ข้อสังเกตสำหรับทีม

- smoke เรียก `/api/test/reset` ก่อนแต่ละข้อ และอีกครั้งตอนจบ · ฐานข้อมูลจึงว่างหลังรัน (บัญชีผู้ใช้ยังอยู่)
- `logs/nginx_access.log` ต่อท้ายข้ามการเปิดระบบหลายครั้ง (ห้ามหมุนไฟล์ตามโจทย์) · หลัง `down -v` แล้วเปิดใหม่ IP ของ container อาจเปลี่ยน ล็อกจึงอาจมีมากกว่า 2 ที่อยู่ (V15 ตรวจ ≥ 2 และ `data-upstream` ทั้ง 2 ต้องอยู่ในล็อก)
- ขณะ mock-ai-1 หยุด NGINX เสีย ~2 s ต่อ 1 คำขอทุก 10 s (`proxy_connect_timeout 2s` · `max_fails=1 fail_timeout=10s`) แล้วส่งต่อ mock-ai-0 · `X-Upstream` จะเป็น `ip1:8000, ip2:8000` · telemetry นับที่อยู่สุดท้ายเป็นผู้ตอบ และตั้งที่อยู่ก่อนหน้าเป็น `down`
- รายการในชุดเดียวกันมี `created_at` เท่ากัน `/results` จึงเรียง `item_label DESC` เป็นตัวรอง (ใหม่อยู่บนระหว่างชุด) · Dispatcher หยิบตาม `created_at, item_label` (ลำดับใน V9 ถูก)
- `npm ci` บนเครื่องที่ใช้ npm รุ่นใหม่เตือนว่า `esbuild` postinstall ถูกบล็อก · vitest ยังทำงานได้ (ใช้ binary จาก `@esbuild/linux-x64`) · ใน Docker (`node:20`) ไม่มีปัญหา
- smoke ตรวจผ่าน HTTP/HTML ไม่ใช่ Playwright เต็มรูปแบบ · ขั้น D4 ยังต้องเขียน Playwright ตาม TEST-PLAN (data-testid ทั้งหมดตรวจแล้วว่ามีจริงตามตารางในหัวข้อ 4 ของข้อกำหนด)
