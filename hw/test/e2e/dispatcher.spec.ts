/**
 * TEST-PLAN.md หัวข้อ 3.3–3.6 · การรับชุดและ Dispatcher
 *   3.3 G1 · G2 · G3 (V7 · V8)   TC-G1-1…6 · TC-G2-1…10 · TC-G3-1…4
 *   3.4 G4 ลำดับการหยิบ 4:1 (V9) TC-G4-1…3            (P-PAUSE · afterEach P-RESUME)
 *   3.5 G5 ลองซ้ำ 3 ครั้ง (V10)   TC-G5-2 · 3 · 4 · 7
 *   3.6 G6 เพดาน 429 (V11)        TC-G6-1…9             (P-PAUSE · afterAll P-RESUME)
 * ตรวจ data-seq · data-urgent · data-attempts · 429 + Retry-After · submit-error · P-COUNT
 * TC ที่ต้องส่ง 170–200 รายการ เตรียมผ่าน API (P-API-SUBMIT) แล้วบันทึกเฉพาะขั้นตรวจผล (✂)
 * Run (from app/): npx playwright test test/e2e/dispatcher.spec.ts   (or -c test/e2e/playwright.config.ts)
 * ต้องรันคนเดียวบน stack (workers 1 · มี reset และหยุด Dispatcher)
 */
import type { APIRequestContext, Page } from '@playwright/test';
import { request as pwRequest } from '@playwright/test';
import * as fs from 'node:fs';
import {
  test,
  expect,
  COMMON_USE,
  resetSystem,
  login,
  submitUI,
  submitAPI,
  waitFinal,
  readRow,
  banner,
  showSummary,
  resumeDispatcher,
  pauseDispatcher,
  apiLogin,
  fetchResults,
  mark,
  type SummaryLine,
} from './helpers';
import {
  gImage,
  gRaw,
  gImages,
  names,
  asUser,
  pCount,
  allRows,
  pendingNormal,
  bulkSubmit,
  relogin,
  readTelemetryPending,
  uiRows,
  markRows,
  waitRowsUI,
  waitFinalAll,
  clickSendExpectNoRequest,
  readSubmitError,
  resetPaused,
  nginxLines,
  nginxStatus,
  sleep,
} from './helpers-g';

test.use(COMMON_USE);
test.setTimeout(120_000);

const MB5 = 5 * 1024 * 1024; // 5,242,880

/** Show PASS/FAIL table at the end of the video (TEST-PLAN 2.2) and assert every line softly. */
async function verdict(page: Page, title: string, lines: SummaryLine[], holdMs = 2500): Promise<void> {
  await showSummary(page, title, lines, holdMs);
  for (const l of lines) expect.soft(l.pass ?? l.expected === l.actual, `${l.name}: expected ${l.expected} · actual ${l.actual}`).toBe(true);
}

// ═══════════════════════════ 3.3 G1 · G2 · G3 ═══════════════════════════

const N31 = names('c5_b0_t0_', 1, 31); // c5_b0_t0_01.jpg … _31.jpg
const U6 = names('c5_b0_t0_u', 1, 6, 1); // c5_b0_t0_u1.jpg … _u6.jpg
let F: Record<string, string> = {};

test.beforeAll(() => {
  const imgs = gImages([...N31, ...U6]);
  [...N31, ...U6].forEach((n, i) => (F[n] = imgs[i]));
  for (const size of [MB5 - 1, MB5, MB5 + 1]) {
    const n = `c5_b0_t0_${size}.jpg`;
    F[n] = gImage(n, { padTo: size });
  }
  F['c5_b0_t0.png'] = gImage('c5_b0_t0.png', { format: 'png' });
  F['c5_b0_t0.gif'] = gImage('c5_b0_t0.gif', { format: 'gif' });
  F['c5_b0_t0.bmp'] = gImage('c5_b0_t0.bmp', { format: 'bmp' });
  F['notes.txt'] = gRaw('notes.txt', 'hello');
  F['c5_b0_t0_fake.jpg'] = gRaw('c5_b0_t0_fake.jpg', fs.readFileSync(F['c5_b0_t0.gif']));
  F['c5_b0_t0_empty.jpg'] = gRaw('c5_b0_t0_empty.jpg', Buffer.alloc(0));
});

