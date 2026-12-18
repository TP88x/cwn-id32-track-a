# PROMPTS · แทร็ก A ข้อ 1 RoadCount · เลขผู้สอบ 32

พรอมต์ที่ใช้จริงทุกขั้น เรียงตามเวลา · คำตอบของ AI แต่ละขั้นอยู่ใน [`results/answers/`](results/answers/)

| ขั้น | ผู้สั่ง → ผู้ทำ | เครื่องมือ |
|---|---|---|
| A1–A4 | ผู้สอบ → Claude Code (Opus 5.5) → ตัวช่วย fork 1 ตัวต่อ 1 แทร็ก ทำขนานกับแทร็ก B | Claude Code ใน VS Code · 18 ธ.ค. 2569 |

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
