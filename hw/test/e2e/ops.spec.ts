/**
 * T10 · TEST-PLAN หัวข้อ 3.7 G8 (แก้ผล) · 3.8 G9–G11 (รายงาน/CSV) · G12 (สิทธิ์) · 3.10 telemetry/NGINX/failover
 * Run (from app/): npx playwright test -c test/e2e/playwright.config.ts test/e2e/ops.spec.ts
 * ลำดับ: G8 → G9/G10/G11 → G12 → TEL/LB/NGX → FO-1/FO-2 (หยุด mock-ai-1 · เปิดคืนใน afterAll เสมอ)
 * stack ใช้ร่วมกับทีม: ทุก TC เริ่มด้วย P-RESET
 */
import * as fs from 'node:fs';
import {
  test, expect, COMMON_USE, PASSWORD, BASE, resetSystem, login, apiLogin, submitAPI, submitUI, fetchResults, countResults,
  waitFinal, pauseDispatcher, resumeDispatcher, health, resultRow, readDataAttrs, readRow, banner, showSummary, mark,
  type SummaryLine, type ApiRow, type User,
} from './helpers';
import {
  REASON_OK, CSV_HEADER, todayBkk, ensureFixtureFile, seed, override, rowByItem, parseCsv, readUpstreams, readPending,
  nginxLogPath, logLineCount, logLinesSince, stack,
} from './helpers-ops';
import type { APIRequestContext, Page } from '@playwright/test';

test.use(COMMON_USE);
test.setTimeout(180_000);

const S = (name: string, expected: string, actual: string, pass?: boolean): SummaryLine => ({ name, expected, actual, pass });

test.afterEach(async ({ request }) => {
  // TC ที่หยุด Dispatcher ต้องเปิดคืนเสมอ
  await resumeDispatcher(request).catch(() => {});
});

// ═════════════════════ G8 · แก้ผล ═════════════════════
const G8 = 'ops_override';
const R1 = 'c5_b0_t0_r1.jpg';
const R2 = 'c16_b0_t0_r2.jpg';

/** เตรียมร่วม G8: reset → staff1 ส่ง r1 (OK) r2 (WARN) → wait. คืน id ของแต่ละแถว */
async function prepG8(): Promise<Record<string, ApiRow>> {
  const rev = await apiLogin('reviewer1');
  const st = await apiLogin('staff1');
  try {
    await resetSystem(st, false);
    const r = await submitAPI(st, [ensureFixtureFile(G8, R1), ensureFixtureFile(G8, R2)]);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const m = await waitFinal(rev, [R1, R2]);
    return { r1: m.get(R1)!, r2: m.get(R2)! };
  } finally {
    await rev.dispose();
    await st.dispose();
  }
}

/** เปิดกล่อง → เลือกสถานะ → กรอกเหตุผล → ส่ง · คืน HTTP status ของ POST override */
async function uiOverride(page: Page, item: string, status: string, reason: string): Promise<number> {
  await resultRow(page, item).getByTestId('override-open').click();
  await page.getByTestId('override-status').selectOption(status);
  await page.getByTestId('override-reason').fill(reason);
  const [resp] = await Promise.all([
    page.waitForResponse((r) => /\/api\/results\/[^/]+\/override/.test(r.url()) && r.request().method() === 'POST'),
    page.getByTestId('override-submit').click(),
  ]);
  return resp.status();
}

async function g8Reject(page: Page, id: string, reason: string, label: string) {
  const rows = await prepG8();
  await login(page, 'reviewer1');
  await page.goto('/results');
  await mark(resultRow(page, R1));
  const code = await uiOverride(page, R1, 'WARN', reason);
  await expect(page.getByTestId('override-error')).toBeVisible();
  const d = await readDataAttrs(resultRow(page, R1));
  const pass = code === 400 && d['status'] === 'OK' && d['original-status'] === 'OK';
  await banner(page, `${id} · ${label} · API ${code} (คาด 400) · status=${d['status']} · ${pass ? 'PASS' : 'FAIL'}`, pass);
  await page.waitForTimeout(1500);
  expect.soft(code, 'API status').toBe(400);
  expect.soft(d['status']).toBe('OK');
  expect.soft(d['original-status']).toBe('OK');
  expect((await rowByItemRev(R1)).status).toBe('OK');
  void rows;
}
async function rowByItemRev(item: string): Promise<ApiRow> {
  const rev = await apiLogin('reviewer1');
  try { return await rowByItem(rev, item); } finally { await rev.dispose(); }
}