/** Accepted batch via UI: P-RESET → P-LOGIN staff1 → P-UI-SUBMIT → P-WAIT → rows in /results. */
async function acceptCase(
  page: Page,
  request: APIRequestContext,
  id: string,
  files: string[],
  opts: { urgent?: boolean; expectStatus?: string; waitMs?: number } = {},
) {
  await resetSystem(request);
  await login(page, 'staff1');
  const t0 = Date.now();
  const sub = await submitUI(page, files.map((n) => F[n]), { urgent: opts.urgent });
  expect(sub.status, `POST /api/batches → ${JSON.stringify(sub.body)}`).toBe(201);
  await page.goto('/results');
  const map = await waitRowsUI(page, files, opts.waitMs ?? 60_000);
  const elapsed = (Date.now() - t0) / 1000;
  await markRows(page, files);
  const rows = await uiRows(page);
  const want = opts.expectStatus ?? 'OK';
  const urgent = opts.urgent ? 'true' : 'false';
  const okStatus = files.filter((n) => map.get(n)?.['status'] === want).length;
  const okUrgent = files.filter((n) => map.get(n)?.['urgent'] === urgent).length;
  const okAttempts = files.filter((n) => map.get(n)?.['attempts'] === '1').length;
  const count = await pCount();
  const pass = rows.length === files.length && okStatus === files.length && okUrgent === files.length && count === files.length;
  await banner(page, `${id} · HTTP ${sub.status} · ${rows.length} แถว · ${want} ${okStatus}/${files.length} · urgent=${urgent} ${okUrgent}/${files.length} · ${pass ? 'PASS' : 'FAIL'}`, pass);
  await page.waitForTimeout(2000);
  expect.soft(rows.length, 'result-row count on /results').toBe(files.length);
  expect.soft(count, 'P-COUNT').toBe(files.length);
  expect.soft(okStatus, `rows with data-status=${want}`).toBe(files.length);
  expect.soft(okUrgent, `rows with data-urgent=${urgent}`).toBe(files.length);
  expect.soft(okAttempts, 'rows with data-attempts=1').toBe(files.length);
  return { sub, map, elapsed };
}

/** Rejected batch via UI: HTTP 400 + body.rule · submit-error visible · P-COUNT unchanged (0). */
async function rejectCase(page: Page, request: APIRequestContext, id: string, files: string[], rule: string, opts: { urgent?: boolean } = {}) {
  await resetSystem(request);
  await login(page, 'staff1');
  const before = await pCount();
  const sub = await submitUI(page, files.map((n) => F[n]), { urgent: opts.urgent });
  const msg = await readSubmitError(page);
  const after = await pCount();
  const pass = sub.status === 400 && sub.body?.rule === rule && after === before && before === 0;
  await banner(page, `${id} · HTTP ${sub.status} · rule ${sub.body?.rule} (คาด ${rule}) · P-COUNT ${before}→${after} · ${pass ? 'PASS' : 'FAIL'}`, pass);
  await page.waitForTimeout(2000);
  expect.soft(sub.status, `HTTP status · ${JSON.stringify(sub.body)}`).toBe(400);
  expect.soft(sub.body?.rule, 'body.rule').toBe(rule);
  expect.soft(before, 'P-COUNT before').toBe(0);
  expect.soft(after, 'P-COUNT after (nothing saved)').toBe(before);
  return { sub, msg };
}

