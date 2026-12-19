# TEST-REPORT — RoadCount (STUDENT_TAG hw-32a-2cab5t) · ระยะ D · BUG_MODE=0

## 1. สรุป
- เว็บโหมดจำลอง http://127.0.0.1:3431 · `BUG_MODE=0` · build-stamp `hw-32a-2cab5t · mock · 81266f6`
- TC ในแผน 112 ข้อ · รันแล้ว 111 ข้อ · ผ่าน 111 ข้อ (110 ผ่านใน runB + TC-STAMP-1 ผ่านใน runC หลังแก้สภาพแวดล้อม) · TC-BUG-1 **ไม่รัน** เพราะเป็นข้อของระยะ D5 (`BUG_MODE=1`) เท่านั้น ตามแผน 5 และ 6
- ไม่พบข้อบกพร่อง "เว็บผิด" · ไม่มี "แผนผิด" · ไม่มี "สคริปต์ผิด" ในรอบนี้ (ข้อ 4)

## 2. รอบที่รัน (ผลดิบ)
| รอบ | ที่เก็บ | ขอบเขต | ผล |
|---|---|---|---|
| runA | `test/evidence/run-normal/runA/` (run.log · pw/) | ชุดเต็ม 111 test | 110 ผ่าน · 1 ไม่ผ่าน (TC-STAMP-1) |
| runB | `test/evidence/run-normal/runB/` | ชุดเต็ม 111 test (ผลหลัก) | 110 ผ่าน · 1 ไม่ผ่าน (TC-STAMP-1) · 14.2 นาที |
| runC | `test/evidence/run-normal/runC/` | TC-STAMP-1 เท่านั้น (หลังผู้ควบคุมตั้ง GIT_COMMIT=81266f6) | 1 ผ่าน · GIF สร้างใหม่ทับ |

runA และ runB ได้ผลตรงกันทุกข้อ (110 ผ่าน เหมือนกัน · ไม่พบ flaky) · ไฟล์ `run1.log` `run2.log` เป็นความพยายามรันแรก ๆ ที่ถูกแทนด้วย runA/runB · ไม่มี TC ที่ไม่มี GIF นอกจาก TC-BUG-1 จึงไม่ต้องรันซ้ำอย่างอื่น

## 3. ผลรายข้อ
คอลัมน์: TC · ชื่อ (ย่อ) · spec · runA · ผลสุดท้าย (runB / runC) · GIF + ขนาด