test.describe.serial('G8 แก้ผล', () => {
  test('TC-G8-1 เหตุผล 9 ตัวอักษร → ปฏิเสธ', async ({ page }) => {
    await g8Reject(page, 'TC-G8-1', 'ภาพมืดมาก', 'เหตุผล 9 ตัว');
  });

  test('TC-G8-2 เหตุผล 10 ตัวอักษร → รับ', async ({ page }) => {
    await prepG8();
    await login(page, 'reviewer1');
    await page.goto('/results');
    const code = await uiOverride(page, R1, 'WARN', 'ภาพมืดมากๆ');
    expect(code).toBe(200);
    await expect(resultRow(page, R1)).toHaveAttribute('data-status', 'WARN');
    const d = await readDataAttrs(resultRow(page, R1));
    await mark(resultRow(page, R1));
    const api = await rowByItemRev(R1);
    const ov = JSON.stringify(api.override ?? {});
    const pass = d['status'] === 'WARN' && d['original-status'] === 'OK' && ov.includes('reviewer1') && ov.includes('ภาพมืดมากๆ');
    await banner(page, `TC-G8-2 · 10 ตัว → ${d['status']} (เดิม ${d['original-status']}) · override=${ov.slice(0, 90)} · ${pass ? 'PASS' : 'FAIL'}`, pass);
    await page.waitForTimeout(2000);
    expect(d['original-status']).toBe('OK');
    expect(api.status).toBe('WARN');
    expect(api.originalStatus).toBe('OK');
    expect(ov, 'override มีผู้แก้').toContain('reviewer1');
    expect(ov, 'override มีเหตุผล').toContain('ภาพมืดมากๆ');
    expect(ov, 'override มีสถานะเดิม OK').toContain('OK');
    expect(api.override, 'override มีเวลา').toBeTruthy();
  });

  test('TC-G8-3 เหตุผล 11 ตัวอักษร → รับ', async ({ page }) => {
    await prepG8();
    await login(page, 'reviewer1');
    await page.goto('/results');
    const code = await uiOverride(page, R2, 'ALERT', REASON_OK);
    expect(code).toBe(200);
    await expect(resultRow(page, R2)).toHaveAttribute('data-status', 'ALERT');
    const d = await readDataAttrs(resultRow(page, R2));
    await mark(resultRow(page, R2));
    const pass = d['status'] === 'ALERT' && d['original-status'] === 'WARN';
    await banner(page, `TC-G8-3 · 11 ตัว → ${d['status']} (เดิม ${d['original-status']}) · ${pass ? 'PASS' : 'FAIL'}`, pass);
    await page.waitForTimeout(2000);
    expect(d['original-status']).toBe('WARN');
  });

  test('TC-G8-4 ช่องว่างหัวท้ายไม่นับ (9 หลัง trim) → ปฏิเสธ', async ({ page }) => {
    await g8Reject(page, 'TC-G8-4', '   ภาพมืดมาก   ', 'เหตุผล 15 ก่อน trim / 9 หลัง trim');
  });

  test('TC-G8-5 เหตุผลช่องว่างล้วน → ปฏิเสธ', async ({ page }) => {
    await g8Reject(page, 'TC-G8-5', ' '.repeat(12), 'ช่องว่าง 12 ตัว');
  });

  for (const user of ['staff1', 'admin1'] as const) {
    const n = user === 'staff1' ? 6 : 7;
    test(`TC-G8-${n} ${user} แก้ผลไม่ได้`, async ({ page }) => {
      const rows = await prepG8();
      await login(page, user);
      const lines: SummaryLine[] = [];
      if (user === 'staff1') {
        await page.goto('/results');
        await page.waitForTimeout(1500);
        const btn = await page.getByTestId('override-open').count();
        lines.push(S('ปุ่ม override-open บน /results', '0', String(btn)));
        expect.soft(btn).toBe(0);
      }
      const r = await page.request.post(`${BASE}/api/results/${rows.r1.id}/override`, { data: { status: 'WARN', reason: REASON_OK } });
      lines.push(S(`POST override ด้วย ${user}`, '403', String(r.status())));
      const after = await rowByItemRev(R1);
      lines.push(S('สถานะแถว r1 หลังเรียก', 'OK', after.status));
      await showSummary(page, `TC-G8-${n} · ${user} แก้ผลไม่ได้`, lines);
      expect(r.status()).toBe(403);
      expect(after.status).toBe('OK');
    });
  }

  test('TC-G8-8 แก้ซ้ำแล้วสถานะเดิมยังเป็นค่าที่ระบบตัดสิน', async ({ page }) => {
    await prepG8();
    await login(page, 'reviewer1');
    await page.goto('/results');
    const lines: SummaryLine[] = [];
    for (const next of ['WARN', 'ALERT', 'OK']) {
      expect(await uiOverride(page, R1, next, REASON_OK)).toBe(200);
      await expect(resultRow(page, R1)).toHaveAttribute('data-status', next);
      const d = await readDataAttrs(resultRow(page, R1));
      await mark(resultRow(page, R1));
      lines.push(S(`หลังแก้เป็น ${next}: original-status`, 'OK', d['original-status']));
      expect.soft(d['original-status']).toBe('OK');
      await page.waitForTimeout(800);
    }
    const api = await rowByItemRev(R1);
    const ov = JSON.stringify(api.override ?? {});
    lines.push(S('override ล่าสุด: ผู้แก้ reviewer1', 'true', String(ov.includes('reviewer1'))));
    lines.push(S('override ล่าสุด: สถานะก่อนแก้ ALERT', 'true', String(ov.includes('ALERT'))));
    expect.soft(ov).toContain('reviewer1');
    expect.soft(ov).toContain('ALERT');
    expect.soft(api.originalStatus).toBe('OK');
    await showSummary(page, 'TC-G8-8 · แก้ซ้ำ 3 รอบ', lines, 2500);
  });

  test('TC-G8-9 แก้รายการ ERROR ได้', async ({ page }) => {
    const st = await apiLogin('staff1');
    await resetSystem(st, false);
    const f = 'c5_b0_t0_poison.jpg';
    expect((await submitAPI(st, [ensureFixtureFile(G8, f)])).status).toBe(201);
    await waitFinal(st, [f], 90_000);
    await st.dispose();
    await login(page, 'reviewer1');
    await page.goto('/results');
    const before = await readRow(page, f);
    expect(before['status']).toBe('ERROR');
    const code = await uiOverride(page, f, 'OK', REASON_OK);
    await expect(resultRow(page, f)).toHaveAttribute('data-status', 'OK');
    const d = await readDataAttrs(resultRow(page, f));
    await mark(resultRow(page, f));
    const pass = code === 200 && d['status'] === 'OK' && d['original-status'] === 'ERROR';
    await banner(page, `TC-G8-9 · ERROR → ${d['status']} (เดิม ${d['original-status']}) · API ${code} · ${pass ? 'PASS' : 'FAIL'}`, pass);
    await page.waitForTimeout(2000);
    expect(code).toBe(200);
    expect(d['original-status']).toBe('ERROR');
  });

  test('TC-G8-10 แก้รายการที่ยังไม่สุดท้าย / ค่าใหม่ไม่อนุญาต → 400', async ({ page, request }) => {
    const rev = await apiLogin('reviewer1');
    const st = await apiLogin('staff1');
    try {
      await resetSystem(st, false);
      await pauseDispatcher(request);
      const q1 = 'c5_b0_t0_q1.jpg';
      expect((await submitAPI(st, [ensureFixtureFile(G8, q1)])).status).toBe(201);
      const queued = await rowByItem(rev, q1);
      const a = await override(rev, queued.id, 'WARN', REASON_OK);
      const stillQueued = await rowByItem(rev, q1);
      await resumeDispatcher(request);
      // เตรียมร่วม (สลับเป็น r1) แล้ว (ข) (ค)
      const r = await submitAPI(st, [ensureFixtureFile(G8, R1)]);
      expect(r.status).toBe(201);
      const r1 = (await waitFinal(rev, [R1, q1])).get(R1)!;
      const b = await override(rev, r1.id, 'ERROR', REASON_OK);
      const c = await override(rev, r1.id, 'QUEUED', REASON_OK);
      const after = await rowByItem(rev, R1);
      await login(page, 'reviewer1');
      await showSummary(page, 'TC-G8-10 · ค่าที่ไม่อนุญาต / ยังไม่สุดท้าย', [
        S('(ก) QUEUED → WARN', '400', String(a.status)),
        S('(ก) สถานะหลังเรียก', 'QUEUED', stillQueued.status),
        S('(ข) r1 → ERROR', '400', String(b.status)),
        S('(ค) r1 → QUEUED', '400', String(c.status)),
        S('r1 หลังเรียก', 'OK', after.status),
      ], 3500);
      expect(a.status).toBe(400);
      expect(stillQueued.status).toBe('QUEUED');
      expect(b.status).toBe(400);
      expect(c.status).toBe(400);
      expect(after.status).toBe('OK');
    } finally {
      await rev.dispose();
      await st.dispose();
    }
  });
});