test.describe('3.3 การรับชุด G1 · G2 · G3', () => {
  test('TC-G1-1 ชุด 0 ไฟล์ → ปฏิเสธ ไม่สร้างรายการ', async ({ page, request }) => {
    await resetSystem(request);
    await login(page, 'staff1');
    await page.goto('/submit');
    const sentFromUI = await clickSendExpectNoRequest(page);
    const msg = await readSubmitError(page);
    const api = await asUser('staff1', (c) => submitAPI(c, []));
    const count = await pCount();
    await banner(page, `TC-G1-1 · UI: submit-error "${msg}" · API ไม่มีไฟล์ → ${api.status} rule ${api.body?.rule} · P-COUNT ${count}`, api.status === 400 && count === 0);
    await page.waitForTimeout(1500);
    await verdict(page, 'TC-G1-1 ชุด 0 ไฟล์ (G1)', [
      { name: 'UI submit-error แสดง', expected: 'yes', actual: msg ? 'yes' : 'no' },
      { name: 'UI ส่ง POST /api/batches หรือไม่ (ข้อมูล)', expected: 'any', actual: String(sentFromUI), pass: true },
      { name: 'API ไม่มี files[] → HTTP', expected: '400', actual: String(api.status) },
      { name: 'API body.rule', expected: 'G1', actual: String(api.body?.rule) },
      { name: 'P-COUNT', expected: '0', actual: String(count) },
    ]);
  });

  test('TC-G1-2 ชุด 1 ไฟล์ (เส้นล่าง) → 201 · 1 แถว OK', async ({ page, request }) => {
    await acceptCase(page, request, 'TC-G1-2', N31.slice(0, 1));
  });

  test('TC-G1-3 ชุด 2 ไฟล์ → 201 · 2 แถว', async ({ page, request }) => {
    await acceptCase(page, request, 'TC-G1-3', N31.slice(0, 2));
  });

  test('TC-G1-4 ชุด 29 ไฟล์ → 201 · 29 แถว', async ({ page, request }) => {
    await acceptCase(page, request, 'TC-G1-4', N31.slice(0, 29));
  });

  test('TC-G1-5 ชุด 30 ไฟล์ (เส้นบน) → 201 · 30 แถว OK ภายใน 60 วินาที', async ({ page, request }) => {
    const { elapsed } = await acceptCase(page, request, 'TC-G1-5', N31.slice(0, 30));
    await banner(page, `TC-G1-5 · 30 แถวได้สถานะสุดท้ายใน ${elapsed.toFixed(1)} วินาที (≤ 60) · ${elapsed <= 60 ? 'PASS' : 'FAIL'}`, elapsed <= 60);
    await page.waitForTimeout(2000);
    expect.soft(elapsed, 'seconds from click to all final (NFR-05)').toBeLessThanOrEqual(60);
  });

  test('TC-G1-6 ชุด 31 ไฟล์ → 400 G1 · ไม่บันทึก', async ({ page, request }) => {
    await rejectCase(page, request, 'TC-G1-6', N31, 'G1');
  });

  test('TC-G2-1 ไฟล์ 5,242,879 ไบต์ → 201 · OK', async ({ page, request }) => {
    await acceptCase(page, request, 'TC-G2-1', [`c5_b0_t0_${MB5 - 1}.jpg`]);
  });

  test('TC-G2-2 ไฟล์ 5,242,880 ไบต์ (พอดีขีด) → 201 · OK', async ({ page, request }) => {
    await acceptCase(page, request, 'TC-G2-2', [`c5_b0_t0_${MB5}.jpg`]);
  });

  test('TC-G2-3 ไฟล์ 5,242,881 ไบต์ (เกิน 1 ไบต์) → 400 G2', async ({ page, request }) => {
    await rejectCase(page, request, 'TC-G2-3', [`c5_b0_t0_${MB5 + 1}.jpg`], 'G2');
  });

  test('TC-G2-4 PNG ถูกชนิด → 201 · OK', async ({ page, request }) => {
    await acceptCase(page, request, 'TC-G2-4', ['c5_b0_t0.png']);
  });

  test('TC-G2-5 GIF ผิดชนิด → 400 G2', async ({ page, request }) => {
    await rejectCase(page, request, 'TC-G2-5', ['c5_b0_t0.gif'], 'G2');
  });

  test('TC-G2-6 BMP ผิดชนิด → 400 G2', async ({ page, request }) => {
    expect(fs.statSync(F['c5_b0_t0.bmp']).size, 'BMP 640×640 24-bit size').toBe(1_228_854);
    await rejectCase(page, request, 'TC-G2-6', ['c5_b0_t0.bmp'], 'G2');
  });

  test('TC-G2-7 ไฟล์ข้อความ → 400 G2', async ({ page, request }) => {
    await rejectCase(page, request, 'TC-G2-7', ['notes.txt'], 'G2');
  });

  test('TC-G2-8 นามสกุลหลอก .jpg แต่เนื้อเป็น GIF → 400 G2', async ({ page, request }) => {
    await rejectCase(page, request, 'TC-G2-8', ['c5_b0_t0_fake.jpg'], 'G2');
  });

  test('TC-G2-9 ไฟล์ว่าง 0 ไบต์ → 400 G2', async ({ page, request }) => {
    await rejectCase(page, request, 'TC-G2-9', ['c5_b0_t0_empty.jpg'], 'G2');
  });

  test('TC-G2-10 ชุดผสม 3 ดี + 1 เกินขนาด → ปฏิเสธทั้งชุด', async ({ page, request }) => {
    const good = N31.slice(0, 3);
    await rejectCase(page, request, 'TC-G2-10', [...good, `c5_b0_t0_${MB5 + 1}.jpg`], 'G2');
    await page.goto('/results');
    await page.waitForTimeout(800);
    const rows = await uiRows(page);
    const leaked = rows.filter((r) => good.includes(r['item'])).length;
    await banner(page, `TC-G2-10 · /results มี _01–_03 = ${leaked} แถว (คาด 0) · แถวทั้งหมด ${rows.length}`, leaked === 0 && rows.length === 0);
    await page.waitForTimeout(2000);
    expect.soft(leaked, '/results rows of _01–_03 (no partial save)').toBe(0);
    expect.soft(rows.length, '/results rows').toBe(0);
  });

  test('TC-G3-1 ด่วน 4 ไฟล์ → 201 · 4 แถว data-urgent=true', async ({ page, request }) => {
    await acceptCase(page, request, 'TC-G3-1', U6.slice(0, 4), { urgent: true });
  });

  test('TC-G3-2 ด่วน 5 ไฟล์ (พอดีขีด) → 201 · 5 แถว data-urgent=true', async ({ page, request }) => {
    await acceptCase(page, request, 'TC-G3-2', U6.slice(0, 5), { urgent: true });
  });

  test('TC-G3-3 ด่วน 6 ไฟล์ → 400 G3 · ไม่บันทึก', async ({ page, request }) => {
    await rejectCase(page, request, 'TC-G3-3', U6, 'G3', { urgent: true });
  });

  test('TC-G3-4 ปกติ 6 ไฟล์ (เพดานด่วนไม่ใช้) → 201 · 6 แถว data-urgent=false', async ({ page, request }) => {
    await acceptCase(page, request, 'TC-G3-4', U6, { urgent: false });
  });
});

// ═══════════════════════════ 3.4 G4 ลำดับการหยิบ ═══════════════════════════

const G4 = {
  n: names('c5_b0_t0_n', 1, 10), // n01 … n10
  ua: names('c5_b0_t0_ua', 1, 5, 1),
  ub: names('c5_b0_t0_ub', 1, 5, 1),
  ux: names('c5_b0_t0_ux', 1, 5, 1),
  uy: names('c5_b0_t0_uy', 1, 5, 1),
  na: names('c5_b0_t0_na', 1, 3, 1),
  nb: names('c5_b0_t0_nb', 1, 3, 1),
};
const short = (n: string) => n.replace(/^c5_b0_t0_/, '').replace(/\.jpg$/, '');

/**
 * Shared G4 flow: P-RESET → P-PAUSE → P-API-SUBMIT batches in order (✂ not recorded) → check all QUEUED
 * with empty data-seq → open /results (recorded) → P-RESUME → P-WAIT → return items sorted by data-seq.
 */
