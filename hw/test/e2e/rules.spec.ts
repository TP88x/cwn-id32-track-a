/**
 * TEST-PLAN.md หัวข้อ 3.2 · กติกาเฉพาะข้อ R1–R4 · G7 · mock (V2–V6) + TC-EVAL-1
 * ขั้นตอนร่วม: P-RESET → P-LOGIN staff1 → P-UI-SUBMIT (1 ไฟล์ต่อ TC) → P-WAIT → P-ROW
 * ทุกแถว: data-status ตามที่คาด · data-original-status = data-status · data-attempts = 1 ·
 * data-unit = U1 · data-urgent = false · data-upstream / data-request-id ไม่ว่าง
 * Run (from app/): npx playwright test test/e2e/rules.spec.ts   (or -c test/e2e/playwright.config.ts)
 */
import {
  test,
  expect,
  COMMON_USE,
  ensureImage,
  resetSystem,
  login,
  submitUI,
  waitFinal,
  readRow,
  banner,
  showSummary,
  type ImageSpec,
} from './helpers';

test.use(COMMON_USE);
test.setTimeout(90_000);

const GROUP = 'rules';

interface RuleCase {
  id: string;
  title: string;
  img: Omit<ImageSpec, 'group'>;
  expected: 'OK' | 'WARN' | 'ALERT' | 'INVALID';
}