// ═════════════════════ G9 · G10 · G11 รายงาน ═════════════════════
const GR = 'ops_report';

async function reportRow(page: Page, unit: string): Promise<Record<string, string>> {
  const row = page.locator(`[data-testid="report-row"][data-unit="${unit}"]`);
  await expect(row).toHaveCount(1);
  await mark(row);
  return readDataAttrs(row);
}

interface RepCase { id: string; title: string; counts: Partial<Record<'OK' | 'WARN' | 'ALERT' | 'INVALID' | 'ERROR', number>>; rate: string; alert: 'red' | 'none'; total: number; extra?: Record<string, string> }
const REPORT_CASES: RepCase[] = [
  { id: 'TC-G9-1', title: 'ตัวหาร 0 → NA', counts: { INVALID: 2 }, rate: 'NA', alert: 'none', total: 2, extra: { 'n-invalid': '2' } },
  { id: 'TC-G9-2', title: 'ปัดครึ่งขึ้น 6.25 → 6.3', counts: { OK: 1, WARN: 15 }, rate: '6.3', alert: 'red', total: 16 },
  { id: 'TC-G9-3', title: 'ปัดครึ่งขึ้น 71.25 → 71.3', counts: { OK: 57, WARN: 20, ALERT: 3 }, rate: '71.3', alert: 'none', total: 80 },
  { id: 'TC-G10-1', title: 'ต่ำกว่าเกณฑ์ 0.1 → แดง (69.9)', counts: { OK: 51, WARN: 20, ALERT: 2 }, rate: '69.9', alert: 'red', total: 73 },
  { id: 'TC-G10-2', title: 'เท่ากับเกณฑ์ → ไม่แดง (70.0)', counts: { OK: 7, WARN: 3 }, rate: '70.0', alert: 'none', total: 10 },
  { id: 'TC-G10-3', title: 'สูงกว่าเกณฑ์ 0.1 → ไม่แดง (70.1)', counts: { OK: 47, WARN: 18, ALERT: 2 }, rate: '70.1', alert: 'none', total: 67 },
  { id: 'TC-G9-4', title: 'ไม่นับ INVALID ERROR ในตัวหาร', counts: { OK: 7, WARN: 3, INVALID: 5, ERROR: 1 }, rate: '70.0', alert: 'none', total: 16, extra: { 'n-invalid': '5', 'n-error': '1' } },
];

