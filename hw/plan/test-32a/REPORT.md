# REPORT · test-32a

**run:** `test-32a-20261219-014153` · `/workspace/.agent-team/test-32a-20261219-014153` · โจทย์: ระยะ D · Verification ของ RoadCount (STUDENT_TAG hw-32a-2cab5t) ตาม README หัวข้อ ระยะ D (D1–D5) และเกณฑ์คะแนน D1–D5b ที่ /workspace/ref/hw/README.md · ไฟล์โจทย์ /workspace/ref/hw/problems/01_roadcount.md (หัวข้อ 9 = Test Case ขั้นต่ำ) · ข้อกำหนดของเว็บเพื่อการตรวจอยู่ใน README หัวข้อ ข้อกำหนดของเว็บเพื่อการตรวจ (บัญชี staff1 staff2 reviewer1 admin1 รหัส Hw-test-pass · API ทดสอบ X-Test-Key: hw-test-key · data-testid) · Requirement ที่ใช้อ้างอิง: app/ref-docs/ (USER-STORIES · REQUIREMENTS · DESIGN · TEST-DATA) เท่านั้น · **ทดสอบแบบ black-box**: ห้ามเปิดหรืออ่านไฟล์ใดใน /workspace/plans/roadcount-32a/app (โค้ดเว็บ · scripts · INTEGRATION.md) ยกเว้น logs/nginx_access.log · ห้ามอ่านไฟล์ชื่อ BUGS-SECRET*, PROMPTS.md, โฟลเดอร์ plan/ agent-team/ results/answers/ และ /workspace/ref/a /workspace/ref/b ทั้งโฟลเดอร์ · เว็บโหมดจำลองเปิดด้วย tools/stack.sh up ที่ http://127.0.0.1:3431 (เปิดแล้วตอนเริ่ม run · ถ้า /api/health ไม่ตอบให้สั่ง tools/stack.sh up) · ข้อมูลเข้า: ไฟล์ภาพ (`submit-files`) · ผลของ mock มาจากชื่อไฟล์ เช่น `c12_b1_t3_a.jpg` และขนาดภาพ (R4 ด้านสั้น) ตามหัวข้อ รูปแบบจำลอง ในไฟล์โจทย์และ TEST-DATA.md · สร้างภาพทดสอบด้วย Pillow หรือ ffmpeg ใน test/e2e/fixtures/ · สำรวจด้วย playwright-cli (-s=<ชื่อ session ของตัวเอง> 1 session ต่อ 1 charter) · Playwright Test (TypeScript) ติดตั้งแล้วใน app/node_modules (npx playwright test) · ffmpeg มีใน PATH · ทุก Test Case มีรหัส TC-… และ GIF ที่ evidence/gif/TC-<รหัส>.gif (GIF 10 fps กว้าง 960 px ยาว ≤ 20 วินาที ≤ 3 MB ต่อไฟล์ · รวมทุกไฟล์ ≤ 80 MB) · ข้อความในเอกสารเป็นภาษาไทย รหัส/โค้ดเป็นอังกฤษ

## ตารางบล็อก (แผน vs จริง)

| บล็อก | สกิล | บัญชีแผน | บัญชีจริง | นาทีแผน | นาทีจริง | tokens (ไม่รวม cache read) | ครั้ง | สถานะ | ไฟล์ผล |
|---|---|---|---|---|---|---|---|---|---|
| **T01** | 🧠 yolo | yolo2(ทำ) | yolo1(ทำ) | 3.74 | 0.85 | 35,654 | 1 | ok | ✅ test/CHARTERS.md |
| **T02** | 🧠 yolo | yolo3(ทำ) | yolo2(ทำ) | 9.35 | 8.00 | 105,327 | 1 | ok | ✅ test/exploration/part1.md |
| T03 | 🧠 yolo | yolo2(ทำ) | yolo1(ทำ) | 9.35 | 6.85 | 109,750 | 1 | ok | ✅ test/exploration/part2.md |
| **T04** | ⚙️ cyolo | cyolo2(ทำ) | cyolo2(ทำ) | 1.35 | 1.35 | 33,707 | 1 | ok | ✅ test/EXPLORATION.md |
| **T05** | 🧠 yolo | yolo3(ทำ) | yolo2(ทำ) | 18.69 | 386.90 | 380,055 | 1 | ok | ✅ test/TEST-PLAN.md |
| **T06** | ⚙️ cyolo | cyolo2(ทำ) | cyolo2(ทำ) | 3.38 | 0.80 | 49,394 | 1 | ok | ✅ test/PLAN-REVIEW.md |
| **T07** | 🧠 yolo | yolo2(ทำ) | yolo3(ทำ) | 3.74 | 0.37 | 59,849 | 1 | ok | ✅ test/PLAN-CHANGES.md |
| **T08** | 🧠 yolo | yolo2(ทำ) | yolo1(ทำ) | 18.69 | 113.30 | 207,797 | 1 | ok | ✅ test/e2e/rules.spec.ts |
| **T09** | 🧠 yolo | yolo3(ทำ) | yolo2(ทำ) | 18.69 | 48.35 | 2,096 | 1 | ok | ✅ test/e2e/dispatcher.spec.ts |
| T10 | 🧠 yolo | yolo2(ทำ) | yolo3(ทำ) | 9.35 | 25.97 | 144,641 | 1 | ok | ✅ test/e2e/ops.spec.ts |
| **T11** | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ), yolo3(ทำ) | 9.35 | 2.00 | 230,059 | 2 | ok | ✅ test/TEST-REPORT.md |
| **T12** | 🧠 yolo | yolo2(ทำ) | yolo1(ทำ) | 9.35 | 14.80 | 40,849 | 1 | ok | ✅ test/BUG-HUNT.md |

