# Design · RoadCount (ข้อ 1 · แทร็ก A)

อ้างอิง: [REQUIREMENTS.md](REQUIREMENTS.md) · [USER-STORIES.md](USER-STORIES.md) · ป้ายเครื่อง `hw-32a-2cab5t`

ระบบมี 2 ฝั่งที่คุยกันด้วย HTTP โดยตรง ไม่มีโบรกเกอร์ข้อความ: **เครื่องเรา** (เว็บ ฐานข้อมูล Dispatcher) และ **เครื่องที่เช่า** (NGINX + โมเดลบน GPU 2 ใบ) · เครื่องที่เช่าเรียกกลับมาหาเครื่องเราไม่ได้ Dispatcher จึงเป็นฝ่ายเรียกเสมอ · กติกาทั้งหมดคิดที่เว็บ ฝั่ง GPU ส่งกลับเฉพาะผลของโมเดล

---

## 1. Architecture

```mermaid
flowchart LR
  subgraph LOCAL["เครื่องเรา · docker compose"]
    B["เบราว์เซอร์"] -->|"HTTP :3430"| W["web · Next.js 15<br/>หน้าเว็บ · API · กติกา"]
    W --- D["Dispatcher<br/>ใน process ของ web"]
    W <--> DB[("db · PostgreSQL 16<br/>Outbox")]
    D <--> DB
    D -->|"โหมดจำลอง"| NM["nginx :8080<br/>least_conn + failover"]
    NM --> M0["mock-ai-0"]
    NM --> M1["mock-ai-1"]
  end
  subgraph RENT["เครื่องที่เช่า · Modal Sandbox · NVIDIA L4 x 2"]
    NG["NGINX :8080<br/>API key · least_conn · failover"]
    NG --> G0["GPU 0 · FastAPI 8101-8104"]
    NG --> G1["GPU 1 · FastAPI 8201-8204"]
    REC["recorder.py<br/>heartbeat ทุก 60 วินาที"]
  end
  D -->|"โหมด GPU · HTTPS tunnel + Bearer key"| NG
  REC -->|"git push ทุก 10 นาที"| GH[("GitHub<br/>branch evidence-live")]
```

| ส่วน | อยู่ที่ | หน้าที่ |
|---|---|---|
| `web` | เครื่องเรา พอร์ต **3430** · Next.js 15 App Router · Node 20 | หน้าจอทั้งหมด · ตรวจสิทธิ์ · ตรวจ G1–G3 และ G6 ตอนรับชุด · คิดสถานะ R1–R4 + G7 · รายงาน · `/telemetry` · API ทดสอบ |
| Dispatcher | ใน process ของ `web` เริ่มจาก `instrumentation.ts` | หยิบรายการจาก Outbox ตาม G4 · เรียก NGINX · ลองซ้ำตาม G5 · บันทึกผล |
| `db` | เครื่องเรา · `postgres:16` | บัญชี · รายการ · ผล · ประวัติการแก้ · เป็นคิวงาน (Outbox) |
| `nginx` | เครื่องเรา (โหมดจำลอง) | `least_conn` + Passive Failover ไป `mock-ai-0` `mock-ai-1` · log รูปแบบ `hw` ที่ `hw/app/logs/nginx_access.log` |
| `mock-ai-0` · `mock-ai-1` | เครื่องเรา (โหมดจำลอง) · Node 20 | ตอบตาม API contract เดียวกับฝั่ง GPU จากชื่อไฟล์ · นับครั้งของ `fail2` ร่วมกันในตาราง `mock.hits` ของ `db` (หัวข้อ 6.3) |
| NGINX (GPU) | เครื่องที่เช่า พอร์ต **8080** (พอร์ตเดียวที่เปิดออกนอกเครื่องผ่าน tunnel ของ Modal) | ตรวจ API key · `least_conn` · Passive Failover · แนบ `X-Upstream` และ `X-Request-Id` · log ที่ `~/hw/results/serving/` |
| โมเดล | เครื่องที่เช่า · FastAPI + Micro-batching 4 process ต่อ GPU | GPU 0 พอร์ต `8101`–`8104` (`CUDA_VISIBLE_DEVICES=0`) · GPU 1 พอร์ต `8201`–`8204` (`CUDA_VISIBLE_DEVICES=1`) |
| `recorder.py` | เครื่องที่เช่า · ห้ามแก้ (sha256 `954d3c36…4f3a`) | heartbeat + hash chain · push branch `evidence-live` |

### 1.1 สองโหมด

| ส่วน | `AI_MODE=mock` | `AI_MODE=gpu` |
|---|---|---|
| web + db + Dispatcher | เครื่องเรา | เครื่องเรา |
| `AI_BASE_URL` | `http://nginx:8080` | URL ของ tunnel พอร์ต 8080 จาก Modal (เปลี่ยนทุกครั้งที่เปิดเครื่อง) |
| upstream | `mock-ai-0:8000` · `mock-ai-1:8000` | `127.0.0.1:8101`–`8104` · `127.0.0.1:8201`–`8204` |
| โค้ดกติกา | ชุดเดียวกัน (`lib/rules.ts`) | ชุดเดียวกัน |

---

## 2. ER Diagram