test.describe.serial('G9 G10 รายงาน', () => {
  for (const c of REPORT_CASES) {
    test(`${c.id} ${c.title}`, async ({ page, request }) => {
      await resetSystem(request, false);
      await seed('staff1', c.counts, '', GR);
      await login(page, 'reviewer1');
      await page.goto('/report');
      const d = await reportRow(page, 'U1');
      const pass = d['ok-rate'] === c.rate && d['alert'] === c.alert && d['total'] === String(c.total) && Object.entries(c.extra ?? {}).every(([k, v]) => d[k] === v);
      await banner(page, `${c.id} · ok-rate ${d['ok-rate']} (คาด ${c.rate}) · alert ${d['alert']} · total ${d['total']} · ${pass ? 'PASS' : 'FAIL'}`, pass);
      await page.waitForTimeout(2500);
      expect.soft(d['ok-rate'], 'data-ok-rate').toBe(c.rate);
      expect.soft(d['alert'], 'data-alert').toBe(c.alert);
      expect.soft(d['total'], 'data-total').toBe(String(c.total));
      for (const [k, v] of Object.entries(c.extra ?? {})) expect.soft(d[k], `data-${k}`).toBe(v);
      for (const k of ['ok', 'warn', 'alert', 'invalid', 'error'] as const) {
        expect.soft(d[`n-${k}`], `data-n-${k}`).toBe(String(c.counts[k.toUpperCase() as 'OK'] ?? 0));
      }
    });
  }

  for (const [id, to, rate, alert, nOk, nWarn, nInvalid, title] of [
    ['TC-G9-5', 'WARN', '60.0', 'red', '6', '4', '0', 'แก้ OK → WARN แล้วอัตราลด'],
    ['TC-G9-6', 'INVALID', '77.8', 'none', '7', '2', '1', 'แก้ WARN → INVALID ออกจากตัวหาร'],
  ] as const) {
    test(`${id} ใช้สถานะหลังแก้ผล · ${title}`, async ({ page, request }) => {
      await resetSystem(request, false);
      const names = await seed('staff1', { OK: 7, WARN: 3 }, '', GR);
      await login(page, 'reviewer1');
      await page.goto('/report');
      const before = await reportRow(page, 'U1');
      expect(before['ok-rate']).toBe('70.0');
      expect(before['alert']).toBe('none');
      await page.waitForTimeout(1200);
      const item = id === 'TC-G9-5' ? names.find((n) => /_o001/.test(n))! : names.find((n) => /_w001/.test(n))!;
      await page.goto('/results');
      expect(await uiOverride(page, item, to, REASON_OK)).toBe(200);
      await expect(resultRow(page, item)).toHaveAttribute('data-status', to);
      await page.goto('/report');
      const after = await reportRow(page, 'U1');
      const pass = after['ok-rate'] === rate && after['alert'] === alert && after['total'] === '10';
      await banner(page, `${id} · ก่อน 70.0 → หลัง ${after['ok-rate']} (คาด ${rate}) · ${after['alert']} · ${pass ? 'PASS' : 'FAIL'}`, pass);
      await page.waitForTimeout(2500);
      expect.soft(after['ok-rate']).toBe(rate);
      expect.soft(after['alert']).toBe(alert);
      expect.soft(after['total']).toBe('10');
      expect.soft(after['n-ok']).toBe(nOk);
      expect.soft(after['n-warn']).toBe(nWarn);
      expect.soft(after['n-invalid']).toBe(nInvalid);
    });
  }

  async function seedTwoUnits() {
    const req = await apiLogin('reviewer1');
    await resetSystem(req, false);
    await req.dispose();
    await seed('staff1', { OK: 7, WARN: 3 }, '', GR);
    await seed('staff2', { OK: 1, WARN: 15 }, 'u2', GR);
  }

  test('TC-G9-7 แยกหน่วยงาน', async ({ page }) => {
    await seedTwoUnits();
    await login(page, 'reviewer1');
    await page.goto('/report');
    await expect(page.getByTestId('report-row')).toHaveCount(2);
    const u1 = await reportRow(page, 'U1');
    const u2 = await reportRow(page, 'U2');
    const pass = u1['ok-rate'] === '70.0' && u1['alert'] === 'none' && u1['total'] === '10' && u2['ok-rate'] === '6.3' && u2['alert'] === 'red' && u2['total'] === '16';
    await banner(page, `TC-G9-7 · U1 ${u1['ok-rate']}/${u1['alert']}/${u1['total']} · U2 ${u2['ok-rate']}/${u2['alert']}/${u2['total']} · ${pass ? 'PASS' : 'FAIL'}`, pass);
    await page.waitForTimeout(2500);
    expect.soft(u1['ok-rate']).toBe('70.0');
    expect.soft(u1['alert']).toBe('none');
    expect.soft(u1['total']).toBe('10');
    expect.soft(u2['ok-rate']).toBe('6.3');
    expect.soft(u2['alert']).toBe('red');
    expect.soft(u2['total']).toBe('16');
  });

  test('TC-G9-9 วันของรายงานตามเวลา Asia/Bangkok', async ({ page, request }) => {
    await resetSystem(request, false);
    await seed('staff1', { OK: 7, WARN: 3 }, '', GR);
    await login(page, 'reviewer1');
    await page.goto('/report');
    const today = todayBkk();
    const yesterday = todayBkk(-1);
    const def = await page.getByTestId('report-date').inputValue();
    await expect(page.getByTestId('report-row')).toHaveCount(2);
    const t0 = await reportRow(page, 'U1');
    await page.getByTestId('report-date').fill(yesterday);
    await expect(page.locator('[data-testid="report-row"][data-unit="U1"]')).toHaveAttribute('data-total', '0');
    const y1 = await reportRow(page, 'U1');
    const y2 = await reportRow(page, 'U2');
    await page.waitForTimeout(1000);
    await page.getByTestId('report-date').fill(today);
    await expect(page.locator('[data-testid="report-row"][data-unit="U1"]')).toHaveAttribute('data-total', '10');
    const t1 = await reportRow(page, 'U1');
    await banner(page, `TC-G9-9 · ค่าเริ่มต้น ${def} (คาด ${today}) · เมื่อวาน total ${y1['total']}/${y2['total']} · วันนี้ total ${t1['total']}`, def === today);
    await page.waitForTimeout(2000);
    expect.soft(def, 'ค่าเริ่มต้น report-date').toBe(today);
    expect.soft(t0['total']).toBe('10');
    expect.soft(y1['total']).toBe('0');
    expect.soft(y2['total']).toBe('0');
    expect.soft(y1['ok-rate']).toBe('NA');
    expect.soft(y1['alert']).toBe('none');
    expect.soft(t1['total']).toBe('10');
  });

  const csvCompare = async (page: Page, expectedCsv: string[], title: string, id: string) => {
    const units = ['U1', 'U2'];
    const rows: Record<string, string>[] = [];
    for (const u of units) rows.push(await reportRow(page, u));
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('report-export-csv').click()]);
    // สคริปต์ผิด (แก้ใน T11): dl.path() ถูก cancel (race) ถ้าอ่านก่อนดาวน์โหลดเสร็จ → รอ dl.failure() แล้ว saveAs ลง /tmp
    const saved = `/tmp/rc-${id}-${Date.now()}.csv`;
    expect(await dl.failure(), 'download failure').toBeNull(); // รอให้ดาวน์โหลดเสร็จก่อนอ่านไฟล์
    await dl.saveAs(saved);
    const text = fs.readFileSync(saved, 'utf8');
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
    const parsed = parseCsv(text);
    const lineSummary: SummaryLine[] = [S('บรรทัดแรก (หัวคอลัมน์)', CSV_HEADER, lines[0] ?? '')];
    expectedCsv.forEach((e, i) => lineSummary.push(S(`บรรทัด ${i + 2}`, e, lines[i + 1] ?? '')));
    units.forEach((u, i) => {
      const p = parsed.find((r) => r[1] === u) ?? [];
      const d = rows[i];
      const cmp = [d['total'], d['n-ok'], d['n-warn'], d['n-alert'], d['n-invalid'], d['n-error'], d['ok-rate']].join(',');
      lineSummary.push(S(`CSV ${u} เทียบ report-row`, cmp, p.slice(2).join(',')));
    });
    await showSummary(page, `${id} · ${title}`, lineSummary, 3500);
    expect(lines[0]).toBe(CSV_HEADER);
    expect(lines.slice(1)).toEqual(expectedCsv);
    units.forEach((u, i) => {
      const p = parsed.find((r) => r[1] === u)!;
      const d = rows[i];
      expect.soft(p.slice(2)).toEqual([d['total'], d['n-ok'], d['n-warn'], d['n-alert'], d['n-invalid'], d['n-error'], d['ok-rate']]);
    });
  };

  test('TC-G11-1 CSV คอลัมน์และตัวเลขตรง report-row', async ({ page }) => {
    await seedTwoUnits();
    await login(page, 'reviewer1');
    await page.goto('/report');
    await expect(page.locator('[data-testid="report-row"][data-unit="U2"]')).toHaveAttribute('data-total', '16');
    const t = todayBkk();
    await csvCompare(page, [`${t},U1,10,7,3,0,0,0,70.0`, `${t},U2,16,1,15,0,0,0,6.3`], 'CSV เทียบ report-row', 'TC-G11-1');
  });

  test('TC-G11-2 CSV เมื่อไม่มีรายการ', async ({ page, request }) => {
    await resetSystem(request);
    await login(page, 'reviewer1');
    await page.goto('/report');
    await expect(page.getByTestId('report-row')).toHaveCount(2);
    const t = todayBkk();
    for (const u of ['U1', 'U2']) expect((await reportRow(page, u))['ok-rate']).toBe('NA');
    await csvCompare(page, [`${t},U1,0,0,0,0,0,0,NA`, `${t},U2,0,0,0,0,0,0,NA`], 'CSV ไม่มีข้อมูล', 'TC-G11-2');
  });
});