| TC | ชื่อ | spec | runA | ผลสุดท้าย | GIF |
|---|---|---|---|---|---|
| TC-HEALTH-1 | `/api/health` | system.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-HEALTH-1.gif) 0.09 MB |
| TC-SMOKE-1 | รายการปกติได้ `OK` | system.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-SMOKE-1.gif) 0.28 MB |
| TC-STAMP-1 | `build-stamp` ทุกหน้า | system.spec.ts | ❌ | ❌ runB → ✅ runC | [GIF](../evidence/gif/TC-STAMP-1.gif) 1.55 MB |
| TC-R1-1 | R1 ต่ำกว่าเส้น T = 16 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R1-1.gif) 0.33 MB |
| TC-R1-2 | R1 เท่ากับเส้น T = 16 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R1-2.gif) 0.29 MB |
| TC-R1-3 | R1 สูงกว่าเส้น T = 16 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R1-3.gif) 0.31 MB |
| TC-R1-4 | R1 ต่ำกว่าเส้น T = 31 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R1-4.gif) 0.29 MB |
| TC-R1-5 | R1 เท่ากับเส้น T = 31 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R1-5.gif) 0.31 MB |
| TC-R1-6 | R1 สูงกว่าเส้น T = 31 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R1-6.gif) 0.26 MB |
| TC-R2-1 | R2 ต่ำกว่าเส้น 40% | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R2-1.gif) 0.31 MB |
| TC-R2-2 | R2 เท่ากับเส้น 40% (400 > 400 ไม่จริง) | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R2-2.gif) 0.31 MB |
| TC-R2-3 | R2 สูงกว่าเส้น 40% | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R2-3.gif) 0.35 MB |
| TC-R2-4 | R2 เมื่อ T = 0 (ไม่หารด้วย 0) | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R2-4.gif) 0.29 MB |
| TC-R3-1 | R3 ต่ำกว่าเส้น `truck` = 8 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R3-1.gif) 0.37 MB |
| TC-R3-2 | R3 เท่ากับเส้น | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R3-2.gif) 0.35 MB |
| TC-R3-3 | R3 สูงกว่าเส้น | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R3-3.gif) 0.32 MB |
| TC-R4-1 | R4 ด้านสั้น 319 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R4-1.gif) 0.30 MB |
| TC-R4-2 | R4 ด้านสั้น 320 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R4-2.gif) 0.28 MB |
| TC-R4-3 | R4 ด้านสั้น 321 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R4-3.gif) 0.31 MB |
| TC-R4-4 | R4 ภาพแนวตั้ง (ความกว้างเป็นด้านสั้น) | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R4-4.gif) 0.33 MB |
| TC-R4-5 | R4 อ่านขนาดจาก PNG (IHDR) | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R4-5.gif) 0.30 MB |
| TC-R4-6 | R4 อ่านขนาดจาก Progressive JPEG (SOF2) | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-R4-6.gif) 0.31 MB |
| TC-PRI-1 | TC-PRI-1 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-PRI-1.gif) 0.32 MB |
| TC-G7-2 | G7 `ALERT` ชนะ `WARN` | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G7-2.gif) 0.39 MB |
| TC-G7-3 | G7 R1 `ALERT` แม้ R2 ไม่เข้า | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G7-3.gif) 0.32 MB |
| TC-G7-4 | G7 `WARN` เดี่ยว | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G7-4.gif) 0.34 MB |
| TC-MOCK-1 | TC-MOCK-1 | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-MOCK-1.gif) 0.28 MB |
| TC-MOCK-2 | ชื่อมีข้อความต่อท้าย | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-MOCK-2.gif) 0.31 MB |
| TC-MOCK-3 | ชื่อไม่ตรงรูปแบบ (PNG) | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-MOCK-3.gif) 0.29 MB |
| TC-EVAL-1 | กติกาที่ใช้ทั้งการวัดผลและเว็บ (ตัวอย่างคำนวณด้วยมือ หัวข้อ 6 ของโจทย์ | rules.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-EVAL-1.gif) 0.92 MB |
| TC-G1-1 | ชุด 0 ไฟล์ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G1-1.gif) 0.43 MB |
| TC-G1-2 | ชุด 1 ไฟล์ (เส้นล่าง) | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G1-2.gif) 0.28 MB |
| TC-G1-3 | ชุด 2 ไฟล์ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G1-3.gif) 0.37 MB |
| TC-G1-4 | ชุด 29 ไฟล์ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G1-4.gif) 2.12 MB |
| TC-G1-5 | ชุด 30 ไฟล์ (เส้นบน) + เวลาประมวลผล | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G1-5.gif) 2.54 MB |
| TC-G1-6 | ชุด 31 ไฟล์ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G1-6.gif) 0.28 MB |
| TC-G2-1 | ไฟล์ 5,242,879 ไบต์ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G2-1.gif) 0.38 MB |
| TC-G2-2 | ไฟล์ 5,242,880 ไบต์ (พอดีขีด) | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G2-2.gif) 0.38 MB |
| TC-G2-3 | ไฟล์ 5,242,881 ไบต์ (เกิน 1 ไบต์) | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G2-3.gif) 0.34 MB |
| TC-G2-4 | PNG ถูกชนิด | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G2-4.gif) 0.38 MB |
| TC-G2-5 | GIF ผิดชนิด | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G2-5.gif) 0.26 MB |
| TC-G2-6 | BMP ผิดชนิด | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G2-6.gif) 0.27 MB |
| TC-G2-7 | ไฟล์ข้อความ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G2-7.gif) 0.24 MB |
| TC-G2-8 | นามสกุลหลอก (ตัดสินจาก magic bytes) | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G2-8.gif) 0.29 MB |
| TC-G2-9 | ไฟล์ว่าง 0 ไบต์ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G2-9.gif) 0.25 MB |
| TC-G2-10 | ชุดผสม (ปฏิเสธทั้งชุด ไม่บันทึกบางส่วน) | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G2-10.gif) 0.43 MB |
| TC-G3-1 | ด่วน 4 ไฟล์ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G3-1.gif) 0.53 MB |
| TC-G3-2 | ด่วน 5 ไฟล์ (พอดีขีด) | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G3-2.gif) 0.52 MB |
| TC-G3-3 | ด่วน 6 ไฟล์ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G3-3.gif) 0.26 MB |
| TC-G3-4 | ปกติ 6 ไฟล์ (เพดานด่วนไม่ใช้กับชุดปกติ) | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G3-4.gif) 0.45 MB |
| TC-G4-1 | 4 : 1 เมื่อมีปกติรอ (ข้อมูลเดียวกับ V9) | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G4-1.gif) 1.73 MB |
| TC-G4-2 | ไม่มีปกติรอ → ด่วนติดกันได้ไม่จำกัด | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G4-2.gif) 1.02 MB |
| TC-G4-3 | ในกลุ่มเดียวกันเรียงตามเวลารับ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G4-3.gif) 0.68 MB |
| TC-G5-2 | ล้มเหลว 2 ครั้งแล้วครั้งที่ 3 สำเร็จ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G5-2.gif) 0.58 MB |
| TC-G5-3 | ล้มเหลว 3 ครั้ง → `ERROR` ไม่มีครั้งที่ 4 | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G5-3.gif) 1.21 MB |
| TC-G5-4 | รายการอื่นในชุดไม่ถูกรบกวน | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G5-4.gif) 0.59 MB |
| TC-G5-7 | ภาพเล็กที่ประมวลผลไม่สำเร็จเป็น `ERROR` | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G5-7.gif) 0.40 MB |
| TC-G6-1 | P + n = 199 | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G6-1.gif) 0.33 MB |
| TC-G6-2 | P + n = 200 | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G6-2.gif) 0.46 MB |
| TC-G6-3 | P + n = 201 | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G6-3.gif) 0.41 MB |
| TC-G6-4 | P + n = 209 | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G6-4.gif) 0.21 MB |
| TC-G6-5 | P + n = 230 | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G6-5.gif) 0.26 MB |
| TC-G6-6 | ชุดด่วนไม่ถูกนับ/ไม่ถูกปฏิเสธ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G6-6.gif) 1.04 MB |
| TC-G6-9 | P นับทั้งระบบข้ามหน่วยงาน | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G6-9.gif) 0.45 MB |
| TC-G6-7 | ส่งพร้อมกัน 2 ชุดที่ P = 199 | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G6-7.gif) 0.47 MB |
| TC-G6-8 | คิวว่างแล้วรับปกติ | dispatcher.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G6-8.gif) 1.58 MB |
| TC-G8-1 | เหตุผล 9 ตัวอักษร | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G8-1.gif) 0.45 MB |
| TC-G8-2 | เหตุผล 10 ตัวอักษร | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G8-2.gif) 0.43 MB |
| TC-G8-3 | เหตุผล 11 ตัวอักษร | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G8-3.gif) 0.47 MB |
| TC-G8-4 | ช่องว่างหัวท้ายไม่นับ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G8-4.gif) 0.51 MB |
| TC-G8-5 | ช่องว่างล้วน | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G8-5.gif) 0.46 MB |
| TC-G8-6 | `staff1` แก้ผลไม่ได้ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G8-6.gif) 0.40 MB |
| TC-G8-7 | `admin1` แก้ผลไม่ได้ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G8-7.gif) 0.22 MB |
| TC-G8-8 | แก้ซ้ำแล้วสถานะเดิมยังคงเป็นค่าที่ระบบตัดสิน | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G8-8.gif) 0.64 MB |
| TC-G8-9 | แก้รายการ `ERROR` ได้ (DESIGN หัวข้อ 4: ผู้ตรวจทานแก้สถานะสุดท้ายทุกแบ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G8-9.gif) 0.41 MB |
| TC-G8-10 | แก้รายการที่ยังไม่สุดท้าย / ค่าใหม่ไม่อนุญาต | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G8-10.gif) 0.30 MB |
| TC-G9-1 | ตัวหาร 0 → `NA` | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G9-1.gif) 0.29 MB |
| TC-G9-2 | ปัดครึ่งขึ้น 6.25 → 6.3 | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G9-2.gif) 0.42 MB |
| TC-G9-3 | ปัดครึ่งขึ้น 71.25 → 71.3 (ไม่ใช่ปัดแบบธนาคาร) | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G9-3.gif) 0.43 MB |
| TC-G10-1 | ต่ำกว่าเกณฑ์ 0.1 → แดง | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G10-1.gif) 0.45 MB |
| TC-G10-2 | เท่ากับเกณฑ์ → ไม่แดง | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G10-2.gif) 0.36 MB |
| TC-G10-3 | สูงกว่าเกณฑ์ 0.1 → ไม่แดง | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G10-3.gif) 0.46 MB |
| TC-G9-4 | ไม่นับ `INVALID` `ERROR` ในตัวหาร | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G9-4.gif) 0.42 MB |
| TC-G9-5 | ใช้สถานะหลังแก้ผล (OK → WARN) | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G9-5.gif) 0.74 MB |
| TC-G9-6 | แก้ WARN → INVALID ออกจากตัวหาร | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G9-6.gif) 0.81 MB |
| TC-G9-7 | แยกหน่วยงาน | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G9-7.gif) 0.42 MB |
| TC-G9-9 | วันของรายงานตามเวลา Asia/Bangkok | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G9-9.gif) 0.41 MB |
| TC-G11-1 | CSV คอลัมน์และตัวเลขตรง `report-row` | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G11-1.gif) 0.66 MB |
| TC-G11-2 | CSV เมื่อไม่มีรายการ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G11-2.gif) 0.50 MB |
| TC-G12-1 | `staff2` ไม่เห็นรายการของ U1 | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G12-1.gif) 0.27 MB |
| TC-G12-2 | `reviewer1` เห็นทุกหน่วยงาน | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G12-2.gif) 0.24 MB |
| TC-G12-3 | `admin1` ส่งงานไม่ได้ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G12-3.gif) 0.28 MB |
| TC-G12-4 | `admin1` แก้ผลไม่ได้ (ผ่าน API) และไม่เห็น `/results` | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G12-4.gif) 0.24 MB |
| TC-G12-5 | `staff1` เปิด `/telemetry` ไม่ได้ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G12-5.gif) 0.34 MB |
| TC-G12-6 | `staff1` เปิดรายงาน/CSV ไม่ได้ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G12-6.gif) 0.27 MB |
| TC-G12-7 | `reviewer1` ส่งงานไม่ได้ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G12-7.gif) 0.26 MB |
| TC-G12-8 | ล็อกอินครบ 4 บัญชีและหน้าหลักตามบทบาท | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G12-8.gif) 0.62 MB |
| TC-G12-9 | รหัสผิดเข้าไม่ได้ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G12-9.gif) 0.14 MB |
| TC-G12-10 | ไม่ล็อกอิน | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G12-10.gif) 0.35 MB |
| TC-G12-11 | ออกจากระบบแล้ว session ใช้ไม่ได้ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-G12-11.gif) 0.49 MB |
| TC-TEL-1 | `/telemetry` เริ่มต้นและนับ pending | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-TEL-1.gif) 0.30 MB |
| TC-LB-1 | ส่ง 30 รายการแล้วกระจาย 2 upstream | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-LB-1.gif) 0.61 MB |
| TC-NGX-1 | ตรวจย้อนได้: `X-Request-Id` / `X-Upstream` ที่เว็บเก็บตรงกับ log | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-NGX-1.gif) 0.53 MB |
| TC-FO-1 | **หยุด `mock-ai-1`** แล้วงานยังเสร็จ | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-FO-1.gif) 1.06 MB |
| TC-FO-2 | telemetry ขณะ `mock-ai-1` หยุด และหลังเปิดคืน | ops.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-FO-2.gif) 0.77 MB |
| TC-RESET-1 | API ทดสอบ reset และการป้องกัน key | system.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-RESET-1.gif) 0.63 MB |
| TC-DISP-1 | API หยุด/เปิด Dispatcher | system.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-DISP-1.gif) 0.76 MB |
| TC-RES-1 | `/results` ไม่แบ่งหน้า ≥ 300 แถว · ใหม่อยู่บน | system.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-RES-1.gif) 2.18 MB |
| TC-RES-2 | `/results` อัปเดตเองระหว่างประมวลผล | system.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-RES-2.gif) 0.95 MB |
| TC-FLT-1 | ตัวกรองสถานะและจำนวนแยกสถานะ (Should) | system.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-FLT-1.gif) 0.50 MB |
| TC-IMG-1 | ภาพต้นฉบับและเหตุผลของสถานะ (Could) | system.spec.ts | ✅ | ✅ | [GIF](../evidence/gif/TC-IMG-1.gif) 0.49 MB |
| TC-BUG-1 | `BUG_MODE=1` ทำให้กติกาผิดอย่างน้อย 3 ข้อ (รันในระยะ D5 เท่านั้น) | — | — | ⏭ ไม่รัน (D5) | — |
| TC-BUG-1 | BUG_MODE=1 ทำให้กติกาผิด ≥ 3 ข้อ | — | — | ⏭ ไม่รัน (D5) | — (GIF ตารางสรุปกติกาทำในระยะ D5) |