```mermaid
erDiagram
  users ||--o{ batches : "ส่ง"
  batches ||--|{ items : "มี"
  items ||--o{ attempts : "ถูกส่งไปประมวลผล"
  items ||--o{ overrides : "ถูกแก้ผล"
  users ||--o{ overrides : "แก้ผล"
  users {
    int id PK
    text username UK
    text password_hash
    text role "staff reviewer admin"
    text unit "U1 U2 หรือ null"
  }
  batches {
    uuid id PK
    int user_id FK
    text unit
    boolean urgent
    int n_items
    timestamptz created_at
  }
  items {
    uuid id PK
    uuid batch_id FK
    text unit
    boolean urgent
    text item_label "data-item ชื่อไฟล์"
    bytea file
    int img_w
    int img_h
    text status "QUEUED PROCESSING OK WARN ALERT INVALID ERROR"
    text model_status "data-original-status"
    bigint seq "data-seq"
    int attempts "0 ถึง 3"
    text upstream "data-upstream"
    text request_id "data-request-id"
    jsonb raw
    jsonb answer
    text error
    timestamptz created_at
    timestamptz picked_at
    timestamptz finished_at
  }
  attempts {
    bigint id PK
    uuid item_id FK
    int n "ครั้งที่ 1 ถึง 3"
    text upstream
    text request_id
    int http_status "0 เมื่อเชื่อมต่อไม่ได้"
    text error
    timestamptz t_send
    timestamptz t_recv
  }
  overrides {
    bigint id PK
    uuid item_id FK
    int user_id FK
    text old_status
    text new_status
    text reason
    timestamptz at
  }
  dispatcher_state {
    int id PK "แถวเดียว id 1"
    boolean paused
    int consecutive_urgent
    bigint next_seq
  }
```

| ตาราง | หมายเหตุ |
|---|---|
| `items` | ทำหน้าที่ Outbox · ดัชนี `(status, urgent, created_at)` สำหรับการหยิบ · `(unit, created_at DESC)` สำหรับ `/results` · `status` คือสถานะปัจจุบันหลังการแก้ผล · `model_status` คือสถานะที่ระบบตัดสิน ไม่เปลี่ยนตามการแก้ |
| `attempts` | 1 แถวต่อ 1 คำขอ HTTP · ใช้นับ `data-count` และ `data-state` ของ `/telemetry` |
| `dispatcher_state` | แถวเดียว ใช้เป็นล็อกของการหยิบ เก็บตัวนับด่วนติดกัน และเลข `data-seq` ถัดไป |
| `users` | seed 4 บัญชีเมื่อ `AI_MODE=mock` · รหัสผ่าน bcrypt |
| `mock.hits` | ของ `mock-ai` เท่านั้น (schema แยก ไม่อยู่ในแผนภาพ) · `item_id text PK` · `n int` · ตัวนับครั้งของ `fail2` ที่ mock 2 ตัวใช้ร่วมกัน |

---

## 3. Sequence · งาน 1 ชุด

```mermaid
sequenceDiagram
  actor S as ผู้ส่งงาน staff1
  participant W as web
  participant DB as PostgreSQL Outbox
  participant D as Dispatcher
  participant N as NGINX 8080
  participant U as upstream GPU 0 หรือ GPU 1
  S->>W: POST /api/batches ไฟล์ 1-30 ภาพ และเครื่องหมายด่วน
  W->>W: ตรวจ G1 G2 G3 และอ่านขนาดภาพจริง
  W->>DB: BEGIN และ pg_advisory_xact_lock แล้วนับ P ตาม G6
  alt ผิด G1-G3 หรือ P + n เกิน 200
    W-->>S: 400 หรือ 429 พร้อม Retry-After และไม่บันทึกอะไร
  else ผ่าน
    W->>DB: INSERT items สถานะ QUEUED แล้ว COMMIT
    W-->>S: 201 พร้อม batch_id
  end
  loop จนคิวว่าง
    D->>DB: หยิบตาม G4 ด้วย FOR UPDATE SKIP LOCKED ได้ PROCESSING และ seq
    loop ไม่เกิน 3 ครั้งตาม G5
      D->>N: POST /v1/detect พร้อม Bearer key
      N->>U: เลือกด้วย least_conn
      U-->>N: raw boxes
      N-->>D: 200 พร้อม X-Upstream และ X-Request-Id
    end
    D->>DB: บันทึก attempts raw answer และสถานะ R1-R4 กับ G7 หรือ ERROR
  end
  S->>W: GET /results
  W->>DB: SELECT ตามสิทธิ์ของผู้ใช้
  W-->>S: result-row ทุกรายการ
```

---

## 4. State · สถานะของรายการ

```mermaid
stateDiagram-v2
  state rules <<choice>>
  [*] --> QUEUED : รับชุดผ่าน G1 G2 G3 G6
  QUEUED --> PROCESSING : Dispatcher หยิบตาม G4
  PROCESSING --> PROCESSING : ล้มเหลวและ attempts ยังไม่ถึง 3 ตาม G5
  PROCESSING --> QUEUED : web เริ่มใหม่ระหว่างประมวลผล
  PROCESSING --> ERROR : ล้มเหลวครบ 3 ครั้ง
  PROCESSING --> rules : ได้ผลของโมเดล
  rules --> INVALID : R4
  rules --> ALERT : R1 หรือ R3
  rules --> WARN : R1 หรือ R2
  rules --> OK : ไม่เข้ากติกา
  OK --> [*]
  WARN --> [*]
  ALERT --> [*]
  INVALID --> [*]
  ERROR --> [*]
  note right of INVALID
    เลือกสถานะที่สำคัญที่สุดตาม G7
    INVALID ก่อน ALERT ก่อน WARN ก่อน OK
  end note
  note left of ERROR
    ผู้ตรวจทานแก้สถานะสุดท้ายทุกแบบได้ตาม G8
    ค่าใหม่เป็น OK WARN ALERT หรือ INVALID
    สถานะเดิมเก็บใน data-original-status
  end note
```

| สถานะ | ความหมาย |
|---|---|
| `QUEUED` | รออยู่ใน Outbox |
| `PROCESSING` | Dispatcher หยิบแล้ว กำลังเรียกโมเดล |
| `OK` · `WARN` · `ALERT` · `INVALID` | สถานะสุดท้ายจาก R1–R4 + G7 |
| `ERROR` | ประมวลผลไม่สำเร็จครบ 3 ครั้ง · ผู้ส่งงานส่งภาพนั้นใหม่เป็นรายการใหม่ได้ |

---

## 5. API contract · Dispatcher ↔ NGINX

ใช้สัญญาเดียวกันทั้ง `mock-ai` และโมเดลบน GPU · NGINX ส่งต่อทั้ง path และ header

**คำขอ**

