# DELIVERY · RoadCount (แทร็ก A · ข้อ 1 · `hw-32a-2cab5t`)

รายงานส่งมอบขั้น E3 · ผู้สอบเลข 32 · ทุกตัวเลขอ้างจากไฟล์ใน repository นี้ (ลิงก์อยู่ในแต่ละหัวข้อ) · เขียนวันที่ 19 ธ.ค. 2569 หลังปิดเครื่องเช่า

## 1. สรุปผู้บริหาร

- **ระบบเว็บ RoadCount ส่งมอบได้**: ส่งภาพกล้องตามแยกเป็นชุด → คิว Outbox → Dispatcher → AI นับ `car` `bus` `truck` → ตัดสินระดับความหนาแน่นตามกติกา R1–R4 → หัวหน้าเวรแก้ผลได้ → รายงานรายวันแยกเขตและ CSV · ชุดทดสอบ **112 Test Case ผ่าน 112** ในโหมดจำลอง และ Exit Criteria EX-1 ถึง EX-9 ผ่านครบ ([TEST-REPORT](test/TEST-REPORT.md))
- **เรื่อง Must ครบ 20/20 เรื่องมี Test Case และผลผ่าน** (ตารางหัวข้อ 2) · ยกเว้นเป้าความแม่นของ US-22 (`status_agreement` ≥ 75.0) ที่บน validation ยังได้ 71.6 (หัวข้อ 3)
- **โมเดล**: `yolo11s.pt` fine-tune บน L4 2 ใบ (DDP) 100 epoch ใน 21.3 นาที · validation `status_agreement` **49.8 → 71.6** (+21.8 จุดจาก Baseline)
- **Serving บน GPU จริง**: ความจุที่ผ่าน SLO = **16 / 32 / 128** ผู้ใช้ (c1 / c2 / c3) · error 0 ทุกขั้น · Failover ผ่าน (error 0 ทั้ง 3 ช่วง) · E2E ผ่านเว็บโหมด GPU 10/10 รายการ
- **ค่าใช้จ่าย** $3.2073 ตาม [cost.md](results/cost.md) · เครื่องเช่าเปิดครั้งเดียว 79.1 นาที ปิดแล้ว

## 2. ตาราง User Story → Requirement → Test Case → ผล

ที่มา: User Story และคอลัมน์ Requirement จาก [REQUIREMENTS.md](docs/REQUIREMENTS.md) หัวข้อ traceability · Test Case จากตาราง Traceability ของ [TEST-PLAN.md](test/TEST-PLAN.md) หัวข้อ 4 (เรื่องที่มีกติกา BR ใช้ TC ของกติกานั้น · เรื่องที่ไม่มี BR ใช้ TC ของ FR/NFR) · ผลจาก [TEST-REPORT.md](test/TEST-REPORT.md) รอบสุดท้าย (TC-STAMP-1 ผ่านใน runC หลังตั้ง `GIT_COMMIT` · TC-BUG-1 ผ่านตามหัวข้อ 8 ของรายงาน)

Must **20 เรื่อง** · Should 3 · Could 2