## 4. การจัดกลุ่มข้อที่ไม่ผ่าน
| TC | รอบ | อาการ | กลุ่ม | เหตุผล |
|---|---|---|---|---|
| TC-STAMP-1 | runA · runB | build-stamp แสดง commit `dev` ไม่ผ่านเงื่อนไข sha 7–12 ตัว | **สภาพแวดล้อมของการทดสอบ** (ไม่ใช่ เว็บผิด / แผนผิด / สคริปต์ผิด) | stack เปิดโดยไม่ตั้ง GIT_COMMIT · ผู้ควบคุมแก้ `tools/stack.sh` ให้ตั้ง `GIT_COMMIT=81266f6` · runC ผ่าน โดยไม่แก้สคริปต์หรือผลที่คาด |

การแก้ไฟล์ใน `test/e2e/` ระหว่าง T11: ไม่มีการแก้ที่ทำให้ผลเปลี่ยน (ไม่แก้ผลที่คาดใน TEST-PLAN.md) · ข้อสังเกตจาก T10: TC-G12-11 ใช้เกณฑ์ปรับให้ตรง FR-01 (session เป็น JWT เล่น cookie เดิมซ้ำไม่ได้ 401) บันทึกไว้แล้วในสเปก ops

## 5. Exit Criteria
| รหัส | เกณฑ์ | ค่าที่วัดได้ | ผล |
|---|---|---|---|
| EX-1 | รันครบ 112/112 | รันและมีผล 111/112 (99.1%) · อีก 1 = TC-BUG-1 ระยะ D5 | ยังไม่ครบ (รอ D5) |
| EX-2 | P1 ผ่าน 100% บน BUG_MODE=0 | TC ที่รันทั้งหมดผ่าน 111/111 หลัง runC | ผ่าน |
| EX-3 | ผ่าน ≥ 95% (≥ 107/112) และข้อไม่ผ่านถูกจัดสาเหตุ 100% | 111/112 = 99.1% · ข้อไม่ผ่านรอบแรก 1 ข้อ จัดสาเหตุแล้ว 100% | ผ่าน |
| EX-4 | เว็บผิดที่ยังเปิดใน R1–R4 · G1–G12 = 0 | 0 | ผ่าน |
| EX-5 | GIF ครบ 112 · ≤ 3 MB · ≤ 20 วินาที · 960 px · 10 fps · รวม ≤ 80 MB | GIF 111/112 (ขาด TC-BUG-1 ของ D5) · ใหญ่สุด 2.54 MB · ยาวสุด 20.0 วินาที · กว้าง 960 px · 10 fps · รวม 56.4 MiB (59,152,912 B) | ยังไม่ครบ (ขาด 1) · เพดานผ่านทั้งหมด |
| EX-6 | Traceability FR 25/25 · BR 16/16 | ตามหัวข้อ 4 ของแผน (ไม่ได้แก้) | ผ่านตามแผน (ผู้ตรวจ T07 ไม่พบข้อค้นพบ) |
| EX-7 | ชุด 30 ภาพ ≤ 60 วินาที · V16 20/20 ไม่เป็น ERROR | TC-G1-5 · TC-LB-1 · TC-FO-1 ผ่านทั้งหมด | ผ่าน |
| EX-8 | รันซ้ำ 2 รอบได้ผลตรงกัน 100% | runA = runB ทุกข้อ 111/111 | ผ่าน |
| EX-9 | D5 BUG_MODE=1 ≥ 3 กติกา | ยังไม่ได้รัน | รอ D5 |