```http
POST {AI_BASE_URL}/v1/detect
Authorization: Bearer <AI_API_KEY>
Content-Type: application/json
X-Item-Id: 3f2b9c1e-8d4a-4f6e-9b21-0c7d5a1e2f30
X-Item-Name: c12_b1_t3.jpg

{"image_b64": "<base64 ของไฟล์ภาพเดิม>", "model": "trained"}
```

| ช่อง | ความหมาย |
|---|---|
| `X-Item-Id` | id ของรายการ (uuid) · `mock-ai` ใช้นับครั้งของ `fail2` · ฝั่ง GPU ไม่ใช้ |
| `X-Item-Name` | ชื่อไฟล์เดิม · `mock-ai` ใช้สร้างผล · ฝั่ง GPU ไม่ใช้ |
| `image_b64` | ไฟล์ภาพเดิมเข้ารหัส base64 (ภาพ 5 MB ≈ 7 MB หลังเข้ารหัส จึงตั้ง `client_max_body_size 32m`) |
| `model` | `trained` (เว็บใช้ค่านี้เสมอ) · `baseline` ใช้เฉพาะสคริปต์วัดคุณภาพ |

**คำตอบ 200** = `raw` ตาม schema กลางของแทร็ก A

```json
{"boxes": [{"cls": "car", "conf": 0.9134, "xyxy": [12, 40, 118, 96]},
           {"cls": "truck", "conf": 0.2210, "xyxy": [300, 210, 420, 330]}],
 "conf_threshold": 0.25, "imgsz": 640}
```

| ช่อง | กติกา |
|---|---|
| `boxes` | ทุกกรอบที่ `conf` ≥ 0.10 · `cls` ∈ `car` `bus` `truck` · `conf` ทศนิยม 4 ตำแหน่ง · `xyxy` เป็นพิกเซลของภาพต้นฉบับ |
| `conf_threshold` | ค่าเดียวที่เลือกจาก validation และใช้ตลอด (0.10–0.90) |
| `imgsz` | ขนาดภาพตอน inference (ค่าเดียวกับตอนเทรนและตอนวัด) |
| header ที่ NGINX เติม | `X-Request-Id` (32 ตัวอักษรฐาน 16) · `X-Upstream` (`127.0.0.1:8203` หรือหลายที่อยู่คั่นด้วย `, ` เมื่อ NGINX ลองซ้ำ) |

**การแปลงผลที่เว็บ:** `answer` = จำนวนกรอบที่ `conf` ≥ `conf_threshold` ของแต่ละคลาส `{"car": n, "bus": n, "truck": n}` → คิด R1–R3 จาก `answer` และ R4 จาก `img_w` `img_h` ที่อ่านตอนรับไฟล์ → G7

**ความล้มเหลว** (นับเป็น 1 ครั้งที่ไม่สำเร็จของ G5)

| กรณี | ตัวอย่าง |
|---|---|
| HTTP ไม่ใช่ 200 | 401 key ผิด · 500 จาก `mock-ai` (`poison` / `fail2`) · 502 / 504 จาก NGINX เมื่อ upstream ทุกตัวล่ม |
| เกิน 60 วินาที | Dispatcher ตั้ง `AbortController` 60 วินาทีต่อครั้ง |
| เชื่อมต่อไม่ได้ | DNS · TCP · TLS ล้มเหลว → `http_status` = 0 |
| คำตอบแปลงไม่ได้ | JSON ผิดรูปหรือไม่มี `boxes` |

**health ของ upstream:** `GET /health` → `{"status":"ok","gpu":0,"port":8101}` (ใช้ตอนเปิดระบบ ไม่ผ่าน API key ของ NGINX)

---

## 6. Outbox และ Dispatcher

### 6.1 การรับชุด (`POST /api/batches`)

1. ตรวจสิทธิ์: ผู้ส่งงานเท่านั้น หน่วยงานของชุด = หน่วยงานของผู้ส่ง
2. ตรวจ G1 (จำนวน 1–30) → G3 (ถ้าด่วน ไม่เกิน 5) → G2 ทีละไฟล์ (magic bytes เป็น JPEG หรือ PNG และขนาด ≤ 5,242,880 ไบต์) · อ่าน `img_w` `img_h` จาก header ของไฟล์ (JPEG: marker SOF · PNG: IHDR)
3. ผิดข้อใด → ตอบ 400 `{"error": "...", "rule": "G1|G2|G3"}` ไม่เปิดทรานแซกชัน
4. ผ่าน → ทรานแซกชันเดียว: `pg_advisory_xact_lock(6)` → ถ้าเป็นชุดปกติ นับ P แล้วตรวจ G6 → `INSERT batches` → `INSERT items` ทั้งชุดสถานะ `QUEUED` → `COMMIT` → ตอบ 201 `{"batch_id": "...", "n": n}`

### 6.2 การหยิบ (G4)

Dispatcher มี worker `DISPATCH_CONCURRENCY` ตัว (ค่าเริ่มต้น 4) · ทุก worker ใช้ฟังก์ชันหยิบเดียวกัน ซึ่งเป็น 1 ทรานแซกชัน:

```sql
BEGIN;
SELECT paused, consecutive_urgent, next_seq FROM dispatcher_state WHERE id = 1 FOR UPDATE;
-- paused = true → ROLLBACK, รอ 250 ms
-- has_u = EXISTS(urgent QUEUED) · has_n = EXISTS(normal QUEUED)
-- ชั้นที่หยิบ = urgent ถ้า has_u AND (consecutive_urgent < 4 OR NOT has_n) ไม่อย่างนั้น normal
SELECT id, seq FROM items
 WHERE status = 'QUEUED' AND urgent = :pick_urgent
 ORDER BY created_at, item_label, id
 LIMIT 1 FOR UPDATE SKIP LOCKED;
UPDATE items SET status = 'PROCESSING', picked_at = now(),
       seq = COALESCE(seq, :next_seq) WHERE id = :id;
UPDATE dispatcher_state SET
       next_seq = next_seq + (CASE WHEN :seq IS NULL THEN 1 ELSE 0 END),
       consecutive_urgent = CASE WHEN :pick_urgent THEN consecutive_urgent + 1 ELSE 0 END
 WHERE id = 1;
COMMIT;
```