| User Story | ลำดับ | Requirement | Test Case | ผล |
|---|---|---|---|---|
| US-01 เข้าสู่ระบบ | **Must** | FR-01 · FR-02 · G12 · NFR-07 | TC-G12-1 … 11 · TC-G8-6 · TC-G8-7 | ✅ ผ่าน 13/13 |
| US-02 ชุด 1–30 ภาพ | **Must** | FR-03 · FR-04 · G1 | TC-G1-1 … 6 | ✅ ผ่าน 6/6 |
| US-03 ชนิดและขนาดไฟล์ | **Must** | FR-03 · G2 | TC-G2-1 … 10 | ✅ ผ่าน 10/10 |
| US-04 ชุดด่วน ≤ 5 | **Must** | FR-03 · FR-04 · G3 | TC-G3-1 … 4 · TC-G6-6 | ✅ ผ่าน 5/5 |
| US-05 ลำดับ 4 : 1 | **Must** | FR-06 · FR-16 · G4 | TC-G4-1 … 3 | ✅ ผ่าน 3/3 |
| US-06 นับรถ 3 ชนิด | **Must** | FR-07 · FR-08 · FR-20 · FR-22 · NFR-09 | TC-EVAL-1 · TC-FO-1 · TC-G5-2 · TC-G5-3 · TC-G7-2 … 4 · TC-G8-8 · TC-LB-1 · TC-NGX-1 · TC-PRI-1 · TC-R1-1 … 6 · TC-R2-1 … 4 · TC-R3-1 … 3 | ✅ ผ่าน 24/24 |
| US-07 ระดับความหนาแน่น | **Must** | FR-08 · R1 · G7 | TC-G5-7 · TC-G7-2 … 4 · TC-MOCK-2 · TC-PRI-1 · TC-R1-1 … 6 | ✅ ผ่าน 12/12 |
| US-08 รถใหญ่เกิน 40% | **Must** | FR-08 · R2 · G7 | TC-G5-7 · TC-G7-2 … 4 · TC-PRI-1 · TC-R2-1 … 4 | ✅ ผ่าน 9/9 |
| US-09 รถบรรทุก ≥ 8 | **Must** | FR-08 · R3 · G7 | TC-G5-7 · TC-G7-2 … 4 · TC-IMG-1 · TC-PRI-1 · TC-R3-1 … 3 | ✅ ผ่าน 9/9 |
| US-10 ภาพเล็กเกิน | **Must** | FR-04 · FR-08 · R4 · G7 | TC-G5-7 · TC-G7-2 … 4 · TC-PRI-1 · TC-R4-1 … 6 | ✅ ผ่าน 11/11 |
| US-11 ลำดับสถานะ | **Must** | FR-08 · G7 | TC-G5-7 · TC-G7-2 … 4 · TC-PRI-1 | ✅ ผ่าน 5/5 |
| US-12 แยกเขต | **Must** | FR-02 · FR-09 · G12 · NFR-10 | TC-G12-1 … 11 · TC-G8-6 · TC-G8-7 | ✅ ผ่าน 13/13 |
| US-13 ลองซ้ำ | **Must** | FR-07 · FR-17 · G5 · NFR-06 | TC-FO-1 · TC-G5-2 … 4 · TC-G5-7 | ✅ ผ่าน 5/5 |
| US-14 คิวล้น 429 | **Must** | FR-05 · FR-13 · G6 | TC-G6-1 … 9 · TC-TEL-1 | ✅ ผ่าน 10/10 |
| US-15 แก้ผล | **Must** | FR-10 · G8 · G12 | TC-G12-1 … 11 · TC-G8-1 … 10 · TC-G9-5 · TC-G9-6 | ✅ ผ่าน 23/23 |
| US-16 รายงานรายวัน | **Must** | FR-11 · G9 | TC-G9-1 … 7 · TC-G9-9 | ✅ ผ่าน 8/8 |
| US-17 สีแดง < 70.0 | **Must** | FR-11 · G10 | TC-G10-1 … 3 · TC-G9-2 · TC-G9-5 | ✅ ผ่าน 5/5 |
| US-18 CSV | Should | FR-12 · G11 | TC-G11-1 · TC-G11-2 | ✅ ผ่าน 2/2 |
| US-19 หน้าสถานะระบบ | **Must** | FR-02 · FR-13 · FR-14 · G12 | TC-G12-1 … 11 · TC-G8-6 · TC-G8-7 · TC-TEL-1 · TC-LB-1 · TC-FO-2 · TC-STAMP-1 | ✅ ผ่าน 17/17 |
| US-20 API key + 2 GPU | **Must** | FR-07 · FR-18 · FR-22 · NFR-06 · NFR-07 · NFR-09 | TC-FO-1 · TC-FO-2 · TC-G5-2 · TC-G5-3 · TC-LB-1 · TC-NGX-1 · TC-STAMP-1 | ✅ ผ่าน 7/7 |
| US-21 ผลไว | Should | FR-22 · FR-23 · NFR-01 · NFR-05 | TC-EVAL-1 · TC-FO-1 · TC-G1-5 · TC-LB-1 · TC-NGX-1 | ✅ ผ่าน 5/5 |
| US-22 ความแม่น | **Must** | FR-20 · FR-21 · FR-23 · R1 · R3 · R2 · NFR-02 · NFR-03 · NFR-08 | TC-EVAL-1 + ผลระยะ M/C | ✅ TC-EVAL-1 ผ่าน (สูตรถูก) · ⚠️ validation 71.6 ต่ำกว่าเป้า 75.0 (หัวข้อ 3) |
| US-23 กรองภาพที่ต้องจัดการ | Should | FR-24 · NFR-10 | TC-FLT-1 · TC-RES-1 · TC-RES-2 | ✅ ผ่าน 3/3 |
| US-24 ภาพพร้อมกรอบรถ | Could | FR-25 | TC-IMG-1 | ✅ ผ่าน 1/1 |
| US-25 เหตุผลของสถานะ | Could | FR-25 · R1 · R4 · R2 · R3 | TC-G7-2 … 4 · TC-IMG-1 · TC-MOCK-2 · TC-PRI-1 · TC-R1-1 … 6 · TC-R2-1 … 4 · TC-R3-1 … 3 · TC-R4-1 … 6 | ✅ ผ่าน 25/25 |