const CASES: RuleCase[] = [
  // R1 ความหนาแน่น T = car + bus + truck · เส้น 16 (WARN) และ 31 (ALERT)
  { id: 'TC-R1-1', title: 'R1 ต่ำกว่าเส้น T = 16 (T 15) → OK', img: { name: 'c15_b0_t0.jpg' }, expected: 'OK' },
  { id: 'TC-R1-2', title: 'R1 เท่ากับเส้น T = 16 → WARN', img: { name: 'c16_b0_t0.jpg' }, expected: 'WARN' },
  { id: 'TC-R1-3', title: 'R1 สูงกว่าเส้น T = 16 (T 17) → WARN', img: { name: 'c17_b0_t0.jpg' }, expected: 'WARN' },
  { id: 'TC-R1-4', title: 'R1 ต่ำกว่าเส้น T = 31 (T 30) → WARN', img: { name: 'c30_b0_t0.jpg' }, expected: 'WARN' },
  { id: 'TC-R1-5', title: 'R1 เท่ากับเส้น T = 31 → ALERT', img: { name: 'c31_b0_t0.jpg' }, expected: 'ALERT' },
  { id: 'TC-R1-6', title: 'R1 สูงกว่าเส้น T = 31 (T 32) → ALERT', img: { name: 'c32_b0_t0.jpg' }, expected: 'ALERT' },
  // R2 สัดส่วนรถใหญ่ H × 100 > 40 × T
  { id: 'TC-R2-1', title: 'R2 ต่ำกว่าเส้น 40% (30%) → OK', img: { name: 'c7_b3_t0.jpg' }, expected: 'OK' },
  { id: 'TC-R2-2', title: 'R2 เท่ากับเส้น 40% (400 > 400 ไม่จริง) → OK', img: { name: 'c6_b4_t0.jpg' }, expected: 'OK' },
  { id: 'TC-R2-3', title: 'R2 สูงกว่าเส้น 40% (50%) → WARN', img: { name: 'c5_b5_t0.jpg' }, expected: 'WARN' },
  { id: 'TC-R2-4', title: 'R2 เมื่อ T = 0 ไม่หารด้วย 0 → OK', img: { name: 'c0_b0_t0.jpg' }, expected: 'OK' },
  // R3 truck ≥ 8 → ALERT
  { id: 'TC-R3-1', title: 'R3 ต่ำกว่าเส้น truck = 8 (7) → WARN', img: { name: 'c9_b0_t7.jpg' }, expected: 'WARN' },
  { id: 'TC-R3-2', title: 'R3 เท่ากับเส้น truck = 8 → ALERT', img: { name: 'c8_b0_t8.jpg' }, expected: 'ALERT' },
  { id: 'TC-R3-3', title: 'R3 สูงกว่าเส้น truck = 8 (9) → ALERT', img: { name: 'c7_b0_t9.jpg' }, expected: 'ALERT' },
  // R4 ด้านสั้น < 320 → INVALID (อ่านจาก header ของไฟล์)
  { id: 'TC-R4-1', title: 'R4 ด้านสั้น 319 (640×319) → INVALID', img: { name: 'c5_b0_t0_s319.jpg', w: 640, h: 319 }, expected: 'INVALID' },
  { id: 'TC-R4-2', title: 'R4 ด้านสั้น 320 (640×320) → OK', img: { name: 'c5_b0_t0_s320.jpg', w: 640, h: 320 }, expected: 'OK' },
  { id: 'TC-R4-3', title: 'R4 ด้านสั้น 321 (640×321) → OK', img: { name: 'c5_b0_t0_s321.jpg', w: 640, h: 321 }, expected: 'OK' },
  { id: 'TC-R4-4', title: 'R4 ภาพแนวตั้ง 319×640 → INVALID', img: { name: 'c5_b0_t0_w319.jpg', w: 319, h: 640 }, expected: 'INVALID' },
  { id: 'TC-R4-5', title: 'R4 อ่านขนาดจาก PNG IHDR 640×319 → INVALID', img: { name: 'c5_b0_t0_s319.png', w: 640, h: 319, format: 'png' }, expected: 'INVALID' },
  { id: 'TC-R4-6', title: 'R4 อ่านขนาดจาก Progressive JPEG SOF2 640×319 → INVALID', img: { name: 'c5_b0_t0_prog319.jpg', w: 640, h: 319, progressive: true }, expected: 'INVALID' },
  // G7 INVALID > ALERT > WARN > OK
  { id: 'TC-PRI-1', title: 'G7 INVALID ชนะ ALERT (640×319 c2_b0_t8) → INVALID', img: { name: 'c2_b0_t8_s319.jpg', w: 640, h: 319 }, expected: 'INVALID' },
  { id: 'TC-G7-2', title: 'G7 ALERT ชนะ WARN (c10_b0_t8) → ALERT', img: { name: 'c10_b0_t8.jpg' }, expected: 'ALERT' },
  { id: 'TC-G7-3', title: 'G7 R1 ALERT แม้ R2 ไม่เข้า (T 33 · 24.2%) → ALERT', img: { name: 'c25_b8_t0.jpg' }, expected: 'ALERT' },
  { id: 'TC-G7-4', title: 'G7 WARN เดี่ยว (T 30 · 33.3%) → WARN', img: { name: 'c20_b10_t0.jpg' }, expected: 'WARN' },
  // mock: ชื่อไฟล์ → จำนวนรถ (ชื่อผิดรูปแบบ = c5_b0_t0)
  { id: 'TC-MOCK-1', title: 'ชื่อไม่ตรงรูปแบบ photo.jpg → ค่าตั้งต้น c5_b0_t0 → OK', img: { name: 'photo.jpg' }, expected: 'OK' },
  { id: 'TC-MOCK-2', title: 'ชื่อมีข้อความต่อท้าย c12_b1_t3_a.jpg (T 16) → WARN', img: { name: 'c12_b1_t3_a.jpg' }, expected: 'WARN' },
  { id: 'TC-MOCK-3', title: 'ชื่อไม่ตรงรูปแบบ IMG_0001.png → OK', img: { name: 'IMG_0001.png', format: 'png' }, expected: 'OK' },
];

/** TC-EVAL-1: (เฉลย, ผลทำนาย) ของภาพ 1–4 ตามตัวอย่างคำนวณด้วยมือ หัวข้อ 6 ของโจทย์ */
const EVAL_FILES = [
  { name: 'c12_b1_t2_e1.jpg', expected: 'OK' },
  { name: 'c13_b1_t2_e1.jpg', expected: 'WARN' },
  { name: 'c20_b0_t1_e2.jpg', expected: 'WARN' },
  { name: 'c18_b0_t1_e2.jpg', expected: 'WARN' },
  { name: 'c3_b1_t8_e3.jpg', expected: 'ALERT' },
  { name: 'c3_b1_t7_e3.jpg', expected: 'WARN' },
  { name: 'c5_b0_t0_e4.jpg', expected: 'OK' },
] as const;
const EVAL_PAIRS: [answer: string, pred: string][] = [
  ['c12_b1_t2_e1.jpg', 'c13_b1_t2_e1.jpg'],
  ['c20_b0_t1_e2.jpg', 'c18_b0_t1_e2.jpg'],
  ['c3_b1_t8_e3.jpg', 'c3_b1_t7_e3.jpg'],
  ['c5_b0_t0_e4.jpg', 'c5_b0_t0_e4.jpg'], // ภาพที่ 4: เฉลยกับผลทำนายเท่ากัน
];