async function g4Run(page: Page, request: APIRequestContext, id: string, batches: { files: string[]; urgent: boolean }[]) {
  const all = batches.flatMap((b) => b.files);
  const imgs = gImages(all);
  const paths = new Map(all.map((n, i) => [n, imgs[i]]));
  await resetPaused(request);
  await asUser('staff1', async (c) => {
    for (const b of batches) {
      const r = await submitAPI(c, b.files.map((n) => paths.get(n)!), { urgent: b.urgent });
      expect(r.status, `batch ${short(b.files[0])}… → ${JSON.stringify(r.body)}`).toBe(201);
    }
  });
  const before = await allRows();
  const queuedNoSeq = before.filter((r) => all.includes(r.item) && r.status === 'QUEUED' && (r.seq === null || r.seq === '')).length;
  expect(queuedNoSeq, `${all.length} rows QUEUED with empty seq while paused`).toBe(all.length);

  await login(page, 'staff1');
  await page.goto('/results');
  const uiBefore = await uiRows(page);
  const uiNoSeq = uiBefore.filter((r) => all.includes(r['item']) && (r['seq'] ?? '') === '').length;
  await banner(page, `${id} · Dispatcher หยุด · ${uiBefore.length} แถว QUEUED · data-seq ว่าง ${uiNoSeq}/${all.length} → P-RESUME`);
  await page.waitForTimeout(1500);
  expect.soft(uiNoSeq, 'UI rows with empty data-seq before resume').toBe(all.length);

  await resumeDispatcher(request);
  const map = await waitRowsUI(page, all, 60_000);
  await page.reload();
  const rows = (await uiRows(page)).filter((r) => all.includes(r['item']));
  rows.sort((a, b) => Number(a['seq']) - Number(b['seq']));
  const order = rows.map((r) => r['item']);
  const seqs = rows.map((r) => Number(r['seq']));
  await markRows(page, order);
  await banner(page, `${id} · ลำดับตาม data-seq: ${order.map(short).join(' ')}`);
  await page.waitForTimeout(2000);
  return { order, seqs, rows, map, uiNoSeq, queuedNoSeq };
}

test.describe('3.4 ลำดับการหยิบ G4 (Dispatcher หยุดระหว่างเตรียม)', () => {
  test.afterEach(async ({ request }) => {
    await resumeDispatcher(request); // P-RESUME เสมอ
  });

  test('TC-G4-1 4 : 1 เมื่อมีปกติรอ (ข้อมูล V9)', async ({ page, request }) => {
    const r = await g4Run(page, request, 'TC-G4-1', [
      { files: G4.n, urgent: false },
      { files: G4.ua, urgent: true },
      { files: G4.ub, urgent: true },
    ]);
    const expected = ['ua1', 'ua2', 'ua3', 'ua4', 'n01', 'ua5', 'ub1', 'ub2', 'ub3', 'n02', 'ub4', 'ub5', 'n03', 'n04', 'n05', 'n06', 'n07', 'n08', 'n09', 'n10'];
    const actual = r.order.map(short);
    const seqOk = r.seqs.length === 20 && r.seqs.every((s, i) => s === i + 1);
    // max consecutive urgent while some normal item is still waiting
    const urgentFlags = r.rows.map((x) => x['urgent'] === 'true');
    let run = 0,
      maxRun = 0;
    const lastNormalIdx = urgentFlags.lastIndexOf(false);
    urgentFlags.forEach((u, i) => {
      if (i > lastNormalIdx) return;
      run = u ? run + 1 : 0;
      maxRun = Math.max(maxRun, run);
    });
    const seqOf = (n: string) => Number(r.rows.find((x) => short(x['item']) === n)?.['seq']);
    const maxUrgentSeq = Math.max(...r.rows.filter((x) => x['urgent'] === 'true').map((x) => Number(x['seq'])));
    const urgentAttr = r.rows.filter((x) => x['urgent'] === (short(x['item']).startsWith('u') ? 'true' : 'false')).length;
    await verdict(page, 'TC-G4-1 ลำดับ 4:1 (G4 · V9)', [
      { name: 'data-seq 1–20 ไม่ซ้ำไม่ขาด', expected: '1..20', actual: r.seqs.join(','), pass: seqOk },
      { name: 'ลำดับ seq 1–10', expected: expected.slice(0, 10).join(' '), actual: actual.slice(0, 10).join(' ') },
      { name: 'ลำดับ seq 11–20', expected: expected.slice(10).join(' '), actual: actual.slice(10).join(' ') },
      { name: 'ด่วนติดกันสูงสุดขณะมีปกติรอ', expected: '4', actual: String(maxRun) },
      { name: 'seq ของ ua4 · n01 · n02', expected: '4 · 5 · 10', actual: `${seqOf('ua4')} · ${seqOf('n01')} · ${seqOf('n02')}` },
      { name: 'ด่วนทุกตัว seq ≤ 12 < seq n03', expected: '12 < 13', actual: `${maxUrgentSeq} < ${seqOf('n03')}`, pass: maxUrgentSeq <= 12 && maxUrgentSeq < seqOf('n03') },
      { name: 'data-urgent ตรงชนิดชุด', expected: '20', actual: String(urgentAttr) },
    ], 4000);
  });

  test('TC-G4-2 ไม่มีปกติรอ → ด่วนติดกันได้ไม่จำกัด', async ({ page, request }) => {
    const r = await g4Run(page, request, 'TC-G4-2', [
      { files: G4.ux, urgent: true },
      { files: G4.uy, urgent: true },
    ]);
    const expected = [...G4.ux, ...G4.uy].map(short);
    const allUrgent = r.rows.every((x) => x['urgent'] === 'true');
    await verdict(page, 'TC-G4-2 ด่วนล้วน (G4)', [
      { name: 'data-seq', expected: '1,2,3,4,5,6,7,8,9,10', actual: r.seqs.join(',') },
      { name: 'ลำดับ', expected: expected.join(' '), actual: r.order.map(short).join(' ') },
      { name: 'ทุกแถว data-urgent=true', expected: 'true', actual: String(allUrgent) },
    ]);
  });

  test('TC-G4-3 ในกลุ่มเดียวกันเรียงตามเวลารับ', async ({ page, request }) => {
    const r = await g4Run(page, request, 'TC-G4-3', [
      { files: G4.na, urgent: false },
      { files: G4.nb, urgent: false },
    ]);
    const seqOf = (n: string) => Number(r.rows.find((x) => x['item'] === n)?.['seq']);
    const na = G4.na.map(seqOf);
    const nb = G4.nb.map(seqOf);
    await verdict(page, 'TC-G4-3 FIFO ในกลุ่มปกติ (G4)', [
      { name: 'seq na1–na3', expected: '1,2,3', actual: na.join(',') },
      { name: 'seq nb1–nb3', expected: '4,5,6', actual: nb.join(',') },
      { name: 'max(na) < min(nb)', expected: 'true', actual: String(Math.max(...na) < Math.min(...nb)) },
    ]);
  });
});