## 3. ผลของโมเดล (ระยะ M · C2)

ที่มา: [COMPARE.md](results/train/COMPARE.md) · [val_predictions.jsonl](results/train/val_predictions.jsonl) · [train-config.json](results/train/train-config.json) · [model-card.json](results/train/model-card.json)

| ตัวชี้วัด (validation 458 ภาพ) | Baseline (`yolo11s.pt` ไม่เทรน) | โมเดลที่เทรน | เป้าหมาย (US-22 · ชุดลับ 200 ภาพ) |
|---|---:|---:|---|
| `status_agreement` | 49.8 | **71.6** | ≥ 75.0 |
| ส่วนต่างจาก Baseline | — | **+21.8** | ≥ 5.0 |
| `wape_car` · `wape_bus` · `wape_truck` | 56.4 · 167.8 · 77.3 | 35.1 · 49.0 · 21.3 | — |

- เทรน 100 epoch บน L4 2 ใบ (DDP) · `train_seconds` 1,276 · เลือก `best.pt` ที่ epoch 74 และ `conf_threshold` 0.46 จาก validation เท่านั้น
- ชุดวัดผลลับ 200 ภาพ: ผู้สอนคำนวณจากเฉลย · ผู้สอบดูภาพที่อยู่ใกล้ขอบกติกาแล้วพบ 7 ภาพที่โมเดลนับขาดจนสถานะต่ำกว่าจริง (รายการ `id` และสาเหตุใน COMPARE.md หัวข้อ 2)
- ส่วนต่างจาก Baseline ผ่านเป้าชัดเจน · ค่าสัมบูรณ์บน validation ยังต่ำกว่า 75.0 ประมาณ 3.4 จุด จุดอ่อนหลักคือนับ car ขาด (เฉลี่ย 2.07 คันต่อภาพ) ทำให้สัดส่วนรถใหญ่เกิน 40% ผิด

## 4. ผล Serving (ระยะ C)

ที่มา: [summary.json](results/serving/summary.json) (คำนวณจาก [loadgen_raw.jsonl.gz](results/serving/loadgen_raw.jsonl.gz)) · รายละเอียดและคอขวดใน [SERVING.md](results/serving/SERVING.md) · E2E ใน [E2E.md](results/deploy/E2E.md)

SLO: p95 `latency_ms` ≤ 500 ms · error rate < 1%

| แบบ | การตั้งค่า | ความจุ | ที่ความจุ: p95 · throughput · error |
|---|---|---:|---|
| c1 | 1 process · GPU 0 · `MAX_BATCH=1` | **16** | 294 ms · 58.0 rps · 0% |
| c2 | 1 process · GPU 0 · Micro-batching `MAX_BATCH=32` รอ 5 ms | **32** | 222 ms · 145.1 rps · 0% |
| c3 | 8 process (4 ต่อ GPU) · `MAX_BATCH=32` · NGINX `least_conn` | **128** | 346 ms · 404.2 rps · 0% |

- อัตราส่วนความจุ c2 ÷ c1 = 2.0 · c3 ÷ c2 = 4.0 · ทุกขั้นของทุกแบบ error 0
- **Failover** (64 ผู้ใช้ · หยุด 4 process ของ GPU 1 ที่วินาที 30.0 · เปิดกลับวินาที 90.5): error ช่วง [0, 30) = 0 จาก 12,514 คำขอ · [30, 40) = 0 จาก 2,034 · [40, 90) = **0** จาก 9,598 → `pass: true` ([failover_timeline.json](results/serving/failover_timeline.json))
- **E2E** (C1): เว็บบนเครื่องผู้สอบโหมด GPU ส่ง 10 รายการแรกของ `ORDER` ได้สถานะครบ 10/10 (OK 6 · WARN 3 · ALERT 1) · `request_id` พบใน `nginx_access.log` 10/10 · ตอบจากทั้ง 2 GPU · [gpu-e2e.gif](evidence/gif/gpu-e2e.gif)

