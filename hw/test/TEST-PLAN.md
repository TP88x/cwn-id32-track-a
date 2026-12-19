# Test Plan · RoadCount · ระยะ D (โหมดจำลอง)

| เรื่อง | ค่า |
|---|---|
| ระบบที่ทดสอบ | เว็บ RoadCount โหมดจำลอง (`AI_MODE=mock` · `BUG_MODE=0`) ที่ `http://127.0.0.1:3431` เปิดด้วย `tools/stack.sh up` |
| ป้ายเครื่อง | `STUDENT_TAG` = `hw-32a-2cab5t` |
| วิธีทดสอบ | **black-box** ผ่านหน้าเว็บ (`data-testid`) และ HTTP API ของเว็บเท่านั้น · ไม่อ่านโค้ดของเว็บ · ไฟล์เดียวของระบบที่อ่านได้คือ `logs/nginx_access.log` (path จาก `tools/stack.sh nginx-log`) |
| อ้างอิง Requirement | `app/ref-docs/` เท่านั้น: [USER-STORIES.md](../ref-docs/USER-STORIES.md) · [REQUIREMENTS.md](../ref-docs/REQUIREMENTS.md) (FR-01–FR-25 · BR G1–G12 R1–R4 · NFR-01–NFR-10) · [DESIGN.md](../ref-docs/DESIGN.md) · [TEST-DATA.md](../ref-docs/TEST-DATA.md) |
| อ้างอิงเกณฑ์ตรวจ | โจทย์กลาง หัวข้อ "ข้อกำหนดของเว็บเพื่อการตรวจ" (V1–V16) · ไฟล์โจทย์ `01_roadcount.md` หัวข้อ 5 (R1–R4) และหัวข้อ 9 (Test Case ขั้นต่ำ 17 ข้อ) |
| ผลสำรวจก่อนหน้า | [EXPLORATION.md](EXPLORATION.md) (C1–C8 · 120 กรณี · ✅ 116 · ⚠️ 4 · ❌ 0) · [CHARTERS.md](CHARTERS.md) |
| เครื่องมือ | Playwright Test (TypeScript) ใน `app/node_modules` (`npx playwright test`) · Pillow / ffmpeg สร้าง fixture · ffmpeg แปลงวิดีโอเป็น GIF |
| จำนวน Test Case | **112 ข้อ** (รหัส `TC-…`) · มี Test Case ขั้นต่ำของหัวข้อ 9 ครบ 17 ข้อด้วยรหัสเดิม |

---

## 1. ขอบเขต

**ในขอบเขต:** ทุกกติกา R1–R4 · G1–G12 ที่สังเกตได้จากหน้าเว็บ/API · V1–V16 ของชุดทดสอบผู้สอน · telemetry 2 upstream · NGINX `least_conn` + failover (หยุด `mock-ai-1`) · API ทดสอบ · `build-stamp` · หน้า `/results` ไม่แบ่งหน้าและอัปเดตเอง · ตัวกรองสถานะ (Should) · ภาพต้นฉบับ/เหตุผลของสถานะ (Could) · `BUG_MODE=1` (ใช้ในระยะ D5)

**นอกขอบเขต (เหตุผล):**

| เรื่อง | เหตุผล | ที่ตรวจแทน |
|---|---|---|
| unit test ใน TEST-DATA (G5 ล้มเหลว 1 ครั้ง · G5 หมดเวลา 60 วินาที · G9 ขอบเที่ยงคืนด้วย `created_at` ปลอม) | ต้องใช้ stub/fake timer หรือแทรกข้อมูลลงฐานข้อมูลตรง ซึ่งขัดกับ black-box · mock ไม่มีคำสั่ง "ล้ม 1 ครั้ง" | unit test ของทีมพัฒนา (ระยะ B) · ฝั่ง black-box ใช้ TC-G9-9 ตรวจวันตามเวลาไทยแทน |
| upstream ล่มทั้ง 2 ตัวพร้อมกัน (กรณี G5 ลำดับที่ 6 ใน TEST-DATA) | `tools/stack.sh` มีเฉพาะ `stop-mock1` · การหยุด `mock-ai-0` ต้องสั่ง docker ใน project ของเว็บโดยตรง | บันทึกเป็นความเสี่ยงที่เหลือ (หัวข้อ 9) |
| NFR-01 · NFR-02 · NFR-03 · NFR-08 (SLO บน GPU · ความแม่นของโมเดล · เวลาเทรน) และ FR-20–FR-23 ส่วนที่รันบนเครื่องเช่า | วัดในระยะ M และ C บน GPU จริง | `results/` ของระยะ M/C · ฝั่ง D ตรวจเฉพาะส่วนที่เว็บโหมดจำลองสังเกตได้ (TC-EVAL-1 · TC-LB-1 · TC-NGX-1) |
| NFR-04 เวลาเปิดระบบจาก clone ใหม่ ≤ 600 วินาที | ต้อง clone ใหม่และ build ทั้งระบบ | TC-HEALTH-1 ตรวจ health และจับเวลาเมื่อจำเป็นต้องสั่ง `tools/stack.sh up` ใหม่ |
| NFR-07 ค่า API key ผิดแล้ว NGINX ตอบ 401 | พอร์ต NGINX ของโหมดจำลองไม่ได้เปิดให้ฝั่งทดสอบเรียกตรง | ระยะ C (`gpu-e2e.gif`) |

---

## 2. สภาพแวดล้อมและข้อตกลง

| เรื่อง | ข้อตกลง |
|---|---|
| URL | `BASE=http://127.0.0.1:3431` · ถ้า `GET $BASE/api/health` ไม่ตอบ 200 ให้สั่ง `tools/stack.sh up` |
| บัญชี | `staff1` (U1) · `staff2` (U2) · `reviewer1` · `admin1` · รหัสผ่าน `Hw-test-pass` |
| API ทดสอบ | header `X-Test-Key: hw-test-key` · `POST /api/test/reset` · `POST /api/test/dispatcher` body `{"paused": true}` / `{"paused": false}` |
| fixture | สร้างด้วย Pillow ลง `test/e2e/fixtures/<กลุ่ม>/` · ภาพสีเทาเรียบ JPEG คุณภาพ 90 ขนาด **640 × 640** เว้นแต่ระบุ · ตรวจขนาดไฟล์และขนาดภาพหลังสร้างทุกครั้ง (assert) |
| ชื่อไฟล์ | ต้องขึ้นต้นด้วย `c<car>_b<bus>_t<truck>` แล้วต่อท้ายป้ายได้ เช่น `c16_b0_t0_k2.jpg` · **ห้ามใส่ป้ายนำหน้า** (`t02_c16…` ทำให้ mock อ่านเป็น `c5_b0_t0` · ยืนยันแล้วบนกระดานทีม) ยกเว้น TC-MOCK-1 · TC-MOCK-3 ที่ตั้งใจทดสอบชื่อผิดรูปแบบ |
| ก่อนทุก TC | `P-RESET` (เว้นแต่ระบุว่าต่อจาก TC ก่อนหน้า) · ทุก TC ที่หยุด Dispatcher ต้องเปิดคืนใน `afterEach` ไม่ว่าผ่านหรือไม่ |
| การรัน | `workers: 1` · รันทีละ TC ตามลำดับหัวข้อ 6 · stack นี้ใช้ร่วมกับทีม จึงต้องประกาศบนกระดานก่อนรัน และไม่ให้ agent อื่นส่งงานหรือ reset ระหว่างรัน |
| สถานะสุดท้าย | `OK` `WARN` `ALERT` `INVALID` `ERROR` · `QUEUED` `PROCESSING` ยังไม่สุดท้าย |
| วันที่ | ทุกข้อมูลส่งในวันทดสอบ · "วันนี้" = วันที่ปัจจุบันตามเวลา Asia/Bangkok รูปแบบ `YYYY-MM-DD` |
| session | เก็บ storage state ใน `/tmp` หรือ `test-results/` เท่านั้น ไม่ commit (NFR-07) |

### 2.1 ขั้นตอนมาตรฐาน (อ้างในคอลัมน์ "ขั้นตอน")

| รหัส | ขั้นตอน |
|---|---|
| `P-RESET` | `POST $BASE/api/test/reset` + `X-Test-Key` → คาด 200 · `GET /api/results` ของ `reviewer1` ได้ 0 รายการ |
| `P-LOGIN <user>` | เปิด `/login` → กรอก `login-username` · `login-password` (`Hw-test-pass`) → คลิก `login-submit` → รอเปลี่ยนหน้า |
| `P-UI-SUBMIT <ไฟล์> [ด่วน]` | ที่ `/submit` ใช้ `setInputFiles` กับ `submit-files` → ถ้าด่วนติ๊ก `submit-urgent` → คลิก `submit-send` → รอคำตอบของ `POST /api/batches` (เก็บรหัส HTTP) |
| `P-API-SUBMIT <user> <ไฟล์> [urgent]` | ใช้ `request` context ที่ล็อกอินเป็น `<user>` ส่ง `POST /api/batches` แบบ multipart `files[]` (+ `urgent=true`) → เก็บรหัส HTTP · body · header `Retry-After` · ใช้เตรียมข้อมูลจำนวนมากนอกช่วงบันทึกวิดีโอ |
| `P-WAIT` | poll `GET /api/results` ทุก 500 ms จนทุกรายการที่ส่งได้สถานะสุดท้าย · หมดเวลา 60 วินาที (ชุดที่มี `poison`/`fail2` 90 วินาที) |
| `P-ROW <ไฟล์>` | เปิด `/results` → อ่าน `result-row[data-item="<ไฟล์>"]` ทุกแอตทริบิวต์ (`data-status` `data-original-status` `data-urgent` `data-unit` `data-seq` `data-attempts` `data-upstream` `data-request-id`) → highlight แถวนั้นในวิดีโอ (`locator.highlight()`) |
| `P-PAUSE` · `P-RESUME` | `POST /api/test/dispatcher` `{"paused": true}` / `{"paused": false}` + `X-Test-Key` → คาด 200 |
| `P-COUNT` | จำนวนรายการจาก `GET /api/results` ของ `reviewer1` (ใช้ตรวจ "ไม่บันทึกรายการใดในชุด") |

### 2.2 หลักฐาน GIF (ทุก TC 1 ไฟล์)

- ไฟล์ `evidence/gif/TC-<รหัส>.gif` · **10 fps · กว้าง 960 px · ยาว ≤ 20 วินาที · ≤ 3 MB ต่อไฟล์ · รวมทุกไฟล์ ≤ 80 MB** (112 ไฟล์ → เฉลี่ยไม่เกิน 0.7 MB · เป้า 4–10 วินาทีต่อ TC)
- Playwright: `viewport 1280 × 720` · `recordVideo` เฉพาะ context ที่ใช้เป็นหลักฐาน · **การเตรียมข้อมูลจำนวนมากทำผ่าน `P-API-SUBMIT` ใน `request` context ที่ไม่บันทึกวิดีโอ แล้วจึงเปิด context ที่บันทึกวิดีโอเพื่อแสดงเฉพาะขั้นตรวจผล**
- แปลงด้วย (ตัดเหลือ 20 วินาทีสุดท้ายเสมอ):
  `ffmpeg -y -sseof -20 -i in.webm -vf "fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" TC-<รหัส>.gif`
  ถ้าเกิน 3 MB ให้ลด `max_colors` เป็น 64 หรือตัดความยาวเหลือ 12 วินาที
- TC ที่ผลอยู่ใน API/header/ไฟล์ล็อก (เช่น 429 + `Retry-After`, CSV, nginx log) ให้แสดงผลบนหน้าเว็บด้วย `page.setContent()` เป็นตารางสรุปค่าที่ได้เทียบค่าที่คาดพร้อมป้าย PASS/FAIL ต่อท้ายวิดีโอ 3 วินาที
- คอลัมน์ "GIF" ในตารางบอกว่าบันทึกช่วงใด · ✂ = ต้องเตรียมข้อมูลนอกวิดีโอเพื่อให้ GIF ≤ 20 วินาที