// ═════════════════════ G12 · สิทธิ์ ═════════════════════
const GP = 'ops_perm';
const X1 = 'c5_b0_t0_x1.jpg';
const X2 = 'c5_b0_t0_x2.jpg';
const ROUTE_OK = (u: string) => !u.includes('/telemetry') && !u.includes('/submit') && !u.includes('/report') && !u.includes('/results');

/** เปิดหน้า แล้วคืน 'redirect:/login' หรือ 'http:<status>' หรือ 'open' */
async function visit(page: Page, p: string): Promise<string> {
  const resp = await page.goto(p);
  await page.waitForTimeout(1200);
  const path = new URL(page.url()).pathname;
  if (path.startsWith('/login') && !p.startsWith('/login')) return 'redirect:/login';
  if (resp && resp.status() === 403) return 'http:403';
  return path.startsWith(p) ? 'open' : `redirect:${path}`;
}
const denied = (s: string) => s === 'redirect:/login' || s === 'http:403';

test.describe.serial('G12 สิทธิ์', () => {
  async function prepX() {
    const s1 = await apiLogin('staff1');
    const s2 = await apiLogin('staff2');
    await resetSystem(s1, false);
    expect((await submitAPI(s1, [ensureFixtureFile(GP, X1)])).status).toBe(201);
    expect((await submitAPI(s2, [ensureFixtureFile(GP, X2)])).status).toBe(201);
    const m = await waitFinal(s1, [X1]);
    await waitFinal(s2, [X2]);
    await s1.dispose();
    await s2.dispose();
    return m.get(X1)!;
  }

  test('TC-G12-1 staff2 ไม่เห็นรายการของ U1', async ({ page }) => {
    const x1 = await prepX();
    await login(page, 'staff2');
    await page.goto('/results');
    await expect(page.getByTestId('result-row').first()).toBeVisible();
    const items = await page.getByTestId('result-row').evaluateAll((els) => els.map((e) => [e.getAttribute('data-item'), e.getAttribute('data-unit')]));
    const api = await fetchResults(page.request);
    const img = await page.request.get(`${BASE}/api/results/${x1.id}/image`);
    await showSummary(page, 'TC-G12-1 · staff2', [
      S('แถวบน /results', `${X2} (U2)`, items.map((i) => `${i[0]} (${i[1]})`).join(', ')),
      S('API มีรายการ U1', '0', String(api.filter((r) => r.unit === 'U1').length)),
      S('ภาพของ x1 ด้วย staff2', '403', String(img.status())),
    ], 3500);
    expect(items).toEqual([[X2, 'U2']]);
    expect(api.filter((r) => r.unit === 'U1')).toHaveLength(0);
    expect(img.status()).toBe(403);
  });

  test('TC-G12-2 reviewer1 เห็นทุกหน่วยงาน', async ({ page }) => {
    await prepX();
    await login(page, 'reviewer1');
    await page.goto('/results');
    await expect(page.getByTestId('result-row')).toHaveCount(2);
    const units = await page.getByTestId('result-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-unit')).sort());
    const btns = await page.getByTestId('override-open').count();
    await banner(page, `TC-G12-2 · แถว ${units.join(',')} · override-open ${btns} ปุ่ม · ${units.join() === 'U1,U2' && btns === 2 ? 'PASS' : 'FAIL'}`, units.join() === 'U1,U2' && btns === 2);
    await page.waitForTimeout(2500);
    expect(units).toEqual(['U1', 'U2']);
    expect(btns).toBe(2);
  });

  test('TC-G12-3 admin1 ส่งงานไม่ได้', async ({ page, request }) => {
    await resetSystem(request);
    await login(page, 'admin1');
    const v = await visit(page, '/submit');
    const f = ensureFixtureFile(GP, 'c5_b0_t0.jpg');
    const r = await submitAPI(page.request, [f]);
    const rev = await apiLogin('reviewer1');
    const n = await countResults(rev);
    await rev.dispose();
    await showSummary(page, 'TC-G12-3 · admin1 ส่งงาน', [
      S('เปิด /submit', 'redirect:/login หรือ http:403', v, denied(v)),
      S('POST /api/batches', '403', String(r.status)),
      S('P-COUNT', '0', String(n)),
    ]);
    expect(denied(v)).toBe(true);
    expect(r.status).toBe(403);
    expect(n).toBe(0);
  });

  test('TC-G12-4 admin1 แก้ผลไม่ได้และไม่เห็น /results', async ({ page }) => {
    const x1 = await prepX();
    await login(page, 'admin1');
    const v = await visit(page, '/results');
    const list = await page.request.get(`${BASE}/api/results`);
    const ov = await page.request.post(`${BASE}/api/results/${x1.id}/override`, { data: { status: 'WARN', reason: REASON_OK } });
    await showSummary(page, 'TC-G12-4 · admin1', [
      S('เปิด /results', 'redirect:/login หรือ http:403', v, denied(v)),
      S('GET /api/results', '403', String(list.status())),
      S('POST override', '403', String(ov.status())),
    ]);
    expect(denied(v)).toBe(true);
    expect(list.status()).toBe(403);
    expect(ov.status()).toBe(403);
  });

  test('TC-G12-5 staff1 เปิด /telemetry ไม่ได้', async ({ page, request }) => {
    await resetSystem(request, false);
    await login(page, 'staff1');
    const v = await visit(page, '/telemetry');
    const pend = await page.getByTestId('telemetry-pending').count();
    const api = await page.request.get(`${BASE}/api/telemetry`);
    await showSummary(page, 'TC-G12-5 · staff1 /telemetry', [
      S('เปิด /telemetry', 'redirect:/login หรือ http:403', v, denied(v)),
      S('GET /api/telemetry', '403', String(api.status())),
      S('telemetry-pending บนหน้า', '0', String(pend)),
    ]);
    expect(denied(v)).toBe(true);
    expect(api.status()).toBe(403);
    expect(pend).toBe(0);
  });

  test('TC-G12-6 staff1 เปิดรายงาน/CSV ไม่ได้', async ({ page, request }) => {
    await resetSystem(request, false);
    await login(page, 'staff1');
    const v = await visit(page, '/report');
    const d = todayBkk();
    const a = await page.request.get(`${BASE}/api/report?date=${d}`);
    const c = await page.request.get(`${BASE}/api/report/csv?date=${d}`);
    await showSummary(page, 'TC-G12-6 · staff1 /report', [
      S('เปิด /report', 'redirect:/login หรือ http:403', v, denied(v)),
      S('GET /api/report', '403', String(a.status())),
      S('GET /api/report/csv', '403', String(c.status())),
    ]);
    expect(denied(v)).toBe(true);
    expect(a.status()).toBe(403);
    expect(c.status()).toBe(403);
  });

  test('TC-G12-7 reviewer1 ส่งงานไม่ได้', async ({ page, request }) => {
    await resetSystem(request, false);
    await login(page, 'reviewer1');
    const v = await visit(page, '/submit');
    const r = await submitAPI(page.request, [ensureFixtureFile(GP, 'c5_b0_t0.jpg')]);
    const n = await countResults(page.request);
    await showSummary(page, 'TC-G12-7 · reviewer1 ส่งงาน', [
      S('เปิด /submit', 'redirect:/login หรือ http:403', v, denied(v)),
      S('POST /api/batches', '403', String(r.status)),
      S('P-COUNT', '0', String(n)),
    ]);
    expect(denied(v)).toBe(true);
    expect(r.status).toBe(403);
    expect(n).toBe(0);
  });

  test('TC-G12-8 ล็อกอินครบ 4 บัญชีและหน้าหลักตามบทบาท', async ({ page, request }) => {
    test.setTimeout(120_000);
    await resetSystem(request, false);
    const exp: Record<User, { home: string; role: string; unit: string | null }> = {
      staff1: { home: '/submit', role: 'staff', unit: 'U1' },
      staff2: { home: '/submit', role: 'staff', unit: 'U2' },
      reviewer1: { home: '/results', role: 'reviewer', unit: null },
      admin1: { home: '/telemetry', role: 'admin', unit: null },
    };
    const lines: SummaryLine[] = [];
    for (const u of Object.keys(exp) as User[]) {
      await login(page, u);
      const path = new URL(page.url()).pathname;
      const me = await page.request.get(`${BASE}/api/auth/me`);
      const j = await me.json();
      lines.push(S(`${u} → หน้าหลัก`, exp[u].home, path));
      lines.push(S(`${u} /api/auth/me`, `200 ${exp[u].role} ${exp[u].unit ?? '-'}`, `${me.status()} ${j.role} ${j.unit ?? '-'}`));
      expect.soft(path).toBe(exp[u].home);
      expect.soft(me.status()).toBe(200);
      expect.soft(j.role).toBe(exp[u].role);
      expect.soft(j.unit ?? null).toBe(exp[u].unit);
      await page.request.post(`${BASE}/api/auth/logout`);
      await page.context().clearCookies();
    }
    await showSummary(page, 'TC-G12-8 · ล็อกอิน 4 บัญชี', lines, 3500);
  });

  test('TC-G12-9 รหัสผิดเข้าไม่ได้', async ({ page }) => {
    await page.goto('/login');
    await page.getByTestId('login-username').fill('staff1');
    await page.getByTestId('login-password').fill('wrong-pass');
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('login-error')).toBeVisible();
    const me = await page.request.get(`${BASE}/api/auth/me`);
    const path = new URL(page.url()).pathname;
    await banner(page, `TC-G12-9 · login-error แสดง · URL ${path} · /api/auth/me ${me.status()} (คาด 401)`, path === '/login' && me.status() === 401);
    await page.waitForTimeout(2000);
    expect(path).toBe('/login');
    expect(me.status()).toBe(401);
  });

  test('TC-G12-10 ไม่ล็อกอิน', async ({ page }) => {
    const lines: SummaryLine[] = [];
    for (const p of ['/results', '/submit', '/report', '/telemetry']) {
      const v = await visit(page, p);
      lines.push(S(`เปิด ${p}`, 'redirect:/login', v));
      expect.soft(v).toBe('redirect:/login');
    }
    const api = await page.request.get(`${BASE}/api/results`);
    lines.push(S('GET /api/results', '401', String(api.status())));
    await showSummary(page, 'TC-G12-10 · ไม่ล็อกอิน', lines);
    expect(api.status()).toBe(401);
  });

  test('TC-G12-11 ออกจากระบบแล้ว session ใช้ไม่ได้', async ({ page, request, browser }) => {
    await resetSystem(request, false);
    await login(page, 'staff1');
    const cookies = await page.context().cookies();
    const out = await page.request.post(`${BASE}/api/auth/logout`);
    const cleared = (await page.context().cookies()).filter((c) => c.name === 'rc_session' && c.value).length;
    // session เดิมในเบราว์เซอร์เดียวกัน (cookie ถูกล้าง)
    const me = await page.request.get(`${BASE}/api/auth/me`);
    const res = await page.request.get(`${BASE}/api/results`);
    const v = await visit(page, '/results');
    // สังเกต (ไม่ตัดสิน): เล่นซ้ำ cookie ที่ลงลายเซ็นเดิม — FR-01 ระบุเซสชันเป็น cookie ลงลายเซ็น (stateless)
    const ctx = await browser.newContext({ baseURL: BASE });
    await ctx.addCookies(cookies);
    const replay = (await ctx.request.get('/api/auth/me')).status();
    await ctx.close();
    await showSummary(page, 'TC-G12-11 · logout', [
      S('POST logout', '2xx', String(out.status()), out.status() < 300),
      S('cookie rc_session หลัง logout', '0 (ถูกล้าง)', String(cleared)),
      S('GET /api/auth/me หลัง logout', '401', String(me.status())),
      S('GET /api/results หลัง logout', '401', String(res.status())),
      S('เปิด /results', 'redirect:/login', v),
      S('(สังเกต) เล่นซ้ำ cookie เดิมที่ลงลายเซ็น', 'ไม่ตัดสิน', String(replay), true),
    ], 4000);
    console.log(`NOTE TC-G12-11: replaying the old signed cookie after logout → /api/auth/me ${replay}`);
    expect(out.status()).toBeLessThan(300);
    expect(cleared).toBe(0);
    expect(me.status()).toBe(401);
    expect(res.status()).toBe(401);
    expect(v).toBe('redirect:/login');
  });
});

