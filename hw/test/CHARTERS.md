# Test Charters · RoadCount (STUDENT_TAG hw-32a-2cab5t)

ผู้เขียน: T01 · อ้างอิง: app/ref-docs (REQUIREMENTS · USER-STORIES · DESIGN · TEST-DATA) · ทดสอบแบบ black-box
เว็บ: http://127.0.0.1:3431 (โหมดจำลอง) · รหัสผ่านทุกบัญชี `Hw-test-pass` · API ทดสอบใช้ header `X-Test-Key: hw-test-key`

## การแบ่งงาน

| บล็อก | charter ที่รับผิดชอบ |
|---|---|
| T02 | C1 · C2 · C3 |
| T03 | C4 · C5 · C6 · C7 · C8 |

## หมายเหตุสภาพแวดล้อม (จากการเดินดูของ T01)

- `playwright-cli open` ตรง ๆ ใช้ไม่ได้ (ไม่มี chrome / ติด sandbox) ให้เปิดด้วย config: `playwright-cli -s=<ชื่อ> open <url> --config=/tmp/t01/cfg.json`
  (ไฟล์ config: `{"browser":{"browserName":"chromium","launchOptions":{"executablePath":"/opt/ms-playwright/chromium-1260/chrome-linux64/chrome","chromiumSandbox":false,"args":["--no-sandbox"]}}}`)
- `/login` มีช่องชื่อผู้ใช้/รหัสผ่าน · staff1 เข้าแล้วไป `/submit` (หน่วยงาน U1) · เมนู: ส่งงาน · ผล · ออกจากระบบ
- ท้ายหน้ามี footer แสดง STUDENT_TAG · mode · เวลา

## ตารางครอบคลุม BR

| BR | charter |
|---|---|
| R1 | C3 · C6 |
| R2 | C3 |
| R3 | C3 |
| R4 | C3 · C6 |
| G1 | C1 |
| G2 | C1 |
| G3 | C1 |
| G4 | C4 |
| G5 | C5 |
| G6 | C2 |
| G7 | C3 |
| G8 | C7 |
| G9 | C8 |
| G10 | C8 |
| G11 | C8 |
| G12 | C6 · C7 · C2 |

---

## C1 · ขอบเขตการส่งชุด (T02)

- **Charter:** สำรวจหน้า `/submit` ด้วยการส่งชุดภาพที่เส้นขอบ (29/30/31 ไฟล์ · ไฟล์ 5,242,879/5,242,880/5,242,881 ไบต์ · ไฟล์ที่ไม่ใช่ JPG/PNG · ชุดด่วน 4/5/6 ภาพ · ชุดผสมที่มีไฟล์ผิด 1 ไฟล์) เพื่อหาข้อผิดพลาดในการปฏิเสธทั้งชุด ข้อความ `submit-error` และการบันทึกรายการที่ไม่ควรเกิด
- **บัญชี:** staff1 (U1)
- **session playwright-cli:** `-s=t02a`
- **BR:** G1 · G2 · G3
- **ผู้ทำ:** T02

## C2 · เพดานคิว 429 และสถานะระบบ (T02)

- **Charter:** สำรวจการส่งชุดปกติจนคิวใกล้ 200 (P+n = 199/200/201 · 209 · 230) และชุดด่วนขณะคิวเต็ม ด้วย staff1 และ staff2 ร่วมกับหน้า `/telemetry` ของ admin1 เพื่อหาข้อผิดพลาดของ HTTP 429 · ค่า `Retry-After` · การนับ P ทั้งระบบข้ามหน่วยงาน · `telemetry-pending` และการปฏิเสธทั้งชุดโดยไม่บันทึก
- **บัญชี:** staff1 · staff2 · admin1
- **session playwright-cli:** `-s=t02b`
- **BR:** G6 · G12 (เฉพาะ admin เห็น `/telemetry`)
- **ผู้ทำ:** T02

## C3 · กติกาสถานะ R1–R4 และ G7 (T02)

- **Charter:** สำรวจผลสถานะของภาพจำลองชื่อ `c<car>_b<bus>_t<truck>` ที่เส้น R1 (T=15/16/17/30/31/32) · R2 (สัดส่วนรถใหญ่ 30/40/50%) · R3 (truck 7/8/9) · R4 (ภาพ 640×319/320/321 ด้วย Pillow) และภาพที่เข้าหลายเงื่อนไข (เช่น `c2_b0_t8` 640×319 → INVALID · `c10_b0_t8` → ALERT) ด้วย staff1 ดูผลที่ `/results` เพื่อหาข้อผิดพลาดของเส้นแบ่ง การเปรียบเทียบ (> หรือ ≥) ลำดับ INVALID > ALERT > WARN > OK และ `data-original-status`
- **บัญชี:** staff1 (ส่ง) · reviewer1 (ตรวจผลซ้ำ)
- **session playwright-cli:** `-s=t02c`
- **BR:** R1 · R2 · R3 · R4 · G7
- **ผู้ทำ:** T02