- ล็อกแถว `dispatcher_state` ทำให้การหยิบเรียงกันทีละครั้ง `data-seq` จึงต่อเนื่องและไม่ชนกัน แม้มีหลาย worker
- "มีปกติรออยู่" = มีรายการปกติสถานะ `QUEUED` ณ ตอนหยิบ
- `seq` ตั้งครั้งเดียวตอนหยิบครั้งแรก (`data-seq` = เลขลำดับการหยิบครั้งแรก)
- ตัวอย่าง V9: หยุด Dispatcher → ปกติ 10 + ด่วน 5 + ด่วน 5 → เปิด → `data-seq` ด่วน 1–4 · ปกติ 5 · ด่วน 6–9 · ปกติ 10 · ด่วน 11–12 · ปกติ 13–20 → ด่วนทุกรายการ (≤ 12) มาก่อนปกติรายการที่ 3 (13)

### 6.3 ลองซ้ำ (G5)

- worker ที่หยิบรายการเป็นผู้ลองซ้ำเองทันที (inline) ไม่คืนรายการเข้าคิว · ระหว่างครั้งรอ 200 ms
- ทุกครั้ง: `attempts` += 1 · บันทึก 1 แถวใน `attempts` (upstream · request_id · http_status · error · t_send · t_recv)
- สำเร็จ (HTTP 200 และแปลง JSON ได้) → คิด `answer` และสถานะ → `finished_at`
- ไม่สำเร็จและ `attempts` < 3 → ลองใหม่ · `attempts` = 3 แล้วยังไม่สำเร็จ → `ERROR` ไม่มีครั้งที่ 4
- **ตัวนับ `fail2` ต้องใช้ร่วมกัน:** `least_conn` ส่งแต่ละครั้งไป mock คนละตัวได้ ถ้า mock แต่ละตัวนับเอง ครั้งที่ 1 ไป `mock-ai-0` ครั้งที่ 2 ไป `mock-ai-1` ครั้งที่ 3 กลับ `mock-ai-0` (ตัวนับของมันเป็น 2) จะได้ 500 ครบ 3 ครั้งแล้วเป็น `ERROR` ผิด V10 · จึงนับใน `db` ครั้งเดียวต่อคำขอ: `INSERT INTO mock.hits (item_id, n) VALUES ($1, 1) ON CONFLICT (item_id) DO UPDATE SET n = mock.hits.n + 1 RETURNING n` · `n` ≤ 2 → 500 · `n` = 3 → ตอบปกติ · NGINX ไม่ส่ง 500 ต่อไป upstream อื่น (`proxy_next_upstream` ไม่มี `http_500`) คำขอหนึ่งจึงนับครั้งเดียว
- web เริ่มใหม่ขณะมีรายการ `PROCESSING` → ตอนเริ่ม Dispatcher คืนรายการเหล่านั้นเป็น `QUEUED` โดยคง `seq` และ `attempts` · ถ้า `attempts` = 3 แล้วตั้งเป็น `ERROR`

### 6.4 เพดาน 429 (G6)

- นับตอนรับชุดใน 6.1 ภายใต้ `pg_advisory_xact_lock(6)` ซึ่งกันไม่ให้ 2 ชุดนับ P พร้อมกันแล้วเกินเพดานทั้งคู่
- `P = SELECT count(*) FROM items WHERE urgent = false AND status IN ('QUEUED','PROCESSING')`
- ชุดปกติ: `P + n > 200` → `ROLLBACK` → HTTP 429 `{"error": "คิวงานปกติเต็ม", "retry_after": s}` + header `Retry-After: s` โดย `s = max(60, ceil((P + n − 200) / 8) × 60)`
- ชุดด่วน: ข้ามการตรวจนี้ และไม่ถูกนับใน P
- หน้า `/submit` แสดงข้อความ 429 พร้อมเวลาที่ต้องรอใน `submit-error`

### 6.5 งานด่วน (G3)

- `submit-urgent` ติ๊กได้ทั้งชุดเท่านั้น (`batches.urgent` และ `items.urgent` ทุกแถว)
- ตรวจขนาดชุดด่วน ≤ 5 ก่อนเปิดทรานแซกชัน · 6 รายการขึ้นไปปฏิเสธทั้งชุดด้วย 400
- `data-urgent` = `true`/`false` ตาม `items.urgent`

### 6.6 API ทดสอบ

| API | ทำอะไรกับฐานข้อมูล |
|---|---|
| `POST /api/test/reset` | `TRUNCATE attempts, overrides, items, batches` · `UPDATE dispatcher_state SET paused=false, consecutive_urgent=0, next_seq=1` (หลัง reset ไม่มีรายการที่มี `data-seq` · รายการแรกที่หยิบได้ 1) · ล้างตัวนับของ `/telemetry` |
| `POST /api/test/dispatcher` | `UPDATE dispatcher_state SET paused = :paused` · worker ที่กำลังเรียกโมเดลอยู่ทำรายการนั้นจนจบ แต่ไม่หยิบรายการใหม่ |

ทั้ง 2 API ตอบ 404 เมื่อ `ENABLE_TEST_API` ไม่ใช่ `1` และตอบ 403 เมื่อ `X-Test-Key` ไม่ตรง `TEST_KEY`

---

## 7. การคิดสถานะ (`lib/rules.ts`)

```text
T = car + bus + truck ; H = bus + truck
cand = []
if min(img_w, img_h) < 320                 -> cand += INVALID   (R4)
if T >= 31 -> cand += ALERT elif T >= 16   -> cand += WARN      (R1)
if T >= 1 and H*100 > 40*T                 -> cand += WARN      (R2)
if truck >= 8                              -> cand += ALERT     (R3)
status = สถานะที่สำคัญที่สุดใน cand ตาม INVALID > ALERT > WARN > OK (G7) · cand ว่าง -> OK
```