- tokens รวมของบล็อก **1,399,178** = ผลรวมจาก ledger ของ run (13 การเรียก) **1,399,178** ✅ ตรงกัน
- การเรียกที่ไม่ใช่บล็อก (ตรวจความพร้อม ฯลฯ): 0 ครั้ง · 0 tokens (ไม่นับในตาราง)
- เวลารวม: แผน 96.3 นาที · จริง 668.8 นาที
- บล็อกเสร็จ 12/12

## ภาพ

![Gantt จริง](gantt-actual.png)

![แผน vs จริง](compare.png)

## ความต่างระหว่างแผนกับของจริง

- T01: แผน yolo2(ทำ) → จริง yolo1(ทำ)
- T02: แผน yolo3(ทำ) → จริง yolo2(ทำ)
- T03: แผน yolo2(ทำ) → จริง yolo1(ทำ)
- T05: แผน yolo3(ทำ) → จริง yolo2(ทำ)
- T07: แผน yolo2(ทำ) → จริง yolo3(ทำ)
- T08: แผน yolo2(ทำ) → จริง yolo1(ทำ)
- T09: แผน yolo3(ทำ) → จริง yolo2(ทำ)
- T10: แผน yolo2(ทำ) → จริง yolo3(ทำ)
- T11: แผน yolo1(ทำ) → จริง yolo1(ทำ), yolo3(ทำ)
- T12: แผน yolo2(ทำ) → จริง yolo1(ทำ)
- (export ส่งเป็นฝั่ง yolo/cyolo ไม่ผูกบัญชี เพื่อให้ failover ของ agent-team ทำงาน → agent-team เลือกบัญชีในฝั่งเองตามโหลด/โควตา ดู references/run.md)

## ตัวปรับเวลา k (calib.json)

`/workspace/plans/calib.json`: {"yolo": 4.1181, "cyolo": 0.0819}

k = นาทีจริง ÷ นาทีแผน (ก่อนคูณ k) แยกตามสกิล · `plan` ครั้งถัดไปคูณเวลาแต่ละบล็อกด้วย k ของสกิลนั้น

## หมายเหตุผู้ควบคุม · เวลาที่เครื่องหลับ และ T11 ที่หมดเวลา

- เครื่องของผู้ควบคุม (Windows Modern Standby) หลับ 2 ช่วงระหว่าง run: 02:10–08:12 และ 08:22–10:10 · process ใน container หยุดทั้งหมด ไม่เสียงาน
  - T05 (01:52–08:19) เวลาทำงานจริง ≈ 24.9 นาที (ไม่ใช่ 386.9) · T08 (08:20–10:13) ≈ 5.3 นาที (ไม่ใช่ 113.3)
- T11 รอบแรก (11:01:58–12:01:59) หมดเวลา 3600 วินาทีหลังรันชุดเต็ม 2 รอบ (runA · runB) แต่ยังไม่ได้เขียน TEST-REPORT · ผู้ควบคุมแก้ `tools/stack.sh` ให้ตั้ง `GIT_COMMIT` แล้ว `run --resume` พร้อมหมายเหตุ "ห้ามรันชุดเต็มซ้ำ" (ไฟล์ `resume-T11-T12.json` ใน run directory) → T11 รอบ 2 ใช้ 2.0 นาที · เวลาจริงของ T11 รวม ≈ 62 นาที
- เวลารวมจริงหลังหักช่วงหลับ ≈ 199.5 นาที (แผน 96.3 นาที) · k ใน `calib.json` แก้เป็น yolo 1.3383 · `*` 1.1485 (ค่าดิบที่ report คำนวณคือ 4.1181 · 3.5083)
- หลัง T12 ผู้ควบคุมเพิ่ม `test/e2e/bug1.spec.ts` + GIF ของ TC-BUG-1 และเติมหัวข้อ 8 ของ `test/TEST-REPORT.md` (Exit Criteria ครบ 9/9)