// ═════════════════════ telemetry · NGINX ═════════════════════
test.describe.serial('Telemetry · NGINX', () => {
  test('TC-TEL-1 /telemetry เริ่มต้นและนับ pending', async ({ page, request }) => {
    await resetSystem(request, false);
    const st = await apiLogin('staff1');
    const normal = ['c5_b0_t0_t1.jpg', 'c5_b0_t0_t2.jpg', 'c5_b0_t0_t3.jpg'].map((n) => ensureFixtureFile('ops_tel', n));
    const urgent = ['c5_b0_t0_tu1.jpg', 'c5_b0_t0_tu2.jpg'].map((n) => ensureFixtureFile('ops_tel', n));
    await login(page, 'admin1');
    await page.goto('/telemetry');
    await expect(page.getByTestId('upstream-row')).toHaveCount(2);
    const ups0 = await readUpstreams(page);
    const p0 = await readPending(page);
    await pauseDispatcher(request);
    expect((await submitAPI(st, normal)).status).toBe(201);
    expect((await submitAPI(st, urgent, { urgent: true })).status).toBe(201);
    await page.waitForTimeout(2000);
    await page.reload();
    await expect(page.getByTestId('upstream-row')).toHaveCount(2);
    const p1 = await readPending(page);
    await banner(page, `TC-TEL-1 · pending ก่อน ${p0} · หลังส่ง (หยุด Dispatcher) ${p1} (คาด 3)`, p1 === 3);
    await page.waitForTimeout(1500);
    await resumeDispatcher(request);
    await expect.poll(async () => { await page.reload(); return readPending(page); }, { timeout: 12_000, intervals: [1000] }).toBe(0);
    const p2 = await readPending(page);
    await banner(page, `TC-TEL-1 · pending ${p0} → ${p1} → ${p2} · PASS`, true);
    await page.waitForTimeout(1500);
    await st.dispose();
    expect(ups0).toHaveLength(2);
    ups0.forEach((u) => { expect(u.count).toBe(0); expect(u.upstream).not.toBe(''); });
    expect(p0).toBe(0);
    expect(p1).toBe(3);
    expect(p2).toBe(0);
  });

  let lbState: { rows: ApiRow[]; lines: ReturnType<typeof logLinesSince> } | null = null;
  test('TC-LB-1 ส่ง 30 รายการ กระจาย 2 upstream + nginx log', async ({ page, request }) => {
    await resetSystem(request, false);
    const names = Array.from({ length: 30 }, (_, i) => `c5_b0_t0_v${String(i + 1).padStart(2, '0')}.jpg`);
    const files = names.map((n) => ensureFixtureFile('ops_lb', n));
    const before = logLineCount();
    await login(page, 'staff1');
    const t0 = Date.now();
    const sub = await submitUI(page, files);
    expect(sub.status, JSON.stringify(sub.body)).toBe(201);
    const byItem = await waitFinal(page.request, names, 60_000);
    const secs = (Date.now() - t0) / 1000;
    const rows = [...byItem.values()];
    await page.context().clearCookies();
    await login(page, 'admin1');
    await page.goto('/telemetry');
    await expect(page.getByTestId('upstream-row')).toHaveCount(2);
    const ups = await readUpstreams(page);
    const lines = logLinesSince(before);
    const addrs = [...new Set(lines.map((l) => l.upstreamAddr))].sort();
    const total = ups.reduce((a, u) => a + u.count, 0);
    const lb: SummaryLine[] = [
      S('เวลาจนครบ 30 รายการ (วินาที)', '≤ 60', secs.toFixed(1), secs <= 60),
      S('upstream-row', '2', String(ups.length)),
      S('data-count ทั้งคู่ > 0', 'true', String(ups.every((u) => u.count > 0)), ups.every((u) => u.count > 0)),
      S('ผลรวม data-count', '≥ 30', String(total), total >= 30),
      S('data-state ทั้งคู่', 'up,up', ups.map((u) => u.state).join(',')),
      S('$upstream_addr ต่างกันใน log ใหม่', '2 ค่า', `${addrs.length} ค่า: ${addrs.join(' · ')}`, addrs.length === 2),
      S('ที่อยู่ใน log = data-upstream', ups.map((u) => u.upstream).sort().join(' · '), addrs.join(' · ')),
    ];
    await showSummary(page, `TC-LB-1 · ${nginxLogPath().split('/').slice(-3).join('/')} (+${lines.length} บรรทัด)`, lb, 4000);
    expect.soft(secs).toBeLessThanOrEqual(60);
    expect(ups).toHaveLength(2);
    ups.forEach((u) => { expect.soft(u.count, `count ${u.upstream}`).toBeGreaterThan(0); expect.soft(u.state).toBe('up'); expect.soft(u.upstream).not.toBe(''); });
    expect.soft(total).toBeGreaterThanOrEqual(30);
    expect(addrs).toHaveLength(2);
    expect(addrs).toEqual(ups.map((u) => u.upstream).sort());

    lbState = { rows, lines };
  });

  test('TC-NGX-1 ตรวจย้อนได้: request-id / upstream ตรงกับ nginx log (ต่อจาก TC-LB-1)', async ({ page }) => {
    expect(lbState, 'ต้องรัน TC-LB-1 ก่อน').toBeTruthy();
    const { rows, lines } = lbState!;
    await login(page, 'staff1');
    await page.goto('/results');
    await expect(page.getByTestId('result-row')).toHaveCount(30);
    const byReq = new Map(lines.map((l) => [l.requestId, l]));
    const ngx: SummaryLine[] = [];
    const bad9 = lines.filter((l) => l.fields !== 9 || l.tag !== 'hw-32a-2cab5t' || l.uri !== '/v1/detect' || l.status !== '200');
    ngx.push(S('บรรทัดใหม่ที่ไม่ใช่ 9 ช่อง/ป้าย/uri/200', '0', String(bad9.length)));
    let mismatch = 0;
    for (const r of rows) {
      const l = r.requestId ? byReq.get(r.requestId) : undefined;
      const ok = !!l && l.upstreamAddr === r.upstream;
      if (!ok) mismatch++;
    }
    const dup = lines.length - byReq.size;
    ngx.push(S('แถวที่ request-id/upstream ไม่ตรงกับ log', '0', String(mismatch)));
    ngx.push(S('request-id ซ้ำในบรรทัดใหม่', '0', String(dup)));
    ngx.push(S('แถวผลทั้งหมด', '30', String(rows.length)));
    await showSummary(page, 'TC-NGX-1 · เทียบ 30 แถวกับ nginx_access.log', ngx, 4000);
    expect.soft(bad9, JSON.stringify(bad9.slice(0, 2))).toHaveLength(0);
    expect(rows).toHaveLength(30);
    expect(mismatch, 'request-id/upstream ตรงกับ log').toBe(0);
    expect(dup).toBe(0);
  });
});