- เทียบด้วยจำนวนเต็มทั้งหมด ไม่ใช้ทศนิยม
- ฟังก์ชันคืนรายการกติกาที่เข้าด้วย (ใช้แสดงเหตุผลบนหน้า `/results`)
- `BUG_MODE=1` เปลี่ยนพฤติกรรมเฉพาะจุดที่ระบุใน `BUGS-SECRET.md` · เอกสารนี้ไม่ระบุรายละเอียดเพื่อให้การล่าบั๊กในระยะ D5 ทำได้โดยไม่เห็นเฉลย
- **R4 กับโมเดล:** ภาพที่ด้านสั้น < 320 ยังถูกส่งไปโมเดลตามปกติ (เส้นทางเดียวกับทุกภาพ) แล้ว G7 ให้ `INVALID` · ถ้าประมวลผลไม่สำเร็จครบ 3 ครั้งจะเป็น `ERROR`

---

## 8. API ภายในของเว็บ

| Method · Path | ผู้ใช้ | หน้าที่ |
|---|---|---|
| `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` | ทุกคน | เซสชัน |
| `POST /api/batches` (multipart `files[]`, `urgent`) | ผู้ส่งงาน | รับชุด · 201 / 400 / 429 |
| `GET /api/results?status=` | ผู้ส่งงาน · ผู้ตรวจทาน | รายการตามสิทธิ์ ใหม่อยู่บน |
| `GET /api/results/:id/image` | ผู้ส่งงาน (หน่วยงานตัวเอง) · ผู้ตรวจทาน | ไฟล์ภาพเดิม |
| `POST /api/results/:id/override` `{"status","reason"}` | ผู้ตรวจทาน | แก้ผล · 200 / 400 / 403 |
| `GET /api/report?date=YYYY-MM-DD` · `GET /api/report/csv?date=` | ผู้ตรวจทาน | รายงาน · CSV |
| `GET /api/telemetry` | ผู้ดูแลระบบ | pending + upstream |
| `GET /api/health` | ไม่ต้องเข้าสู่ระบบ | `{"status":"ok"}` |
| `POST /api/test/reset` · `POST /api/test/dispatcher` | `X-Test-Key` | ทดสอบ |

---

## 9. รายงาน (G9 · G10 · G11)

```sql
SELECT unit,
       count(*) FILTER (WHERE status IN ('OK','WARN','ALERT','INVALID','ERROR')) AS total,
       count(*) FILTER (WHERE status = 'OK')      AS ok,
       count(*) FILTER (WHERE status = 'WARN')    AS warn,
       count(*) FILTER (WHERE status = 'ALERT')   AS alert,
       count(*) FILTER (WHERE status = 'INVALID') AS invalid,
       count(*) FILTER (WHERE status = 'ERROR')   AS error
  FROM items
 WHERE (created_at AT TIME ZONE 'Asia/Bangkok')::date = :date
 GROUP BY unit;
```