// ═══════════════════════════ 3.5 G5 ลองซ้ำ ═══════════════════════════

const G5_FILES = ['c5_b0_t0_fail2.jpg', 'c5_b0_t0_poison.jpg', 'c15_b0_t0_k1.jpg', 'c16_b0_t0_k2.jpg', 'c5_b0_t8_k3.jpg'];
let g5State: { logStart: number } | null = null;

/** Fallback when TC-G5-3/4 run without TC-G5-2 (e.g. --grep or worker restart): prepare via API. */
async function ensureG5Batch(request: APIRequestContext) {
  if (g5State) {
    const rows = await allRows();
    if (G5_FILES.every((n) => rows.some((r) => r.item === n))) return g5State;
  }
  await resetSystem(request);
  const logStart = nginxLines().length;
  await asUser('staff1', async (c) => {
    const r = await submitAPI(c, G5_FILES.map((n) => gImage(n)));
    expect(r.status, 'G5 batch').toBe(201);
  });
  await waitFinalAll(G5_FILES, 90_000);
  g5State = { logStart };
  return g5State;
}

test.describe('3.5 ลองซ้ำ G5', () => {
  test.setTimeout(150_000);

  test('TC-G5-2 ล้มเหลว 2 ครั้งแล้วครั้งที่ 3 สำเร็จ → OK · attempts 3', async ({ page, request }) => {
    g5State = null;
    await resetSystem(request);
    const logStart = nginxLines().length;
    await login(page, 'staff1');
    const sub = await submitUI(page, G5_FILES.map((n) => gImage(n)));
    expect(sub.status, `POST /api/batches → ${JSON.stringify(sub.body)}`).toBe(201);
    await waitFinal(page.request, G5_FILES, 90_000);
    g5State = { logStart };
    await page.goto('/results');
    const d = await readRow(page, 'c5_b0_t0_fail2.jpg');
    const pass = d['status'] === 'OK' && d['attempts'] === '3';
    await banner(page, `TC-G5-2 · fail2 · status=${d['status']} (คาด OK) · attempts=${d['attempts']} (คาด 3) · ${pass ? 'PASS' : 'FAIL'}`, pass);
    await page.waitForTimeout(2500);
    expect.soft(d['status'], 'data-status').toBe('OK');
    expect.soft(d['original-status'], 'data-original-status').toBe('OK');
    expect.soft(d['attempts'], 'data-attempts').toBe('3');
  });

  test('TC-G5-3 ล้มเหลว 3 ครั้ง → ERROR · ไม่มีครั้งที่ 4', async ({ page, request }) => {
    const st = await ensureG5Batch(request);
    await login(page, 'staff1');
    await page.goto('/results');
    const d1 = await readRow(page, 'c5_b0_t0_poison.jpg');
    await banner(page, `TC-G5-3 · poison อ่านครั้งที่ 1: status=${d1['status']} attempts=${d1['attempts']} · รอ 5 วินาที…`);
    await page.waitForTimeout(5000);
    await page.reload();
    const d2 = await readRow(page, 'c5_b0_t0_poison.jpg');
    const newLines = nginxLines().slice(st.logStart);
    const n500 = newLines.filter((l) => nginxStatus(l) === '500').length;
    await banner(page, `TC-G5-3 · poison อ่านครั้งที่ 2: status=${d2['status']} attempts=${d2['attempts']}`, d2['status'] === 'ERROR' && d2['attempts'] === '3');
    await page.waitForTimeout(1500);
    await verdict(page, 'TC-G5-3 poison → ERROR (G5 · V10)', [
      { name: 'data-status (อ่านครั้งที่ 1)', expected: 'ERROR', actual: d1['status'] },
      { name: 'data-attempts (อ่านครั้งที่ 1)', expected: '3', actual: d1['attempts'] },
      { name: 'data-status (หลังรอ 5 วินาที)', expected: 'ERROR', actual: d2['status'] },
      { name: 'data-attempts (หลังรอ 5 วินาที · ไม่เป็น 4)', expected: '3', actual: d2['attempts'] },
      { name: 'nginx_access.log บรรทัดใหม่ status 500 (fail2 2 + poison 3)', expected: '5', actual: String(n500) },
      { name: 'nginx_access.log บรรทัดใหม่ทั้งหมด (fail2 3 + poison 3 + k1–k3 3)', expected: '9', actual: String(newLines.length) },
    ], 3500);
  });

  test('TC-G5-4 รายการอื่นในชุดไม่ถูกรบกวน → OK · WARN · ALERT · attempts 1', async ({ page, request }) => {
    await ensureG5Batch(request);
    await login(page, 'staff1');
    await page.goto('/results');
    const exp: [string, string][] = [
      ['c15_b0_t0_k1.jpg', 'OK'],
      ['c16_b0_t0_k2.jpg', 'WARN'],
      ['c5_b0_t8_k3.jpg', 'ALERT'],
    ];
    const lines: SummaryLine[] = [];
    for (const [n, s] of exp) {
      const d = await readRow(page, n);
      lines.push({ name: `${n} status`, expected: s, actual: d['status'] }, { name: `${n} attempts`, expected: '1', actual: d['attempts'] });
    }
    await banner(page, `TC-G5-4 · k1/k2/k3 = ${lines.filter((_, i) => i % 2 === 0).map((l) => l.actual).join(' / ')}`, lines.every((l) => l.expected === l.actual));
    await page.waitForTimeout(2000);
    await verdict(page, 'TC-G5-4 รายการอื่นในชุด (G5)', lines);
  });

  test('TC-G5-7 ภาพเล็กที่ประมวลผลไม่สำเร็จ → ERROR (ไม่ใช่ INVALID) · attempts 3', async ({ page, request }) => {
    const name = 'c5_b0_t0_poison_s319.jpg';
    const file = gImage(name, { w: 640, h: 319 });
    await resetSystem(request);
    await login(page, 'staff1');
    const sub = await submitUI(page, [file]);
    expect(sub.status, `POST /api/batches → ${JSON.stringify(sub.body)}`).toBe(201);
    await waitFinal(page.request, [name], 90_000);
    await page.goto('/results');
    const d = await readRow(page, name);
    const pass = d['status'] === 'ERROR' && d['attempts'] === '3';
    await banner(page, `TC-G5-7 · ${name} · status=${d['status']} (คาด ERROR) · attempts=${d['attempts']} (คาด 3) · ${pass ? 'PASS' : 'FAIL'}`, pass);
    await page.waitForTimeout(2500);
    expect.soft(d['status'], 'data-status').toBe('ERROR');
    expect.soft(d['attempts'], 'data-attempts').toBe('3');
  });
});