const paths = new Map<string, string>();

test.beforeAll(() => {
  // fixtures สร้างอัตโนมัติด้วย Pillow + assert ขนาดไฟล์/ขนาดภาพจาก header
  for (const c of CASES) paths.set(c.img.name, ensureImage({ group: GROUP, ...c.img }));
  for (const e of EVAL_FILES) paths.set(e.name, ensureImage({ group: GROUP, name: e.name }));
});

for (const c of CASES) {
  test(`${c.id} ${c.title}`, async ({ page, request }) => {
    const name = c.img.name;
    // P-RESET (API ทดสอบ) ก่อนทุก TC
    await resetSystem(request);
    // P-LOGIN staff1 → P-UI-SUBMIT 1 ไฟล์
    await login(page, 'staff1');
    const sub = await submitUI(page, [paths.get(name)!]);
    expect(sub.status, `POST /api/batches → ${JSON.stringify(sub.body)}`).toBe(201);
    // P-WAIT ผ่าน API (session เดียวกับหน้าเว็บ)
    await waitFinal(page.request, [name], 60_000);
    // P-ROW
    await page.goto('/results');
    const d = await readRow(page, name);
    const pass =
      d['status'] === c.expected &&
      d['original-status'] === d['status'] &&
      d['attempts'] === '1' &&
      d['unit'] === 'U1' &&
      d['urgent'] === 'false';
    await banner(
      page,
      `${c.id} · ${name} · expected ${c.expected} · actual status=${d['status']} original=${d['original-status']} attempts=${d['attempts']} · ${pass ? 'PASS' : 'FAIL'}`,
      pass,
    );
    await page.waitForTimeout(1500);

    expect.soft(d['item'], 'data-item').toBe(name);
    expect.soft(d['status'], 'data-status').toBe(c.expected);
    expect.soft(d['original-status'], 'data-original-status = data-status').toBe(d['status']);
    expect.soft(d['attempts'], 'data-attempts').toBe('1');
    expect.soft(d['unit'], 'data-unit').toBe('U1');
    expect.soft(d['urgent'], 'data-urgent').toBe('false');
    expect.soft(d['upstream'] ?? '', 'data-upstream not empty').not.toBe('');
    expect.soft(d['request-id'] ?? '', 'data-request-id not empty').not.toBe('');
    expect.soft(d['seq'], 'data-seq (first item after reset)').toBe('1');
  });
}

test('TC-EVAL-1 กติกาสถานะเดียวกับการวัดผล · status_agreement ตัวอย่างหัวข้อ 6 = 50.0', async ({ page, request }) => {
  await resetSystem(request);
  await login(page, 'staff1');
  const names = EVAL_FILES.map((e) => e.name);
  const sub = await submitUI(page, names.map((n) => paths.get(n)!));
  expect(sub.status, `POST /api/batches → ${JSON.stringify(sub.body)}`).toBe(201);
  await waitFinal(page.request, names, 60_000);

  await page.goto('/results');
  const status = new Map<string, string>();
  for (const e of EVAL_FILES) {
    const d = await readRow(page, e.name);
    status.set(e.name, d['status']);
    expect.soft(d['status'], `${e.name} data-status`).toBe(e.expected);
    expect.soft(d['original-status'], `${e.name} data-original-status`).toBe(d['status']);
    expect.soft(d['attempts'], `${e.name} data-attempts`).toBe('1');
  }
  await page.waitForTimeout(1000);

  const match = EVAL_PAIRS.filter(([a, p]) => status.get(a) === status.get(p)).length;
  const agreement = ((match / EVAL_PAIRS.length) * 100).toFixed(1);
  await showSummary(page, 'TC-EVAL-1 · status_agreement จากสถานะที่เว็บให้', [
    ...EVAL_FILES.map((e) => ({ name: e.name, expected: e.expected, actual: status.get(e.name) ?? '-' })),
    ...EVAL_PAIRS.map(([a, p], i) => ({
      name: `ภาพ ${i + 1} (เฉลย ${a} · ทำนาย ${p})`,
      expected: ['ไม่ตรง', 'ตรง', 'ไม่ตรง', 'ตรง'][i],
      actual: status.get(a) === status.get(p) ? 'ตรง' : 'ไม่ตรง',
    })),
    { name: 'status_agreement', expected: '50.0', actual: agreement },
  ]);
  expect(agreement, 'status_agreement').toBe('50.0');
});
