# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: system.spec.ts >> TC-STAMP-1 build-stamp ทุกหน้า
- Location: test/e2e/system.spec.ts:55:1

# Error details

```
Error: /login (ก่อนล็อกอิน): hw-32a-2cab5t · mock · dev · 2026-12-19T04:45:07.076Z

expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

```
Error: staff1 /submit: hw-32a-2cab5t · mock · dev · 2026-12-19T04:45:07.629Z

expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

```
Error: staff1 /results: hw-32a-2cab5t · mock · dev · 2026-12-19T04:45:08.286Z

expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

```
Error: reviewer1 /results: hw-32a-2cab5t · mock · dev · 2026-12-19T04:45:09.324Z

expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

```
Error: reviewer1 /report: hw-32a-2cab5t · mock · dev · 2026-12-19T04:45:10.004Z

expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

```
Error: admin1 /telemetry: hw-32a-2cab5t · mock · dev · 2026-12-19T04:45:10.959Z

expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

# Test source

```ts
  1   | /**
  2   |  * T11 · TC ระบบที่ยังไม่มีสคริปต์ (TEST-PLAN 3.1 · 3.10): SMOKE-1 · HEALTH-1 · STAMP-1 · DISP-1 · RESET-1 · FLT-1 · IMG-1 · RES-1 · RES-2
  3   |  * Run (from app/): npx playwright test -c test/e2e/playwright.config.ts system.spec.ts
  4   |  */
  5   | import * as crypto from 'node:crypto';
  6   | import * as fs from 'node:fs';
  7   | import {
  8   |   test, expect, COMMON_USE, BASE, TEST_KEY, resetSystem, login, apiLogin, submitAPI, submitUI, fetchResults, countResults,
  9   |   waitFinal, pauseDispatcher, resumeDispatcher, health, resultRow, readDataAttrs, readRow, banner, showSummary, mark,
  10  |   type SummaryLine,
  11  | } from './helpers';
  12  | import { ensureFixtureFile, readUpstreams } from './helpers-ops';
  13  | 
  14  | test.use(COMMON_USE);
  15  | test.setTimeout(180_000);
  16  | const S = (name: string, expected: string, actual: string, pass?: boolean): SummaryLine => ({ name, expected, actual, pass });
  17  | const G = 'sys';
  18  | 
  19  | test.afterEach(async ({ request }) => {
  20  |   await resumeDispatcher(request).catch(() => {});
  21  | });
  22  | 
  23  | test('TC-SMOKE-1 รายการปกติได้ OK', async ({ page, request }) => {
  24  |   await resetSystem(request);
  25  |   const f = ensureFixtureFile(G, 'c5_b0_t0.jpg');
  26  |   await login(page, 'staff1');
  27  |   const r = await submitUI(page, [f]);
  28  |   const st = await apiLogin('staff1');
  29  |   await waitFinal(st, ['c5_b0_t0.jpg']);
  30  |   await st.dispose();
  31  |   await page.goto('/results');
  32  |   const d = await readRow(page, 'c5_b0_t0.jpg');
  33  |   const checks: [string, boolean][] = [
  34  |     ['201', r.status === 201], ['status OK', d['status'] === 'OK'], ['original OK', d['original-status'] === 'OK'],
  35  |     ['unit U1', d['unit'] === 'U1'], ['urgent false', d['urgent'] === 'false'], ['attempts 1', d['attempts'] === '1'],
  36  |     ['seq 1', d['seq'] === '1'], ['upstream', !!d['upstream']], ['request-id', !!d['request-id']],
  37  |   ];
  38  |   const ok = checks.every((c) => c[1]);
  39  |   await banner(page, `TC-SMOKE-1 · ${checks.filter((c) => !c[1]).map((c) => c[0]).join(',') || 'ครบ'} · ${ok ? 'PASS' : 'FAIL'}`, ok);
  40  |   await page.waitForTimeout(1500);
  41  |   for (const [n, p] of checks) expect.soft(p, n).toBe(true);
  42  | });
  43  | 
  44  | test('TC-HEALTH-1 /api/health', async ({ page, request }) => {
  45  |   const h = await health(request);
  46  |   await page.goto('/api/health');
  47  |   const txt = await page.locator('body').innerText();
  48  |   const pass = h.status === 200 && JSON.parse(h.body).status === 'ok' && txt.includes('ok');
  49  |   await banner(page, `TC-HEALTH-1 · ${h.status} ${h.body} · ${pass ? 'PASS' : 'FAIL'}`, pass);
  50  |   await page.waitForTimeout(3000);
  51  |   expect(h.status).toBe(200);
  52  |   expect(JSON.parse(h.body)).toEqual({ status: 'ok' });
  53  | });
  54  | 
  55  | test('TC-STAMP-1 build-stamp ทุกหน้า', async ({ page, request }) => {
  56  |   const plan: [string, string[]][] = [
  57  |     ['staff1', ['/submit', '/results']],
  58  |     ['reviewer1', ['/results', '/report']],
  59  |     ['admin1', ['/telemetry']],
  60  |   ];
  61  |   const lines: SummaryLine[] = [];
  62  |   const check = async (label: string) => {
  63  |     const stamp = page.getByTestId('build-stamp');
  64  |     await expect(stamp).toHaveCount(1);
  65  |     await stamp.scrollIntoViewIfNeeded();
  66  |     const t = (await stamp.innerText()).trim();
  67  |     const hasTag = t.includes('hw-32a-2cab5t'), hasMock = /mock/.test(t), hasSha = /\b[0-9a-f]{7,12}\b/.test(t);
  68  |     const iso = t.match(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/);
  69  |     let skew = 'n/a';
  70  |     let skewOk = false;
  71  |     if (iso) {
  72  |       const ms = Date.parse(iso[0].replace(' ', 'T') + 'Z');
  73  |       const diff = Math.abs(Date.now() - ms) / 1000;
  74  |       skew = diff.toFixed(0) + ' s';
  75  |       skewOk = diff <= 120;
  76  |     }
  77  |     const ok = hasTag && hasMock && hasSha && skewOk;
  78  |     lines.push(S(label, 'tag+mock+sha+เวลา≤120s', `${t.slice(0, 70)} (${skew})`, ok));
> 79  |     expect.soft(ok, `${label}: ${t}`).toBe(true);
      |                                       ^ Error: admin1 /telemetry: hw-32a-2cab5t · mock · dev · 2026-12-19T04:45:10.959Z
  80  |   };
  81  |   await page.goto('/login');
  82  |   await check('/login (ก่อนล็อกอิน)');
  83  |   for (const [u, pages] of plan) {
  84  |     await login(page, u as any);
  85  |     for (const p of pages) {
  86  |       await page.goto(p);
  87  |       await check(`${u} ${p}`);
  88  |       await page.waitForTimeout(500);
  89  |     }
  90  |     await page.context().clearCookies();
  91  |   }
  92  |   await showSummary(page, 'TC-STAMP-1 · build-stamp', lines, 4000);
  93  | });
  94  | 
  95  | test('TC-DISP-1 API หยุด/เปิด Dispatcher', async ({ page, request }) => {
  96  |   await resetSystem(request);
  97  |   const files = [1, 2, 3].map((i) => ensureFixtureFile(G, `c5_b0_t0_d${i}.jpg`));
  98  |   await pauseDispatcher(request);
  99  |   await login(page, 'staff1');
  100 |   const r = await submitUI(page, files);
  101 |   expect(r.status).toBe(201);
  102 |   await page.goto('/results');
  103 |   await expect(page.getByTestId('result-row')).toHaveCount(3);
  104 |   await page.waitForTimeout(5000);
  105 |   const held = [];
  106 |   for (const i of [1, 2, 3]) held.push(await readDataAttrs(resultRow(page, `c5_b0_t0_d${i}.jpg`)));
  107 |   const heldOk = held.every((d) => d['status'] === 'QUEUED' && (d['seq'] ?? '') === '' && d['attempts'] === '0');
  108 |   await banner(page, `TC-DISP-1 · หยุด 5 วินาที: ${held.map((d) => d['status']).join(',')} · ${heldOk ? 'PASS' : 'FAIL'}`, heldOk);
  109 |   await resumeDispatcher(request);
  110 |   const st = await apiLogin('staff1');
  111 |   const m = await waitFinal(st, files.map((f) => f.split('/').pop()!));
  112 |   await st.dispose();
  113 |   await expect(page.locator('[data-testid="result-row"][data-status="OK"]')).toHaveCount(3, { timeout: 10_000 });
  114 |   const seqs = [...m.values()].map((x) => Number(x.seq)).sort();
  115 |   const noKey = await request.post(`${BASE}/api/test/dispatcher`, { data: { paused: true } });
  116 |   const seqOk = seqs.join() === '1,2,3';
  117 |   await banner(page, `TC-DISP-1 · หลังเปิด OK ครบ seq ${seqs} · ไม่มี key ${noKey.status()} · ${seqOk && noKey.status() === 403 ? 'PASS' : 'FAIL'}`, seqOk && noKey.status() === 403);
  118 |   await page.waitForTimeout(2500);
  119 |   expect(heldOk).toBe(true);
  120 |   expect(seqOk).toBe(true);
  121 |   expect(noKey.status()).toBe(403);
  122 |   expect([...m.values()].every((x) => x.status === 'OK')).toBe(true);
  123 | });
  124 | 
  125 | test('TC-RESET-1 reset และการป้องกัน key', async ({ page, request }) => {
  126 |   await resetSystem(request);
  127 |   const st = await apiLogin('staff1');
  128 |   const rev = await apiLogin('reviewer1');
  129 |   const names = [1, 2, 3, 4, 5].map((i) => `c5_b0_t0_z${i}.jpg`);
  130 |   expect((await submitAPI(st, names.map((n) => ensureFixtureFile(G, n)))).status).toBe(201);
  131 |   await waitFinal(rev, names);
  132 |   const noKey = await request.post(`${BASE}/api/test/reset`);
  133 |   const badKey = await request.post(`${BASE}/api/test/reset`, { headers: { 'X-Test-Key': 'wrong-key' } });
  134 |   const still = await countResults(rev);
  135 |   await resetSystem(request);
  136 |   const after = await countResults(rev);
  137 |   await login(page, 'reviewer1');
  138 |   await page.goto('/results');
  139 |   await expect(page.getByTestId('result-row')).toHaveCount(0);
  140 |   await page.waitForTimeout(800);
  141 |   await page.goto('/report');
  142 |   const rr = page.getByTestId('report-row');
  143 |   await expect(rr).toHaveCount(2);
  144 |   const totals = [];
  145 |   for (let i = 0; i < 2; i++) totals.push(await rr.nth(i).getAttribute('data-total'));
  146 |   await page.waitForTimeout(800);
  147 |   await page.context().clearCookies();
  148 |   await login(page, 'admin1');
  149 |   await page.goto('/telemetry');
  150 |   await expect(page.getByTestId('upstream-row')).toHaveCount(2);
  151 |   const ups = await readUpstreams(page);
  152 |   await page.waitForTimeout(800);
  153 |   // รายการแรกหลัง reset ได้ seq 1 · ทุกบัญชียังล็อกอินได้
  154 |   const r9 = await submitAPI(st, [ensureFixtureFile(G, 'c5_b0_t0_z9.jpg')]);
  155 |   const m = await waitFinal(rev, ['c5_b0_t0_z9.jpg']);
  156 |   const seq = m.get('c5_b0_t0_z9.jpg')!.seq;
  157 |   const logins: number[] = [];
  158 |   for (const u of ['staff1', 'staff2', 'reviewer1', 'admin1']) {
  159 |     const c = await apiLogin(u as any);
  160 |     logins.push(200);
  161 |     await c.dispose();
  162 |   }
  163 |   await showSummary(page, 'TC-RESET-1', [
  164 |     S('reset ไม่มี key', '403', String(noKey.status())),
  165 |     S('reset key ผิด', '403', String(badKey.status())),
  166 |     S('ข้อมูลยังอยู่', '5', String(still)),
  167 |     S('หลัง reset /results', '0', String(after)),
  168 |     S('report-row total', '0,0', totals.join(',')),
  169 |     S('upstream data-count', '0,0', ups.map((u) => u.count).join(',')),
  170 |     S('seq รายการแรกหลัง reset', '1', String(seq)),
  171 |     S('ล็อกอินได้ 4 บัญชี', '4', String(logins.length)),
  172 |   ], 4000);
  173 |   await st.dispose(); await rev.dispose();
  174 |   expect(noKey.status()).toBe(403);
  175 |   expect(badKey.status()).toBe(403);
  176 |   expect(still).toBe(5);
  177 |   expect(after).toBe(0);
  178 |   expect(totals).toEqual(['0', '0']);
  179 |   expect(ups.map((u) => u.count)).toEqual([0, 0]);
```