### 2.3 ระดับความสำคัญ

| ระดับ | ความหมาย |
|---|---|
| P1 | ผูกกับ V1–V16 หรือ Test Case ขั้นต่ำหัวข้อ 9 ของไฟล์โจทย์ · ต้องผ่าน 100% |
| P2 | กติกา Must อื่น (ค่าขอบเพิ่ม · สิทธิ์เพิ่ม · ความทนทาน) |
| P3 | Should / Could (FR-24 · FR-25) และกรณีเสริม |

---

## 3. Test Case

### 3.1 ระบบพื้นฐาน (V1 · FR-14 · FR-15)

| รหัส | ทดสอบ | ข้อมูลเข้า | ขั้นตอน | ผลที่คาด | อ้างอิง · ระดับ · GIF |
|---|---|---|---|---|---|
| TC-HEALTH-1 | `/api/health` | — | 1) `GET $BASE/api/health` 2) เปิด `$BASE/api/health` ในเบราว์เซอร์ 3) ถ้าไม่ตอบ: สั่ง `tools/stack.sh up` จับเวลาแล้วทำข้อ 1 ซ้ำทุก 5 วินาที | 200 · body `{"status":"ok"}` · ถ้าต้องเปิดใหม่ ได้ 200 ภายใน 600 วินาที | FR-15 · NFR-04 · V1 · P1 · GIF: หน้า JSON 3 วินาที |
| TC-SMOKE-1 | รายการปกติได้ `OK` | `c5_b0_t0.jpg` | `P-RESET` → `P-LOGIN staff1` → `P-UI-SUBMIT c5_b0_t0.jpg` → `P-WAIT` → `P-ROW c5_b0_t0.jpg` | 201 · 1 แถว `data-status="OK"` `data-original-status="OK"` `data-unit="U1"` `data-urgent="false"` `data-attempts="1"` `data-seq="1"` · `data-upstream` และ `data-request-id` ไม่ว่าง | FR-03 · FR-04 · FR-08 · V1 · P1 · GIF: ล็อกอินถึงแถว OK |
| TC-STAMP-1 | `build-stamp` ทุกหน้า | — | `P-LOGIN` แต่ละบทบาทแล้วเปิด `/login` `/submit` `/results` `/report` `/telemetry` (หน้าที่บทบาทนั้นเข้าได้) → อ่าน `build-stamp` | ทุกหน้ามี `build-stamp` ที่มีข้อความ `hw-32a-2cab5t` · `mock` · รหัส commit แบบสั้น (regex `[0-9a-f]{7,12}`) · เวลา UTC ต่างจากนาฬิกาเครื่องทดสอบ (UTC) ไม่เกิน 120 วินาที | FR-14 · FR-18 · P2 · GIF: เลื่อนดูท้าย 5 หน้า |

### 3.2 กติกาเฉพาะข้อ R1–R4 · G7 · mock (V2–V6)

ขั้นตอนร่วม: `P-RESET` → `P-LOGIN staff1` → `P-UI-SUBMIT` ไฟล์ของ TC (ชุดละ 1 ไฟล์ หรือรวมไฟล์ทั้งกลุ่มเป็น 1 ชุดใน `beforeAll` แล้วแต่ละ TC ทำ `P-ROW` ของตัวเอง) → `P-WAIT` → `P-ROW` · ทุกแถวต้องมี `data-original-status` = `data-status` (ยังไม่มีการแก้ผล) และ `data-attempts="1"` · ภาพ 640 × 640 เว้นแต่ระบุ · GIF: อัปโหลด → แถวผลที่ highlight (≤ 10 วินาที)

| รหัส | ทดสอบ | ข้อมูลเข้า | ขั้นตอน | ผลที่คาด | อ้างอิง · ระดับ |
|---|---|---|---|---|---|
| TC-R1-1 | R1 ต่ำกว่าเส้น T = 16 | `c15_b0_t0.jpg` (T 15) | ขั้นตอนร่วม · ส่ง 1 ไฟล์ → `P-ROW c15_b0_t0.jpg` | `data-status="OK"` | R1 · FR-08 · V2 · P1 |
| TC-R1-2 | R1 เท่ากับเส้น T = 16 | `c16_b0_t0.jpg` (T 16) | ขั้นตอนร่วม → `P-ROW c16_b0_t0.jpg` | `WARN` | R1 · V2 · P1 |
| TC-R1-3 | R1 สูงกว่าเส้น T = 16 | `c17_b0_t0.jpg` (T 17) | ขั้นตอนร่วม → `P-ROW c17_b0_t0.jpg` | `WARN` | R1 · V2 · P1 |
| TC-R1-4 | R1 ต่ำกว่าเส้น T = 31 | `c30_b0_t0.jpg` (T 30) | ขั้นตอนร่วม → `P-ROW c30_b0_t0.jpg` | `WARN` | R1 · V2 · P1 |
| TC-R1-5 | R1 เท่ากับเส้น T = 31 | `c31_b0_t0.jpg` (T 31) | ขั้นตอนร่วม → `P-ROW c31_b0_t0.jpg` | `ALERT` | R1 · V2 · P1 |
| TC-R1-6 | R1 สูงกว่าเส้น T = 31 | `c32_b0_t0.jpg` (T 32) | ขั้นตอนร่วม → `P-ROW c32_b0_t0.jpg` | `ALERT` | R1 · V2 · P1 |
| TC-R2-1 | R2 ต่ำกว่าเส้น 40% | `c7_b3_t0.jpg` (T 10 · H 3 = 30%) | ขั้นตอนร่วม → `P-ROW c7_b3_t0.jpg` | `OK` | R2 · V3 · P1 |
| TC-R2-2 | R2 เท่ากับเส้น 40% (400 > 400 ไม่จริง) | `c6_b4_t0.jpg` (T 10 · H 4 = 40%) | ขั้นตอนร่วม → `P-ROW c6_b4_t0.jpg` | `OK` | R2 · V3 · P1 |
| TC-R2-3 | R2 สูงกว่าเส้น 40% | `c5_b5_t0.jpg` (T 10 · H 5 = 50%) | ขั้นตอนร่วม → `P-ROW c5_b5_t0.jpg` | `WARN` | R2 · V3 · P1 |
| TC-R2-4 | R2 เมื่อ T = 0 (ไม่หารด้วย 0) | `c0_b0_t0.jpg` | ขั้นตอนร่วม → `P-ROW c0_b0_t0.jpg` | `OK` · ไม่เป็น `ERROR` | R2 · P2 |
| TC-R3-1 | R3 ต่ำกว่าเส้น `truck` = 8 | `c9_b0_t7.jpg` (T 16 · 43.8%) | ขั้นตอนร่วม → `P-ROW c9_b0_t7.jpg` | `WARN` | R3 · V4 · P1 |
| TC-R3-2 | R3 เท่ากับเส้น | `c8_b0_t8.jpg` | ขั้นตอนร่วม → `P-ROW c8_b0_t8.jpg` | `ALERT` | R3 · V4 · P1 |
| TC-R3-3 | R3 สูงกว่าเส้น | `c7_b0_t9.jpg` | ขั้นตอนร่วม → `P-ROW c7_b0_t9.jpg` | `ALERT` | R3 · V4 · P1 |
| TC-R4-1 | R4 ด้านสั้น 319 | `c5_b0_t0_s319.jpg` ภาพ **640 × 319** | ขั้นตอนร่วม → `P-ROW c5_b0_t0_s319.jpg` | `INVALID` | R4 · FR-04 · V5 · P1 |
| TC-R4-2 | R4 ด้านสั้น 320 | `c5_b0_t0_s320.jpg` ภาพ **640 × 320** | ขั้นตอนร่วม → `P-ROW c5_b0_t0_s320.jpg` | `OK` | R4 · V5 · P1 |
| TC-R4-3 | R4 ด้านสั้น 321 | `c5_b0_t0_s321.jpg` ภาพ **640 × 321** | ขั้นตอนร่วม → `P-ROW c5_b0_t0_s321.jpg` | `OK` | R4 · V5 · P1 |
| TC-R4-4 | R4 ภาพแนวตั้ง (ความกว้างเป็นด้านสั้น) | `c5_b0_t0_w319.jpg` ภาพ **319 × 640** | ขั้นตอนร่วม → `P-ROW c5_b0_t0_w319.jpg` | `INVALID` | R4 · P2 |
| TC-R4-5 | R4 อ่านขนาดจาก PNG (IHDR) | `c5_b0_t0_s319.png` PNG **640 × 319** | ขั้นตอนร่วม → `P-ROW c5_b0_t0_s319.png` | `INVALID` | R4 · P2 |
| TC-R4-6 | R4 อ่านขนาดจาก Progressive JPEG (SOF2) | `c5_b0_t0_prog319.jpg` Progressive **640 × 319** | ขั้นตอนร่วม → `P-ROW c5_b0_t0_prog319.jpg` | `INVALID` | R4 · P2 |
| TC-PRI-1 | G7 `INVALID` ชนะ `ALERT` | `c2_b0_t8_s319.jpg` ภาพ **640 × 319** (R4 · R3 · R2 เข้าทั้งหมด) | ขั้นตอนร่วม → `P-ROW c2_b0_t8_s319.jpg` | `INVALID` | G7 · R3 · R4 · V6 · P1 |
| TC-G7-2 | G7 `ALERT` ชนะ `WARN` | `c10_b0_t8.jpg` (R3 ALERT · R1 WARN T 18 · R2 WARN 44.4%) | ขั้นตอนร่วม → `P-ROW c10_b0_t8.jpg` | `ALERT` | G7 · V6 · P1 |
| TC-G7-3 | G7 R1 `ALERT` แม้ R2 ไม่เข้า | `c25_b8_t0.jpg` (T 33 · 24.2%) | ขั้นตอนร่วม → `P-ROW c25_b8_t0.jpg` | `ALERT` | G7 · R1 · P2 |
| TC-G7-4 | G7 `WARN` เดี่ยว | `c20_b10_t0.jpg` (T 30 · 33.3%) | ขั้นตอนร่วม → `P-ROW c20_b10_t0.jpg` | `WARN` | G7 · R1 · P2 |
| TC-MOCK-1 | ชื่อไม่ตรงรูปแบบ → ค่าตั้งต้น | `photo.jpg` 640 × 640 | ขั้นตอนร่วม → `P-ROW photo.jpg` | `OK` (mock ใช้ `c5_b0_t0`) | FR-17 · หัวข้อ 9 · P1 |
| TC-MOCK-2 | ชื่อมีข้อความต่อท้าย | `c12_b1_t3_a.jpg` (T 16) | ขั้นตอนร่วม → `P-ROW c12_b1_t3_a.jpg` | `WARN` (ข้อความต่อท้ายไม่เปลี่ยนจำนวน) | FR-17 · R1 · P2 |
| TC-MOCK-3 | ชื่อไม่ตรงรูปแบบ (PNG) | `IMG_0001.png` PNG 640 × 640 | ขั้นตอนร่วม → `P-ROW IMG_0001.png` | `OK` | FR-17 · P2 |
| TC-EVAL-1 | กติกาที่ใช้ทั้งการวัดผลและเว็บ (ตัวอย่างคำนวณด้วยมือ หัวข้อ 6 ของโจทย์) | 7 ไฟล์ 1 ชุด: `c12_b1_t2_e1.jpg` `c13_b1_t2_e1.jpg` `c20_b0_t1_e2.jpg` `c18_b0_t1_e2.jpg` `c3_b1_t8_e3.jpg` `c3_b1_t7_e3.jpg` `c5_b0_t0_e4.jpg` | ขั้นตอนร่วม → `P-ROW` ทั้ง 7 → จับคู่ เฉลย/answer ของภาพ 1–4 แล้วคำนวณ `status_agreement` จากสถานะที่เว็บให้ | สถานะ `OK` `WARN` `WARN` `WARN` `ALERT` `WARN` `OK` ตามลำดับ · ตรง 2 จาก 4 คู่ → `status_agreement` = **50.0** ตรงตัวอย่างในโจทย์ | FR-08 · FR-20 · FR-21 · FR-23 · R1–R3 · G7 · P3 |

