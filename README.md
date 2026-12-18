```text
แบบทดสอบจบการศึกษา Teaching CWN

ชื่อ-นามสกุล: ถาวร จตุวัฒน์
รหัสพนักงาน: 33761
เลขผู้สอบ: 32
repository นี้: แทร็ก A ข้อ 1 RoadCount

แทร็ก A: ข้อ 1 RoadCount
github.com/TP88x/cwn-id32-track-a

แทร็ก B: ข้อ 3 InvoiceFlow
github.com/TP88x/cwn-id32-track-b
```

| | repository | |
|---|---|---|
| **แทร็ก A** · ข้อ 1 RoadCount | [github.com/TP88x/cwn-id32-track-a](https://github.com/TP88x/cwn-id32-track-a) | 📍 repository นี้ |
| **แทร็ก B** · ข้อ 3 InvoiceFlow | [github.com/TP88x/cwn-id32-track-b](https://github.com/TP88x/cwn-id32-track-b) | |

---

## 🚦 RoadCount · นับรถจากภาพกล้องตามแยก

อัปโหลดภาพเป็นชุด → โมเดลนับ `car` · `bus` · `truck` → เว็บตัดสินระดับความหนาแน่น `OK` · `WARN` · `ALERT` · `INVALID` → หัวหน้าเวรแก้ผลได้ → รายงานรายวันแยกเขต

| เรื่อง | ค่า |
|---|---|
| โมเดล | `yolo11s.pt` Fine-tune 3 คลาส (Baseline = `yolo11s.pt` ที่ไม่เทรน นับคลาส COCO) |
| Dataset | [`Francesco/vehicles-q0x2v`](https://huggingface.co/datasets/Francesco/vehicles-q0x2v) · train 2,634 · validation 458 · ไม่ใช้ split `test` |
| ป้ายเครื่อง · SEED | `hw-32a-2cab5t` · `1980126940` |
| เครื่องเช่า | Modal · 1 เครื่อง × NVIDIA L4 2 ใบ (ใบละ 24 GB) |
| Serving | FastAPI + Micro-batching หลาย process ต่อ GPU หลัง NGINX `least_conn` + Failover |
| ตัวชี้วัดหลัก | `status_agreement` บนชุดวัดผลลับ 200 ภาพ · เป้าหมาย ≥ 75.0 และดีกว่า Baseline ≥ 5.0 |
| SLO | p95 ของ `latency_ms` ≤ 500 ms · error rate < 1% |

## 🧭 ภาพรวมระบบ

```mermaid
flowchart LR
  subgraph local["เครื่องเรา · docker compose"]
    U["เบราว์เซอร์"] --> W["เว็บ Next.js :3430"]
    W <--> DB[("PostgreSQL · Outbox")]
    DB <--> D["Dispatcher"]
  end
  subgraph gpu["Modal Sandbox · hw-32a-2cab5t"]
    N["NGINX :8080 · least_conn"]
    N --> G0["GPU 0 · พอร์ต 8101–8104"]
    N --> G1["GPU 1 · พอร์ต 8201–8204"]
  end
  D -- "HTTP + API key" --> N
```

## 📋 สถานะงาน

| ระยะ | งาน | สถานะ |
|---|---|---|
| A | Requirement และ Design | ✅ เสร็จ · [docs/](hw/docs/) |
| B | Planning และ Build (ทีม AI) | ✅ เสร็จ · 13 บล็อก · [plan/](hw/plan/) · [app/](hw/app/) |
| M | เทรนโมเดลบนเครื่องเช่า | ⬜ |
| C | Deploy และวัดผลบน GPU จริง | ⬜ |
| D | Verification (โหมดจำลอง) | ⬜ |
| E | ปิดงาน | ⬜ |

## 📂 เอกสาร

| ระยะ | ไฟล์ |
|---|---|
| A | [User Stories](hw/docs/USER-STORIES.md) · [Requirements](hw/docs/REQUIREMENTS.md) · [Design](hw/docs/DESIGN.md) · [Test Data](hw/docs/TEST-DATA.md) |
| B | [แผน](hw/plan/PLAN.md) · [รายงานแผนเทียบของจริง](hw/plan/REPORT.md) · [blocks.json](hw/plan/blocks.json) · [ทีม AI](hw/agent-team/board.md) · [ผลรวมระบบ](hw/app/INTEGRATION.md) |
| หลักฐานสด | branch [`evidence-live`](https://github.com/TP88x/cwn-id32-track-a/tree/evidence-live) |

## 🖥️ เปิดระบบโหมดจำลอง (ไม่ต้องใช้ GPU)

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

เปิด http://127.0.0.1:3430 · บัญชีทดสอบ `staff1` · `staff2` · `reviewer1` · `admin1` รหัสผ่าน `Hw-test-pass`

## ℹ️ หมายเหตุเรื่องเครื่องเช่า

งานนี้เช่า GPU บน **Modal** แทน Vast.ai ตามที่ผู้สอนอนุญาต (เงื่อนไขคือเทรนแบบ Multi GPU บนเครื่องเช่า) · หลักฐานที่โจทย์เขียนไว้สำหรับ Vast.ai ใช้ของ Modal ที่เทียบเท่ากัน รายละเอียดอยู่ในเอกสารระยะ E