## 6. ขนาด GIF
111 ไฟล์ · รวม 59,152,912 B (≈ 56.4 MiB · เพดาน 80 MiB) · ใหญ่สุด 2,660,325 B (2.54 MiB < 3 MiB) · ตรวจด้วย `ffprobe` + `to-gif.sh` (ตรวจแล้วหลังสร้าง GIF ของ TC-STAMP-1 ใหม่) · ที่เก็บ `evidence/gif/`

## 7. ข้อสังเกตและข้อจำกัด
- ผลรายข้อมาจาก reporter list ของ Playwright (`run.log`) · วิดีโอ/trace ของแต่ละรอบอยู่ใน `pw/`
- TC-BUG-1 ต้องใช้ `tools/stack.sh bug` แล้ว `tools/stack.sh up` และ TC-SMOKE-1 ซ้ำ จึงเว้นไว้ตามคำสั่ง (ห้ามรันชุดเต็มซ้ำ)
- ผลดิบ BUG_MODE=0 ทั้งหมดอยู่ที่ `test/evidence/run-normal/`

## 8. หมายเหตุผู้ควบคุม (Claude Code · 19 ธ.ค. 2569 13:05 · หลัง T12 จบ)

T11 เขียนรายงานนี้ก่อน T12 (ล่าบั๊ก) จะรัน · ผู้ควบคุมจึงเติมผลของ D5 ให้ครบ โดยไม่แก้ข้อความของทีมข้างบน

