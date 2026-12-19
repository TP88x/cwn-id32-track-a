# PROMPTS · แทร็ก A ข้อ 1 RoadCount · เลขผู้สอบ 32

พรอมต์ที่ใช้จริงทุกขั้น เรียงตามเวลา · คำตอบของ AI แต่ละขั้นอยู่ใน [`results/answers/`](results/answers/)

| ขั้น | ผู้สั่ง → ผู้ทำ | เครื่องมือ |
|---|---|---|
| A1–A4 | ผู้สอบ → Claude Code (Opus 5.5) → ตัวช่วย fork 1 ตัวต่อ 1 แทร็ก ทำขนานกับแทร็ก B | Claude Code ใน VS Code · 18 ธ.ค. 2569 |
| B1–B3 | ผู้สอบ → Claude Code (Opus 5.5) → `dag-planner` + `agent-team` → ลูกทีม yolo1–3 (Claude) และ cyolo1 (Codex) | container `multi-account` · 18 ธ.ค. 2569 |

---

## ระยะ A · A1–A4 (18 ธ.ค. 2569)

### พรอมต์ของผู้สอบ

```text
เริ่มระยะ A เลย repo README ทำสวยๆด้วยนะ แล้ว มันทำเป็น link ได้นิ
```

ก่อนหน้านั้นผู้สอบตัดสินใจว่า "เราออกแบบใหม่เลยนะแค่เอา คอนเซบมา เพื่อทำโจท" คือเขียนเอกสารและโค้ดใหม่ทั้งหมด ไม่คัดลอกจากคู่มือของกลุ่ม

### พรอมต์ที่ Claude ส่งให้ตัวช่วยเขียนเอกสารแทร็ก A

```text
You are the fork writing Phase A (A1–A4) documents for TRACK A · ข้อ 1 RoadCount of examinee 32.
Write them fresh, in Thai (technical terms/identifiers in English), into
D:\CWN32_FinalHW\cwn-id32-track-a\hw\docs\: USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md.
Sources of truth: 05_Final_Homework\README.md (โจทย์กลาง) and problems\01_roadcount.md.
Do NOT copy text from D:\CWN_AI_By_Problem or from 05_Final_Homework\example\ (structure only).
Do not touch the track-b folder, do not git commit/push, do not edit README.md.

Must satisfy the grading rows exactly
- A1 (2): ≥ 15 stories (aim 18), every story has Must/Should/Could, user is one of the 3 roles
  (staff1/staff2 · reviewer1 · admin1), quote the interview line with file + line number, Given/When/Then.
- A2a (2): BR has all 16 rules G1–G12 and R1–R4; every numeric rule has 3 boundary points matching the spec
  (G1 0/1/30/31, G2 5×1024×1024 bytes ±1 (text 500/501 N/A), G3 5/6, G4 3/4 consecutive,
  G5 2 fails then success / 3 fails, G6 P+n 199/200/201 + Retry-After = max(60, ⌈(P+n−200)÷8⌉×60),
  G8 9/10/11, G9 half-up + NA, G10 69.9/70.0/70.1, R1 T=16 and T=31, R2 30%/40%/50%, R3 truck 7/8/9, R4 319/320/321).
- A2b (1): NFR ≥ 6 incl. p95 latency_ms ≤ 500 ms, error < 1%, status_agreement ≥ 75.0 and ≥ +5.0 over Baseline,
  /api/health within 600 s, batch of 30 within 60 s, security, training ≤ 60 min.
- A2c (1): FR list + traceability User Story → FR/BR/NFR; every Must story maps to ≥ 1 requirement.
- A3a (1): GitHub-renderable Mermaid: Architecture, ER, Sequence, State.
- A3b (1): API contract Dispatcher ↔ NGINX + Outbox/Dispatcher design for G3, G4, G5, G6.
- A3c (1): the 5 parts of "ข้อกำหนดของเว็บเพื่อการตรวจ" restated completely.
- A4 (1): TEST-DATA.md for every boundary of R1–R4 (filenames + image sizes) + G1–G12, TC-MOCK-1 photo.jpg,
  TC-PRI-1, fail2/poison; BUGS-SECRET.md exactly 3 bugs with the wrong boundary.

Shared design decisions (fixed — code will follow these)
- docker compose: web (Next.js 15, port 3430, Dispatcher in-process via instrumentation.ts), db (postgres:16),
  nginx (least_conn + passive failover, log_format hw, tag hw-32a-2cab5t, logs to hw/app/logs/), mock-ai-0, mock-ai-1.
- GPU side: Modal Sandbox, 1 machine × 2× NVIDIA L4 (instructor allows providers other than Vast.ai):
  FastAPI + micro-batching, 4 processes per GPU (GPU 0 ports 8101–8104, GPU 1 ports 8201–8204);
  NGINX :8080 least_conn, proxy_next_upstream error timeout non_idempotent, max_fails=1 fail_timeout=10s,
  client_max_body_size 32m, API key check, X-Request-Id + X-Upstream.
- API contract: POST /v1/detect, headers Authorization Bearer, X-Item-Id, X-Item-Name;
  body {"image_b64", "model": "trained"|"baseline"}; 200 = raw {"boxes":[{cls,conf,xyxy}], "conf_threshold", "imgsz"}
  (all boxes conf ≥ 0.10). The web counts answer from boxes ≥ conf_threshold, then R1–R4 + G7.
  Non-200 / 60 s timeout / connection error = failed attempt. R4 uses the real image size read by the web.
- mock-ai: filename pattern c<car>_b<bus>_t<truck> (others = c5_b0_t0), boxes with conf 0.9,
  poison → 500 always, fail2 → 500 for the first 2 attempts of that X-Item-Id, delay MOCK_DELAY_MS.
- DB = Outbox: users, batches, items (incl. img_w, img_h), attempts, overrides, dispatcher_state.
- Dispatcher: pick in one transaction that locks dispatcher_state FOR UPDATE, urgent if any urgent QUEUED and
  (consecutive_urgent < 4 or no normal QUEUED), oldest of that class FOR UPDATE SKIP LOCKED, seq on first pick;
  up to 3 attempts inline (60 s each); 3 failures → ERROR. /api/test/reset resets everything but users.
- G6 at submit: pg_advisory_xact_lock, P = normal QUEUED+PROCESSING, 429 + Retry-After when P+n > 200.
- Auth: signed httpOnly cookie; 4 seeded users only when AI_MODE=mock.
- /telemetry upstream-row from recorded attempts; build-stamp with STUDENT_TAG · AI_MODE · short commit · UTC · AI_INSTANCE_ID.
- Report: Asia/Bangkok today, G9 integer half-up, G10 red if ok_rate×10 < 700, CSV columns as specified.
- BUG_MODE=1: BUG-1 R1 ALERT starts at T ≥ 32; BUG-2 R2 uses ≥; BUG-3 G3 accepts 6 urgent items.

Finish: report files + sizes, counts, the R4 decision, spec ambiguities;
write hw/results/answers/A1-A4.md with a short summary.
```

ผลของขั้นนี้: [`results/answers/A1-A4.md`](results/answers/A1-A4.md)

---

## ระยะ B · B1–B3 (18 ธ.ค. 2569)

ผู้ควบคุมคือ Claude Code (Opus 5.5) ใน VS Code ทีมลูกทีมรันใน container `multi-account` บนเครื่องนี้ (image จากคู่มือ week 02) · บัญชี Claude Team 3 บัญชี (yolo1 · yolo2 · yolo3) และ ChatGPT ฟรี 1 บัญชี (cyolo1) · สกิล `dag-planner` วางแผนและ `agent-team` รันจริง

### พรอมต์ของผู้สอบ

ผู้สอบวางข้อความสรุปจาก session ก่อนหน้า ซึ่งลงท้ายว่า