## 5. สิ่งที่ยังไม่ผ่าน / ข้อจำกัด

| เรื่อง | ผลกระทบ | สถานะ |
|---|---|---|
| US-22 เป้า `status_agreement` ≥ 75.0 | validation ได้ 71.6 · ชุดลับคาดว่าใกล้เคียงกัน · หัวหน้าเวรยังต้องตรวจภาพที่ได้ `OK` ในช่วงรถติด | ยังไม่ผ่าน · ข้อเสนอ: `imgsz` 960–1024 · augmentation แสงและฝน · threshold แยกคลาส (COMPARE.md หัวข้อ 4) |
| ภาพ `gpu-e2e.gif` | `build-stamp` แสดงรหัส commit เป็น `dev` เพราะเว็บโหมด GPU เปิดโดยไม่ตั้ง `GIT_COMMIT` · อัดซ้ำไม่ได้เพราะปิดเครื่องแล้ว | บันทึกไว้ · ป้ายเครื่อง · `AI_MODE=gpu` · instance id · เวลา UTC ครบ |
| c1 ความจุ 16 | ไม่มี batching · throughput ตันที่ราว 60 rps | เป็นแบบอ้างอิงตามโจทย์ · c2/c3 แก้แล้ว |

## 6. ข้อสรุปการส่งมอบ

ตาม Exit Criteria หัวข้อ 8 ของ [TEST-PLAN.md](test/TEST-PLAN.md) และผลใน [TEST-REPORT.md](test/TEST-REPORT.md) หัวข้อ 5 และ 8:

| ข้อ | เกณฑ์ | ผลจริง | ผล |
|---|---|---|---|
| EX-1 | รันครบ 112/112 | 112/112 | ผ่าน |
| EX-2 | P1 ผ่าน 100% บน `BUG_MODE=0` | 111/111 ที่รันใน `BUG_MODE=0` ผ่าน | ผ่าน |
| EX-3 | ผ่าน ≥ 95% · ข้อไม่ผ่านจัดสาเหตุ 100% | 112/112 · ข้อไม่ผ่านรอบแรก 1 ข้อจัดสาเหตุแล้ว | ผ่าน |
| EX-4 | เว็บผิดที่ยังเปิด = 0 | 0 | ผ่าน |
| EX-5 | GIF 112 ไฟล์ตามเพดาน | 112/112 · ใหญ่สุด 2.54 MB · รวม 59,974,269 B | ผ่าน |
| EX-6 | FR 25/25 · BR 16/16 | 25/25 · 16/16 | ผ่าน |
| EX-7 | ชุด 30 ภาพ ≤ 60 วินาที · V16 20/20 | ผ่าน (TC-G1-5 · TC-LB-1 · TC-FO-1) | ผ่าน |
| EX-8 | รัน 2 รอบตรงกัน 100% | runA = runB | ผ่าน |
| EX-9 | `BUG_MODE=1` จับได้ ≥ 3 กติกา | 3 (G3 · R1 · R2) | ผ่าน |

**ข้อสรุป: ส่งมอบระบบได้** · Exit Criteria ผ่านครบ 9/9 · เรื่อง Must มี Test Case ที่ผ่านครบทุกเรื่อง · Serving บน GPU ผ่าน SLO ที่ความจุที่รายงานและ Failover ผ่าน (`summary.json`)

**เงื่อนไขที่ผู้ใช้ต้องรับทราบ:** โมเดลยังไม่ถึงเป้าความแม่น 75.0 ของ US-22 (validation 71.6) แม้ดีกว่า Baseline 21.8 จุด · ควรใช้เป็นเครื่องช่วยคัดกรองและให้หัวหน้าเวรตรวจภาพช่วงรถติดต่อไป จนกว่าจะเทรนรอบถัดไปตามข้อเสนอใน COMPARE.md