### 3.3 การรับชุด G1 · G2 · G3 (V7 · V8)

ข้อตกลงร่วม: ชุดที่ถูกปฏิเสธต้องได้ HTTP 400 (body มี `rule` ตรงกติกา) · `submit-error` มองเห็นและมีข้อความ · `P-COUNT` ก่อนและหลังเท่ากัน · ไม่ผูก automated assertion กับถ้อยคำของข้อความ (EXPLORATION ข้อสังเกต C1)

| รหัส | ทดสอบ | ข้อมูลเข้า | ขั้นตอน | ผลที่คาด | อ้างอิง · ระดับ · GIF |
|---|---|---|---|---|---|
| TC-G1-1 | ชุด 0 ไฟล์ | ไม่เลือกไฟล์ · API: multipart ไม่มี `files[]` | `P-RESET` → `P-LOGIN staff1` → ที่ `/submit` คลิก `submit-send` โดยไม่เลือกไฟล์ → `P-API-SUBMIT staff1` ไม่มีไฟล์ → `P-COUNT` | ไม่มีการสร้างรายการ · `submit-error` แสดง (หรือปุ่มกดแล้วไม่ส่งพร้อมข้อความ) · API 400 · `P-COUNT` = 0 | G1 · FR-03 · P2 · GIF: กดส่งเปล่า → ข้อความ |
| TC-G1-2 | ชุด 1 ไฟล์ (เส้นล่าง) | `c5_b0_t0_01.jpg` | `P-RESET` → `P-LOGIN staff1` → `P-UI-SUBMIT` 1 ไฟล์ → `P-WAIT` → `P-COUNT` | 201 · 1 แถว `OK` | G1 · P2 · GIF: ส่ง → 1 แถว |
| TC-G1-3 | ชุด 2 ไฟล์ | `c5_b0_t0_01.jpg` `c5_b0_t0_02.jpg` | เหมือน TC-G1-2 แต่ 2 ไฟล์ | 201 · 2 แถว | G1 · P2 · GIF: ส่ง → 2 แถว |
| TC-G1-4 | ชุด 29 ไฟล์ | `c5_b0_t0_01.jpg` … `_29.jpg` | เหมือน TC-G1-2 แต่ 29 ไฟล์ | 201 · 29 แถว | G1 · P2 · GIF: ส่ง → นับแถว |
| TC-G1-5 | ชุด 30 ไฟล์ (เส้นบน) + เวลาประมวลผล | `c5_b0_t0_01.jpg` … `_30.jpg` | `P-RESET` → `P-LOGIN staff1` → `P-UI-SUBMIT` 30 ไฟล์ (เริ่มจับเวลาเมื่อคลิก) → เปิด `/results` รอจนไม่มีแถว `QUEUED`/`PROCESSING` (หยุดจับเวลา) | 201 · 30 แถว · ได้สถานะสุดท้ายครบ **≤ 60 วินาที** · ทั้ง 30 แถว `OK` | G1 · NFR-05 · V7 · P1 · GIF: คลิกส่ง → ตารางครบ (คาด < 20 วินาที; ถ้าเกินตัด 20 วินาทีสุดท้าย) |
| TC-G1-6 | ชุด 31 ไฟล์ | `c5_b0_t0_01.jpg` … `_31.jpg` | `P-RESET` → `P-LOGIN staff1` → `P-COUNT` → `P-UI-SUBMIT` 31 ไฟล์ → `P-COUNT` | 400 (`rule` = G1) · `submit-error` แสดง · `P-COUNT` เท่าเดิม (0) | G1 · V7 · P1 · GIF: เลือก 31 ไฟล์ → ข้อความ |
| TC-G2-1 | ไฟล์ 5,242,879 ไบต์ | `c5_b0_t0_5242879.jpg` JPEG 640 × 640 เติม segment COM ให้ขนาดพอดี | `P-RESET` → `P-LOGIN staff1` → `P-UI-SUBMIT` → `P-WAIT` → `P-ROW` | 201 · `OK` (ไม่เป็น `INVALID` = อ่าน SOF ที่อยู่หลัง COM ได้) | G2 · P2 · GIF: ส่ง → แถว OK |
| TC-G2-2 | ไฟล์ 5,242,880 ไบต์ (พอดีขีด) | `c5_b0_t0_5242880.jpg` | เหมือน TC-G2-1 | 201 · `OK` | G2 · V7 · P1 · GIF: ส่ง → แถว OK |
| TC-G2-3 | ไฟล์ 5,242,881 ไบต์ (เกิน 1 ไบต์) | `c5_b0_t0_5242881.jpg` | `P-RESET` → `P-LOGIN staff1` → `P-UI-SUBMIT` → `P-COUNT` | 400 (`rule` = G2) · `submit-error` · `P-COUNT` = 0 | G2 · V7 · P1 · GIF: ส่ง → ข้อความ |
| TC-G2-4 | PNG ถูกชนิด | `c5_b0_t0.png` PNG 640 × 640 | เหมือน TC-G2-1 | 201 · `OK` | G2 · P2 · GIF: ส่ง → แถว OK |
| TC-G2-5 | GIF ผิดชนิด | `c5_b0_t0.gif` GIF89a 640 × 640 | เหมือน TC-G2-3 | 400 · `submit-error` · ไม่บันทึก | G2 · P2 · GIF: ส่ง → ข้อความ |
| TC-G2-6 | BMP ผิดชนิด | `c5_b0_t0.bmp` 640 × 640 (1,228,854 ไบต์) | เหมือน TC-G2-3 | 400 · ไม่บันทึก | G2 · P2 · GIF: ส่ง → ข้อความ |
| TC-G2-7 | ไฟล์ข้อความ | `notes.txt` เนื้อ `hello` | เหมือน TC-G2-3 (ถ้า input มี `accept` ให้ใช้ `setInputFiles` ข้ามได้ หรือส่งผ่าน `P-API-SUBMIT`) | 400 · ไม่บันทึก | G2 · P2 · GIF: ส่ง → ข้อความ |
| TC-G2-8 | นามสกุลหลอก (ตัดสินจาก magic bytes) | `c5_b0_t0_fake.jpg` เนื้อเป็น GIF | เหมือน TC-G2-3 | 400 · ไม่บันทึก | G2 · P2 · GIF: ส่ง → ข้อความ |
| TC-G2-9 | ไฟล์ว่าง 0 ไบต์ | `c5_b0_t0_empty.jpg` | เหมือน TC-G2-3 | 400 · ไม่บันทึก | G2 · P2 · GIF: ส่ง → ข้อความ |
| TC-G2-10 | ชุดผสม (ปฏิเสธทั้งชุด ไม่บันทึกบางส่วน) | `c5_b0_t0_01.jpg` `_02.jpg` `_03.jpg` + `c5_b0_t0_5242881.jpg` | `P-RESET` → `P-LOGIN staff1` → `P-UI-SUBMIT` 4 ไฟล์ → `P-COUNT` → เปิด `/results` | 400 · `submit-error` · `P-COUNT` = 0 · `/results` ไม่มี `_01`–`_03` | G2 · FR-03 · V7 · P1 · GIF: ส่ง → ข้อความ → `/results` ว่าง |
| TC-G3-1 | ด่วน 4 ไฟล์ | `c5_b0_t0_u1.jpg` … `_u4.jpg` | `P-RESET` → `P-LOGIN staff1` → `P-UI-SUBMIT` 4 ไฟล์ ด่วน → `P-WAIT` → `P-ROW` ทั้ง 4 | 201 · 4 แถว `data-urgent="true"` | G3 · P2 · GIF: ติ๊กด่วน → 4 แถว |
| TC-G3-2 | ด่วน 5 ไฟล์ (พอดีขีด) | `c5_b0_t0_u1.jpg` … `_u5.jpg` | เหมือน TC-G3-1 แต่ 5 ไฟล์ | 201 · 5 แถว `data-urgent="true"` | G3 · V8 · P1 · GIF: ติ๊กด่วน → 5 แถว |
| TC-G3-3 | ด่วน 6 ไฟล์ | `c5_b0_t0_u1.jpg` … `_u6.jpg` | `P-RESET` → `P-LOGIN staff1` → `P-UI-SUBMIT` 6 ไฟล์ ด่วน → `P-COUNT` | 400 (`rule` = G3) · `submit-error` · `P-COUNT` = 0 | G3 · V8 · P1 · GIF: ติ๊กด่วน → ข้อความ |
| TC-G3-4 | ปกติ 6 ไฟล์ (เพดานด่วนไม่ใช้กับชุดปกติ) | `c5_b0_t0_u1.jpg` … `_u6.jpg` | เหมือน TC-G3-3 แต่ไม่ติ๊กด่วน → `P-WAIT` → `P-ROW` | 201 · 6 แถว `data-urgent="false"` | G3 · V8 · P1 · GIF: ไม่ติ๊ก → 6 แถว |

### 3.4 ลำดับการหยิบ G4 (V9) · ต้องหยุด Dispatcher

| รหัส | ทดสอบ | ข้อมูลเข้า | ขั้นตอน | ผลที่คาด | อ้างอิง · ระดับ · GIF |
|---|---|---|---|---|---|
| TC-G4-1 | 4 : 1 เมื่อมีปกติรอ (ข้อมูลเดียวกับ V9) | ชุด 1 ปกติ 10: `c5_b0_t0_n01.jpg` … `_n10.jpg` · ชุด 2 ด่วน 5: `c5_b0_t0_ua1.jpg` … `_ua5.jpg` · ชุด 3 ด่วน 5: `c5_b0_t0_ub1.jpg` … `_ub5.jpg` | `P-RESET` → `P-PAUSE` → `P-API-SUBMIT staff1` ชุด 1 → 2 → 3 ตามลำดับ (รอ 201 ก่อนส่งชุดถัดไป) → ตรวจ 20 แถว `QUEUED` และ `data-seq` ว่าง → เปิด `/results` (เริ่มวิดีโอ) → `P-RESUME` → `P-WAIT` → เรียงแถวตาม `data-seq` | `data-seq` 1–20 ไม่ซ้ำไม่ขาด · ลำดับ `ua1 ua2 ua3 ua4 n01 ua5 ub1 ub2 ub3 n02 ub4 ub5 n03…n10` · ไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ · ด่วนติดกัน 3 แล้วตัวที่ 4 เป็นด่วน (seq 4) · ด่วนติดกัน 4 แล้วถัดไปเป็นปกติ (seq 5 และ 10) · ด่วนทุกตัว `data-seq` ≤ 12 < `data-seq` ของ `n03` (= 13) | G4 · FR-06 · FR-16 · V9 · P1 · GIF ✂: เปิด Dispatcher → seq เติม → ตารางสรุปลำดับ |
| TC-G4-2 | ไม่มีปกติรอ → ด่วนติดกันได้ไม่จำกัด | ด่วน 5 `c5_b0_t0_ux1.jpg` … `_ux5.jpg` · ด่วน 5 `c5_b0_t0_uy1.jpg` … `_uy5.jpg` | `P-RESET` → `P-PAUSE` → `P-API-SUBMIT staff1` ด่วน ux แล้ว uy → `P-RESUME` → `P-WAIT` | `data-seq` 1–10 เป็นด่วนทั้งหมด · `ux*` ได้ 1–5 · `uy*` ได้ 6–10 | G4 · V9 · P2 · GIF ✂: เปิด Dispatcher → ตาราง seq |
| TC-G4-3 | ในกลุ่มเดียวกันเรียงตามเวลารับ | ปกติ 3 `c5_b0_t0_na1.jpg` … `_na3.jpg` แล้วปกติ 3 `c5_b0_t0_nb1.jpg` … `_nb3.jpg` | `P-RESET` → `P-PAUSE` → `P-API-SUBMIT staff1` ชุด na แล้วชุด nb → `P-RESUME` → `P-WAIT` | `data-seq` ของ `na*` ทุกตัว < ของ `nb*` ทุกตัว (na = 1–3 · nb = 4–6) | G4 · P2 · GIF ✂: เปิด Dispatcher → ตาราง seq |