- แสดงทั้ง `U1` และ `U2` เสมอ (หน่วยงานที่ไม่มีรายการแสดง 0 และ `NA`)
- `ok_rate` เป็นจำนวนเต็มหน่วยทศนิยม 1 ตำแหน่ง: `tenths = floor((2000 × ok + d) / (2 × d))` เมื่อ `d = ok + warn + alert` > 0 (ปัดครึ่งขึ้น) · แสดง `tenths / 10` ทศนิยม 1 ตำแหน่ง · `d = 0` → `NA`
- `data-alert = red` เมื่อ `ok_rate` ไม่ใช่ `NA` และ `tenths < 700`
- CSV: `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · 1 แถวต่อหน่วยงาน · ค่ามาจากฟังก์ชันเดียวกับ `report-row`

---

## 10. `/telemetry`

| ค่า | วิธีคิด |
|---|---|
| `telemetry-pending` | `count(*)` ของรายการปกติที่ `QUEUED` + `PROCESSING` |
| `upstream-row` | 1 แถวต่อที่อยู่ upstream ที่เคยปรากฏใน `X-Upstream` ตั้งแต่ reset · โหมดจำลองแสดง 2 แถวตั้งแต่เริ่ม (ดึงรายชื่อจาก DNS ของ `mock-ai-0` `mock-ai-1`) |
| `data-upstream` | ที่อยู่ตามที่ NGINX ส่งมา เช่น `172.18.0.5:8000` หรือ `127.0.0.1:8201` |
| `data-count` | จำนวนคำตอบสำเร็จที่ upstream นี้ตอบ (ที่อยู่สุดท้ายใน `X-Upstream` ของคำขอที่ได้ 200) |
| `data-state` | `down` เมื่อคำขอล่าสุดที่ส่งไป upstream นี้ล้มเหลว (ที่อยู่ที่อยู่ก่อนตัวสุดท้ายใน `X-Upstream` ที่มีหลายค่า หรือคำขอที่ได้ 502/504) **หรือ** ไม่มีคำตอบจาก upstream นี้ใน 30 วินาทีล่าสุดขณะที่ upstream อื่นมี · ไม่อย่างนั้น `up` |

หน้าเว็บดึง `/api/telemetry` ทุก 1 วินาที

---

## 11. NGINX

**รูปแบบล็อก** (ใช้ทั้ง 2 โหมด)

```nginx
log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|$request_method|$uri|hw-32a-2cab5t';
add_header X-Request-Id $request_id always;
add_header X-Upstream   $upstream_addr always;
client_max_body_size 32m;
```

**เครื่องที่เช่า** (`nginx.conf` ที่ commit ใช้ `<AI_API_KEY>` · ค่าจริงอยู่ในไฟล์ `ai_key.conf` ที่ `include` และไม่ commit)

```nginx
upstream ai_gpu {
  least_conn;
  server 127.0.0.1:8101 max_fails=1 fail_timeout=10s;
  server 127.0.0.1:8102 max_fails=1 fail_timeout=10s;
  server 127.0.0.1:8103 max_fails=1 fail_timeout=10s;
  server 127.0.0.1:8104 max_fails=1 fail_timeout=10s;
  server 127.0.0.1:8201 max_fails=1 fail_timeout=10s;
  server 127.0.0.1:8202 max_fails=1 fail_timeout=10s;
  server 127.0.0.1:8203 max_fails=1 fail_timeout=10s;
  server 127.0.0.1:8204 max_fails=1 fail_timeout=10s;
}
map $http_authorization $ai_key_ok { default 0; include /root/hw/secrets/ai_key.conf; }  # "Bearer <AI_API_KEY>" 1;
server {
  listen 8080;
  access_log /root/hw/results/serving/nginx_access.log hw;
  error_log  /root/hw/results/serving/nginx_error.log warn;
  location /v1/ {
    if ($ai_key_ok = 0) { return 401; }
    proxy_pass http://ai_gpu;
    proxy_next_upstream error timeout non_idempotent;
    proxy_connect_timeout 2s;
    proxy_read_timeout 60s;
  }
}
```

- แบบที่ 1 (`nginx_c1.conf`) และแบบที่ 2 (`nginx_c2.conf`) ต่างกันที่ upstream เหลือ `127.0.0.1:8101` ตัวเดียว
- ล็อกเป็นไฟล์เดียวต่อเนื่องตั้งแต่คำขอแรก (ช่วง `eval`) ถึงจบช่วง `failover` ไม่หมุนไฟล์ · reload ด้วย `nginx -s reload` ไม่ลบไฟล์ล็อก
- โหมดจำลอง: config เดียวกัน upstream เป็น `mock-ai-0:8000` `mock-ai-1:8000` (`max_fails=1 fail_timeout=10s`) · key อ่านจาก `AI_API_KEY` ใน `.env` ผ่าน template ของ image `nginx` · ล็อกเขียนที่ `/var/log/hw/` ซึ่ง mount เป็น `hw/app/logs/`

---

## 12. ฝั่งเครื่องที่เช่า (ระยะ M และ C)

| เรื่อง | ออกแบบ |
|---|---|
| เครื่อง | Modal Sandbox 1 ตัว `gpu="L4:2"` (NVIDIA L4 24 GB × 2 รุ่นเดียวกัน) · ชื่อ App = ป้ายเครื่อง `hw-32a-2cab5t` · เปิดต่อเนื่องครั้งเดียวตั้งแต่ `setup` ถึง `teardown` · สั่งงานจากเครื่องเราด้วย Modal client |
| งานแรกบนเครื่อง | clone branch `evidence-live` ด้วย fine-grained token → `nohup python3 recorder.py --nonce 2cab5tp5zu17 --examinee 32a --repo ~/evidence --watch ~/hw/results --phase-file ~/hw/PHASE --instance-id $MODAL_SANDBOX_ID` |
| `setup` | ดาวน์โหลด `Francesco/vehicles-q0x2v` · แปลงเป็นรูปแบบ YOLO 3 คลาสตาม `class-map.json` · `split.json` (train 2,634 · validation 458 · sha256 ของไฟล์ภาพ) · ไม่โหลด split `test` |
| `train` | Ultralytics YOLO11s · seed 1980126940 · GPU 1 ใบ (`device=0`) · กำหนด `epochs` ให้จบใน ≤ 60 นาที (ไม่ใช้ `time=`) · callback เขียน `train-log.csv` ทุก optimizer step และ `val-log.csv` ทุก epoch (mAP50) · เลือก checkpoint จาก validation · `best.pt` ไว้ที่ `~/hw/results/train/weights/` |
| `eval` | เปิด serving + NGINX แบบที่ 3 · เลือก `conf_threshold` 1 ค่าจาก validation (`status_agreement` สูงสุด) · `val_predictions.jsonl` · ชุดวัดผลลับ 200 ภาพตาม `ORDER` ผ่าน `127.0.0.1:8080` พร้อมกัน 4 คำขอ ทั้ง `baseline` และ `trained` |
| serving | FastAPI 1 process ต่อพอร์ต · โหลดทั้ง `best.pt` และ `yolo11s.pt` · Micro-batching: คิวในหน่วยความจำ รวมได้ไม่เกิน `MAX_BATCH=32` รอไม่เกิน 5 ms · คืนกรอบที่ `conf` ≥ 0.10 พร้อม `conf_threshold` และ `imgsz` · Baseline แปลง COCO 2 → `car` 5 → `bus` 7 → `truck` คลาสอื่นทิ้ง |
| `serve` | เปิด tunnel พอร์ต 8080 · ตั้ง `AI_MODE=gpu` `AI_BASE_URL` `AI_API_KEY` `AI_INSTANCE_ID` ในเว็บ · ส่ง 10 ภาพแรกของ `ORDER` ผ่านเว็บ (ขั้น C1) |
| `load` · `failover` | `loadgen` บนเครื่องที่เช่ายิง `127.0.0.1:8080` แบบ closed-loop think time 0 · ขั้น N = 1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256 · warm-up 10 วินาที + วัด 60 วินาที · หยุดเมื่อไม่ผ่าน SLO 2 ขั้นติดกัน · แบบ `c1` (1 process GPU 0 `MAX_BATCH=1`) · `c2` (1 process GPU 0 micro-batching) · `c3` (8 process ทั้ง 2 GPU) · Failover: N_f = max(1, ⌊ความจุ c3 × 0.5⌋) 90 วินาที หยุด process พอร์ต `82xx` ทั้งหมดที่วินาทีที่ 30 |
| ไฟล์ผล | เขียนลง `~/hw/results/` ขณะรันเท่านั้น · คัดลอกกลับแล้วห้ามแก้ (sha256 ต้องตรง heartbeat) |

---

## 13. ความปลอดภัย

- `AI_API_KEY` สุ่มใหม่ต่อการเช่า เก็บใน `.env` ของเครื่องเรา (ไม่ commit) และ `ai_key.conf` บนเครื่องที่เช่า
- `.gitignore` กัน `.env` · storage state · `hidden_eval/` · weights · `.gitattributes` กันการแปลงบรรทัดของ `hw/results/**`
- ภาพชุดวัดผลลับอยู่บนเครื่องที่เช่าเท่านั้น ไม่ส่งออกไปบริการภายนอก · commit เฉพาะ `manifest.csv`
- รหัสผ่านทดสอบ `Hw-test-pass` seed เฉพาะ `AI_MODE=mock`

---

## 14. ข้อกำหนดของเว็บเพื่อการตรวจ

ชุดทดสอบ Playwright ของผู้สอนรันใน GitHub Actions กับเว็บโหมดจำลองของ repository นี้ · เว็บต้องทำตามทุกข้อในหัวข้อนี้

### 14.1 การเปิดระบบ

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

- หลังคำสั่งที่ 3 จบ `GET http://127.0.0.1:3430/api/health` ตอบ 200 พร้อม `{"status":"ok"}` ภายใน **600 วินาที** โดยไม่ต้องแก้ไฟล์ใด
- `.env.example` เป็นโหมดจำลอง: `AI_MODE=mock` · `ENABLE_TEST_API=1` · `TEST_KEY=hw-test-key` · `BUG_MODE=0` · `MOCK_DELAY_MS=200` · `STUDENT_TAG=hw-32a-2cab5t` (และ `AI_BASE_URL=http://nginx:8080` · `AI_API_KEY=mock-local-key` ซึ่งใช้ได้เฉพาะโหมดจำลอง)
- service ใน `docker-compose.yml` ชื่อ `web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1`
- NGINX ของโหมดจำลองใช้ `least_conn` + Failover และรูปแบบล็อก `hw` เขียนล็อกที่ `hw/app/logs/nginx_access.log` (mount ออกมานอก container)
- ชุด 30 รายการได้สถานะสุดท้ายครบภายใน 60 วินาที

### 14.2 บัญชีทดสอบ

รหัสผ่านทุกบัญชี `Hw-test-pass` (ใช้ได้เฉพาะโหมดจำลอง)

| ชื่อผู้ใช้ | บทบาท | หน่วยงาน |
|---|---|---|
| `staff1` | ผู้ส่งงาน | `U1` |
| `staff2` | ผู้ส่งงาน | `U2` |
| `reviewer1` | ผู้ตรวจทาน | ทุกหน่วยงาน |
| `admin1` | ผู้ดูแลระบบ | — |

### 14.3 ตัวประมวลผลจำลองและ API สำหรับทดสอบ

- `mock-ai-0` และ `mock-ai-1` ใช้ API contract เดียวกับฝั่ง GPU (หัวข้อ 5) · ผลมาจากชื่อไฟล์ `c<car>_b<bus>_t<truck>` (เช่น `c12_b1_t3.jpg` = รถยนต์ 12 · รถบัส 1 · รถบรรทุก 3) · ชื่อไฟล์มีข้อความต่อท้ายได้ เช่น `c12_b1_t3_a.jpg` · ชื่อไฟล์แบบอื่น = `c5_b0_t0` · ใช้เวลา `MOCK_DELAY_MS` มิลลิวินาทีต่อรายการ
- mock สร้างกรอบตามจำนวนในชื่อไฟล์ ทุกกรอบ `conf` = 0.9 และตอบ `conf_threshold` = 0.25 · `imgsz` = 640
- ขนาดภาพของ R4 อ่านจากไฟล์ภาพจริงเสมอ ไม่อ่านจากชื่อไฟล์
- ชื่อไฟล์มีคำว่า `poison` → ตอบ HTTP 500 ทุกครั้ง · มีคำว่า `fail2` → ตอบ HTTP 500 ใน 2 ครั้งแรกของรายการนั้น (นับตาม `X-Item-Id`) แล้วตอบปกติในครั้งที่ 3
- API ทดสอบ เปิดเมื่อ `ENABLE_TEST_API=1` และต้องมี header `X-Test-Key: hw-test-key`

| API | ผล |
|---|---|
| `POST /api/test/reset` | ล้างรายการ ผล และรายงานทั้งหมด คงบัญชีผู้ใช้ · ตั้ง Dispatcher เป็นทำงาน · ตั้งเลข `data-seq` กลับเป็น 0 |
| `POST /api/test/dispatcher` body `{"paused": true}` หรือ `{"paused": false}` | หยุดหรือเปิด Dispatcher (ใช้ทดสอบ G4 และ G6: หยุด → ส่งชุด → เปิด) |

### 14.4 หน้าเว็บและ `data-testid`

| หน้า | เส้นทาง | `data-testid` |
|---|---|---|
| เข้าสู่ระบบ | `/login` | `login-username` · `login-password` · `login-submit` · `login-error` |
| ส่งงาน | `/submit` | `submit-files` (input type=file เลือกหลายไฟล์ `accept="image/jpeg,image/png"`) · `submit-urgent` (checkbox) · `submit-send` · `submit-error` |
| ผล | `/results` | `result-row` (1 แถวต่อ 1 รายการ) · ในแถวมีปุ่ม `override-open` (เห็นเฉพาะผู้ตรวจทาน) |
| แก้ผล | กล่องโต้ตอบ | `override-status` (select: `OK` `WARN` `ALERT` `INVALID`) · `override-reason` · `override-submit` · `override-error` |
| รายงานรายวัน | `/report` | `report-date` (input type=date) · `report-row` (1 แถวต่อ 1 หน่วยงาน) · `report-export-csv` |
| สถานะระบบ | `/telemetry` | `telemetry-pending` (จำนวนรายการปกติที่ `QUEUED` + `PROCESSING`) · `upstream-row` (1 แถวต่อ 1 upstream) |
| ทุกหน้า | — | `build-stamp` ท้ายหน้า: `STUDENT_TAG` · `AI_MODE` · รหัส commit แบบสั้น · เวลา UTC ของเซิร์ฟเวอร์ · โหมด GPU แสดง instance id ของเครื่องที่เช่าด้วย |

| องค์ประกอบ | แอตทริบิวต์ |
|---|---|
| `result-row` | `data-item` (ชื่อไฟล์) · `data-unit` · `data-urgent` (`true`/`false`) · `data-status` · `data-original-status` · `data-seq` (เลขลำดับที่ Dispatcher หยิบครั้งแรก เริ่มที่ 1 เพิ่มทีละ 1 ทั้งระบบ · ว่างเมื่อยังไม่ถูกหยิบ) · `data-attempts` (0–3) · `data-upstream` · `data-request-id` |
| `report-row` | `data-unit` · `data-ok-rate` (เช่น `90.0` หรือ `NA`) · `data-alert` (`red`/`none`) · `data-total` · `data-n-ok` · `data-n-warn` · `data-n-alert` · `data-n-invalid` · `data-n-error` |
| `upstream-row` | `data-upstream` (ค่าเดียวกับ `X-Upstream`) · `data-state` (`up` หรือ `down`: `down` เมื่อคำขอล่าสุดที่ส่งไป upstream นี้ล้มเหลว หรือไม่มีคำตอบจาก upstream นี้ใน 30 วินาทีล่าสุดขณะที่ upstream อื่นมี) · `data-count` (จำนวนคำตอบที่ได้จาก upstream นี้ตั้งแต่ reset) |

- `/results` แสดงทุกรายการที่ผู้ใช้มีสิทธิ์เห็นในหน้าเดียว **ไม่แบ่งหน้า** (อย่างน้อย 300 แถว) รายการใหม่อยู่บน
- `/report` เปิดมาเป็นวันนี้ตามเวลา Asia/Bangkok · `total` = จำนวนรายการที่ได้สถานะสุดท้ายแล้ว (`OK` + `WARN` + `ALERT` + `INVALID` + `ERROR`)
- คำขอที่ถูกปฏิเสธแสดงข้อความใน `submit-error` หรือ `override-error` และ **ไม่บันทึกรายการใดในชุดนั้น** · การปฏิเสธตาม G6 ตอบ HTTP 429 พร้อม `Retry-After` ที่ API ส่งชุด
- ผู้ใช้ที่ไม่มีสิทธิ์เข้าหน้าใด ถูกพากลับ `/login` หรือได้รหัส 403

### 14.5 สิ่งที่ชุดทดสอบของผู้สอนตรวจ (หมวด V · 22 คะแนน)

| รหัส | ทดสอบอะไร | กติกา | คะแนน | ส่วนของระบบที่รับผิดชอบ |
|---|---|---|---|---|
| V1 | เปิดระบบได้ · `/api/health` · ล็อกอินครบ 4 บัญชี · รหัสผิดเข้าไม่ได้ · รายการปกติได้ `OK` | — | 1 | 14.1 · FR-01 · FR-15 |
| V2 · V3 · V4 · V5 | ค่าขอบ 3 จุดของ R1 · R2 · R3 · R4 | R1–R4 | ข้อละ 2 | หัวข้อ 7 |
| V6 | รายการที่เข้าหลายเงื่อนไขได้สถานะตามลำดับ | G7 | 1 | หัวข้อ 7 |
| V7 | ขนาดชุด 30 และ 31 · ขนาดรายการพอดีขีดจำกัดและเกิน | G1 · G2 | 1 | 6.1 |
| V8 | ชุดด่วน 5 รายการรับ · 6 รายการปฏิเสธ · `data-urgent` ถูก | G3 | 1 | 6.5 |
| V9 | หยุด Dispatcher → ส่งปกติ 10 และด่วน 5 + 5 → เปิด → ไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ และด่วนทุกรายการถูกหยิบก่อนปกติรายการที่ 3 | G4 | 1 | 6.2 |
| V10 | `fail2` ได้ผลปกติ `data-attempts` = 3 · `poison` ได้ `ERROR` `data-attempts` = 3 · รายการอื่นในชุดได้ผลครบ | G5 | 1 | 6.3 |
| V11 | หยุด Dispatcher → ค้าง 200 รับ · รายการที่ 201 ได้ 429 + `Retry-After: 60` · ชุดด่วนยังรับ | G6 | 1 | 6.4 |
| V12 | การแก้ผล: สิทธิ์ · เหตุผล 9 · 10 · 11 ตัวอักษร · สถานะเดิมยังอยู่ | G8 | 1 | FR-10 |
| V13 | อัตราปกติและสีแดงที่ค่าขอบ 3 จุด · ไม่นับ `INVALID` · เปลี่ยนตามการแก้ผล (1) · CSV คอลัมน์ถูกและตัวเลขตรงกับ `report-row` (1) | G9 · G10 · G11 | 2 | หัวข้อ 9 |
| V14 | `staff2` ไม่เห็นรายการของ `U1` · `admin1` ส่งงานและแก้ผลไม่ได้ · `staff1` เปิด `/telemetry` ไม่ได้ | G12 | 1 | FR-02 |
| V15 | ส่ง 30 รายการ → `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่ และ `nginx_access.log` มี upstream 2 ที่อยู่ | — | 1 | หัวข้อ 10 · 11 |
| V16 | `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 รายการ → ได้สถานะสุดท้ายที่ไม่ใช่ `ERROR` ครบ 20 | — | 1 | `proxy_next_upstream` · G5 |
| V17 | เปิดเว็บด้วย `BUG_MODE=1` แล้วชุดทดสอบไม่ผ่านอย่างน้อย 3 กติกา (ในกลุ่ม R1–R4 และ G3–G6) | — | 1 | `BUGS-SECRET.md` |

V2–V5: ถูกครบ 3 จุดได้ 2 · ผิด 1 จุดได้ 1 · ผิดตั้งแต่ 2 จุดได้ 0 · V13 ได้ส่วนละ 1 · ข้ออื่นได้คะแนนเมื่อผ่านทุกเงื่อนไขในแถว

**V16 ทำงานอย่างไร:** เมื่อ `mock-ai-1` หยุด NGINX เชื่อมต่อไม่ได้ → `proxy_next_upstream error` ส่งคำขอเดิมไป `mock-ai-0` ทันที และ `max_fails=1 fail_timeout=10s` พัก `mock-ai-1` ไว้ 10 วินาที · ถ้าคำขอใดยังล้มเหลว G5 ลองซ้ำได้อีก 2 ครั้ง