// ═══════════════════════════ 3.6 G6 เพดาน 429 ═══════════════════════════

const P240 = names('c5_b0_t0_p', 1, 240, 3); // p001 … p240
const G_URG = names('c5_b0_t0_g', 1, 5, 1);
let PF: Map<string, string> | null = null;
const pf = (n: string) => {
  if (!PF) {
    const all = [...P240, ...G_URG, 'c5_b0_t0_q1.jpg', 'c5_b0_t0_c1.jpg', 'c5_b0_t0_c2.jpg'];
    const paths = gImages(all);
    PF = new Map(all.map((x, i) => [x, paths[i]]));
  }
  return PF.get(n)!;
};
const pRange = (a: number, b: number) => P240.slice(a - 1, b);
/** pending P that the current state was prepared for (module state; null after worker restart). */
let capP: number | null = null;

/** ✂ Precondition P = target with p001…p<target> QUEUED and Dispatcher paused (re-prepare if not). */
async function ensureCap(request: APIRequestContext, target: number, force = false): Promise<void> {
  if (!force && capP === target && (await pendingNormal()) === target) {
    await pauseDispatcher(request);
    return;
  }
  capP = null;
  // shared stack: another agent's reset/resume can disturb the prep → retry up to 3 times
  let got = -1;
  for (let attempt = 1; attempt <= 3 && got !== target; attempt++) {
    await resetPaused(request);
    await asUser('staff1', (c) => bulkSubmit(c, pRange(1, target).map(pf)));
    got = await pendingNormal();
  }
  expect(got, `prepared P (other users of the stack may have reset/resumed)`).toBe(target);
  capP = target;
}

async function showTelemetry(page: Page, id: string, expected: number): Promise<number> {
  await relogin(page, 'admin1');
  const p = await readTelemetryPending(page);
  await banner(page, `${id} · telemetry-pending = ${p} (คาด ${expected}) · ${p === expected ? 'PASS' : 'FAIL'}`, p === expected);
  await page.waitForTimeout(2000);
  return p;
}

