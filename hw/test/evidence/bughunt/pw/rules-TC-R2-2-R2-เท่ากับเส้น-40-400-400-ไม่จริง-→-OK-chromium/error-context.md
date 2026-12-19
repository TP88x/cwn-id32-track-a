# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: rules.spec.ts >> TC-R2-2 R2 เท่ากับเส้น 40% (400 > 400 ไม่จริง) → OK
- Location: test/e2e/rules.spec.ts:96:3

# Error details

```
Error: data-status

expect(received).toBe(expected) // Object.is equality

Expected: "OK"
Received: "WARN"
```

# Test source

```ts
  23  | test.use(COMMON_USE);
  24  | test.setTimeout(90_000);
  25  | 
  26  | const GROUP = 'rules';
  27  | 
  28  | interface RuleCase {
  29  |   id: string;
  30  |   title: string;
  31  |   img: Omit<ImageSpec, 'group'>;
  32  |   expected: 'OK' | 'WARN' | 'ALERT' | 'INVALID';
  33  | }
  34  | 
  35  | const CASES: RuleCase[] = [
  36  |   // R1 ความหนาแน่น T = car + bus + truck · เส้น 16 (WARN) และ 31 (ALERT)
  37  |   { id: 'TC-R1-1', title: 'R1 ต่ำกว่าเส้น T = 16 (T 15) → OK', img: { name: 'c15_b0_t0.jpg' }, expected: 'OK' },
  38  |   { id: 'TC-R1-2', title: 'R1 เท่ากับเส้น T = 16 → WARN', img: { name: 'c16_b0_t0.jpg' }, expected: 'WARN' },
  39  |   { id: 'TC-R1-3', title: 'R1 สูงกว่าเส้น T = 16 (T 17) → WARN', img: { name: 'c17_b0_t0.jpg' }, expected: 'WARN' },
  40  |   { id: 'TC-R1-4', title: 'R1 ต่ำกว่าเส้น T = 31 (T 30) → WARN', img: { name: 'c30_b0_t0.jpg' }, expected: 'WARN' },
  41  |   { id: 'TC-R1-5', title: 'R1 เท่ากับเส้น T = 31 → ALERT', img: { name: 'c31_b0_t0.jpg' }, expected: 'ALERT' },
  42  |   { id: 'TC-R1-6', title: 'R1 สูงกว่าเส้น T = 31 (T 32) → ALERT', img: { name: 'c32_b0_t0.jpg' }, expected: 'ALERT' },
  43  |   // R2 สัดส่วนรถใหญ่ H × 100 > 40 × T
  44  |   { id: 'TC-R2-1', title: 'R2 ต่ำกว่าเส้น 40% (30%) → OK', img: { name: 'c7_b3_t0.jpg' }, expected: 'OK' },
  45  |   { id: 'TC-R2-2', title: 'R2 เท่ากับเส้น 40% (400 > 400 ไม่จริง) → OK', img: { name: 'c6_b4_t0.jpg' }, expected: 'OK' },
  46  |   { id: 'TC-R2-3', title: 'R2 สูงกว่าเส้น 40% (50%) → WARN', img: { name: 'c5_b5_t0.jpg' }, expected: 'WARN' },
  47  |   { id: 'TC-R2-4', title: 'R2 เมื่อ T = 0 ไม่หารด้วย 0 → OK', img: { name: 'c0_b0_t0.jpg' }, expected: 'OK' },
  48  |   // R3 truck ≥ 8 → ALERT
  49  |   { id: 'TC-R3-1', title: 'R3 ต่ำกว่าเส้น truck = 8 (7) → WARN', img: { name: 'c9_b0_t7.jpg' }, expected: 'WARN' },
  50  |   { id: 'TC-R3-2', title: 'R3 เท่ากับเส้น truck = 8 → ALERT', img: { name: 'c8_b0_t8.jpg' }, expected: 'ALERT' },
  51  |   { id: 'TC-R3-3', title: 'R3 สูงกว่าเส้น truck = 8 (9) → ALERT', img: { name: 'c7_b0_t9.jpg' }, expected: 'ALERT' },
  52  |   // R4 ด้านสั้น < 320 → INVALID (อ่านจาก header ของไฟล์)
  53  |   { id: 'TC-R4-1', title: 'R4 ด้านสั้น 319 (640×319) → INVALID', img: { name: 'c5_b0_t0_s319.jpg', w: 640, h: 319 }, expected: 'INVALID' },
  54  |   { id: 'TC-R4-2', title: 'R4 ด้านสั้น 320 (640×320) → OK', img: { name: 'c5_b0_t0_s320.jpg', w: 640, h: 320 }, expected: 'OK' },
  55  |   { id: 'TC-R4-3', title: 'R4 ด้านสั้น 321 (640×321) → OK', img: { name: 'c5_b0_t0_s321.jpg', w: 640, h: 321 }, expected: 'OK' },
  56  |   { id: 'TC-R4-4', title: 'R4 ภาพแนวตั้ง 319×640 → INVALID', img: { name: 'c5_b0_t0_w319.jpg', w: 319, h: 640 }, expected: 'INVALID' },
  57  |   { id: 'TC-R4-5', title: 'R4 อ่านขนาดจาก PNG IHDR 640×319 → INVALID', img: { name: 'c5_b0_t0_s319.png', w: 640, h: 319, format: 'png' }, expected: 'INVALID' },
  58  |   { id: 'TC-R4-6', title: 'R4 อ่านขนาดจาก Progressive JPEG SOF2 640×319 → INVALID', img: { name: 'c5_b0_t0_prog319.jpg', w: 640, h: 319, progressive: true }, expected: 'INVALID' },
  59  |   // G7 INVALID > ALERT > WARN > OK
  60  |   { id: 'TC-PRI-1', title: 'G7 INVALID ชนะ ALERT (640×319 c2_b0_t8) → INVALID', img: { name: 'c2_b0_t8_s319.jpg', w: 640, h: 319 }, expected: 'INVALID' },
  61  |   { id: 'TC-G7-2', title: 'G7 ALERT ชนะ WARN (c10_b0_t8) → ALERT', img: { name: 'c10_b0_t8.jpg' }, expected: 'ALERT' },
  62  |   { id: 'TC-G7-3', title: 'G7 R1 ALERT แม้ R2 ไม่เข้า (T 33 · 24.2%) → ALERT', img: { name: 'c25_b8_t0.jpg' }, expected: 'ALERT' },
  63  |   { id: 'TC-G7-4', title: 'G7 WARN เดี่ยว (T 30 · 33.3%) → WARN', img: { name: 'c20_b10_t0.jpg' }, expected: 'WARN' },
  64  |   // mock: ชื่อไฟล์ → จำนวนรถ (ชื่อผิดรูปแบบ = c5_b0_t0)
  65  |   { id: 'TC-MOCK-1', title: 'ชื่อไม่ตรงรูปแบบ photo.jpg → ค่าตั้งต้น c5_b0_t0 → OK', img: { name: 'photo.jpg' }, expected: 'OK' },
  66  |   { id: 'TC-MOCK-2', title: 'ชื่อมีข้อความต่อท้าย c12_b1_t3_a.jpg (T 16) → WARN', img: { name: 'c12_b1_t3_a.jpg' }, expected: 'WARN' },
  67  |   { id: 'TC-MOCK-3', title: 'ชื่อไม่ตรงรูปแบบ IMG_0001.png → OK', img: { name: 'IMG_0001.png', format: 'png' }, expected: 'OK' },
  68  | ];
  69  | 
  70  | /** TC-EVAL-1: (เฉลย, ผลทำนาย) ของภาพ 1–4 ตามตัวอย่างคำนวณด้วยมือ หัวข้อ 6 ของโจทย์ */
  71  | const EVAL_FILES = [
  72  |   { name: 'c12_b1_t2_e1.jpg', expected: 'OK' },
  73  |   { name: 'c13_b1_t2_e1.jpg', expected: 'WARN' },
  74  |   { name: 'c20_b0_t1_e2.jpg', expected: 'WARN' },
  75  |   { name: 'c18_b0_t1_e2.jpg', expected: 'WARN' },
  76  |   { name: 'c3_b1_t8_e3.jpg', expected: 'ALERT' },
  77  |   { name: 'c3_b1_t7_e3.jpg', expected: 'WARN' },
  78  |   { name: 'c5_b0_t0_e4.jpg', expected: 'OK' },
  79  | ] as const;
  80  | const EVAL_PAIRS: [answer: string, pred: string][] = [
  81  |   ['c12_b1_t2_e1.jpg', 'c13_b1_t2_e1.jpg'],
  82  |   ['c20_b0_t1_e2.jpg', 'c18_b0_t1_e2.jpg'],
  83  |   ['c3_b1_t8_e3.jpg', 'c3_b1_t7_e3.jpg'],
  84  |   ['c5_b0_t0_e4.jpg', 'c5_b0_t0_e4.jpg'], // ภาพที่ 4: เฉลยกับผลทำนายเท่ากัน
  85  | ];
  86  | 
  87  | const paths = new Map<string, string>();
  88  | 
  89  | test.beforeAll(() => {
  90  |   // fixtures สร้างอัตโนมัติด้วย Pillow + assert ขนาดไฟล์/ขนาดภาพจาก header
  91  |   for (const c of CASES) paths.set(c.img.name, ensureImage({ group: GROUP, ...c.img }));
  92  |   for (const e of EVAL_FILES) paths.set(e.name, ensureImage({ group: GROUP, name: e.name }));
  93  | });
  94  | 
  95  | for (const c of CASES) {
  96  |   test(`${c.id} ${c.title}`, async ({ page, request }) => {
  97  |     const name = c.img.name;
  98  |     // P-RESET (API ทดสอบ) ก่อนทุก TC
  99  |     await resetSystem(request);
  100 |     // P-LOGIN staff1 → P-UI-SUBMIT 1 ไฟล์
  101 |     await login(page, 'staff1');
  102 |     const sub = await submitUI(page, [paths.get(name)!]);
  103 |     expect(sub.status, `POST /api/batches → ${JSON.stringify(sub.body)}`).toBe(201);
  104 |     // P-WAIT ผ่าน API (session เดียวกับหน้าเว็บ)
  105 |     await waitFinal(page.request, [name], 60_000);
  106 |     // P-ROW
  107 |     await page.goto('/results');
  108 |     const d = await readRow(page, name);
  109 |     const pass =
  110 |       d['status'] === c.expected &&
  111 |       d['original-status'] === d['status'] &&
  112 |       d['attempts'] === '1' &&
  113 |       d['unit'] === 'U1' &&
  114 |       d['urgent'] === 'false';
  115 |     await banner(
  116 |       page,
  117 |       `${c.id} · ${name} · expected ${c.expected} · actual status=${d['status']} original=${d['original-status']} attempts=${d['attempts']} · ${pass ? 'PASS' : 'FAIL'}`,
  118 |       pass,
  119 |     );
  120 |     await page.waitForTimeout(1500);
  121 | 
  122 |     expect.soft(d['item'], 'data-item').toBe(name);
> 123 |     expect.soft(d['status'], 'data-status').toBe(c.expected);
      |                                             ^ Error: data-status
  124 |     expect.soft(d['original-status'], 'data-original-status = data-status').toBe(d['status']);
  125 |     expect.soft(d['attempts'], 'data-attempts').toBe('1');
  126 |     expect.soft(d['unit'], 'data-unit').toBe('U1');
  127 |     expect.soft(d['urgent'], 'data-urgent').toBe('false');
  128 |     expect.soft(d['upstream'] ?? '', 'data-upstream not empty').not.toBe('');
  129 |     expect.soft(d['request-id'] ?? '', 'data-request-id not empty').not.toBe('');
  130 |     expect.soft(d['seq'], 'data-seq (first item after reset)').toBe('1');
  131 |   });
  132 | }
  133 | 
  134 | test('TC-EVAL-1 กติกาสถานะเดียวกับการวัดผล · status_agreement ตัวอย่างหัวข้อ 6 = 50.0', async ({ page, request }) => {
  135 |   await resetSystem(request);
  136 |   await login(page, 'staff1');
  137 |   const names = EVAL_FILES.map((e) => e.name);
  138 |   const sub = await submitUI(page, names.map((n) => paths.get(n)!));
  139 |   expect(sub.status, `POST /api/batches → ${JSON.stringify(sub.body)}`).toBe(201);
  140 |   await waitFinal(page.request, names, 60_000);
  141 | 
  142 |   await page.goto('/results');
  143 |   const status = new Map<string, string>();
  144 |   for (const e of EVAL_FILES) {
  145 |     const d = await readRow(page, e.name);
  146 |     status.set(e.name, d['status']);
  147 |     expect.soft(d['status'], `${e.name} data-status`).toBe(e.expected);
  148 |     expect.soft(d['original-status'], `${e.name} data-original-status`).toBe(d['status']);
  149 |     expect.soft(d['attempts'], `${e.name} data-attempts`).toBe('1');
  150 |   }
  151 |   await page.waitForTimeout(1000);
  152 | 
  153 |   const match = EVAL_PAIRS.filter(([a, p]) => status.get(a) === status.get(p)).length;
  154 |   const agreement = ((match / EVAL_PAIRS.length) * 100).toFixed(1);
  155 |   await showSummary(page, 'TC-EVAL-1 · status_agreement จากสถานะที่เว็บให้', [
  156 |     ...EVAL_FILES.map((e) => ({ name: e.name, expected: e.expected, actual: status.get(e.name) ?? '-' })),
  157 |     ...EVAL_PAIRS.map(([a, p], i) => ({
  158 |       name: `ภาพ ${i + 1} (เฉลย ${a} · ทำนาย ${p})`,
  159 |       expected: ['ไม่ตรง', 'ตรง', 'ไม่ตรง', 'ตรง'][i],
  160 |       actual: status.get(a) === status.get(p) ? 'ตรง' : 'ไม่ตรง',
  161 |     })),
  162 |     { name: 'status_agreement', expected: '50.0', actual: agreement },
  163 |   ]);
  164 |   expect(agreement, 'status_agreement').toBe('50.0');
  165 | });
  166 | 
```