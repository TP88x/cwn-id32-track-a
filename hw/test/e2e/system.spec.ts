/**
 * T11 · TC ระบบที่ยังไม่มีสคริปต์ (TEST-PLAN 3.1 · 3.10): SMOKE-1 · HEALTH-1 · STAMP-1 · DISP-1 · RESET-1 · FLT-1 · IMG-1 · RES-1 · RES-2
 * Run (from app/): npx playwright test -c test/e2e/playwright.config.ts system.spec.ts
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import {
  test, expect, COMMON_USE, BASE, TEST_KEY, resetSystem, login, apiLogin, submitAPI, submitUI, fetchResults, countResults,
  waitFinal, pauseDispatcher, resumeDispatcher, health, resultRow, readDataAttrs, readRow, banner, showSummary, mark,
  type SummaryLine,
} from './helpers';
import { ensureFixtureFile, readUpstreams } from './helpers-ops';

test.use(COMMON_USE);
test.setTimeout(180_000);
const S = (name: string, expected: string, actual: string, pass?: boolean): SummaryLine => ({ name, expected, actual, pass });
const G = 'sys';

test.afterEach(async ({ request }) => {
  await resumeDispatcher(request).catch(() => {});
});

test('TC-SMOKE-1 รายการปกติได้ OK', async ({ page, request }) => {
  await resetSystem(request);
  const f = ensureFixtureFile(G, 'c5_b0_t0.jpg');
  await login(page, 'staff1');
  const r = await submitUI(page, [f]);
  const st = await apiLogin('staff1');
  await waitFinal(st, ['c5_b0_t0.jpg']);
  await st.dispose();
  await page.goto('/results');
  const d = await readRow(page, 'c5_b0_t0.jpg');
  const checks: [string, boolean][] = [
    ['201', r.status === 201], ['status OK', d['status'] === 'OK'], ['original OK', d['original-status'] === 'OK'],
    ['unit U1', d['unit'] === 'U1'], ['urgent false', d['urgent'] === 'false'], ['attempts 1', d['attempts'] === '1'],
    ['seq 1', d['seq'] === '1'], ['upstream', !!d['upstream']], ['request-id', !!d['request-id']],
  ];
  const ok = checks.every((c) => c[1]);
  await banner(page, `TC-SMOKE-1 · ${checks.filter((c) => !c[1]).map((c) => c[0]).join(',') || 'ครบ'} · ${ok ? 'PASS' : 'FAIL'}`, ok);
  await page.waitForTimeout(1500);
  for (const [n, p] of checks) expect.soft(p, n).toBe(true);
});

test('TC-HEALTH-1 /api/health', async ({ page, request }) => {
  const h = await health(request);
  await page.goto('/api/health');
  const txt = await page.locator('body').innerText();
  const pass = h.status === 200 && JSON.parse(h.body).status === 'ok' && txt.includes('ok');
  await banner(page, `TC-HEALTH-1 · ${h.status} ${h.body} · ${pass ? 'PASS' : 'FAIL'}`, pass);
  await page.waitForTimeout(3000);
  expect(h.status).toBe(200);
  expect(JSON.parse(h.body)).toEqual({ status: 'ok' });
});

test('TC-STAMP-1 build-stamp ทุกหน้า', async ({ page, request }) => {
  const plan: [string, string[]][] = [
    ['staff1', ['/submit', '/results']],
    ['reviewer1', ['/results', '/report']],
    ['admin1', ['/telemetry']],
  ];
  const lines: SummaryLine[] = [];
  const check = async (label: string) => {
    const stamp = page.getByTestId('build-stamp');
    await expect(stamp).toHaveCount(1);
    await stamp.scrollIntoViewIfNeeded();
    const t = (await stamp.innerText()).trim();
    const hasTag = t.includes('hw-32a-2cab5t'), hasMock = /mock/.test(t), hasSha = /\b[0-9a-f]{7,12}\b/.test(t);
    const iso = t.match(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/);
    let skew = 'n/a';
    let skewOk = false;
    if (iso) {
      const ms = Date.parse(iso[0].replace(' ', 'T') + 'Z');
      const diff = Math.abs(Date.now() - ms) / 1000;
      skew = diff.toFixed(0) + ' s';
      skewOk = diff <= 120;
    }
    const ok = hasTag && hasMock && hasSha && skewOk;
    lines.push(S(label, 'tag+mock+sha+เวลา≤120s', `${t.slice(0, 70)} (${skew})`, ok));
    expect.soft(ok, `${label}: ${t}`).toBe(true);
  };
  await page.goto('/login');
  await check('/login (ก่อนล็อกอิน)');
  for (const [u, pages] of plan) {
    await login(page, u as any);
    for (const p of pages) {
      await page.goto(p);
      await check(`${u} ${p}`);
      await page.waitForTimeout(500);
    }
    await page.context().clearCookies();
  }
  await showSummary(page, 'TC-STAMP-1 · build-stamp', lines, 4000);
});

test('TC-DISP-1 API หยุด/เปิด Dispatcher', async ({ page, request }) => {
  await resetSystem(request);
  const files = [1, 2, 3].map((i) => ensureFixtureFile(G, `c5_b0_t0_d${i}.jpg`));
  await pauseDispatcher(request);
  await login(page, 'staff1');
  const r = await submitUI(page, files);
  expect(r.status).toBe(201);
  await page.goto('/results');
  await expect(page.getByTestId('result-row')).toHaveCount(3);
  await page.waitForTimeout(5000);
  const held = [];
  for (const i of [1, 2, 3]) held.push(await readDataAttrs(resultRow(page, `c5_b0_t0_d${i}.jpg`)));
  const heldOk = held.every((d) => d['status'] === 'QUEUED' && (d['seq'] ?? '') === '' && d['attempts'] === '0');
  await banner(page, `TC-DISP-1 · หยุด 5 วินาที: ${held.map((d) => d['status']).join(',')} · ${heldOk ? 'PASS' : 'FAIL'}`, heldOk);
  await resumeDispatcher(request);
  const st = await apiLogin('staff1');
  const m = await waitFinal(st, files.map((f) => f.split('/').pop()!));
  await st.dispose();
  await expect(page.locator('[data-testid="result-row"][data-status="OK"]')).toHaveCount(3, { timeout: 10_000 });
  const seqs = [...m.values()].map((x) => Number(x.seq)).sort();
  const noKey = await request.post(`${BASE}/api/test/dispatcher`, { data: { paused: true } });
  const seqOk = seqs.join() === '1,2,3';
  await banner(page, `TC-DISP-1 · หลังเปิด OK ครบ seq ${seqs} · ไม่มี key ${noKey.status()} · ${seqOk && noKey.status() === 403 ? 'PASS' : 'FAIL'}`, seqOk && noKey.status() === 403);
  await page.waitForTimeout(2500);
  expect(heldOk).toBe(true);
  expect(seqOk).toBe(true);
  expect(noKey.status()).toBe(403);
  expect([...m.values()].every((x) => x.status === 'OK')).toBe(true);
});

test('TC-RESET-1 reset และการป้องกัน key', async ({ page, request }) => {
  await resetSystem(request);
  const st = await apiLogin('staff1');
  const rev = await apiLogin('reviewer1');
  const names = [1, 2, 3, 4, 5].map((i) => `c5_b0_t0_z${i}.jpg`);
  expect((await submitAPI(st, names.map((n) => ensureFixtureFile(G, n)))).status).toBe(201);
  await waitFinal(rev, names);
  const noKey = await request.post(`${BASE}/api/test/reset`);
  const badKey = await request.post(`${BASE}/api/test/reset`, { headers: { 'X-Test-Key': 'wrong-key' } });
  const still = await countResults(rev);
  await resetSystem(request);
  const after = await countResults(rev);
  await login(page, 'reviewer1');
  await page.goto('/results');
  await expect(page.getByTestId('result-row')).toHaveCount(0);
  await page.waitForTimeout(800);
  await page.goto('/report');
  const rr = page.getByTestId('report-row');
  await expect(rr).toHaveCount(2);
  const totals = [];
  for (let i = 0; i < 2; i++) totals.push(await rr.nth(i).getAttribute('data-total'));
  await page.waitForTimeout(800);
  await page.context().clearCookies();
  await login(page, 'admin1');
  await page.goto('/telemetry');
  await expect(page.getByTestId('upstream-row')).toHaveCount(2);
  const ups = await readUpstreams(page);
  await page.waitForTimeout(800);
  // รายการแรกหลัง reset ได้ seq 1 · ทุกบัญชียังล็อกอินได้
  const r9 = await submitAPI(st, [ensureFixtureFile(G, 'c5_b0_t0_z9.jpg')]);
  const m = await waitFinal(rev, ['c5_b0_t0_z9.jpg']);
  const seq = m.get('c5_b0_t0_z9.jpg')!.seq;
  const logins: number[] = [];
  for (const u of ['staff1', 'staff2', 'reviewer1', 'admin1']) {
    const c = await apiLogin(u as any);
    logins.push(200);
    await c.dispose();
  }
  await showSummary(page, 'TC-RESET-1', [
    S('reset ไม่มี key', '403', String(noKey.status())),
    S('reset key ผิด', '403', String(badKey.status())),
    S('ข้อมูลยังอยู่', '5', String(still)),
    S('หลัง reset /results', '0', String(after)),
    S('report-row total', '0,0', totals.join(',')),
    S('upstream data-count', '0,0', ups.map((u) => u.count).join(',')),
    S('seq รายการแรกหลัง reset', '1', String(seq)),
    S('ล็อกอินได้ 4 บัญชี', '4', String(logins.length)),
  ], 4000);
  await st.dispose(); await rev.dispose();
  expect(noKey.status()).toBe(403);
  expect(badKey.status()).toBe(403);
  expect(still).toBe(5);
  expect(after).toBe(0);
  expect(totals).toEqual(['0', '0']);
  expect(ups.map((u) => u.count)).toEqual([0, 0]);
  expect(r9.status).toBe(201);
  expect(String(seq)).toBe('1');
});

test('TC-FLT-1 ตัวกรองสถานะ (Should)', async ({ page, request }) => {
  await resetSystem(request);
  const st = await apiLogin('staff1');
  const rev = await apiLogin('reviewer1');
  const f1 = ensureFixtureFile(G, 'c5_b0_t0_f1.jpg'), f2 = ensureFixtureFile(G, 'c16_b0_t0_f2.jpg'), f3 = ensureFixtureFile(G, 'c5_b0_t8_f3.jpg');
  const { ensureImage } = await import('./helpers');
  const f4 = ensureImage({ group: G, name: 'c5_b0_t0_f4_s319.jpg', w: 640, h: 319 });
  expect((await submitAPI(st, [f1, f2, f3, f4])).status).toBe(201);
  const names = ['c5_b0_t0_f1.jpg', 'c16_b0_t0_f2.jpg', 'c5_b0_t8_f3.jpg', 'c5_b0_t0_f4_s319.jpg'];
  await waitFinal(rev, names);
  const r = await rev.get(`${BASE}/api/results?status=WARN`);
  const j = await r.json();
  const rows = Array.isArray(j) ? j : j.rows;
  const apiItems = rows.map((x: any) => x.item);
  await login(page, 'reviewer1');
  await page.goto('/results');
  await expect(page.getByTestId('result-row')).toHaveCount(4);
  // ค้นหาตัวกรองบนหน้า (testid ที่มีคำว่า filter / select สถานะ)
  const cand = page.locator('[data-testid*="filter" i], [data-testid*="status" i]:not([data-testid="result-row"])');
  const nCand = await cand.count();
  let uiNote = 'ไม่พบตัวกรองบนหน้า (Should · ข้อสังเกต)';
  let uiOk = true;
  if (nCand > 0) {
    const el = cand.first();
    const tid = await el.getAttribute('data-testid');
    const tag = await el.evaluate((e) => e.tagName);
    try {
      if (tag === 'SELECT') await el.selectOption('WARN');
      else await el.click();
      await page.waitForTimeout(1200);
      const cnt = await page.getByTestId('result-row').count();
      uiNote = `ตัวกรอง ${tid} → ${cnt} แถว`;
      uiOk = cnt === 1;
    } catch (e) {
      uiNote = `พบ ${tid} แต่ใช้ไม่ได้: ${(e as Error).message.slice(0, 60)}`;
    }
  }
  const counts: Record<string, number> = {};
  for (const x of await fetchResults(rev)) counts[x.status] = (counts[x.status] ?? 0) + 1;
  await showSummary(page, 'TC-FLT-1 · ตัวกรองสถานะ', [
    S('API ?status=WARN', 'c16_b0_t0_f2.jpg', apiItems.join(',')),
    S('จำนวนแยกสถานะ', 'OK1 WARN1 ALERT1 INVALID1', `OK${counts.OK} WARN${counts.WARN} ALERT${counts.ALERT} INVALID${counts.INVALID}`),
    S('ตัวกรองบนหน้า', '1 แถว หรือไม่มี (ข้อสังเกต)', uiNote, uiOk),
  ], 4000);
  console.log('FLT-1 UI note:', uiNote);
  await st.dispose(); await rev.dispose();
  expect(apiItems).toEqual(['c16_b0_t0_f2.jpg']);
  expect(counts).toMatchObject({ OK: 1, WARN: 1, ALERT: 1, INVALID: 1 });
  expect(uiOk).toBe(true);
});

test('TC-IMG-1 ภาพต้นฉบับและเหตุผล (Could)', async ({ page, request }) => {
  await resetSystem(request);
  const name = 'c8_b0_t8_img.jpg';
  const f = ensureFixtureFile(G, name);
  await login(page, 'staff1');
  await submitUI(page, [f]);
  const st = await apiLogin('staff1');
  const rev = await apiLogin('reviewer1');
  const m = await waitFinal(st, [name]);
  const row = m.get(name)!;
  const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
  const want = sha(fs.readFileSync(f));
  const i1 = await st.get(`${BASE}/api/results/${row.id}/image`);
  const got1 = sha(await i1.body());
  const i2 = await rev.get(`${BASE}/api/results/${row.id}/image`);
  const got2 = sha(await i2.body());
  const json = JSON.stringify(row);
  const hasR3 = /R3/.test(json);
  await page.goto('/results');
  const rowEl = resultRow(page, name);
  await expect(rowEl).toHaveCount(1);
  await mark(rowEl);
  const rowText = await rowEl.innerText();
  const uiR3 = /R3/.test(rowText);
  await page.waitForTimeout(1200);
  await rowEl.evaluate((el, src) => {
    const im = document.createElement('img');
    im.src = src;
    im.style.cssText = 'position:fixed;right:16px;top:80px;width:360px;border:4px solid #2563eb;z-index:99999;background:#fff';
    document.body.appendChild(im);
  }, `/api/results/${row.id}/image`);
  await page.waitForTimeout(1500);
  await showSummary(page, 'TC-IMG-1', [
    S('ภาพ (staff1)', '200', String(i1.status())),
    S('sha256 ตรงต้นฉบับ', 'true', String(got1 === want), got1 === want),
    S('reviewer1 เปิดภาพ', '200', String(i2.status())),
    S('sha256 (reviewer1)', 'true', String(got2 === want), got2 === want),
    S('เหตุผลระบุ R3 (API / หน้า)', 'true', `${hasR3} / ${uiR3}`, hasR3 || uiR3),
  ], 3500);
  console.log('IMG-1 row keys', Object.keys(row).join(','), 'reasons', JSON.stringify(row['reasons'] ?? row['reason']));
  await st.dispose(); await rev.dispose();
  expect(i1.status()).toBe(200);
  expect(got1).toBe(want);
  expect(i2.status()).toBe(200);
  expect(got2).toBe(want);
  expect(hasR3 || uiR3).toBe(true);
});

test('TC-RES-1 /results ไม่แบ่งหน้า 301 แถว', async ({ page, request }) => {
  test.setTimeout(600_000);
  await resetSystem(request);
  const st = await apiLogin('staff1');
  const rev = await apiLogin('reviewer1');
  const nm = (i: number) => `c5_b0_t0_m${String(i).padStart(3, '0')}.jpg`;
  const all = Array.from({ length: 301 }, (_, i) => nm(i + 1));
  for (let b = 0; b < 10; b++) {
    const chunk = all.slice(b * 30, b * 30 + 30);
    for (;;) {
      const rows = await fetchResults(rev);
      const pending = rows.filter((x) => x.status === 'QUEUED' || x.status === 'PROCESSING').length;
      if (pending <= 170) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    for (let tries = 0; ; tries++) {
      const r = await submitAPI(st, chunk.map((n) => ensureFixtureFile(G, n)));
      if (r.status === 201) break;
      if (r.status !== 429 || tries > 30) throw new Error(`batch ${b}: ${r.status} ${JSON.stringify(r.body)}`);
      await new Promise((x) => setTimeout(x, 5000));
    }
  }
  for (;;) {
    const rows = await fetchResults(rev);
    const pending = rows.filter((x) => x.status === 'QUEUED' || x.status === 'PROCESSING').length;
    if (pending <= 170) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  expect((await submitAPI(st, [ensureFixtureFile(G, nm(301))])).status).toBe(201);
  await waitFinal(rev, all, 180_000);
  await login(page, 'reviewer1');
  await page.goto('/results');
  const rows = page.getByTestId('result-row');
  await expect(rows).toHaveCount(301, { timeout: 20_000 });
  const first = await rows.first().getAttribute('data-item');
  const last = await rows.last().getAttribute('data-item');
  const pager = await page.locator('[data-testid*="page" i], [data-testid*="next" i], button:has-text("ถัดไป"), button:has-text("Next")').count();
  await rows.last().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1000);
  const lastNum = Number((last ?? '').match(/m(\d{3})/)?.[1]);
  const ok = first === nm(301) && lastNum >= 1 && lastNum <= 30 && pager === 0;
  await banner(page, `TC-RES-1 · 301 แถว · แรก ${first} · ท้าย ${last} · ปุ่มแบ่งหน้า ${pager} · ${ok ? 'PASS' : 'FAIL'}`, ok);
  await page.waitForTimeout(2500);
  await st.dispose(); await rev.dispose();
  expect(first).toBe(nm(301));
  expect(lastNum).toBeGreaterThanOrEqual(1);
  expect(lastNum).toBeLessThanOrEqual(30);
  expect(pager).toBe(0);
});

test('TC-RES-2 /results อัปเดตเองระหว่างประมวลผล', async ({ page, request, browser }) => {
  await resetSystem(request);
  const names = [1, 2, 3, 4, 5].map((i) => `c5_b0_t0_live${i}.jpg`);
  await login(page, 'staff1');
  await page.goto('/results');
  await expect(page.getByTestId('result-row')).toHaveCount(0);
  await banner(page, 'TC-RES-2 · เปิดหน้าค้างไว้ ไม่ reload', undefined);
  await pauseDispatcher(request);
  const st = await apiLogin('staff1');
  const sub = await submitAPI(st, names.map((n) => ensureFixtureFile(G, n)));
  expect(sub.status).toBe(201);
  await expect(page.getByTestId('result-row')).toHaveCount(5, { timeout: 10_000 });
  const queued = await page.locator('[data-testid="result-row"][data-status="QUEUED"]').count();
  await resumeDispatcher(request);
  // API: เวลาที่ครบ final
  const t0 = Date.now();
  let tApi = 0;
  for (;;) {
    const rows = await fetchResults(st);
    if (rows.length === 5 && rows.every((r) => ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'].includes(r.status))) { tApi = Date.now(); break; }
    if (Date.now() - t0 > 60_000) throw new Error('timeout API final');
    await new Promise((r) => setTimeout(r, 100));
  }
  let tPage = 0;
  while (Date.now() - tApi < 15_000) {
    const n = await page.locator('[data-testid="result-row"][data-status="OK"]').count();
    if (n === 5) { tPage = Date.now(); break; }
    await page.waitForTimeout(100);
  }
  const lag = tPage ? (tPage - tApi) / 1000 : 99;
  const ok = queued === 5 && lag <= 2.5;
  await banner(page, `TC-RES-2 · QUEUED ${queued}/5 · หน้าตาม API ${lag.toFixed(1)} s · ${ok ? 'PASS' : 'FAIL'}`, ok);
  await page.waitForTimeout(2500);
  await st.dispose();
  expect(queued).toBe(5);
  expect(tPage).toBeGreaterThan(0);
  expect(lag).toBeLessThanOrEqual(2.5);
});