test.describe('3.6 เพดาน 429 G6 (Dispatcher หยุด)', () => {
  test.setTimeout(240_000);
  test.afterAll(async () => {
    const ctx = await pwRequest.newContext();
    await resumeDispatcher(ctx); // P-RESUME เสมอ
    await ctx.dispose();
  });

  test('TC-G6-1 P + n = 199 → 201', async ({ page, request }) => {
    await ensureCap(request, 170, true); // เตรียมร่วม: 5 × 30 + 20
    const r = await asUser('staff1', (c) => submitAPI(c, pRange(171, 199).map(pf)));
    if (r.status === 201) capP = 199;
    const pending = await pendingNormal();
    const tel = await showTelemetry(page, 'TC-G6-1', 199);
    await verdict(page, 'TC-G6-1 P=170 + n=29 = 199 (G6)', [
      { name: 'HTTP ชุด p171–p199', expected: '201', actual: String(r.status) },
      { name: 'P (API · ปกติ QUEUED+PROCESSING)', expected: '199', actual: String(pending) },
      { name: 'telemetry-pending', expected: '199', actual: String(tel) },
    ]);
  });

  test('TC-G6-2 P + n = 200 → 201 · telemetry-pending 200', async ({ page, request }) => {
    await ensureCap(request, 199);
    await login(page, 'staff1');
    const sub = await submitUI(page, [pf('c5_b0_t0_p200.jpg')]);
    await banner(page, `TC-G6-2 · ส่ง p200 → HTTP ${sub.status} (คาด 201)`, sub.status === 201);
    await page.waitForTimeout(1500);
    if (sub.status === 201) capP = 200;
    const tel = await showTelemetry(page, 'TC-G6-2', 200);
    await verdict(page, 'TC-G6-2 P=199 + n=1 = 200 (G6)', [
      { name: 'HTTP p200', expected: '201', actual: String(sub.status) },
      { name: 'telemetry-pending (admin1)', expected: '200', actual: String(tel) },
    ]);
  });

  test('TC-G6-3 P + n = 201 → 429 · Retry-After 60 · ไม่บันทึก', async ({ page, request }) => {
    await ensureCap(request, 200);
    const before = await pCount();
    await login(page, 'staff1');
    const sub = await submitUI(page, [pf('c5_b0_t0_p201.jpg')]);
    const msg = await readSubmitError(page);
    const after = await pCount();
    const pass = sub.status === 429 && sub.retryAfter === '60' && /60/.test(msg) && after === before;
    await banner(page, `TC-G6-3 · HTTP ${sub.status} · Retry-After ${sub.retryAfter} · "${msg}"`, pass);
    await page.waitForTimeout(2500);
    await verdict(page, 'TC-G6-3 P=200 + n=1 = 201 (G6 · V11)', [
      { name: 'HTTP', expected: '429', actual: String(sub.status) },
      { name: 'header Retry-After', expected: '60', actual: String(sub.retryAfter) },
      { name: 'submit-error มีเวลารอ 60', expected: 'มี "60"', actual: /60/.test(msg) ? 'มี "60"' : msg },
      { name: 'P-COUNT ก่อน → หลัง', expected: '200 → 200', actual: `${before} → ${after}` },
    ], 3500);
  });

  test('TC-G6-4 P + n = 209 → 429 · Retry-After 120', async ({ page, request }) => {
    await ensureCap(request, 200);
    const before = await pCount();
    const r = await asUser('staff1', (c) => submitAPI(c, pRange(201, 209).map(pf)));
    const after = await pCount();
    await page.goto('about:blank');
    await verdict(page, 'TC-G6-4 P=200 + n=9 = 209 (G6)', [
      { name: 'HTTP', expected: '429', actual: String(r.status) },
      { name: 'Retry-After = ⌈9 ÷ 8⌉ × 60', expected: '120', actual: String(r.retryAfter) },
      { name: 'P-COUNT ก่อน → หลัง', expected: '200 → 200', actual: `${before} → ${after}` },
    ], 3500);
  });

  test('TC-G6-5 P + n = 230 → 429 · Retry-After 240', async ({ page, request }) => {
    await ensureCap(request, 200);
    const before = await pCount();
    const r = await asUser('staff1', (c) => submitAPI(c, pRange(201, 230).map(pf)));
    const after = await pCount();
    await page.goto('about:blank');
    await verdict(page, 'TC-G6-5 P=200 + n=30 = 230 (G6)', [
      { name: 'HTTP', expected: '429', actual: String(r.status) },
      { name: 'Retry-After = ⌈30 ÷ 8⌉ × 60', expected: '240', actual: String(r.retryAfter) },
      { name: 'P-COUNT ก่อน → หลัง', expected: '200 → 200', actual: `${before} → ${after}` },
    ], 3500);
  });

  test('TC-G6-6 ชุดด่วนไม่ถูกนับและไม่ถูกปฏิเสธ', async ({ page, request }) => {
    await ensureCap(request, 200);
    await login(page, 'staff1');
    const sub = await submitUI(page, G_URG.map(pf), { urgent: true });
    await banner(page, `TC-G6-6 · ส่งด่วน g1–g5 → HTTP ${sub.status} (คาด 201)`, sub.status === 201);
    await page.waitForTimeout(1000);
    await page.goto('/results');
    const map = await waitRowsUI(page, G_URG, 15_000, false);
    await markRows(page, G_URG);
    const urgentRows = G_URG.filter((n) => map.get(n)?.['urgent'] === 'true').length;
    await banner(page, `TC-G6-6 · แถว g1–g5 data-urgent=true ${urgentRows}/5`, urgentRows === 5);
    await page.waitForTimeout(2000);
    const tel = await showTelemetry(page, 'TC-G6-6', 200);
    await verdict(page, 'TC-G6-6 ด่วนเมื่อ P=200 (G6 · G3 · V11)', [
      { name: 'HTTP ชุดด่วน 5 ไฟล์', expected: '201', actual: String(sub.status) },
      { name: 'แถว data-urgent=true', expected: '5', actual: String(urgentRows) },
      { name: 'telemetry-pending', expected: '200', actual: String(tel) },
    ]);
  });

  test('TC-G6-9 P นับทั้งระบบข้ามหน่วยงาน (staff2) → 429 · Retry-After 60', async ({ page, request }) => {
    await ensureCap(request, 200);
    const before = await pCount();
    await login(page, 'staff2');
    const sub = await submitUI(page, [pf('c5_b0_t0_q1.jpg')]);
    const msg = await readSubmitError(page);
    const rows = await allRows();
    const u2 = rows.filter((r) => r.unit === 'U2').length;
    await banner(page, `TC-G6-9 · staff2 → HTTP ${sub.status} · Retry-After ${sub.retryAfter} · แถว U2 ${u2}`, sub.status === 429 && u2 === 0);
    await page.waitForTimeout(2500);
    await verdict(page, 'TC-G6-9 staff2 เมื่อ P=200 (G6)', [
      { name: 'HTTP', expected: '429', actual: String(sub.status) },
      { name: 'header Retry-After', expected: '60', actual: String(sub.retryAfter) },
      { name: 'submit-error แสดง', expected: 'yes', actual: msg ? 'yes' : 'no' },
      { name: 'แถวของ U2', expected: '0', actual: String(u2) },
      { name: 'P-COUNT ก่อน → หลัง', expected: `${before} → ${before}`, actual: `${before} → ${rows.length}` },
    ], 3500);
  });

  test('TC-G6-7 ส่งพร้อมกัน 2 ชุดที่ P = 199 → 201 หนึ่งชุด · 429 หนึ่งชุด', async ({ page, request }) => {
    await ensureCap(request, 199, true);
    const [a, b] = [await apiLogin('staff1'), await apiLogin('staff1')];
    let r1, r2;
    try {
      [r1, r2] = await Promise.all([submitAPI(a, [pf('c5_b0_t0_c1.jpg')]), submitAPI(b, [pf('c5_b0_t0_c2.jpg')])]);
    } finally {
      await a.dispose();
      await b.dispose();
    }
    capP = null;
    const statuses = [r1.status, r2.status].sort().join(' + ');
    const count = await pCount();
    const tel = await showTelemetry(page, 'TC-G6-7', 200);
    await verdict(page, 'TC-G6-7 ส่งพร้อมกันที่ P=199 (G6)', [
      { name: 'c1 HTTP · Retry-After', expected: '201 หรือ 429', actual: `${r1.status} · ${r1.retryAfter ?? '-'}`, pass: [201, 429].includes(r1.status) },
      { name: 'c2 HTTP · Retry-After', expected: '201 หรือ 429', actual: `${r2.status} · ${r2.retryAfter ?? '-'}`, pass: [201, 429].includes(r2.status) },
      { name: 'รวมคำตอบ', expected: '201 + 429', actual: statuses },
      { name: 'P-COUNT', expected: '200', actual: String(count) },
      { name: 'telemetry-pending', expected: '200', actual: String(tel) },
    ], 3500);
  });

  test('TC-G6-8 คิวว่างแล้วรับปกติ → 201 · OK', async ({ page, request }) => {
    test.setTimeout(300_000);
    capP = null;
    await resumeDispatcher(request);
    const t0 = Date.now();
    let p = await pendingNormal();
    while (p > 0 && Date.now() - t0 < 180_000) {
      await sleep(2000);
      p = await pendingNormal();
    }
    const drainS = (Date.now() - t0) / 1000;
    expect.soft(drainS, 'seconds until telemetry-pending = 0').toBeLessThanOrEqual(120);
    const tel = await showTelemetry(page, 'TC-G6-8', 0);
    await relogin(page, 'staff1');
    const name = 'c5_b0_t0_p201.jpg';
    const sub = await submitUI(page, [pf(name)]);
    await page.goto('/results');
    const map = await waitRowsUI(page, [name], 60_000);
    await markRows(page, [name]);
    const st = map.get(name)?.['status'] ?? 'missing';
    await banner(page, `TC-G6-8 · p201 → HTTP ${sub.status} · status ${st}`, sub.status === 201 && st === 'OK');
    await page.waitForTimeout(2000);
    await verdict(page, 'TC-G6-8 คิวว่างแล้วรับปกติ (G6)', [
      { name: 'เวลาจนคิวว่าง (วินาที)', expected: '≤ 120', actual: drainS.toFixed(1), pass: drainS <= 120 },
      { name: 'telemetry-pending', expected: '0', actual: String(tel) },
      { name: 'HTTP p201', expected: '201', actual: String(sub.status) },
      { name: 'data-status p201', expected: 'OK', actual: st },
    ]);
  });
});
