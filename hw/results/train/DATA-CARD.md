# DATA-CARD · RoadCount (โจทย์ 1 · แทร็ก A)

- tag: `hw-32a-2cab5t` · seed: `1980126940` · สร้างเมื่อ (UTC): `2026-12-19T03:57:40.973Z`
- สร้างโดย `ai/train/prepare_data.py` · class map จาก `/root/hw/app/ai/train/class-map.json`

## 1. แหล่งข้อมูล

- Dataset: [`Francesco/vehicles-q0x2v`](https://huggingface.co/datasets/Francesco/vehicles-q0x2v) · revision `c8685b5cdb5d505fe9e79286a8c532729bcac470` · license: cc (ตาม dataset card)
- ดาวน์โหลดเฉพาะ 2 ไฟล์ด้านล่าง · **split `test` ไม่ถูกดาวน์โหลดและไม่ถูกอ่าน** (ห้ามใช้ตามโจทย์ข้อ 1 หัวข้อ 2)

| split | ไฟล์ใน repo | bytes | sha256 |
|---|---|---:|---|
| `train` | `data/train-00000-of-00001-9656595db06ccb29.parquet` | 142,021,560 | `b6e081ab603017e13d61ded3270b7c551d1aa6aafc1018af6d723b5216fb1e76` |
| `validation` | `data/validation-00000-of-00001-ca8cc590e7de3d43.parquet` | 25,153,907 | `f8af3e1fa193610246da4e0469e932e776aaf8c8186406a01b52c555f6ad4bd1` |

## 2. การแปลงเฉลย 12 ชนิด → 3 คลาส

กรอบในคอลัมน์ `objects.bbox` เป็นรูปแบบ COCO `[x, y, w, h]` (พิกเซล) แปลงเป็น YOLO `cls cx cy w h` (0–1)

| คลาส | เลขคลาสตอนเทรน | เลข `category` (ชื่อใน HF) |
|---|---:|---|
| `car` | 0 | 5 (car) |
| `bus` | 1 | 1 (big bus) · 3 (bus-l-) · 4 (bus-s-) · 7 (small bus) |
| `truck` | 2 | 2 (big truck) · 6 (mid truck) · 8 (small truck) · 9 (truck-l-) · 10 (truck-m-) · 11 (truck-s-) · 12 (truck-xl-) |
| — (ไม่นับ) | — | 0 (vehicles) · ตัดทิ้ง: ClassLabel 'vehicles' is the Roboflow super-category placeholder, not a vehicle type. It is not in the problem's mapping table (section 2). It appears 0 times in train and validation. If a box with this category ever turns up, drop it: do not count it or put it in any class. |

## 3. จำนวนรายการ

| split | ภาพ | ภาพที่โจทย์กำหนด | ตรง | กรอบ `car` | กรอบ `bus` | กรอบ `truck` | กรอบรวม | ภาพที่ไม่มีรถ | เฉลี่ยคัน/ภาพ | มัธยฐาน | มากสุด |
|---|---:|---:|:---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `train` | 2,634 | 2,634 | ✓ | 19,083 | 1,134 | 11,688 | 31,905 | 1 | 12.11 | 12 | 41 |
| `val` | 458 | 458 | ✓ | 4,021 | 149 | 2,052 | 6,222 | 4 | 13.59 | 13.5 | 34 |

สัดส่วนกรอบต่อคลาส (% ของกรอบทั้งหมดใน split):

- `train`: car 59.8% · bus 3.6% · truck 36.6%
- `val`: car 64.6% · bus 2.4% · truck 33.0%

### 3.1 จำนวนกรอบตามเลข `category` ดิบ

| category | ชื่อใน HF | คลาส | `train` | `val` |
|---:|---|---|---:|---:|
| 0 | vehicles | ไม่นับ | 0 | 0 |
| 1 | big bus | bus | 433 | 110 |
| 2 | big truck | truck | 1,822 | 648 |
| 3 | bus-l- | bus | 390 | 0 |
| 4 | bus-s- | bus | 120 | 16 |
| 5 | car | car | 19,083 | 4,021 |
| 6 | mid truck | truck | 359 | 87 |
| 7 | small bus | bus | 191 | 23 |
| 8 | small truck | truck | 3,294 | 827 |
| 9 | truck-l- | truck | 1,701 | 144 |
| 10 | truck-m- | truck | 2,760 | 283 |
| 11 | truck-s- | truck | 1,111 | 31 |
| 12 | truck-xl- | truck | 641 | 32 |

## 4. การกระจายสถานะจากเฉลย (R1–R3 + G7 · ไม่ใช้ R4)

ใช้ดูว่า `status_agreement` ของโมเดลเทียบกับการตอบสถานะเดียวทุกภาพได้เท่าไร

| split | `OK` | `WARN` | `ALERT` | T ≤ 15 | 16 ≤ T ≤ 30 | T ≥ 31 | `truck` ≥ 8 | H > 40% ของ T (T ≥ 1) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `train` | 890 (33.8%) | 1416 (53.8%) | 328 (12.5%) | 1876 (71.2%) | 739 (28.1%) | 19 (0.7%) | 328 (12.5%) | 1344 (51.0%) |
| `val` | 188 (41.0%) | 214 (46.7%) | 56 (12.2%) | 283 (61.8%) | 169 (36.9%) | 6 (1.3%) | 56 (12.2%) | 154 (33.6%) |

## 5. คุณภาพและการทำความสะอาด

| split | ขนาดภาพ | รูปแบบไฟล์ | กรอบที่ถูกตัดขอบให้อยู่ในภาพ | กรอบพื้นที่ 0 ที่ตัดทิ้ง | กรอบ category ที่ไม่นับ | ขนาดจริงไม่ตรงคอลัมน์ width/height |
|---|---|---|---:|---:|---:|---:|
| `train` | 640x640 × 2634 | JPEG 2634 | 0 | 0 | 0 | 0 |
| `val` | 640x640 × 458 | JPEG 458 | 0 | 0 | 0 | 0 |

- ภาพซ้ำ (sha256 เดียวกัน) ภายใน `train`: 0 · ภายใน `val`: 0 · ข้าม `train` ↔ `val`: 0
- ไม่ได้สุ่มแบ่งข้อมูลใหม่: ใช้ split `train` และ `validation` ของ Dataset ทั้งชุดตามโจทย์ (seed ใช้กับการเทรน)
- ค่าเฉลี่ย 13.9 คัน/ภาพ ในโจทย์ไม่ตรงกับ split ใด (น่าจะรวม split `test`) จึงไม่ใช้เป็นค่าตรวจ

## 6. ไฟล์ที่สร้าง

- `split.json`: `train` 2634 รายการ · `val` 458 รายการ ของ `{id, sha256}` (sha256 ของไฟล์ภาพตามที่อยู่ใน Dataset ไม่แปลงภาพ)
- `id` = `<split>_<image_id 4 หลัก>` เช่น `train_0012` · `val_0364` (`image_id` ของ HF ไม่ซ้ำภายใน split)
- `class-map.json`: ตารางแปลงที่ใช้จริง (สำเนาจากผลของบล็อก B08)
- ชุดข้อมูล YOLO: `/root/hw/data/vehicles-q0x2v` (`images/{train,val}` · `labels/{train,val}` · `data.yaml` · `index.csv`) ไม่ commit