- T12 รันชุดเต็มด้วย `tools/stack.sh bug` แล้ว (`test/evidence/bughunt/report.json` · `diff-vs-normal.txt`): 108 ผ่าน · 3 ไม่ผ่าน = **TC-G3-3 · TC-R1-5 · TC-R2-2** → จับได้ **3 กติกา (G3 · R1 · R2)** · ท้ายสุดคืน `BUG_MODE=0` (`/api/health` 200) · รายละเอียดใน `test/BUG-HUNT.md`
- ผู้ควบคุมเพิ่ม `test/e2e/bug1.spec.ts` (การ์ดหลักฐานอ่าน `report.json` แบบเดียวกับแทร็ก B · ไม่อ่านโค้ดเว็บหรือเฉลย) → รัน 1 ข้อ: **ผ่าน** · GIF `evidence/gif/TC-BUG-1.gif` (0.8 MB · 6.1 วินาที · 960 px) · ผลดิบ `test/evidence/run-normal/controller-BUG-1/`
- Exit Criteria ที่ค้างจึงเปลี่ยนเป็น:

| รหัส | ค่าที่วัดได้หลังเติม | ผล |
|---|---|---|
| EX-1 | มีผล 112/112 | ผ่าน |
| EX-5 | GIF 112/112 · รวม 59,974,269 B (≤ 80 MB) · ใหญ่สุด 2.54 MB · ยาวสุด 20.0 วินาที | ผ่าน |
| EX-9 | BUG_MODE=1 จับได้ 3 กติกา (G3 · R1 · R2) ≥ 3 | ผ่าน |

สรุปหลังเติม: EX-1 ถึง EX-9 ผ่านทั้งหมด · BUG_MODE=0 ผ่าน 112/112 (TC-STAMP-1 ผ่านหลังตั้ง `GIT_COMMIT`)