### 3.5 ลองซ้ำ G5 (V10)

| รหัส | ทดสอบ | ข้อมูลเข้า | ขั้นตอน | ผลที่คาด | อ้างอิง · ระดับ · GIF |
|---|---|---|---|---|---|
| TC-G5-2 | ล้มเหลว 2 ครั้งแล้วครั้งที่ 3 สำเร็จ | ชุดเดียว 5 ไฟล์: `c5_b0_t0_fail2.jpg` `c5_b0_t0_poison.jpg` `c15_b0_t0_k1.jpg` `c16_b0_t0_k2.jpg` `c5_b0_t8_k3.jpg` | `P-RESET` → บันทึกจำนวนบรรทัดของ `nginx_access.log` → `P-LOGIN staff1` → `P-UI-SUBMIT` 5 ไฟล์ → `P-WAIT` (90 วินาที) → `P-ROW c5_b0_t0_fail2.jpg` | `data-status="OK"` · `data-attempts="3"` | G5 · FR-07 · FR-17 · V10 · P1 · GIF: ส่ง 5 ไฟล์ → แถว fail2 |
| TC-G5-3 | ล้มเหลว 3 ครั้ง → `ERROR` ไม่มีครั้งที่ 4 | ชุดเดียวกับ TC-G5-2 | ต่อจาก TC-G5-2 → `P-ROW c5_b0_t0_poison.jpg` → รอเพิ่ม 5 วินาทีแล้วอ่านซ้ำ → นับบรรทัดใหม่ใน `nginx_access.log` ที่ `$status` = 500 | `data-status="ERROR"` · `data-attempts="3"` ทั้ง 2 ครั้งที่อ่าน (ไม่เพิ่มเป็น 4) · บรรทัด 500 ใหม่ใน log = 5 (fail2 2 + poison 3) ถ้าไม่มีงานอื่นในช่วงนั้น | G5 · FR-07 · V10 · P1 · GIF: แถว poison ERROR + ตารางนับ log |
| TC-G5-4 | รายการอื่นในชุดไม่ถูกรบกวน | ชุดเดียวกับ TC-G5-2 | ต่อจาก TC-G5-2 → `P-ROW` ของ `k1` `k2` `k3` | `OK` · `WARN` · `ALERT` ตามลำดับ · `data-attempts="1"` ทั้ง 3 | G5 · V10 · P1 · GIF: 3 แถวที่ highlight |
| TC-G5-7 | ภาพเล็กที่ประมวลผลไม่สำเร็จเป็น `ERROR` | `c5_b0_t0_poison_s319.jpg` ภาพ 640 × 319 | `P-RESET` → `P-LOGIN staff1` → `P-UI-SUBMIT` → `P-WAIT` (90 วินาที) → `P-ROW` | `ERROR` (ไม่ใช่ `INVALID`) · `data-attempts="3"` | G5 · G7 · R4 · P2 · GIF: ส่ง → แถว ERROR |

### 3.6 เพดาน 429 G6 (V11) · ต้องหยุด Dispatcher · เตรียมข้อมูลนาน

เตรียมร่วม (นอกวิดีโอ ✂): `P-RESET` → `P-PAUSE` → `P-API-SUBMIT staff1` ปกติ 5 ชุด × 30 (`c5_b0_t0_p001.jpg` … `p150`) + 1 ชุด × 20 (`p151` … `p170`) → P = 170 · ชุดที่ถูกปฏิเสธไม่ถูกบันทึก จึงใช้ชื่อซ้ำได้ · `afterAll`: `P-RESUME`

| รหัส | ทดสอบ | ข้อมูลเข้า | ขั้นตอน | ผลที่คาด | อ้างอิง · ระดับ · GIF |
|---|---|---|---|---|---|
| TC-G6-1 | P + n = 199 | ปกติ 29 ไฟล์ `p171` … `p199` | เตรียมร่วม → `P-API-SUBMIT staff1` 29 ไฟล์ | 201 · P = 199 | G6 · FR-05 · V11 · P1 · GIF ✂: ตารางผล + `telemetry-pending` 199 |
| TC-G6-2 | P + n = 200 | ปกติ 1 ไฟล์ `p200` | ต่อจาก TC-G6-1 → `P-LOGIN staff1` → `P-UI-SUBMIT p200` → `P-LOGIN admin1` → `/telemetry` | 201 · `telemetry-pending` = **200** | G6 · FR-05 · FR-13 · V11 · P1 · GIF: ส่ง → telemetry 200 |
| TC-G6-3 | P + n = 201 | ปกติ 1 ไฟล์ `p201` | ต่อจาก TC-G6-2 → `P-COUNT` → `P-LOGIN staff1` → `P-UI-SUBMIT p201` (ดักคำตอบ) → `P-COUNT` | **429** · header `Retry-After: 60` · `submit-error` แสดงเวลารอ 60 วินาที · `P-COUNT` เท่าเดิม (200) | G6 · FR-05 · V11 · P1 · GIF: ส่ง → ข้อความ 429 + ตาราง header |
| TC-G6-4 | P + n = 209 | ปกติ 9 ไฟล์ `p201` … `p209` | ต่อจาก TC-G6-3 → `P-API-SUBMIT staff1` 9 ไฟล์ | 429 · `Retry-After: 120` (⌈9 ÷ 8⌉ × 60) · ไม่บันทึก | G6 · P2 · GIF ✂: ตาราง status/header |
| TC-G6-5 | P + n = 230 | ปกติ 30 ไฟล์ `p201` … `p230` | ต่อจาก TC-G6-4 → `P-API-SUBMIT staff1` 30 ไฟล์ | 429 · `Retry-After: 240` (⌈30 ÷ 8⌉ × 60) · ไม่บันทึก | G6 · P2 · GIF ✂: ตาราง status/header |
| TC-G6-6 | ชุดด่วนไม่ถูกนับ/ไม่ถูกปฏิเสธ | ด่วน 5 ไฟล์ `c5_b0_t0_g1.jpg` … `_g5.jpg` | ต่อจาก TC-G6-5 → `P-LOGIN staff1` → `P-UI-SUBMIT` 5 ไฟล์ ด่วน → `P-LOGIN admin1` → `/telemetry` | 201 · 5 แถว `data-urgent="true"` · `telemetry-pending` ยังเป็น 200 | G6 · G3 · FR-05 · V11 · P1 · GIF: ส่งด่วน → telemetry 200 |
| TC-G6-9 | P นับทั้งระบบข้ามหน่วยงาน | ปกติ 1 ไฟล์ `c5_b0_t0_q1.jpg` โดย `staff2` | ต่อจาก TC-G6-6 → `P-LOGIN staff2` → `P-UI-SUBMIT` | 429 · `Retry-After: 60` · `submit-error` · ไม่บันทึกของ U2 | G6 · P2 · GIF: staff2 ส่ง → 429 |
| TC-G6-7 | ส่งพร้อมกัน 2 ชุดที่ P = 199 | ปกติ 1 ไฟล์ 2 ชุด `c5_b0_t0_c1.jpg` · `c5_b0_t0_c2.jpg` | `P-RESET` → `P-PAUSE` → `P-API-SUBMIT` รวม 199 ไฟล์ (`p001`–`p199`) → ยิง 2 คำขอพร้อมกันด้วย `Promise.all` → `P-COUNT` | ได้ 201 หนึ่งชุด และ 429 หนึ่งชุดเท่านั้น · `P-COUNT` = 200 · `telemetry-pending` = 200 | G6 · P2 · GIF ✂: ตาราง 2 คำตอบ + telemetry |
| TC-G6-8 | คิวว่างแล้วรับปกติ | ปกติ 1 ไฟล์ `p201` | ต่อจาก TC-G6-7 → `P-RESUME` → รอ `telemetry-pending` = 0 (≤ 120 วินาที) → `P-LOGIN staff1` → `P-UI-SUBMIT p201` | 201 · แถว `p201` ได้ `OK` | G6 · P2 · GIF ✂: telemetry 0 → ส่ง → OK |

### 3.7 การแก้ผล G8 (V12)

เตรียมร่วม: `P-RESET` → `P-API-SUBMIT staff1` `c5_b0_t0_r1.jpg` (`OK`) และ `c16_b0_t0_r2.jpg` (`WARN`) → `P-WAIT` → `P-LOGIN reviewer1` → `/results` · ช่องว่าง `␣` = U+0020 · จำนวนตัวอักษร = Unicode code point หลัง trim

| รหัส | ทดสอบ | ข้อมูลเข้า | ขั้นตอน | ผลที่คาด | อ้างอิง · ระดับ · GIF |
|---|---|---|---|---|---|
| TC-G8-1 | เหตุผล 9 ตัวอักษร | แถว `r1` · `override-status` = `WARN` · `override-reason` = `ภาพมืดมาก` (9) | เตรียมร่วม → คลิก `override-open` ของ `r1` → เลือกสถานะ → กรอกเหตุผล → `override-submit` | ปฏิเสธ (API 400) · `override-error` แสดง · `data-status="OK"` `data-original-status="OK"` | G8 · FR-10 · V12 · P1 · GIF: เปิดกล่อง → error |
| TC-G8-2 | เหตุผล 10 ตัวอักษร | แถว `r1` → `WARN` · `ภาพมืดมากๆ` (10) | ต่อจาก TC-G8-1 (หรือเตรียมร่วม) → กรอกใหม่ → `override-submit` → อ่านแถว + `GET /api/results` | รับ (200) · `data-status="WARN"` · `data-original-status="OK"` · ข้อมูล override มี ผู้แก้ `reviewer1` · เวลา · เหตุผล · สถานะเดิม `OK` | G8 · FR-10 · V12 · P1 · GIF: กรอก → แถวเปลี่ยน |
| TC-G8-3 | เหตุผล 11 ตัวอักษร | แถว `r2` → `ALERT` · `นับรถผิดจุด` (11) | เตรียมร่วม → `override-open` ของ `r2` → `override-submit` | รับ · `data-status="ALERT"` · `data-original-status="WARN"` | G8 · V12 · P1 · GIF: กรอก → แถวเปลี่ยน |
| TC-G8-4 | ช่องว่างหัวท้ายไม่นับ | แถว `r1` → `WARN` · `␣␣␣ภาพมืดมาก␣␣␣` (15 ก่อน trim · 9 หลัง trim) | เตรียมร่วม → `override-open` `r1` → `override-submit` | ปฏิเสธ · `override-error` · `data-status="OK"` | G8 · P2 · GIF: กรอก → error |
| TC-G8-5 | ช่องว่างล้วน | แถว `r1` → `WARN` · ช่องว่าง 12 ตัว | เหมือน TC-G8-4 | ปฏิเสธ · `override-error` · `data-status="OK"` | G8 · P2 · GIF: กรอก → error |
| TC-G8-6 | `staff1` แก้ผลไม่ได้ | id ของแถว `r1` · body `{"status":"WARN","reason":"นับรถผิดจุด"}` | เตรียมร่วม → `P-LOGIN staff1` → `/results` ตรวจไม่มี `override-open` → `POST /api/results/<id>/override` ด้วย session `staff1` | ไม่มีปุ่ม `override-open` · API **403** · แถวไม่เปลี่ยน | G8 · G12 · FR-02 · V12 · P1 · GIF: `/results` ไม่มีปุ่ม + ตาราง 403 |
| TC-G8-7 | `admin1` แก้ผลไม่ได้ | เหมือน TC-G8-6 ด้วย session `admin1` | เตรียมร่วม → `P-LOGIN admin1` → `POST /api/results/<id>/override` | **403** · แถวไม่เปลี่ยน | G8 · G12 · V12 · V14 · P1 · GIF ✂: ตาราง 403 |
| TC-G8-8 | แก้ซ้ำแล้วสถานะเดิมยังคงเป็นค่าที่ระบบตัดสิน | แถว `r1`: `OK`→`WARN`→`ALERT`→`OK` เหตุผล `นับรถผิดจุด` ทุกครั้ง | เตรียมร่วม → `override-open` 3 รอบ → อ่านแถวหลังแต่ละรอบ | ทุกรอบ `data-original-status="OK"` · `data-status` = ค่าใหม่ล่าสุด · ข้อมูล override ล่าสุดมีสถานะก่อนแก้ = `ALERT` ผู้แก้ `reviewer1` | G8 · FR-08 · FR-10 · P2 · GIF: 3 รอบ |
| TC-G8-9 | แก้รายการ `ERROR` ได้ (DESIGN หัวข้อ 4: ผู้ตรวจทานแก้สถานะสุดท้ายทุกแบบได้) | `c5_b0_t0_poison.jpg` → `OK` · `นับรถผิดจุด` | `P-RESET` → `P-API-SUBMIT staff1` → `P-WAIT` (ได้ `ERROR`) → `P-LOGIN reviewer1` → `override-open` → `override-submit` | รับ · `data-status="OK"` · `data-original-status="ERROR"` (ตัดสินข้อ ⚠️ C7 ของ EXPLORATION ตาม DESIGN) | G8 · P2 · GIF: แถว ERROR → OK |
| TC-G8-10 | แก้รายการที่ยังไม่สุดท้าย / ค่าใหม่ไม่อนุญาต | (ก) `c5_b0_t0_q1.jpg` สถานะ `QUEUED` → `WARN` · (ข) แถว `r1` → `ERROR` · (ค) แถว `r1` → `QUEUED` · เหตุผล `นับรถผิดจุด` | `P-RESET` → `P-PAUSE` → `P-API-SUBMIT staff1` q1 → `POST override` (ก) ด้วย `reviewer1` → `P-RESUME` → เตรียมร่วม → (ข) (ค) | (ก) (ข) (ค) ได้ 400 · สถานะไม่เปลี่ยน | G8 · P3 · GIF ✂: ตารางคำตอบ 3 ข้อ |