## C4 · ลำดับการหยิบ 4 : 1 (T03)

- **Charter:** สำรวจลำดับ `data-seq` ใน `/results` ด้วยการส่งชุดด่วนและชุดปกติสลับกัน (ด่วนต่อเนื่อง 3/4/5+ รายการขณะมีปกติรอ · ไม่มีปกติรอ · ปกติเข้าก่อนด่วน · ลำดับตามเวลารับในกลุ่มเดียวกัน) เพื่อหาข้อผิดพลาดของกติกาด่วนติดกันไม่เกิน 4 แล้วต้องเป็นปกติ และเลขลำดับที่ซ้ำหรือข้าม
- **บัญชี:** staff1 · staff2 (ส่ง) · reviewer1 (ดูลำดับทุกหน่วยงาน)
- **session playwright-cli:** `-s=t03a`
- **BR:** G4
- **ผู้ทำ:** T03

## C5 · ลองซ้ำและความล้มเหลวของ upstream (T03)

- **Charter:** สำรวจไฟล์ชื่อ `fail2` · `poison` และไฟล์ปกติ ด้วย staff1 ดู `data-attempts` · `data-upstream` และ `/telemetry` ของ admin1 (`upstream-row` · `data-state` · `data-count`) รวมถึงสถานะ `ERROR` ของภาพเล็กที่ประมวลผลไม่สำเร็จ เพื่อหาข้อผิดพลาดของการลองซ้ำไม่เกิน 3 ครั้ง (attempts = 2/3/3) การไม่ส่งครั้งที่ 4 และการกระจายเข้า upstream
- **บัญชี:** staff1 · admin1
- **session playwright-cli:** `-s=t03b`
- **BR:** G5 (ร่วม G7 กรณี ERROR ไม่อยู่ในลำดับ)
- **ผู้ทำ:** T03

## C6 · การแยกหน่วยงานและสิทธิ์ตามบทบาท (T03)

- **Charter:** สำรวจทุกหน้า (`/login` `/submit` `/results` `/report` `/telemetry`) และ API ด้วยทั้ง 4 บัญชี และเมื่อไม่ได้เข้าสู่ระบบ (รวมเข้า URL ตรง · cookie หมดอายุ · ออกจากระบบแล้วกดย้อนกลับ) เพื่อหาข้อผิดพลาดของ 401/403 การพากลับ `/login` การเห็นผลข้ามหน่วยงาน (staff1 U1 vs staff2 U2) และ `login-error` กับรหัสผ่านผิด · ตรวจแถว `result-row` ว่าค่าสถานะ R1/R4 ที่เห็นตรงตามหน่วยงาน
- **บัญชี:** staff1 · staff2 · reviewer1 · admin1
- **session playwright-cli:** `-s=t03c`
- **BR:** G12 · (R1 · R4 เฉพาะการแสดงผลต่อหน่วยงาน)
- **ผู้ทำ:** T03

## C7 · การแก้ผลโดยผู้ตรวจทาน (T03)

- **Charter:** สำรวจกล่องโต้ตอบแก้ผล (`override-open` `override-status` `override-reason` `override-submit` `override-error`) ด้วยเหตุผล 9/10/11 ตัวอักษร · เหตุผลที่มีช่องว่างหัวท้าย · ภาษาไทยที่มีสระซ้อน · การแก้ซ้ำหลายครั้ง · ความพยายามแก้ผลด้วย staff/admin ผ่านหน้าและ API เพื่อหาข้อผิดพลาดของกติกา G8 การเก็บสถานะเดิม (`data-original-status` ต้องไม่เปลี่ยน) ผู้แก้ เวลา และสิทธิ์
- **บัญชี:** reviewer1 (แก้) · staff1 · admin1 (ลองแก้ ต้องถูกปฏิเสธ)
- **session playwright-cli:** `-s=t03d`
- **BR:** G8 · G12
- **ผู้ทำ:** T03

## C8 · รายงานรายวัน สีแดง และ CSV (T03)

- **Charter:** สำรวจหน้า `/report` ด้วยข้อมูลที่ตั้งให้ได้อัตรา NA · 71.25→71.3 · 6.25→6.3 · 69.9 · 70.0 · 70.1 (ผ่าน API ทดสอบ `X-Test-Key: hw-test-key` ตาม README และ TEST-DATA) การเปลี่ยนวัน (`report-date` เวลา Asia/Bangkok ใกล้เที่ยงคืน) การรวมสถานะหลังแก้ผล การไม่นับ INVALID/ERROR และปุ่ม `report-export-csv` เพื่อหาข้อผิดพลาดของการปัดครึ่งขึ้น เส้นสีแดง `<70.0` ตัวหาร 0 และความตรงกันของ CSV (คอลัมน์ `date,unit,total,ok,warn,alert,invalid,error,ok_rate`) กับ `report-row`
- **บัญชี:** reviewer1 · (staff1 ส่งข้อมูล)
- **session playwright-cli:** `-s=t03e`
- **BR:** G9 · G10 · G11
- **ผู้ทำ:** T03