// ═════════════════════ failover: หยุด mock-ai-1 (ชุดสุดท้าย) ═════════════════════
test.describe.serial('Failover mock-ai-1', () => {
  test.afterAll(() => {
    try { stack('start-mock1'); } catch { /* ignore */ }
  });

  test('TC-FO-1 หยุด mock-ai-1 แล้วงานยังเสร็จ (20 รายการไม่เป็น ERROR)', async ({ page, request }) => {
    test.setTimeout(240_000);
    await resetSystem(request, false);
    stack('stop-mock1');
    await new Promise((r) => setTimeout(r, 10_000));
    const names = Array.from({ length: 20 }, (_, i) => `c5_b0_t0_f${String(i + 1).padStart(2, '0')}.jpg`);
    await login(page, 'staff1');
    const sub = await submitUI(page, names.map((n) => ensureFixtureFile('ops_fo', n)));
    expect(sub.status, JSON.stringify(sub.body)).toBe(201);
    const m = await waitFinal(page.request, names, 90_000);
    const rows = [...m.values()];
    await page.goto('/results');
    for (const n of names) await expect(resultRow(page, n)).toHaveCount(1);
    await mark(resultRow(page, names[0]));
    const dist = rows.reduce<Record<string, number>>((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {});
    const ups = [...new Set(rows.map((r) => (r.upstream ?? '').split(',').pop()!.trim()))];
    await showSummary(page, 'TC-FO-1 · mock-ai-1 หยุด · ส่ง 20', [
      S('จำนวนแถว', '20', String(rows.length)),
      S('แถวที่เป็น ERROR', '0', String(dist['ERROR'] ?? 0)),
      S('สถานะที่ได้', 'OK ครบ', JSON.stringify(dist), (dist['OK'] ?? 0) === 20),
      S('upstream ปลายทางของทุกแถว (ท้ายรายการ $upstream_addr)', '1 ที่อยู่ (ตัวที่ยังทำงาน)', ups.join(', '), ups.length === 1),
    ], 4000);
    expect(rows).toHaveLength(20);
    expect(dist['ERROR'] ?? 0).toBe(0);
    expect(dist['OK']).toBe(20);
    expect(ups, 'ทุกแถวมาจาก upstream เดียวที่ยังทำงาน').toHaveLength(1);
  });

  test('TC-FO-2 telemetry ขณะ mock-ai-1 หยุด และหลังเปิดคืน', async ({ page, request }) => {
    test.setTimeout(300_000);
    // ต่อจาก TC-FO-1 (ยังหยุดอยู่) — ส่ง f21–f30 เพื่อให้ได้ count เพิ่ม
    const st = await apiLogin('staff1');
    const extra = Array.from({ length: 10 }, (_, i) => `c5_b0_t0_f${21 + i}.jpg`);
    expect((await submitAPI(st, extra.map((n) => ensureFixtureFile('ops_fo', n)))).status).toBe(201);
    await waitFinal(st, extra, 90_000);
    await login(page, 'admin1');
    await page.goto('/telemetry');
    await expect(page.getByTestId('upstream-row')).toHaveCount(2);
    const down = await readUpstreams(page);
    await page.waitForTimeout(1000);
    const down2 = await readUpstreams(page);

    stack('start-mock1');
    await new Promise((r) => setTimeout(r, 15_000));
    const names = Array.from({ length: 10 }, (_, i) => `c5_b0_t0_g${String(i + 1).padStart(2, '0')}.jpg`);
    expect((await submitAPI(st, names.map((n) => ensureFixtureFile('ops_fo', n)))).status).toBe(201);
    const m = await waitFinal(st, names, 90_000);
    const errs = [...m.values()].filter((r) => r.status === 'ERROR').length;
    await page.reload();
    await expect(page.getByTestId('upstream-row')).toHaveCount(2);
    const after = await readUpstreams(page);
    const h = await health(request);
    await st.dispose();

    const d = down.filter((u) => u.state === 'down');
    const u = down.filter((u) => u.state === 'up');
    const upAfter = after.filter((x) => x.state === 'up');
    await showSummary(page, 'TC-FO-2 · telemetry ขณะหยุด / หลังเปิดคืน', [
      S('ขณะหยุด: แถว down', '1', String(d.length)),
      S('ขณะหยุด: แถว up', '1', String(u.length)),
      S('แถว up: data-count', '≥ 20', String(u[0]?.count ?? '-'), (u[0]?.count ?? 0) >= 20),
      S('แถว down: count ไม่เพิ่มระหว่างหยุด', String(d[0]?.count), String(down2.find((x) => x.upstream === d[0]?.upstream)?.count)),
      S('หลังเปิดคืน: 10 รายการ ERROR', '0', String(errs)),
      S('หลังเปิดคืน: แถว up', '2 (ภายใน 60 วินาที)', `${upAfter.length}`, upAfter.length === 2),
      S('/api/health', '200', String(h.status)),
    ], 4500);
    expect(d, 'แถว down 1 แถวขณะหยุด').toHaveLength(1);
    expect(u).toHaveLength(1);
    expect(u[0].count).toBeGreaterThanOrEqual(20);
    expect(down2.find((x) => x.upstream === d[0].upstream)!.count).toBe(d[0].count);
    expect(errs).toBe(0);
    expect(h.status).toBe(200);
    // สังเกต (ไม่บังคับ): แถวที่เคย down กลับ up ภายใน 60 วินาทีเมื่อมีงานต่อเนื่อง
    if (upAfter.length !== 2) console.log('NOTE: upstream เดิมยัง down หลังเปิดคืน', JSON.stringify(after));
  });
});