```text
พิมพ์ว่า "อ่าน CLAUDE.md แล้วทำระยะ B ต่อ" ได้เลยครับ
```

แล้วตอบคำถามของ Claude ว่า ทีม AI ให้ตั้งบนเครื่องนี้ตามคู่มือ week 02 และใช้บัญชี Claude ≥ 2 + Codex ≥ 1 · จากนั้นล็อกอินบัญชีเองใน JupyterLab ของ container และสั่ง

```text
รันเลย
```

```text
โอเค รันต่อไป เสร็จแล้วบอก
```

### คำสั่งที่ Claude Code ใช้

```bash
python3 dagplan.py doctor
python3 dagplan.py dag    roadcount-32a        # ตรวจ DAG 13 บล็อก · ไม่มีวง · สายวิกฤต
python3 dagplan.py plan   roadcount-32a        # KC-QUEST จากโควตาจริง (team.py check/quota)
python3 dagplan.py plan   roadcount-32a-whatif-nocodex   # What-if: cyolo1 โควตาหมด (cyolo1 เป็นบัญชีสมมติ 0%)
python3 dagplan.py plan   roadcount-32a-whatif-noyolo1   # What-if: yolo1 โควตาหมด
python3 dagplan.py export roadcount-32a        # → graph.json แล้วแก้บรรทัดขอบเขตไฟล์ (ด้านล่าง)
python3 dagplan.py run    roadcount-32a --detach
python3 team.py run --resume roadcount-32a-20261218-211724   # รันใหม่เฉพาะ B10 B11 B12 (ดู plan/REPORT.md)
python3 dagplan.py report roadcount-32a
```

หลัง `export` Claude แทนบรรทัด "ห้ามแก้หรือลบไฟล์ของบล็อกอื่น เขียนเฉพาะ <output>" ในพรอมต์ทุกบล็อกด้วยข้อความนี้ (เพราะบล็อกส่วนใหญ่ต้องเขียน test route หรือสคริปต์คู่กับไฟล์หลัก)

```text
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ <output> และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
```

### พรอมต์ที่ส่งให้ลูกทีมแต่ละบล็อก

สร้างจาก [`plan/blocks.json`](plan/blocks.json) ด้วย `dagplan.py export roadcount-32a` (แก้บรรทัดขอบเขตไฟล์ตามที่อธิบายข้างบน) · `team.py` ต่อท้ายผลของบล็อกที่ต้องรอ (handoff) และคำสั่งรูปแบบคำตอบให้เองตอนส่ง

<details><summary>เป้าหมายรวม (goal) ที่ส่งไปกับทุกบล็อก</summary>

```text
สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
```
</details>