### 3.8 รายงาน G9 · G10 · G11 (V13)

เตรียมร่วม (นอกวิดีโอ ✂): `P-RESET` → ส่งด้วย `P-API-SUBMIT staff1` (U1) ชุดละ ≤ 30 ไฟล์ตามตาราง (ชื่อไฟล์: `OK` = `c5_b0_t0_o###.jpg` · `WARN` = `c16_b0_t0_w###.jpg` · `ALERT` = `c5_b0_t8_a###.jpg` · `INVALID` = `c5_b0_t0_i###_s319.jpg` ภาพ 640 × 319 · `ERROR` = `c5_b0_t0_e###_poison.jpg`) → `P-WAIT` → วิดีโอเริ่มที่ `P-LOGIN reviewer1` → `/report` (วันนี้) → อ่าน `report-row[data-unit="U1"]`

| รหัส | ทดสอบ | ข้อมูลเข้า (U1 วันนี้) | ขั้นตอน | ผลที่คาด (`report-row` ของ U1) | อ้างอิง · ระดับ · GIF |
|---|---|---|---|---|---|
| TC-G9-1 | ตัวหาร 0 → `NA` | `INVALID` 2 | เตรียมร่วม → `/report` | `data-ok-rate="NA"` · `data-alert="none"` · `data-total="2"` · `data-n-invalid="2"` | G9 · FR-11 · V13 · P1 · GIF ✂ |
| TC-G9-2 | ปัดครึ่งขึ้น 6.25 → 6.3 | `OK` 1 · `WARN` 15 | เตรียมร่วม → `/report` | `6.3` · `red` · total 16 | G9 · G10 · V13 · P1 · GIF ✂ |
| TC-G9-3 | ปัดครึ่งขึ้น 71.25 → 71.3 (ไม่ใช่ปัดแบบธนาคาร) | `OK` 57 · `WARN` 20 · `ALERT` 3 | เตรียมร่วม (3 ชุด) → `/report` | `71.3` · `none` · total 80 | G9 · V13 · P1 · GIF ✂ |
| TC-G10-1 | ต่ำกว่าเกณฑ์ 0.1 → แดง | `OK` 51 · `WARN` 20 · `ALERT` 2 | เตรียมร่วม → `/report` | `69.9` · `data-alert="red"` · total 73 | G10 · FR-11 · V13 · P1 · GIF ✂ |
| TC-G10-2 | เท่ากับเกณฑ์ → ไม่แดง | `OK` 7 · `WARN` 3 | เตรียมร่วม → `/report` | `70.0` · `none` · total 10 | G10 · V13 · P1 · GIF ✂ |
| TC-G10-3 | สูงกว่าเกณฑ์ 0.1 → ไม่แดง | `OK` 47 · `WARN` 18 · `ALERT` 2 | เตรียมร่วม → `/report` | `70.1` · `none` · total 67 | G10 · V13 · P1 · GIF ✂ |
| TC-G9-4 | ไม่นับ `INVALID` `ERROR` ในตัวหาร | `OK` 7 · `WARN` 3 · `INVALID` 5 · `ERROR` 1 | เตรียมร่วม (P-WAIT 90 วินาที) → `/report` | `70.0` (ไม่ใช่ 43.8) · `none` · total 16 · `data-n-invalid="5"` · `data-n-error="1"` | G9 · V13 · P1 · GIF ✂ |
| TC-G9-5 | ใช้สถานะหลังแก้ผล (OK → WARN) | ข้อมูล TC-G10-2 + แก้ `OK` 1 รายการ → `WARN` เหตุผล `นับรถผิดจุด` | เตรียมข้อมูล TC-G10-2 → `P-LOGIN reviewer1` → `/report` (70.0) → `/results` แก้ผล → `/report` | ก่อนแก้ `70.0` `none` → หลังแก้ `60.0` · `red` · total 10 · `data-n-ok="6"` `data-n-warn="4"` | G9 · G10 · G8 · V13 · P1 · GIF: report → แก้ → report |
| TC-G9-6 | แก้ WARN → INVALID ออกจากตัวหาร | ข้อมูล TC-G10-2 + แก้ `WARN` 1 รายการ → `INVALID` | เหมือน TC-G9-5 | `77.8` · `none` · total 10 · `data-n-invalid="1"` | G9 · V13 · P2 · GIF: report → แก้ → report |
| TC-G9-7 | แยกหน่วยงาน | U1 (`staff1`): `OK` 7 · `WARN` 3 · U2 (`staff2`): `OK` 1 · `WARN` 15 | เตรียมร่วม (2 บัญชี) → `/report` | `report-row` 2 แถว · U1 `70.0` `none` total 10 · U2 `6.3` `red` total 16 | G9 · G10 · G12 · V13 · P1 · GIF ✂ |
| TC-G9-9 | วันของรายงานตามเวลา Asia/Bangkok | ข้อมูล TC-G10-2 (ส่งวันนี้) | เตรียมข้อมูล → `/report` ตรวจค่าเริ่มต้นของ `report-date` → เปลี่ยน `report-date` เป็นเมื่อวาน → กลับเป็นวันนี้ | ค่าเริ่มต้น = วันนี้ตาม Asia/Bangkok (คำนวณด้วย `Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok'})`) · เมื่อวาน: U1 U2 total 0 · `NA` · `none` · วันนี้: U1 total 10 | G9 · FR-11 · P2 · GIF: เปลี่ยนวัน 2 ครั้ง |
| TC-G11-1 | CSV คอลัมน์และตัวเลขตรง `report-row` | ข้อมูล TC-G9-7 | เตรียมข้อมูล → `/report` → คลิก `report-export-csv` (รอ event `download`) → อ่านไฟล์ → เทียบกับ `report-row` ทั้ง 2 แถว | บรรทัดแรก `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · `<วันนี้>,U1,10,7,3,0,0,0,70.0` · `<วันนี้>,U2,16,1,15,0,0,0,6.3` · ทุกตัวเลขตรง `data-total` `data-n-*` `data-ok-rate` ของหน่วยงานเดียวกัน | G11 · FR-12 · V13 · P1 · GIF: คลิก → ตารางเทียบ CSV/row |
| TC-G11-2 | CSV เมื่อไม่มีรายการ | ไม่มีข้อมูล (หลัง reset) | `P-RESET` → `P-LOGIN reviewer1` → `/report` → `report-export-csv` | หัวคอลัมน์ + แถว `U1` และ `U2` ที่ total `0` และ `ok_rate` `NA` · `report-row` 2 แถว `NA` | G11 · FR-12 · P2 · GIF: คลิก → ตาราง CSV |

### 3.9 สิทธิ์ G12 (V14 · V1)

| รหัส | ทดสอบ | ข้อมูลเข้า | ขั้นตอน | ผลที่คาด | อ้างอิง · ระดับ · GIF |
|---|---|---|---|---|---|
| TC-G12-1 | `staff2` ไม่เห็นรายการของ U1 | `staff1` ส่ง `c5_b0_t0_x1.jpg` · `staff2` ส่ง `c5_b0_t0_x2.jpg` | `P-RESET` → `P-API-SUBMIT` ทั้ง 2 บัญชี → `P-WAIT` → `P-LOGIN staff2` → `/results` → `GET /api/results` → `GET /api/results/<id x1>/image` ด้วย `staff2` | `/results` มีเฉพาะ `x2` (`data-unit="U2"`) · API ไม่มีรายการ U1 · ภาพของ `x1` → **403** | G12 · FR-02 · FR-09 · V14 · P1 · GIF: `/results` ของ staff2 |
| TC-G12-2 | `reviewer1` เห็นทุกหน่วยงาน | ข้อมูล TC-G12-1 | ต่อจาก TC-G12-1 → `P-LOGIN reviewer1` → `/results` | เห็น 2 แถว (`U1` และ `U2`) · มี `override-open` ทุกแถว | G12 · FR-09 · P2 · GIF: `/results` 2 แถว |
| TC-G12-3 | `admin1` ส่งงานไม่ได้ | `c5_b0_t0.jpg` | `P-RESET` → `P-LOGIN admin1` → เปิด `/submit` → `POST /api/batches` ด้วย session `admin1` → `P-COUNT` | `/submit` ถูกพากลับ `/login` หรือได้ 403 · API **403** · `P-COUNT` = 0 | G12 · FR-02 · V14 · P1 · GIF: เปิด /submit → ผล + ตาราง 403 |
| TC-G12-4 | `admin1` แก้ผลไม่ได้ (ผ่าน API) และไม่เห็น `/results` | id ของ `c5_b0_t0_x1.jpg` | `P-RESET` → `P-API-SUBMIT staff1` → `P-WAIT` → `P-LOGIN admin1` → เปิด `/results` → `POST /api/results/<id>/override` | `/results` ถูกพากลับ `/login` หรือ 403 · `GET /api/results` 403 · override **403** | G12 · FR-02 · V14 · P1 · GIF: เปิด /results → ผล |
| TC-G12-5 | `staff1` เปิด `/telemetry` ไม่ได้ | — | `P-LOGIN staff1` → เปิด `/telemetry` → `GET /api/telemetry` | ถูกพากลับ `/login` หรือ 403 · API 403 · ไม่มี `telemetry-pending` บนหน้า | G12 · FR-02 · FR-13 · V14 · P1 · GIF: เปิด /telemetry → ผล |
| TC-G12-6 | `staff1` เปิดรายงาน/CSV ไม่ได้ | — | `P-LOGIN staff1` → เปิด `/report` → `GET /api/report?date=<วันนี้>` → `GET /api/report/csv?date=<วันนี้>` | หน้า: พากลับ `/login` หรือ 403 · API 403 ทั้งคู่ | G12 · FR-02 · P2 · GIF: เปิด /report → ผล |
| TC-G12-7 | `reviewer1` ส่งงานไม่ได้ | `c5_b0_t0.jpg` | `P-RESET` → `P-LOGIN reviewer1` → เปิด `/submit` → `POST /api/batches` → `P-COUNT` | หน้า: พากลับ `/login` หรือ 403 · API **403** · `P-COUNT` = 0 | G12 · FR-02 · P2 · GIF: เปิด /submit → ผล |
| TC-G12-8 | ล็อกอินครบ 4 บัญชีและหน้าหลักตามบทบาท | `staff1` `staff2` `reviewer1` `admin1` · `Hw-test-pass` | `P-LOGIN` ทีละบัญชี → อ่าน URL หลังเข้าสู่ระบบ → `GET /api/auth/me` → ออกจากระบบ | ทุกบัญชีเข้าได้ · `staff1` `staff2` → `/submit` · `reviewer1` → `/results` · `admin1` → `/telemetry` · `/api/auth/me` 200 ตรงบทบาทและหน่วยงาน | G12 · FR-01 · V1 · P1 · GIF: ล็อกอิน 4 รอบ (≤ 20 วินาที) |
| TC-G12-9 | รหัสผิดเข้าไม่ได้ | `staff1` / `wrong-pass` | เปิด `/login` → กรอก → `login-submit` → `GET /api/auth/me` | `login-error` แสดง · URL ยังเป็น `/login` · `/api/auth/me` 401 | G12 · FR-01 · V1 · P1 · GIF: กรอกผิด → error |
| TC-G12-10 | ไม่ล็อกอิน | — | context ใหม่ไม่มี cookie → เปิด `/results` `/submit` `/report` `/telemetry` → `GET /api/results` | ทุกหน้าพากลับ `/login` · API **401** | G12 · FR-02 · P2 · GIF: เปิด 4 หน้า → /login |
| TC-G12-11 | ออกจากระบบแล้ว session ใช้ไม่ได้ | `staff1` | `P-LOGIN staff1` → เก็บ cookie → ออกจากระบบ (`POST /api/auth/logout` หรือปุ่มบนหน้า) → ใช้ cookie เดิมเรียก `GET /api/auth/me` `GET /api/results` → เปิด `/results` | API 401 ทั้งคู่ · `/results` พากลับ `/login` | FR-01 · P2 · GIF: logout → /login |

### 3.10 ระบบ · telemetry 2 upstream · NGINX · failover · หน้าผล · API ทดสอบ (V15 · V16)

| รหัส | ทดสอบ | ข้อมูลเข้า | ขั้นตอน | ผลที่คาด | อ้างอิง · ระดับ · GIF |
|---|---|---|---|---|---|
| TC-TEL-1 | `/telemetry` เริ่มต้นและนับ pending | ปกติ 3 `c5_b0_t0_t1.jpg` … `_t3.jpg` + ด่วน 2 `c5_b0_t0_tu1.jpg` `_tu2.jpg` | `P-RESET` → `P-LOGIN admin1` → `/telemetry` (อ่านค่า) → `P-PAUSE` → `P-API-SUBMIT staff1` ปกติ 3 และด่วน 2 → รอ 2 วินาที → อ่าน `telemetry-pending` → `P-RESUME` → รอ ≤ 10 วินาที | หลัง reset: `upstream-row` **2 แถว** · `data-count="0"` · `data-upstream` ไม่ว่าง · pending 0 · หลังส่ง: pending = **3** (ไม่นับด่วน) · หลังเปิด: pending 0 | FR-13 · FR-16 · G6 · P2 · GIF: หน้า telemetry 0 → 3 → 0 |
| TC-LB-1 | ส่ง 30 รายการแล้วกระจาย 2 upstream | `c5_b0_t0_v01.jpg` … `_v30.jpg` | `P-RESET` → บันทึกจำนวนบรรทัดของ `nginx_access.log` → `P-LOGIN staff1` → `P-UI-SUBMIT` 30 ไฟล์ → `P-WAIT` → `P-LOGIN admin1` → `/telemetry` → อ่านบรรทัดใหม่ของ log | ครบ 30 รายการภายใน 60 วินาที · `upstream-row` **2 แถว** `data-count` > 0 ทั้งคู่ · ผลรวม `data-count` ≥ 30 · `data-state="up"` ทั้งคู่ · บรรทัดใหม่ใน log มีค่า `$upstream_addr` ต่างกัน **2 ค่า** ตรงกับ `data-upstream` ของ 2 แถว | FR-13 · FR-22 · NFR-05 · V15 · P1 · GIF: telemetry + ตาราง upstream ใน log |
| TC-NGX-1 | ตรวจย้อนได้: `X-Request-Id` / `X-Upstream` ที่เว็บเก็บตรงกับ log | ข้อมูลจาก TC-LB-1 | ต่อจาก TC-LB-1 → `GET /api/results` ของ `staff1` → เทียบกับบรรทัดใหม่ใน log (แยกช่องด้วยเครื่องหมายขีดตั้ง) | ทุกบรรทัดใหม่มี 9 ช่อง ช่องสุดท้าย = `hw-32a-2cab5t` · `$uri` = `/v1/detect` · `data-request-id` ทั้ง 30 แถวพบในช่องแรกของ log 1 บรรทัดต่อค่า · `data-upstream` ของแถว = `$upstream_addr` ของบรรทัดนั้น · `$status` = 200 | FR-07 · FR-18 · FR-22 · NFR-09 · P2 · GIF ✂: ตารางเทียบ 30 แถว (PASS/FAIL) |
| TC-FO-1 | **หยุด `mock-ai-1`** แล้วงานยังเสร็จ | `c5_b0_t0_f01.jpg` … `_f20.jpg` | `P-RESET` → **`tools/stack.sh stop-mock1`** → รอ 10 วินาที → `P-LOGIN staff1` → `P-UI-SUBMIT` 20 ไฟล์ → `P-WAIT` (90 วินาที) → อ่าน 20 แถว → (ต่อ TC-FO-2) | ทั้ง **20** รายการได้สถานะสุดท้ายที่ไม่ใช่ `ERROR` (คาด `OK` ครบ) · ทุกแถว `data-upstream` ลงท้ายด้วย upstream ที่ยังทำงาน | NFR-06 · FR-07 · FR-22 · G5 · V16 · P1 · GIF: ส่ง 20 → ผลครบ |
| TC-FO-2 | telemetry ขณะ `mock-ai-1` หยุด และหลังเปิดคืน | ต่อจาก TC-FO-1 + `c5_b0_t0_f21.jpg` … `_f30.jpg` | ต่อจาก TC-FO-1 (ยังหยุดอยู่) → `P-LOGIN admin1` → `/telemetry` อ่าน 2 แถว → **`tools/stack.sh start-mock1`** → รอ 15 วินาที → `P-API-SUBMIT staff1` 10 ไฟล์ → `P-WAIT` → อ่าน `/telemetry` อีกครั้ง | ขณะหยุด: 1 แถว `data-state="down"` และ `data-count` ไม่เพิ่มระหว่างหยุด · อีกแถว `up` และ `data-count` เพิ่ม ≥ 20 · หลังเปิดคืน: ทั้ง 10 รายการไม่เป็น `ERROR` · `/api/health` 200 · (สังเกต: แถวที่เคย down กลับ `up` ภายใน 60 วินาทีเมื่อมีงานต่อเนื่อง) | FR-13 · NFR-06 · P2 · GIF: telemetry down → up |
| TC-RESET-1 | API ทดสอบ reset และการป้องกัน key | ข้อมูลจาก TC-LB-1 (หรือส่ง 5 ไฟล์ `c5_b0_t0_z1.jpg` … `_z5.jpg`) | มีข้อมูลอยู่ → `POST /api/test/reset` **ไม่มี** `X-Test-Key` และด้วย key ผิด → `P-RESET` → `/results` (reviewer1) · `/report` · `/telemetry` (admin1) → `P-API-SUBMIT staff1` `c5_b0_t0_z9.jpg` → `P-WAIT` | ไม่มี key / key ผิด → **403** และข้อมูลยังอยู่ · หลัง reset: `/results` 0 แถว · `report-row` U1 U2 total 0 · `data-count` ทั้ง 2 แถว = 0 · รายการแรกหลัง reset ได้ `data-seq="1"` · บัญชีทั้ง 4 ยังล็อกอินได้ | FR-16 · P2 · GIF: หน้า 3 หน้าหลัง reset |
| TC-DISP-1 | API หยุด/เปิด Dispatcher | `c5_b0_t0_d1.jpg` … `_d3.jpg` | `P-RESET` → `P-PAUSE` → `P-LOGIN staff1` → `P-UI-SUBMIT` 3 ไฟล์ → เปิด `/results` รอ 5 วินาที → `P-RESUME` → `P-WAIT` · ทดสอบ `POST /api/test/dispatcher` ไม่มี key | ระหว่างหยุด 5 วินาที: 3 แถว `QUEUED` · `data-seq` ว่าง · `data-attempts="0"` · หลังเปิด: `OK` ครบ · `data-seq` 1–3 · ไม่มี key → 403 | FR-06 · FR-16 · P2 · GIF: QUEUED ค้าง → OK |
| TC-RES-1 | `/results` ไม่แบ่งหน้า ≥ 300 แถว · ใหม่อยู่บน | 301 ไฟล์: 10 ชุด × 30 `c5_b0_t0_m001.jpg` … `m300` + 1 ชุด `c5_b0_t0_m301.jpg` | `P-RESET` → `P-API-SUBMIT staff1` ทีละชุด (รอ P ≤ 170 ก่อนส่งชุดถัดไปเพื่อไม่ติด G6) → `P-WAIT` (≤ 180 วินาที) → วิดีโอ: `P-LOGIN reviewer1` → `/results` → นับ `result-row` → เลื่อนถึงท้ายหน้า | `result-row` = **301** ในหน้าเดียว ไม่มีปุ่มแบ่งหน้า · แถวแรก = `m301` (ใหม่สุด) · แถวสุดท้ายอยู่ในชุดแรก (`m001`–`m030`) | FR-09 · NFR-10 · P2 · GIF ✂: นับแถว + เลื่อนลง |
| TC-RES-2 | `/results` อัปเดตเองระหว่างประมวลผล | `c5_b0_t0_live1.jpg` … `_live5.jpg` | `P-RESET` → `P-LOGIN staff1` → เปิด `/results` ค้างไว้ (ไม่ reload) → `P-PAUSE` → `P-API-SUBMIT staff1` 5 ไฟล์ (context อื่น) → `P-RESUME` → จับเวลาจาก API รายงานสถานะสุดท้ายครบ ถึงหน้าแสดงครบ | แถวใหม่ปรากฏโดยไม่ reload · สถานะบนหน้าตาม API ทันภายใน **≤ 2 วินาที** (ระยะห่างการ poll ≤ 2 วินาที) | FR-09 · NFR-10 · P2 · GIF: หน้าค้าง → แถวเปลี่ยนเอง |
| TC-FLT-1 | ตัวกรองสถานะและจำนวนแยกสถานะ (Should) | 1 ชุด: `c5_b0_t0_f1.jpg` (OK) · `c16_b0_t0_f2.jpg` (WARN) · `c5_b0_t8_f3.jpg` (ALERT) · `c5_b0_t0_f4_s319.jpg` (INVALID 640 × 319) | `P-RESET` → `P-API-SUBMIT staff1` → `P-WAIT` → `P-LOGIN reviewer1` → `GET /api/results?status=WARN` → `/results` ใช้ตัวกรองบนหน้า (ถ้ามี) เลือก `WARN` | API คืนเฉพาะ `c16_b0_t0_f2.jpg` · หน้าแสดง 1 แถว `WARN` และจำนวนแยกสถานะ OK 1 · WARN 1 · ALERT 1 · INVALID 1 · ถ้าหน้าไม่มีตัวกรองให้บันทึกเป็นข้อสังเกต (Should) ไม่ใช่ล้มเหลวของ Must | FR-24 · P3 · GIF: เลือกตัวกรอง |
| TC-IMG-1 | ภาพต้นฉบับและเหตุผลของสถานะ (Could) | `c8_b0_t8_img.jpg` (ALERT · R3) | `P-RESET` → `P-LOGIN staff1` → `P-UI-SUBMIT` → `P-WAIT` → `GET /api/results/<id>/image` → เทียบ sha256 กับไฟล์ที่ส่ง → อ่านเหตุผลของแถว (บนหน้าหรือฟิลด์ `reasons` ของ API) | ภาพ 200 · sha256 ตรงไฟล์ต้นฉบับ · เหตุผลระบุ R3 (และ R1 · R2 ที่เข้าด้วย) · `reviewer1` เปิดภาพเดียวกันได้ 200 | FR-25 · R3 · P3 · GIF: แถว + ภาพที่เปิด |
| TC-BUG-1 | `BUG_MODE=1` ทำให้กติกาผิดอย่างน้อย 3 ข้อ (รันในระยะ D5 เท่านั้น) | ชุด TC กลุ่ม 3.2 · 3.3 (G3) · 3.4 · 3.5 · 3.6 | **`tools/stack.sh bug`** → รัน TC ที่ผูก R1–R4 · G3–G6 ทั้งหมด → บันทึกผลลง `test/evidence/bughunt/` → **`tools/stack.sh up`** (กลับ `BUG_MODE=0`) → TC-HEALTH-1 | มี TC ไม่ผ่านใน **≥ 3 กติกาต่างกัน** (นับตามรหัสกติกา R1–R4 · G3–G6) · หลังกลับ `BUG_MODE=0` TC-SMOKE-1 ผ่าน | FR-19 · V17 · P2 · GIF: ตารางสรุปกติกาที่ไม่ผ่าน |

---

## 4. ตาราง Traceability

### 4.1 Functional Requirements → Test Case (25 / 25)

| FR | เรื่อง | Test Case |
|---|---|---|
| FR-01 | เข้าสู่ระบบ · login-error · ออกจากระบบ · หน้าหลักตามบทบาท | TC-G12-8 · TC-G12-9 · TC-G12-11 |
| FR-02 | ตรวจสิทธิ์ทุกหน้าและ API (401/403/redirect) | TC-G12-1 · TC-G12-3 · TC-G12-4 · TC-G12-5 · TC-G12-6 · TC-G12-7 · TC-G12-10 · TC-G8-6 |
| FR-03 | หน้า `/submit` ตรวจ G1 G2 G3 · ปฏิเสธทั้งชุด | TC-G1-1 ถึง TC-G1-6 · TC-G2-1 ถึง TC-G2-10 · TC-G3-1 ถึง TC-G3-4 · TC-SMOKE-1 |
| FR-04 | บันทึก 1 แถวต่อภาพ `QUEUED` + ขนาดภาพจริง | TC-SMOKE-1 · TC-R4-1 ถึง TC-R4-6 · TC-DISP-1 · TC-G1-5 |
| FR-05 | 429 + `Retry-After` · ด่วนไม่นับ | TC-G6-1 ถึง TC-G6-9 |
| FR-06 | Dispatcher หยิบตาม G4 · `data-seq` | TC-G4-1 · TC-G4-2 · TC-G4-3 · TC-DISP-1 |
| FR-07 | เรียก NGINX · เก็บ `X-Upstream` `X-Request-Id` · ลองซ้ำ ≤ 3 | TC-G5-2 · TC-G5-3 · TC-NGX-1 · TC-FO-1 |
| FR-08 | คิดสถานะ R1–R4 + G7 · `data-original-status` | TC-R1-1 ถึง TC-R1-6 · TC-R2-1 ถึง TC-R2-4 · TC-R3-1 ถึง TC-R3-3 · TC-PRI-1 · TC-G7-2 ถึง TC-G7-4 · TC-G8-8 · TC-EVAL-1 |
| FR-09 | `/results` ตามสิทธิ์ · ไม่แบ่งหน้า · อัปเดตเอง | TC-G12-1 · TC-G12-2 · TC-RES-1 · TC-RES-2 |
| FR-10 | แก้ผล · เหตุผล ≥ 10 · เก็บประวัติ | TC-G8-1 ถึง TC-G8-10 |
| FR-11 | `/report` · อัตราปกติ · สีแดง · วันเวลาไทย | TC-G9-1 ถึง TC-G9-7 · TC-G9-9 · TC-G10-1 ถึง TC-G10-3 |
| FR-12 | ปุ่ม CSV | TC-G11-1 · TC-G11-2 |
| FR-13 | `/telemetry` pending + upstream-row | TC-TEL-1 · TC-LB-1 · TC-FO-2 · TC-G6-2 · TC-G12-5 |
| FR-14 | `build-stamp` | TC-STAMP-1 |
| FR-15 | `/api/health` | TC-HEALTH-1 |
| FR-16 | API ทดสอบ reset / dispatcher | TC-RESET-1 · TC-DISP-1 · TC-G4-1 · TC-TEL-1 |
| FR-17 | mock: ชื่อไฟล์ · `poison` · `fail2` | TC-MOCK-1 · TC-MOCK-2 · TC-MOCK-3 · TC-G5-2 · TC-G5-3 |
| FR-18 | โหมด GPU เรียก NGINX ผ่าน `AI_BASE_URL` (ฝั่ง D ตรวจเส้นทางเดียวกันในโหมดจำลอง) | TC-STAMP-1 (แสดง `AI_MODE`) · TC-NGX-1 (Dispatcher → NGINX พร้อม request id) |
| FR-19 | `BUG_MODE` | TC-BUG-1 · TC-SMOKE-1 (`BUG_MODE=0` ทำงานถูก) |
| FR-20 | เทรนโมเดล (ฝั่ง D ตรวจกติกาสถานะที่ใช้ตัดสิน agreement) | TC-EVAL-1 |
| FR-21 | Baseline (กติกาสถานะเดียวกัน) | TC-EVAL-1 |
| FR-22 | Serving หลัง NGINX `least_conn` + failover | TC-LB-1 · TC-NGX-1 · TC-FO-1 |
| FR-23 | สคริปต์วัดคุณภาพ (สูตร `status_agreement`) | TC-EVAL-1 |
| FR-24 | ตัวกรองสถานะ (Should) | TC-FLT-1 |
| FR-25 | ภาพต้นฉบับ + กติกาที่เข้า (Could) | TC-IMG-1 |

### 4.2 Business Rules → Test Case (16 / 16)

| BR | ค่าขอบ/กรณี | Test Case |
|---|---|---|
| G1 | 0 · 1 · 2 · 29 · 30 · 31 | TC-G1-1 ถึง TC-G1-6 |
| G2 | 5,242,879 · 5,242,880 · 5,242,881 ไบต์ · PNG · GIF · BMP · txt · นามสกุลหลอก · ว่าง · ชุดผสม | TC-G2-1 ถึง TC-G2-10 |
| G3 | ด่วน 4 · 5 · 6 · ปกติ 6 · ด่วนขณะคิวเต็ม | TC-G3-1 ถึง TC-G3-4 · TC-G6-6 |
| G4 | ด่วนติดกัน 3 · 4 · ไม่มีปกติรอ · FIFO ในกลุ่ม | TC-G4-1 · TC-G4-2 · TC-G4-3 |
| G5 | ล้ม 2 แล้วสำเร็จ · ล้ม 3 → ERROR · รายการอื่นไม่ถูกรบกวน · ภาพเล็กที่ล้ม · upstream หนึ่งหยุด | TC-G5-2 · TC-G5-3 · TC-G5-4 · TC-G5-7 · TC-FO-1 |
| G6 | P + n = 199 · 200 · 201 · 209 · 230 · ด่วน · ข้ามหน่วยงาน · พร้อมกัน · หลังคิวว่าง | TC-G6-1 ถึง TC-G6-9 · TC-TEL-1 |
| G7 | INVALID > ALERT · ALERT > WARN · ALERT เดี่ยว · WARN เดี่ยว | TC-PRI-1 · TC-G7-2 · TC-G7-3 · TC-G7-4 · TC-G5-7 |
| G8 | 9 · 10 · 11 ตัวอักษร · trim · ช่องว่างล้วน · สิทธิ์ · แก้ซ้ำ · แก้ ERROR · ค่าไม่อนุญาต | TC-G8-1 ถึง TC-G8-10 · TC-G9-5 · TC-G9-6 |
| G9 | NA · 6.3 · 71.3 · ไม่นับ INVALID/ERROR · หลังแก้ผล · 2 หน่วยงาน · วันตามเวลาไทย | TC-G9-1 ถึง TC-G9-7 · TC-G9-9 |
| G10 | 69.9 · 70.0 · 70.1 · แดงหลังแก้ผล | TC-G10-1 · TC-G10-2 · TC-G10-3 · TC-G9-2 · TC-G9-5 |
| G11 | คอลัมน์และตัวเลขตรง `report-row` · ไม่มีข้อมูล | TC-G11-1 · TC-G11-2 |
| G12 | ตารางสิทธิ์ 4 บัญชี · รหัสผิด · ไม่ล็อกอิน · logout | TC-G12-1 ถึง TC-G12-11 · TC-G8-6 · TC-G8-7 |
| R1 | T 15 · 16 · 17 · 30 · 31 · 32 | TC-R1-1 ถึง TC-R1-6 · TC-G7-3 · TC-G7-4 · TC-MOCK-2 |
| R2 | 30% · 40% · 50% · T = 0 | TC-R2-1 ถึง TC-R2-4 |
| R3 | truck 7 · 8 · 9 | TC-R3-1 ถึง TC-R3-3 · TC-G7-2 · TC-IMG-1 |
| R4 | ด้านสั้น 319 · 320 · 321 · แนวตั้ง · PNG · Progressive | TC-R4-1 ถึง TC-R4-6 · TC-PRI-1 |

### 4.3 NFR → Test Case (เฉพาะที่ตรวจได้ในโหมดจำลอง)

| NFR | Test Case |
|---|---|
| NFR-04 ความพร้อมใช้ | TC-HEALTH-1 |
| NFR-05 ชุด 30 ภาพ ≤ 60 วินาที | TC-G1-5 · TC-LB-1 |
| NFR-06 upstream หนึ่งหยุด | TC-FO-1 · TC-FO-2 |
| NFR-09 ตรวจย้อนได้ (request_id · tag) | TC-NGX-1 |
| NFR-10 ≥ 300 แถว · อัปเดต ≤ 2 วินาที | TC-RES-1 · TC-RES-2 |
| NFR-01 · 02 · 03 · 07 · 08 | นอกขอบเขตระยะ D (หัวข้อ 1) |

### 4.4 V1–V16 (ชุดทดสอบของผู้สอน) → Test Case

| V | Test Case |
|---|---|
| V1 | TC-HEALTH-1 · TC-G12-8 · TC-G12-9 · TC-SMOKE-1 |
| V2 (R1) | TC-R1-1 ถึง TC-R1-6 |
| V3 (R2) | TC-R2-1 · TC-R2-2 · TC-R2-3 |
| V4 (R3) | TC-R3-1 · TC-R3-2 · TC-R3-3 |
| V5 (R4) | TC-R4-1 · TC-R4-2 · TC-R4-3 |
| V6 (G7) | TC-PRI-1 · TC-G7-2 |
| V7 (G1 · G2) | TC-G1-5 · TC-G1-6 · TC-G2-2 · TC-G2-3 · TC-G2-10 |
| V8 (G3) | TC-G3-2 · TC-G3-3 · TC-G3-4 |
| V9 (G4) | TC-G4-1 |
| V10 (G5) | TC-G5-2 · TC-G5-3 · TC-G5-4 |
| V11 (G6) | TC-G6-1 · TC-G6-2 · TC-G6-3 · TC-G6-6 |
| V12 (G8) | TC-G8-1 · TC-G8-2 · TC-G8-3 · TC-G8-6 · TC-G8-7 |
| V13 (G9–G11) | TC-G9-1 · TC-G9-2 · TC-G9-3 · TC-G9-4 · TC-G9-5 · TC-G9-7 · TC-G10-1 · TC-G10-2 · TC-G10-3 · TC-G11-1 |
| V14 (G12) | TC-G12-1 · TC-G12-3 · TC-G12-4 · TC-G12-5 · TC-G8-7 |
| V15 (telemetry 2 upstream + nginx log) | TC-LB-1 |
| V16 (stop mock-ai-1) | TC-FO-1 |
| V17 (`BUG_MODE=1`) | TC-BUG-1 (ระยะ D5) |

### 4.5 Test Case ขั้นต่ำของไฟล์โจทย์หัวข้อ 9 (17 / 17)

| รหัสในโจทย์ | ในแผนนี้ |
|---|---|
| TC-R1-1 ถึง TC-R1-6 | TC-R1-1 · TC-R1-2 · TC-R1-3 · TC-R1-4 · TC-R1-5 · TC-R1-6 |
| TC-R2-1 ถึง TC-R2-3 | TC-R2-1 · TC-R2-2 · TC-R2-3 |
| TC-R3-1 ถึง TC-R3-3 | TC-R3-1 · TC-R3-2 · TC-R3-3 |
| TC-R4-1 ถึง TC-R4-3 | TC-R4-1 · TC-R4-2 · TC-R4-3 |
| TC-PRI-1 | TC-PRI-1 |
| TC-MOCK-1 | TC-MOCK-1 |

---

## 5. TC ที่ต้องการสภาพแวดล้อมพิเศษ

| เงื่อนไข | Test Case | ข้อควรระวัง |
|---|---|---|
| **`tools/stack.sh stop-mock1`** (และ `start-mock1` คืน) | **TC-FO-1 · TC-FO-2** | รันต่อกันใน `describe.serial` · `afterAll` ต้องสั่ง `tools/stack.sh start-mock1` เสมอแม้ล้มเหลว แล้วรอ `/api/health` 200 · ประกาศบนกระดานก่อนหยุด |
| `tools/stack.sh bug` (`BUG_MODE=1`) | TC-BUG-1 | รันเฉพาะระยะ D5 · จบแล้ว `tools/stack.sh up` และ TC-SMOKE-1 ต้องผ่าน |
| หยุด Dispatcher (`P-PAUSE`) | TC-G4-1 · TC-G4-2 · TC-G4-3 · TC-G6-1 ถึง TC-G6-9 · TC-G8-10 · TC-TEL-1 · TC-DISP-1 · TC-RES-2 | `afterEach`/`afterAll` ต้อง `P-RESUME` |
| อ่าน `nginx_access.log` | TC-G5-3 · TC-LB-1 · TC-NGX-1 | path จาก `tools/stack.sh nginx-log` · อ่านเฉพาะบรรทัดที่เพิ่มหลังเริ่ม TC (จำจำนวนบรรทัดก่อนเริ่ม) |
| เตรียมข้อมูลนาน (> 20 วินาที) → GIF บันทึกเฉพาะขั้นตรวจผล ✂ | TC-G6-* (170–200 รายการ) · TC-G9-3 · TC-G10-1 · TC-G10-3 (67–80 รายการ) · TC-RES-1 (301 รายการ) · TC-G4-* · TC-NGX-1 · TC-G6-7 | เตรียมผ่าน `request` context ที่ไม่บันทึกวิดีโอ · เปิด context ที่บันทึกวิดีโอหลังข้อมูลพร้อม |
| ใช้เวลารอ retry (≤ 90 วินาที) | TC-G5-2 ถึง TC-G5-4 · TC-G5-7 · TC-G8-9 · TC-G9-4 | ตั้ง timeout ของ TC 120 วินาที |

---

## 6. ลำดับการรันที่แนะนำ

1. Entry check: TC-HEALTH-1 · TC-STAMP-1
2. ฟังก์ชันพื้นฐาน: TC-G12-8 · TC-G12-9 · TC-SMOKE-1
3. กติกาสถานะ: หัวข้อ 3.2 (27 ข้อ)
4. การรับชุด: หัวข้อ 3.3 (20 ข้อ)
5. ลำดับและลองซ้ำ: หัวข้อ 3.4 · 3.5
6. เพดาน: หัวข้อ 3.6
7. แก้ผลและรายงาน: หัวข้อ 3.7 · 3.8
8. สิทธิ์: หัวข้อ 3.9
9. ระบบ: TC-TEL-1 · TC-LB-1 · TC-NGX-1 · TC-RESET-1 · TC-DISP-1 · TC-RES-1 · TC-RES-2 · TC-FLT-1 · TC-IMG-1
10. ท้ายสุด (กระทบ stack): TC-FO-1 · TC-FO-2 (`stop-mock1`) → `start-mock1` → TC-HEALTH-1 ซ้ำ
11. ระยะ D5 เท่านั้น: TC-BUG-1

ประมาณเวลา: รอบเต็ม ≈ 25–35 นาที (ส่วนใหญ่เป็นการรอ G6 · RES-1 · G5)

---

## 7. Entry Criteria

| ข้อ | เงื่อนไข |
|---|---|
| EN-1 | `GET /api/health` ตอบ 200 `{"status":"ok"}` และ `build-stamp` แสดง `mock` · เว็บเปิดด้วย `tools/stack.sh up` (`BUG_MODE=0`) |
| EN-2 | fixture ครบตามหัวข้อ 3 · ไฟล์ G2 มีขนาด 5,242,879 / 5,242,880 / 5,242,881 ไบต์พอดี (assert) · ภาพ R4 มีด้านสั้น 319 / 320 / 321 ตาม header |
| EN-3 | `POST /api/test/reset` ตอบ 200 และ 4 บัญชีล็อกอินได้ |
| EN-4 | ไม่มี agent อื่นใช้ stack ระหว่างรัน (ประกาศบนกระดาน) |

## 8. Exit Criteria (เงื่อนไขตัวเลข)

| ข้อ | เงื่อนไข | วัดจาก |
|---|---|---|
| EX-1 | รัน Test Case ครบ **112 / 112 ข้อ (100%)** และทุกข้อมีผลรายข้อใน `TEST-REPORT.md` | `TEST-REPORT.md` |
| EX-2 | Test Case ระดับ **P1 ผ่าน 100%** บน `BUG_MODE=0` (ทุกข้อที่ผูก V1–V16 และหัวข้อ 9 ของโจทย์ 17 ข้อ) | ผล Playwright |
| EX-3 | Test Case ทั้งหมดผ่าน **≥ 95%** (≥ 107 จาก 112) และข้อที่ไม่ผ่าน **100%** ถูกจัดสาเหตุเป็น เว็บผิด / แผนผิด / สคริปต์ผิด | `TEST-REPORT.md` |
| EX-4 | ข้อบกพร่องประเภท "เว็บผิด" ที่ยังเปิดในกติกา R1–R4 · G1–G12 = **0** ข้อ | `TEST-REPORT.md` |
| EX-5 | GIF ครบ **112 ไฟล์** · ทุกไฟล์ **≤ 3 MB** และ **≤ 20 วินาที** · กว้าง 960 px · 10 fps · รวม **≤ 80 MB** | `ffprobe` + `du` บน `evidence/gif/` |
| EX-6 | Traceability: FR **25 / 25** และ BR **16 / 16** มี Test Case ≥ 1 ข้อ | หัวข้อ 4 |
| EX-7 | ชุด 30 ภาพได้สถานะสุดท้ายครบ **≤ 60 วินาที** (TC-G1-5 · TC-LB-1) และ V16: **20 / 20** รายการไม่เป็น `ERROR` (TC-FO-1) | ผล Playwright |
| EX-8 | ความเสถียร: รัน P1 ซ้ำ **2 รอบ** ได้ผลตรงกัน **100%** (ไม่มี flaky) | ผล Playwright 2 รอบ |
| EX-9 | ระยะ D5: `BUG_MODE=1` ทำให้ TC ไม่ผ่านใน **≥ 3 กติกา** (TC-BUG-1) | `test/evidence/bughunt/` |

---

## 9. ความเสี่ยงและการรับมือ

| ความเสี่ยง | ผลกระทบ | การรับมือ |
|---|---|---|
| stack ใช้ร่วมกับทีม · reset จาก agent อื่นลบข้อมูลกลางคัน | TC ล้มแบบสุ่ม (สคริปต์/สภาพแวดล้อม ไม่ใช่เว็บผิด) | EN-4 · `workers: 1` · ประกาศบนกระดาน · ตรวจ `P-COUNT` ก่อนเริ่มแต่ละ TC |
| ลืมเปิด Dispatcher หรือ `mock-ai-1` คืนหลัง TC ล้ม | TC ถัดไปค้าง `QUEUED` / failover ผิด | `afterEach` `P-RESUME` · `afterAll` `start-mock1` · TC-HEALTH-1 ท้ายรอบ |
| ชื่อไฟล์ผิดรูปแบบ (ป้ายนำหน้า) | mock อ่านเป็น `c5_b0_t0` ผลเพี้ยน | ใช้ป้ายต่อท้ายเท่านั้น · fixture generator ตรวจ regex `^c\d+_b\d+_t\d+` |
| ข้อความ `submit-error` ต่างกันเมื่อผิดหลายกติกา (EXPLORATION C1) | assertion ข้อความเปราะ | ตรวจรหัส HTTP · `rule` ใน body · การมองเห็น `submit-error` · `P-COUNT` แทนถ้อยคำ |
| `data-state` ของ upstream หลัง `start-mock1` ขึ้นกับ `fail_timeout` ของ NGINX | TC-FO-2 ส่วน "กลับ up" ไม่แน่นอน | ผลที่คาดหลักของ TC-FO-2 คือส่วน "ขณะหยุด" · ส่วนกลับ `up` เป็นข้อสังเกต รอ ≤ 60 วินาที |
| GIF รวมเกิน 80 MB (112 ไฟล์) | ผิดเพดาน D4a | เป้า 4–10 วินาที/ไฟล์ · `max_colors` 64–96 · ตรวจ EX-5 หลังสร้างทุกรอบ |
| กรณีที่ทดสอบ black-box ไม่ได้ (upstream ล่มทั้ง 2 · ขอบเที่ยงคืน · ล้ม 1 ครั้ง · timeout 60 วินาที) | ความเสี่ยงที่เหลือ | อ้าง unit test ของทีมพัฒนา · ระบุในรายงาน D5b ถ้าบั๊กหลุดในจุดนี้ |

---

## 10. สรุปจำนวน Test Case

| หัวข้อ | กลุ่ม | จำนวน |
|---|---|---:|
| 3.1 | ระบบพื้นฐาน | 3 |
| 3.2 | R1–R4 · G7 · mock · EVAL | 27 |
| 3.3 | G1 · G2 · G3 | 20 |
| 3.4 | G4 | 3 |
| 3.5 | G5 | 4 |
| 3.6 | G6 | 9 |
| 3.7 | G8 | 10 |
| 3.8 | G9 · G10 · G11 | 13 |
| 3.9 | G12 | 11 |
| 3.10 | ระบบ · telemetry · NGINX · failover · หน้าผล · BUG_MODE | 12 |
| **รวม** | | **112** |