<details><summary>B01 · โครงโปรเจกต์ + docker compose + schema · yolo</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B01 (1 ใน 13 บล็อก): โครงโปรเจกต์ + docker compose + schema
รายละเอียดงาน: สร้าง docker-compose.yml (web พอร์ต 3430 · db postgres:16 · nginx · mock-ai-0 · mock-ai-1 ตาม DESIGN.md หัวข้อ 1 และ 14.1) · .env.example ตาม DESIGN.md หัวข้อ 14.1 · โครง Next.js 15 ใน web/ (package.json ที่มี dependency ครบสำหรับทุกบล็อก: next react react-dom pg bcryptjs jose zod vitest @types/* · tsconfig · next.config · Dockerfile) · web/src/lib/config.ts อ่าน env ทั้งหมดและมีฟังก์ชัน bugMode() · web/src/lib/db.ts (pool + query helper) · web/db/migrations/001_init.sql ตาม ER ใน DESIGN.md หัวข้อ 2 · migrate และ seed 4 บัญชีตอนเว็บเริ่ม (DESIGN.md หัวข้อ 14.2) · โฟลเดอร์ logs/ (มี .gitkeep) · ห้ามเขียนโค้ดกติกา หน้าเว็บ หรือ Dispatcher (เป็นของบล็อกอื่น) แต่วางไฟล์ว่างที่มี export ชื่อตาม DESIGN ไว้ได้
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/docker-compose.yml (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): docker compose config -q ผ่าน · มี service web db nginx mock-ai-0 mock-ai-1 · cd web && npm install && npx tsc --noEmit ผ่าน
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ docker-compose.yml และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่
```
</details>

<details><summary>B02 · กติกาสถานะ R1–R4 + G7 + BUG_MODE · review</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B02 (1 ใน 13 บล็อก): กติกาสถานะ R1–R4 + G7 + BUG_MODE
รายละเอียดงาน: ฟังก์ชันเดียวคิดสถานะจาก answer {car,bus,truck} + ขนาดภาพจริง (ด้านสั้น) ตามโจทย์ข้อหัวข้อ 5 และ DESIGN.md หัวข้อ 7 · เทียบด้วยจำนวนเต็ม (H*100 > 40*T) · BUG_MODE อ่านผ่าน bugMode() ใน config.ts เท่านั้น · เขียน unit test ใน web/src/lib/rules.test.ts ด้วย vitest
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/web/src/lib/rules.ts (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): cd web && npx vitest run src/lib/rules.test.ts ผ่าน · ทดสอบครบทุกค่าขอบของ R1–R4 และ TC-PRI-1 ใน TEST-DATA.md เมื่อ BUG_MODE=0 · และเมื่อ BUG_MODE=1 ผิดตรงตาม BUGS-SECRET.md เพียง 2 จุดของ rules.ts
ไฟล์ของบล็อกก่อนหน้าที่ต้องอ่านก่อนเริ่ม (อ่านเองจากไฟล์ ไม่ต้องให้ใครส่งเนื้อหามา):
- /workspace/plans/roadcount-32a/app/docker-compose.yml (ผลของ B01: โครงโปรเจกต์ + docker compose + schema)
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ web/src/lib/rules.ts และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่

เกณฑ์ที่ผู้ตรวจใช้ (criteria):
cd web && npx vitest run src/lib/rules.test.ts ผ่าน · ทดสอบครบทุกค่าขอบของ R1–R4 และ TC-PRI-1 ใน TEST-DATA.md เมื่อ BUG_MODE=0 · และเมื่อ BUG_MODE=1 ผิดตรงตาม BUGS-SECRET.md เพียง 2 จุดของ rules.ts · ไฟล์ /workspace/plans/roadcount-32a/app/web/src/lib/rules.ts มีอยู่จริงและตรงโจทย์ (เปิดไฟล์ตรวจเอง)
```
</details>

<details><summary>B03 · รับชุดงาน G1 G2 G3 G6 + API ส่งชุด · yolo</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B03 (1 ใน 13 บล็อก): รับชุดงาน G1 G2 G3 G6 + API ส่งชุด
รายละเอียดงาน: ตรวจ G1 G2 G3 G6 ตาม DESIGN.md หัวข้อ 6.1 6.4 6.5 และ REQUIREMENTS.md · ปฏิเสธทั้งชุดเมื่อผิดข้อใด · Retry-After = max(60, ceil((P+n-200)/8)*60) · อ่านกว้าง/สูงจาก header ภาพเก็บลง DB · BUG-3 ตาม BUGS-SECRET.md ผ่าน bugMode() · บันทึกรายการเป็น QUEUED ใน transaction เดียว · route ที่ web/src/app/api/batches/route.ts
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/web/src/lib/admission.ts (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): cd web && npx vitest run src/lib/admission.test.ts ผ่าน: ขนาดชุด 0/30/31 · ไฟล์ 5 MB พอดีและเกิน 1 ไบต์ · magic bytes · ด่วน 5/6 · P+n 199/200/201 กับ Retry-After=60 · มี route POST /api/batches
ไฟล์ของบล็อกก่อนหน้าที่ต้องอ่านก่อนเริ่ม (อ่านเองจากไฟล์ ไม่ต้องให้ใครส่งเนื้อหามา):
- /workspace/plans/roadcount-32a/app/docker-compose.yml (ผลของ B01: โครงโปรเจกต์ + docker compose + schema)
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ web/src/lib/admission.ts และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่
```
</details>

<details><summary>B04 · Outbox + Dispatcher G4 G5 + API ทดสอบ · review</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B04 (1 ใน 13 บล็อก): Outbox + Dispatcher G4 G5 + API ทดสอบ
รายละเอียดงาน: ทำตาม DESIGN.md หัวข้อ 5 (API contract ไป NGINX · header Authorization X-Item-Id X-Item-Name X-Attempt) และ 6.2 6.3 6.6 · หยิบด้วย FOR UPDATE SKIP LOCKED · data-seq ตั้งครั้งเดียวตอนหยิบครั้งแรก · reset ตั้ง next_seq=1 · เริ่มจาก web/src/instrumentation.ts · บันทึก upstream (X-Upstream) และ request_id (X-Request-Id) ต่อครั้งในตาราง attempts · เรียก rules.ts ของ B02 คิดสถานะ
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/web/src/lib/dispatcher.ts (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): cd web && npx vitest run src/lib/dispatcher.test.ts ผ่าน: ลำดับ 4:1 ตามตัวอย่าง V9 · ลองซ้ำรวม 3 ครั้งส่ง X-Attempt 1-3 · fail2 ได้ผลที่ครั้ง 3 · poison เป็น ERROR attempts=3 · timeout 60 s · มี route /api/test/reset และ /api/test/dispatcher
ไฟล์ของบล็อกก่อนหน้าที่ต้องอ่านก่อนเริ่ม (อ่านเองจากไฟล์ ไม่ต้องให้ใครส่งเนื้อหามา):
- /workspace/plans/roadcount-32a/app/docker-compose.yml (ผลของ B01: โครงโปรเจกต์ + docker compose + schema)
- /workspace/plans/roadcount-32a/app/web/src/lib/rules.ts (ผลของ B02: กติกาสถานะ R1–R4 + G7 + BUG_MODE)
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ web/src/lib/dispatcher.ts และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่

เกณฑ์ที่ผู้ตรวจใช้ (criteria):
cd web && npx vitest run src/lib/dispatcher.test.ts ผ่าน: ลำดับ 4:1 ตามตัวอย่าง V9 · ลองซ้ำรวม 3 ครั้งส่ง X-Attempt 1-3 · fail2 ได้ผลที่ครั้ง 3 · poison เป็น ERROR attempts=3 · timeout 60 s · มี route /api/test/reset และ /api/test/dispatcher · ไฟล์ /workspace/plans/roadcount-32a/app/web/src/lib/dispatcher.ts มีอยู่จริงและตรงโจทย์ (เปิดไฟล์ตรวจเอง)
```
</details>

<details><summary>B05 · mock-ai 2 ตัว + NGINX โหมดจำลอง · cyolo</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B05 (1 ใน 13 บล็อก): mock-ai 2 ตัว + NGINX โหมดจำลอง
รายละเอียดงาน: mock ตาม DESIGN.md หัวข้อ 14.3 (ไม่มี state · หน่วง MOCK_DELAY_MS · กรอบ conf 0.9 · conf_threshold 0.25 · imgsz 640) · NGINX ตาม DESIGN.md หัวข้อ 11: least_conn · proxy_next_upstream error timeout non_idempotent · max_fails=1 fail_timeout=10s · ตรวจ API key · แนบ X-Upstream และ X-Request-Id · ล็อกลง /var/log/hw (mount เป็น ./logs)
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/mock-ai/server.js (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): node mock-ai/server.js ตอบตาม API contract: ชื่อ c12_b1_t3_a.jpg ได้ 12/1/3 · ชื่ออื่นได้ c5_b0_t0 · poison ได้ 500 เสมอ · fail2 ได้ 500 เมื่อ X-Attempt<=2 · nginx/nginx.conf ผ่าน nginx -t และมี log_format ตาม README หัวข้อรูปแบบล็อก NGINX
ไฟล์ของบล็อกก่อนหน้าที่ต้องอ่านก่อนเริ่ม (อ่านเองจากไฟล์ ไม่ต้องให้ใครส่งเนื้อหามา):
- /workspace/plans/roadcount-32a/app/docker-compose.yml (ผลของ B01: โครงโปรเจกต์ + docker compose + schema)
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ mock-ai/server.js และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่
```
</details>

<details><summary>B06 · หน้าเว็บหลัก + ล็อกอิน + สิทธิ์ + แก้ผล · yolo</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B06 (1 ใน 13 บล็อก): หน้าเว็บหลัก + ล็อกอิน + สิทธิ์ + แก้ผล
รายละเอียดงาน: หน้า /login /submit /results (กรอง ดูภาพพร้อมกรอบ เหตุผลของสถานะ) /review (แก้ผล G8 เก็บสถานะเดิม ผู้แก้ เวลา) · session cookie ด้วย jose · G12 ตาม REQUIREMENTS.md · data-testid และ data-* (data-seq data-attempts data-upstream data-urgent ฯลฯ) ตาม DESIGN.md หัวข้อ 14.4 ตรงทุกตัวอักษร · build-stamp · /api/health · นับตัวอักษรเป็น code point หลัง trim
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/web/src/app/results/page.tsx (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): ทุกหน้าและทุก data-testid ใน DESIGN.md หัวข้อ 14.4 มีครบ (ยกเว้นหน้า report และ telemetry) · ล็อกอิน 4 บัญชีได้ รหัสผิดเข้าไม่ได้ · G8 เหตุผล 9/10/11 ตัวอักษร · G12 ครบ · npx tsc --noEmit ผ่าน
ไฟล์ของบล็อกก่อนหน้าที่ต้องอ่านก่อนเริ่ม (อ่านเองจากไฟล์ ไม่ต้องให้ใครส่งเนื้อหามา):
- /workspace/plans/roadcount-32a/app/docker-compose.yml (ผลของ B01: โครงโปรเจกต์ + docker compose + schema)
- /workspace/plans/roadcount-32a/app/web/src/lib/admission.ts (ผลของ B03: รับชุดงาน G1 G2 G3 G6 + API ส่งชุด)
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ web/src/app/results/page.tsx และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่
```
</details>

<details><summary>B07 · รายงานรายวัน CSV + /telemetry · yolo</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B07 (1 ใน 13 บล็อก): รายงานรายวัน CSV + /telemetry
รายละเอียดงาน: ตาม DESIGN.md หัวข้อ 9 10 และ README กติกา G9 G10 G11 · ใช้สถานะหลังการแก้ผล · วันตามเวลา Asia/Bangkok · /telemetry แสดง upstream-row ต่อ upstream พร้อม data-count และจำที่อยู่ upstream ตั้งแต่เริ่ม (DNS ของ mock-ai-1 หายเมื่อ stop) · ผู้ดูแลระบบเท่านั้น
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/web/src/lib/report.ts (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): cd web && npx vitest run src/lib/report.test.ts ผ่าน: ok_rate ปัดครึ่งขึ้น 1 ตำแหน่ง · NA เมื่อตัวหาร 0 · สีแดงเมื่อ < 70.0 ที่ 69.9/70.0/70.1 · CSV คอลัมน์ date,unit,total,ok,warn,alert,invalid,error,ok_rate · หน้า /report และ /telemetry มี data-testid ตาม DESIGN
ไฟล์ของบล็อกก่อนหน้าที่ต้องอ่านก่อนเริ่ม (อ่านเองจากไฟล์ ไม่ต้องให้ใครส่งเนื้อหามา):
- /workspace/plans/roadcount-32a/app/docker-compose.yml (ผลของ B01: โครงโปรเจกต์ + docker compose + schema)
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ web/src/lib/report.ts และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่
```
</details>

<details><summary>B08 · ตารางแปลง category 12 ชนิด → 3 คลาส · debate</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B08 (1 ใน 13 บล็อก): ตารางแปลง category 12 ชนิด → 3 คลาส
รายละเอียดงาน: ตอบเนื้อหาไฟล์ JSON ทั้งไฟล์ในคำตอบ · ตรวจเทียบชื่อ category ของ dataset จริงบน Hugging Face (features ของ objects.category) กับตารางของโจทย์ · ถ้าเลข 0 มีอยู่ใน dataset ให้ระบุว่าไม่นับ
ผลของบล็อกนี้คือเนื้อหาของไฟล์ /workspace/plans/roadcount-32a/app/ai/train/class-map.json — ตอบเป็นเนื้อหาไฟล์ฉบับเต็มในคำตอบ ไม่ต้องเขียนไฟล์เอง (ระบบบันทึกคำตอบที่ถูกลงไฟล์นี้ให้)
เกณฑ์เสร็จ (ต้องตรวจได้): JSON ที่ map เลข category 1-12 ของ Francesco/vehicles-q0x2v ไป car=0 bus=1 truck=2 ตรงกับตารางในโจทย์ข้อหัวข้อ 2 ทุกเลข และระบุ category ที่ไม่ใช้ (ถ้ามี) พร้อมเหตุผล
ห้ามแก้หรือลบไฟล์ใด ๆ ใน app/
ตอบเนื้อหาไฟล์ฉบับเต็มเท่านั้น
```
</details>

<details><summary>B09 · เตรียมข้อมูล + สคริปต์เทรน YOLO11s · yolo</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B09 (1 ใน 13 บล็อก): เตรียมข้อมูล + สคริปต์เทรน YOLO11s
รายละเอียดงาน: prepare_data.py: ดาวน์โหลด Francesco/vehicles-q0x2v ใช้เฉพาะ split train และ validation (ห้าม test) แปลงเป็น YOLO format ด้วย class-map จาก {{file:B08}} (ถ้า ai/train/class-map.json ยังไม่มี ให้อ่านจากไฟล์นั้น) · เขียน split.json และ DATA-CARD.md · train.py: yolo11s.pt fine-tune 3 คลาส seed=SEED ทุกไลบรารี · หยุดเองก่อน 55 นาที · callback เขียน train-log.csv ทุก step พร้อม ts_utc และ val-log.csv ทุก epoch · เลือก best.pt และ conf_threshold จาก validation · ใช้ GPU 0 หรือ DDP 2 ใบตาม flag · เขียนลง --out (ค่าเริ่มต้น ~/hw/results/train) · ดูแนวคิดจาก lab1_yolo
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/ai/train/train.py (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): python ai/train/prepare_data.py --limit 8 และ python ai/train/train.py --smoke (CPU · 1 epoch · 8 ภาพ) รันจบ · เขียน split.json train-config.json train-log.csv val-log.csv curves.png model-card.json ตามรูปแบบใน README หัวข้อรูปแบบของไฟล์ผล
ไฟล์ของบล็อกก่อนหน้าที่ต้องอ่านก่อนเริ่ม (อ่านเองจากไฟล์ ไม่ต้องให้ใครส่งเนื้อหามา):
- {{file:B08}} (ผลของ B08: ตารางแปลง category 12 ชนิด → 3 คลาส)
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ ai/train/train.py และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่
```
</details>

<details><summary>B10 · Serving FastAPI micro-batching + NGINX ฝั่ง GPU · yolo</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B10 (1 ใน 13 บล็อก): Serving FastAPI micro-batching + NGINX ฝั่ง GPU
รายละเอียดงาน: ตาม README หัวข้อ 2 แทร็ก · การวัด Serving · schema ของ predictions.jsonl (raw มี boxes cls conf · conf_threshold · imgsz) · โหลด weights จาก env WEIGHTS · baseline ใช้ COCO 2/5/7 ตามโจทย์ข้อหัวข้อ 3 เลือกด้วยช่อง model · NGINX ฝั่ง GPU ใช้ log_format เดียวกับ nginx/nginx.conf ของ B05 · API key อยู่ในไฟล์ include ที่ไม่ commit · ดูแนวคิดจาก lab6_microbatch_lb
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/ai/serve/server.py (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): server.py รับ API contract เดียวกับ mock (POST /v1/detect) ตอบ raw ตาม schema แทร็ก A และ answer · micro-batching MAX_BATCH รอ MAX_WAIT_MS · start.sh เปิด 4 process ต่อ GPU พอร์ต 8101-8104 (CUDA_VISIBLE_DEVICES=0) และ 8201-8204 (=1) · ai/serve/nginx/nginx.conf nginx_c1.conf nginx_c2.conf ผ่าน nginx -t · ทดสอบบน CPU ด้วย yolo11s.pt ได้
ไฟล์ของบล็อกก่อนหน้าที่ต้องอ่านก่อนเริ่ม (อ่านเองจากไฟล์ ไม่ต้องให้ใครส่งเนื้อหามา):
- /workspace/plans/roadcount-32a/app/mock-ai/server.js (ผลของ B05: mock-ai 2 ตัว + NGINX โหมดจำลอง)
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ ai/serve/server.py และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่
```
</details>

<details><summary>B11 · วัดคุณภาพบนชุดวัดผลลับ + validation · yolo</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B11 (1 ใน 13 บล็อก): วัดคุณภาพบนชุดวัดผลลับ + validation
รายละเอียดงาน: ตาม README หัวข้อ การวัดคุณภาพบนชุดวัดผลลับ · ค่าที่ได้จาก nonce (ORDER) · schema ของ predictions.jsonl · answer คำนวณซ้ำจาก raw ได้ · ห้ามส่งภาพชุดวัดผลลับออกนอกเครื่องที่เช่า · เขียนลง ~/hw/results/quality
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/ai/eval/eval_quality.py (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): eval_quality.py ส่งทุกรายการตาม ORDER ผ่าน NGINX ด้วย request_id ของตัวเอง เขียน predictions.jsonl / baseline_predictions.jsonl ตาม schema · metrics.py คำนวณ status_agreement และ wape ได้ตรงกับตัวอย่างคำนวณด้วยมือในโจทย์ข้อหัวข้อ 6 (50.0 · 7.5 · 0.0 · 9.1) · val_predictions.jsonl สำหรับ validation
ไฟล์ของบล็อกก่อนหน้าที่ต้องอ่านก่อนเริ่ม (อ่านเองจากไฟล์ ไม่ต้องให้ใครส่งเนื้อหามา):
- /workspace/plans/roadcount-32a/app/ai/serve/server.py (ผลของ B10: Serving FastAPI micro-batching + NGINX ฝั่ง GPU)
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ ai/eval/eval_quality.py และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่
```
</details>

<details><summary>B12 · ยิงโหลด 3 แบบ + Failover + summary · yolo</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B12 (1 ใน 13 บล็อก): ยิงโหลด 3 แบบ + Failover + summary
รายละเอียดงาน: ทุกคำขอมี request_id ที่ตรงกับ nginx_access.log 1:1 · บันทึกเวลาจบฝั่งผู้เรียกเพื่อเทียบ $msec (≤ 2.0 s) · เขียนลง ~/hw/results/serving
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/ai/loadgen/loadgen.py (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): loadgen.py ยิงตาม README หัวข้อ การวัด Serving ทั้ง 3 แบบ (ผู้ใช้ u ครั้ง j ใช้ ORDER[(u+j)%len]) เขียน loadgen_raw.jsonl ทุกคำขอ · summarize.py คำนวณ p95 throughput error ความจุ จาก loadgen_raw.jsonl ลง summary.json · failover.py บันทึก failover_timeline.json · ทดสอบกับ mock ผ่าน
ไฟล์ของบล็อกก่อนหน้าที่ต้องอ่านก่อนเริ่ม (อ่านเองจากไฟล์ ไม่ต้องให้ใครส่งเนื้อหามา):
- /workspace/plans/roadcount-32a/app/ai/serve/server.py (ผลของ B10: Serving FastAPI micro-batching + NGINX ฝั่ง GPU)
ห้ามแก้หรือลบไฟล์ของบล็อกอื่น · บล็อกนี้เขียนได้เฉพาะ ai/loadgen/loadgen.py และไฟล์อื่นที่รายละเอียดงานหรือเกณฑ์เสร็จของบล็อกนี้ระบุ (เช่นไฟล์ test route หรือสคริปต์ของบล็อกนี้) · ห้ามแก้ web/package.json และ lockfile (ถ้าต้องการ dependency เพิ่ม ให้ใส่บรรทัด BOARD: ขอ dependency ... ในคำตอบ ให้บล็อกรวม B13 เพิ่ม) · Python ของ ai/ ใส่ใน requirements.txt ของโฟลเดอร์ตัวเอง
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่
```
</details>

<details><summary>B13 · รวมระบบ + ทดสอบ V1–V17 แบบอัตโนมัติ · yolo</summary>

```text
เป้าหมายรวมของโปรเจกต์: สร้างระบบ RoadCount (โจทย์ 1 · แทร็ก A · เลขผู้สอบ 32 · STUDENT_TAG=hw-32a-2cab5t · SEED=1980126940 · nonce 2cab5tp5zu17) ให้ครบตามเอกสารระยะ A ที่ /workspace/ref/a/ (USER-STORIES.md · REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) ซึ่งเป็นแหล่งอ้างอิงหลัก · โจทย์กลาง /workspace/ref/hw/README.md และโจทย์ข้อ /workspace/ref/hw/problems/01_roadcount.md ชนะทุกอย่างถ้าขัดกัน · บทเรียนอ้างอิง (ดูแนวคิด) /workspace/ref/week03/02_VastAi_Application/ (lab1_yolo · lab6_microbatch_lb) · stack: Next.js 15 App Router + TypeScript + Node 20 + PostgreSQL 16 + docker compose (พอร์ตเว็บ 3430) · NGINX · mock-ai เป็น Node 20 · ฝั่ง GPU เป็น Python 3.11 (ultralytics · FastAPI) · โค้ดเว็บอยู่ที่ web/src/ · ห้ามแก้ไฟล์ใน /workspace/ref · ห้ามใส่ key/token จริงในไฟล์ใด · ทุกบรรทัดของล็อกมีช่อง tag = hw-32a-2cab5t
คุณรับผิดชอบบล็อก B13 (1 ใน 13 บล็อก): รวมระบบ + ทดสอบ V1–V17 แบบอัตโนมัติ
รายละเอียดงาน: บล็อกรวม แก้ไฟล์ของบล็อกอื่นได้ · ใช้ docker ใน container (Docker-in-Docker) · ตรวจตาม README หัวข้อ ข้อกำหนดของเว็บเพื่อการตรวจ ข้อ 5 (V1–V17) · ทำให้ npx tsc --noEmit และ npx vitest run ผ่านทั้งหมด
ไฟล์ผลที่ต้องเขียน: /workspace/plans/roadcount-32a/app/INTEGRATION.md (โฟลเดอร์ทำงานร่วมของทีม = /workspace/plans/roadcount-32a/app)
เกณฑ์เสร็จ (ต้องตรวจได้): docker compose up -d --build แล้ว /api/health ตอบ 200 · สคริปต์ scripts/smoke.sh ตรวจ V1 V2-V5 V6-V16 ผ่านกับ BUG_MODE=0 และพบไม่ผ่าน ≥ 3 กติกาเมื่อ BUG_MODE=1 · INTEGRATION.md บันทึกผลทุกข้อและสิ่งที่แก้
ไฟล์ของบล็อกก่อนหน้าที่ต้องอ่านก่อนเริ่ม (อ่านเองจากไฟล์ ไม่ต้องให้ใครส่งเนื้อหามา):
- /workspace/plans/roadcount-32a/app/web/src/lib/rules.ts (ผลของ B02: กติกาสถานะ R1–R4 + G7 + BUG_MODE)
- /workspace/plans/roadcount-32a/app/web/src/lib/admission.ts (ผลของ B03: รับชุดงาน G1 G2 G3 G6 + API ส่งชุด)
- /workspace/plans/roadcount-32a/app/web/src/lib/dispatcher.ts (ผลของ B04: Outbox + Dispatcher G4 G5 + API ทดสอบ)
- /workspace/plans/roadcount-32a/app/mock-ai/server.js (ผลของ B05: mock-ai 2 ตัว + NGINX โหมดจำลอง)
- /workspace/plans/roadcount-32a/app/web/src/app/results/page.tsx (ผลของ B06: หน้าเว็บหลัก + ล็อกอิน + สิทธิ์ + แก้ผล)
- /workspace/plans/roadcount-32a/app/web/src/lib/report.ts (ผลของ B07: รายงานรายวัน CSV + /telemetry)
บล็อกนี้เป็นบล็อกรวมระบบ/ทดสอบสุดท้าย (รันคนเดียว) แก้ไฟล์ของบล็อกอื่นได้เท่าที่จำเป็นเพื่อรวมและทดสอบ
ห้ามทำงานนอกโฟลเดอร์ app/ ของแผนนี้
เมื่อเสร็จ ตอบสั้น ๆ 1–2 บรรทัดว่าเขียนไฟล์อะไร (path) และผ่านเกณฑ์เสร็จหรือไม่
```
</details>

ผลของขั้นนี้: [`results/answers/B1-B3.md`](results/answers/B1-B3.md) · [`plan/`](plan/) · [`agent-team/`](agent-team/)

## ซ้อมบน GPU ก่อนระยะ M (19 ธ.ค. 2569 00:31–00:42)

### การตัดสินใจของผู้สอบ

Claude Code ถามว่าจะเปิดเครื่องจริงเลย หรือซ้อมบน GPU สั้น ๆ ก่อน · ผู้สอบเลือก **"ซ้อมบน GPU สั้นๆ ก่อน (แนะนำ)"**:
เขียนสคริปต์คุมเครื่อง แล้วเปิด sandbox ซ้อมคนละชื่อกับป้ายเครื่อง ราว 20–30 นาที ลองเทรนแบบ DDP และเปิด serve แก้จนผ่าน แล้วค่อยเปิดเครื่องจริง

### สิ่งที่ Claude Code ทำ

- เครื่องซ้อม: Modal Sandbox `rh-32a` ใน app `hw-probe` (ไม่ใช่ป้ายเครื่อง) · `L4:2` · ปิดตัวเองใน 1 ชั่วโมง · ใช้ภาพ validation แทนชุดวัดผลลับ (ชุดลับไม่ขึ้นเครื่องซ้อม) · ไม่มี recorder · ผลซ้อมไม่อยู่ใน `results/`
- คำสั่งที่รันบนเครื่องซ้อม:
  - `nvidia-smi` · `python3 -c "import torch; print(torch.cuda.is_available(), torch.cuda.device_count())"` → `True 2` (torch 2.16.0+cu132 · driver 620.70)
  - `python3 ai/train/prepare_data.py` → 8 วินาที · train 2634 · val 458
  - `python3 ai/train/train.py --gpus 2 --epochs 2 --budget-min 10` → DDP 2 ใบ · ราว 12 วินาทีต่อ epoch · ได้ `best.pt`
  - `bash ai/serve/start.sh c3` → 8 process พร้อมใน 17 วินาที · `bash ai/serve/start.sh nginx c3` → **ล้ม**
  - `loadgen.py --config c3 --levels 8,64,256 --warmup 3 --measure 15 --out-dir /root/rh_out` → 0 error · 64 คนพร้อมกัน 430 คำขอ/วินาที p95 219 ms
  - `failover.py --n-users 32 --time-scale 0.5 --out-dir /root/rh_out` → error 0 ทุกช่วง · เปิด GPU 1 กลับได้

### ปัญหาที่เจอและการแก้ (Claude Code แก้เอง)

| ปัญหา | สาเหตุ | แก้ |
|---|---|---|
| `nginx -t`: `could not build map_hash, you should increase map_hash_bucket_size: 64` | บรรทัด map ของ key (`"Bearer <key 43 ตัว>" 1;`) ยาวกว่า bucket ค่าตั้งต้น 64 ไบต์ · บนเครื่อง dev ทดสอบด้วย key สั้นจึงไม่เจอ | เพิ่ม `map_hash_bucket_size 128;` ในบล็อก `http` ของ `ai/serve/nginx/nginx.conf` · `nginx_c1.conf` · `nginx_c2.conf` · ซ้อมซ้ำ: ไม่มี key 401 · key ผิด 401 · key ถูก 200 กระจายครบ 8 upstream |

## Live Training Dashboard + timelapse (19 ธ.ค. 2569 01:27–10:20)

### การตัดสินใจของผู้สอบ

Claude Code ถามว่าจะให้ทีม AI เขียน Dashboard + ตัวจับ timelapse ก่อนเปิดเครื่องจริงไหม · ผู้สอบตอบ **"ไปต่อ"** แล้วสั่ง **"โอเค เสร็จแล้วบอก ทำต่อยาวๆ"**

### พรอมต์ที่ใช้

ผู้ควบคุม (Claude Code) เขียนแผน `dashboard-32` 6 บล็อก (D01–D06) ให้ dag-planner + agent-team รันใน container `multi-account`
พรอมต์เต็มของทุกบล็อก (รวมบรรทัด "เขียนเฉพาะ" ที่ผู้ควบคุมเติมหลัง export) อยู่ใน [`plan/dashboard-32/graph.json`](plan/dashboard-32/graph.json) · เป้าหมายรวมของแผน (ช่อง `goal` ใน [`plan/dashboard-32/blocks.json`](plan/dashboard-32/blocks.json)):

<details><summary>goal ของแผน dashboard-32</summary>

```text
สร้าง Live Training Dashboard + ตัวจับ timelapse + ตัวอัด GIF ที่ app/dashboard/ ใช้ร่วมกันทั้ง 2 แทร็กของเลขผู้สอบ 32 (แทร็ก A RoadCount · STUDENT_TAG hw-32a-2cab5t · nonce 2cab5tp5zu17 · แทร็ก B InvoiceFlow · STUDENT_TAG hw-32b-xp4xcb · nonce xp4xcbpv3r5m) ตาม README หัวข้อ ระบบหลักฐาน ขั้นที่ 4 (timelapse) และขั้นที่ 6 (ฉาก GPU) ที่ /workspace/ref/hw/README.md (ชนะทุกอย่างถ้าขัดกัน) · ความต่างจาก README: เครื่องเช่าไม่ใช่ Vast.ai แต่เป็น Modal Sandbox (gpu L4:2 · ไม่มี SSH · เปิดได้แค่พอร์ต 8080 ซึ่ง NGINX ใช้แล้ว) จึงอ่านข้อมูลจากเครื่องเช่าผ่าน Modal Python SDK 1.7.1 แทน SSH tunnel ... (ต่อในไฟล์ blocks.json)
```
</details>

| บล็อก | งาน | บัญชี | ผล |
|---|---|---|---|
| D01 | probe + sources + collector/server | yolo1 (opus/high) | ok |
| D02 | หน้า dashboard 1280x720 4 ช่อง | yolo1 (sonnet/medium) | ok |
| D03 | จับ timelapse ทุก 20 วินาที + ส่งขึ้นเครื่องเช่า + ทำ mp4 | yolo1 เขียน · **cyolo2 (Codex) ตรวจ** | APPROVED รอบ 1 |
| D04 | ช่อง 1: ภาพหน้า Modal + เบลอข้อมูลส่วนตัว | yolo1 | ok |
| D05 | อัดหน้าเว็บเป็น GIF (ฉาก GPU) | yolo1 | ok |
| D06 | ทดสอบรวม + คู่มือรันจริง | yolo1 | ok · pytest 38 ผ่าน |

ระหว่าง D03 ผู้ควบคุมส่งข้อความบนบอร์ดถึง D06: "ไฟล์ชั่วคราว `.part` ต้องไม่อยู่ในโฟลเดอร์ evidence ให้ย้ายไป `/root/.dash_tmp/` และเพิ่ม test"

### สิ่งที่ผู้ควบคุมทำหลัง run

- เวลาจริงของ D06 รวมช่วงที่เครื่องผู้ควบคุมเข้า Modern Standby 02:10–08:12 · แก้ k ของ yolo ใน calib.json ให้หักช่วงหลับ (บันทึกท้าย `plan/dashboard-32/REPORT.md`)
- ทดสอบกับ **Modal sandbox จริงแบบไม่มี GPU** (app `hw-probe` ชื่อ `dash-test` · รัน `fake_run.py` ใน sandbox · ปิดแล้ว): collector อ่าน phase/GPU/evidence sha ได้ · จับภาพ `train_` 10 ภาพ `eval_` 3 ภาพ อัปโหลดครบ `late=0` · `capture.py videos` **ล้ม** `TypeError: 'float' object cannot be interpreted as an integer` → แก้ `ModalSource._exec` ให้ส่ง `timeout` เป็น int → ได้ `train.mp4` 0.17 MB · `eval.mp4` 0.07 MB บนเครื่องเช่า · GIF 8 วินาที 960 px 2.4 MB
- เพิ่มหัวข้อ "รันบน Windows" ใน `app/dashboard/README.md` · คัดลอกโค้ดเข้า `app/dashboard/` ของทั้ง 2 repo · แผน/ผล run ที่ `plan/dashboard-32/` และ `agent-team/dashboard-32/`

## ระยะ M + C บน GPU จริง (19 ธ.ค. 2569 10:56–12:20 เวลาไทย · 03:56–05:20 UTC)

### การตัดสินใจของผู้สอบ

- ผู้สอบสั่ง **"เปิดเครื่องแทร็ก A เลย"** (อนุมัติเปิด Modal Sandbox ที่ใช้ GPU ของแทร็กนี้)
- ถามว่าทำ 2 ข้อพร้อมกันได้ไหม แล้วตัดสินใจ **"ได้ทำทีละข้อ"** → แทร็ก B เปิดหลังแทร็ก A ปิดเครื่องแล้วเท่านั้น
- ช่อง 1 ของ timelapse (หน้า Modal ที่เห็นป้ายเครื่อง) ผู้สอบล็อกอิน Modal เองด้วย GitHub ในหน้าต่าง Playwright (`login_state.py`) · storage state อยู่นอก repo
- ไม่เทรนรอบที่ 2: ค่า `status_agreement` บน validation ได้ 71.6 (เป้า 75.0 บนชุดลับมีผลแค่ C2c 1 คะแนน) และเทรนซ้ำจะเขียนทับ `train-log.csv` ที่ heartbeat บันทึกแล้ว

### สิ่งที่ Claude Code ทำบนเครื่องเช่า (ตาม runbook · ทุกคำสั่งผ่าน `_tools/hwbox.py sh` ของ Modal SDK)

เครื่อง: Modal Sandbox `sb-bIkhOaVcFanDv2s3TaMUmi` · App `hw-32a-2cab5t` · `gpu="L4:2"` · CPU 12 · RAM 48 GB · โค้ด `hw/app/ai` จาก commit `5682293`

| phase (UTC) | คำสั่ง | ผล |
|---|---|---|
| `setup` 03:56:15 | `sha256sum /root/recorder.py` (= `954d3c36…4f3a`) แล้ว `setsid nohup python3 recorder.py --nonce 2cab5tp5zu17 --examinee 32a --repo ~/evidence --watch ~/hw/results --phase-file ~/hw/PHASE --instance-id sb-bIkhOaVcFanDv2s3TaMUmi` เป็นงานแรก | push แรก 03:56:55Z · push ทุก 600 วินาที |
| `setup` | `python3 ai/train/prepare_data.py` | train 2634 · val 458 · `split.json` `DATA-CARD.md` `class-map.json` |
| `train` 04:03:15 | `python3 ai/train/train.py --gpus 2 --epochs 100 --budget-min 50` | DDP 2 ใบ · 1276 วินาที · `best.pt` epoch 74 · `conf_threshold` 0.46 · ช่วง `train` 25.7 นาที · ภาพ timelapse 77 ภาพ |
| `eval` 04:28:58 | แตก zip ชุดลับ (ตรวจ sha256 กับ manifest) · `start.sh c3` · `start.sh nginx c3` · `eval_quality.py val` · `eval_quality.py hidden` · `capture.py videos` | val: Baseline 49.8 → เทรน 71.6 · ชุดลับ 200/200 ทั้ง 2 โมเดล error 0 · ภาพ eval 7 ภาพ · `train.mp4` 0.98 MB `eval.mp4` 0.12 MB สร้างบนเครื่องเช่า |
| `serve` 04:32:46 | `hwbox.py tunnel` พอร์ต 8080 · เว็บบนเครื่องผู้สอบ `AI_MODE=gpu` · ส่ง 10 รายการแรกของ `ORDER` ด้วย staff1 · อัด `gpu-e2e.gif` | สถานะครบ 10/10 · `request_id` พบใน `nginx_access.log` 10/10 · ตอบจากทั้ง 2 กลุ่ม GPU · `results/deploy/E2E.md` |
| `load` 04:36:55 | `loadgen.py --config c1 --setup` · `c2 --setup` · `c3 --setup` · อัด `gpu-load.gif` ระหว่าง c3 (เว็บส่งชุดภาพผ่าน `/api/batches` คู่กันให้ตัวนับขยับ) | ความจุ 16 · 32 · 128 · error 0 ทุกขั้น |
| `failover` 05:10:18 | `failover.py` (64 คน · หยุด 8201–8204 ที่วินาที 30) · `summarize.py` · อัด `gpu-failover.gif` วินาที 23–43 | error 0 · 0 · 0 · ผ่าน |
| `teardown` 05:14:01 | `vast_instance_end.json` (ข้อมูล sandbox ไม่มีค่าลับ) · tar `~/hw/results` กลับ (sha256 ตรง 23 ไฟล์) · `kill <pid recorder>` → `exit on signal 15 final_push=ok lines=528` (05:15:07Z) · ปิด sandbox 05:15:22Z | `instances_empty.txt` · วิดีโอย้อนตรวจอัด 05:19–05:20Z (ภายใน 5 นาทีหลังปิด) |

### ปัญหาที่เจอและการแก้

| ปัญหา | แก้ |
|---|---|
| build-stamp ของเว็บแสดง commit `dev` เพราะ `.env` ของเว็บไม่มี `GIT_COMMIT` | ตั้ง `GIT_COMMIT=5682293` แล้ว recreate เว็บก่อนอัด `gpu-load.gif` · **`gpu-e2e.gif` อัดก่อนแก้ จึงยังเห็น `dev`** (ป้ายเครื่อง · `AI_MODE=gpu` · instance id · เวลา UTC ถูกต้อง) · อัดซ้ำไม่ได้เพราะช่วง `serve` ผ่านไปแล้ว |
| `/telemetry` ของเว็บคิดสถานะ up/down จากงานที่เว็บส่งเอง · ถ้าไม่มีงานจากเว็บ ตัวนับไม่ขยับ | ระหว่างอัด GIF ของ load/failover ให้สคริปต์ส่งชุดภาพผ่าน `/api/batches` ของเว็บทุกไม่กี่วินาที |
| ตัวเฝ้าการเทรนใช้ `pgrep -f` ใน `bash -c` เดียวกันจึงจับ shell ตัวเอง (รายงานว่ายังเทรนอยู่ตลอด) | หยุดตัวเฝ้า · ตรวจด้วย PID จาก `ps` แทน |
| หน้า Modal ล็อกอินด้วย Google ไม่ได้ใน Playwright ("This browser or app may not be secure") | ผู้สอบล็อกอินด้วย GitHub แทน · ตั้ง `--settle 10` ให้ panel1 |
| วิดีโอย้อนตรวจรอบแรกไม่มีนาฬิกา/เบลอใน 6 วินาทีแรกของแต่ละหน้า | ใส่นาฬิกา UTC + nonce + ป้ายเครื่อง และการเบลอด้วย `add_init_script` ทุก 100 ms แล้วอัดใหม่ (53.8 วินาที · 1280×720 H.264) |

### หลังปิดเครื่อง (บนเครื่องผู้สอบ)

- แตก `results_a.tar.gz` ลง `hw/results/` ไม่แก้ไฟล์ · ตรวจ sha256 ทั้ง 23 ไฟล์ (รวม `best.pt`) กับค่าล่าสุดใน `heartbeat.jsonl` ของ `evidence-live` → ตรงทุกไฟล์
- `loadgen_raw.jsonl` 134.8 MB บีบอัดเป็น `.gz` (`gzip -9 -n`) · `best.pt` ไม่ commit (แนบ Release `hw-final`)
- คำนวณซ้ำจากข้อมูลดิบ: `status_agreement` บน validation และค่าทุกขั้นใน `summary.json` ตรงทั้งหมด (สคริปต์อิสระ ไม่ใช้โค้ดใน repo)
- เขียน `results/train/COMPARE.md` (M4) · `results/serving/SERVING.md` (C5) · ภาพชุดลับที่ "ดูด้วยตาแล้วตอบผิด" เลือกจากภาพที่สถานะเปลี่ยนเมื่อขยับ threshold แล้ววาดกรอบของโมเดลลงภาพเพื่อนับเอง (ภาพชุดลับไม่ commit)
- ค่าเช่าจริงของ App `hw-32a-2cab5t` จากหน้า Usage ของ Modal: **$3.21** (L4 $1.95 · CPU $0.75 · Memory $0.51)

## ระยะ D · Verification (19 ธ.ค. 2569 01:41–13:05 · เวลาไทย)

### การตัดสินใจของผู้สอบ

ผู้สอบสั่งให้ทำงานต่อยาว ๆ โดยไม่ต้องรอถาม (**"โอเค เสร็จแล้วบอก ทำต่อยาวๆ"** · **"ทำยาว เลยถ้า token หมดก็รอ re แล้วทำต่อ"**) · Claude Code จึงวางแผน `test-32a` 12 บล็อก (T01–T12) แล้วให้ dag-planner + agent-team รันใน container `multi-account`

### พรอมต์ที่ใช้

พรอมต์เต็มของทุกบล็อกอยู่ใน [`plan/test-32a/graph.json`](plan/test-32a/graph.json) · ทุกบล็อกมีข้อห้ามแบบ black-box เหมือนกัน: อ้าง Requirement จาก `hw/docs/` (USER-STORIES · REQUIREMENTS · DESIGN · TEST-DATA) เท่านั้น · **ห้ามเปิด** โค้ดเว็บ · `scripts/` · `INTEGRATION.md` · `BUGS-SECRET*` · `PROMPTS.md` · `plan/` · `agent-team/` · `results/answers/` · container ไม่ได้ mount ไฟล์เหล่านี้ให้โฟลเดอร์ทำงานของทีมทดสอบ (โฟลเดอร์ `ref-docs/` มีแค่ 4 เอกสาร)

| บล็อก | งาน | บัญชี | ผล |
|---|---|---|---|
| T01 | Test Charter ≥ 4 ใบ | yolo1 | `test/CHARTERS.md` |
| T02 · T03 | สำรวจ charter ด้วย playwright-cli | yolo2 · yolo1 | `test/exploration/` |
| T04 | รวม EXPLORATION.md | cyolo2 (Codex) | `test/EXPLORATION.md` |
| T05 | Test Plan ≥ 30 Test Case | yolo2 | `test/TEST-PLAN.md` |
| T06 | ตรวจไขว้ Test Plan (อีกค่าย) | **cyolo2 (Codex)** | `test/PLAN-REVIEW.md` |
| T07 | แก้ Test Plan ตามผลตรวจ | yolo3 | `test/PLAN-CHANGES.md` |
| T08–T10 | Playwright spec (กติกาเฉพาะข้อ · Dispatcher G1–G6 · แก้ผล/รายงาน/สิทธิ์/telemetry) | yolo1 · yolo2 · yolo3 | `test/e2e/*.spec.ts` |
| T11 | รันทั้งหมด 2 รอบ + GIF + TEST-REPORT | yolo3 | `test/TEST-REPORT.md` · `evidence/gif/TC-*.gif` |
| T12 | ล่าบั๊ก `BUG_MODE=1` | yolo1 | `test/BUG-HUNT.md` · จับได้ **3 กติกา (G3 · R1 · R2)** |

### สิ่งที่ผู้ควบคุมทำระหว่างและหลัง run

- T11 รอบแรกหมดเวลา 3600 วินาที (รันครบ 111/112 TC แต่ยังไม่เขียน TEST-REPORT) · ผู้ควบคุมเติมหมายเหตุในพรอมต์ของ T11 และ T12 (ใช้ผลดิบที่รันแล้ว · ไม่ต้องรันชุดเต็มซ้ำ) แล้วสั่ง `team.py run --resume test-32a-20261219-014153` · T11 จบใน 2 นาที · T12 จบใน 14.8 นาที
- TC-STAMP-1 (build-stamp) ไม่ผ่านใน runA/runB เพราะ `tools/stack.sh` ไม่ส่ง `GIT_COMMIT` ให้เว็บ จึงแสดง `dev` · แก้ให้ stack ตั้ง `GIT_COMMIT=81266f6` แล้ว T11 รันซ้ำใน runC → ผ่าน
- TC-BUG-1 ไม่มี GIF (T12 เขียนผลเป็น JSON) · ผู้ควบคุมเขียน `test/e2e/bug1.spec.ts` ให้แสดงผลล่าบั๊กเป็นหน้าเว็บแล้วอัด GIF · เติมหัวข้อ 8 ใน `test/TEST-REPORT.md` (ไม่แก้ข้อความของทีม): **ผ่าน 112/112** · GIF 112 ไฟล์ 59,974,269 B · Exit Criteria EX-1…EX-9 ผ่านทั้งหมด
- ตรวจ BUG-HUNT เทียบ `docs/BUGS-SECRET.md` (ผู้ควบคุมเปิดได้ · ทีมทดสอบเปิดไม่ได้): บั๊กที่ฝัง 3 ข้อ R1 (T ≥ 32) · R2 (≥ แทน >) · G3 (รับ 6 ไฟล์) **จับได้ครบ 3/3** (TC-R1-5 · TC-R2-2 · TC-G3-3) ไม่มีกติกาที่จับผิด
- เครื่องของผู้ควบคุมหลับ (Modern Standby) 02:10–08:12 และ 08:22–10:10 (process หยุด ไม่เสียงาน) · แก้ k ใน `calib.json` และบันทึกท้าย `plan/test-32a/REPORT.md`
- ไม่ commit ภาพ fixture (สร้างใหม่อัตโนมัติด้วย `helpers.ensureImage`) และวิดีโอดิบ/trace ของ Playwright (GIF คือหลักฐาน) · คัดลอกแผนไป `plan/test-32a/` และไฟล์ของ run ไป `agent-team/test-32a/` · คำตอบของแต่ละบล็อกอยู่ใน [`results/answers/D1-D5.md`](results/answers/D1-D5.md)

## ระยะ E · ปิดงาน (19 ธ.ค. 2569 · หลังปิดเครื่องเช่า)

### คำสั่งของผู้สอบ

- **"เราต้องทำให้คะแนนผ่านนะ"** → ผู้ควบคุม (Claude Code) อธิบายว่าคะแนนที่ขึ้นกับตัวเลขของโมเดลแก้ไม่ได้โดยไม่ปลอมผล จึงเน้นทำรายการที่ต้องครบทุกข้อของระยะ E ให้ครบ และตรวจตามรายการ "ตรวจตัวเองก่อนส่ง" ทีละข้อ
- **"ทำเลย"** (อนุมัติ push หลักฐานปิดงานของแทร็ก B ขึ้น `evidence-live` ใน commit เดียวหลัง export บิล) · **"ต่อ"**

### สิ่งที่ Claude Code ทำ

| งาน | วิธี | ผล |
|---|---|---|
| `DELIVERY.md` (E3) | สคริปต์อ่านตาราง traceability ของ `docs/REQUIREMENTS.md` (User Story → FR/BR/NFR) · ตาราง Traceability ของ `test/TEST-PLAN.md` (FR/BR → TC) · ผลรายข้อของ `test/TEST-REPORT.md` แล้วสร้างตาราง User Story → Requirement → Test Case → ผล · ผู้ควบคุมตรวจด้วยตาและแก้เพิ่ม TC ของ `/telemetry` ในเรื่องหน้าสถานะระบบ · เรื่องความแม่นใช้ผลระยะ M/C | ครบทุกเรื่อง Must · ข้อสรุปส่งมอบตาม Exit Criteria |
| README | ตารางสถานะ M · C · D · E · ลิงก์เอกสารทุกระยะ · ตารางเทียบหลักฐาน Vast.ai กับ Modal | — |
| ตรวจตัวเอง (E2) | clone ใหม่จาก GitHub ลงโฟลเดอร์ชั่วคราว → `cp .env.example .env` → `docker compose build --no-cache` + `up -d` → วน `curl /api/health` · เทียบ sha256 ไฟล์ใน `results/` บน `origin/main` กับค่าล่าสุดใน `heartbeat.jsonl` · นับบรรทัด predictions เทียบ `manifest.csv` และหา `request_id` ใน `nginx_access.log` · คำนวณช่วงห่างของ heartbeat commit | ผ่านทุกข้อ (ตัวเลขใน `results/answers/E1-E3.md`) |
| สแกนความลับ | อ่านค่าจริงของทุก key ใน `.env` ของเครื่องผู้สอบ (ไม่พิมพ์ค่า) แล้ว `git grep -F` ทุก commit ของทุก branch · ค้นรูปแบบ `github_pat_` · `ghp_` · `hf_` · `ak-` · `as-` · `sk-` · ค้นชื่อไฟล์ `.env` · credentials · storage state ในประวัติ | ไม่พบ (พบเฉพาะชื่อ-นามสกุลและ nonce ซึ่งต้องเปิดเผยตามโจทย์) |
| บิลและ `cost.md` (E1) | ทำแล้วก่อนหน้า (export 06:29:31Z · `cost.md` $3.2073 · push ปิดงาน `6c58f85`) | — |
| `build-stamp` ของ clone ใหม่ | clone ใหม่แสดงรหัส commit เป็น `dev` เพราะ `.env.example` ไม่มี `GIT_COMMIT` → ใส่ `GIT_COMMIT` = commit งานล่าสุด (ค่าเดียวกับ `hw_final_commit` ใน `submission.json`) ลง `.env.example` · ไม่แก้โค้ดเว็บ | — |
