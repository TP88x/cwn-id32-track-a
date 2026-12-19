# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dispatcher.spec.ts >> 3.3 การรับชุด G1 · G2 · G3 >> TC-G3-3 ด่วน 6 ไฟล์ → 400 G3 · ไม่บันทึก
- Location: test/e2e/dispatcher.spec.ts:244:3

# Error details

```
Error: submit-error visible

expect(locator).toBeVisible() failed

Locator: getByTestId('submit-error')
Expected: visible
Timeout: 10000ms
Error: element(s) not found

Call log:
  - submit-error visible getByTestId('submit-error') with timeout 10000ms
  - waiting for getByTestId('submit-error')

```

```yaml
- banner:
  - strong: RoadCount
  - link "ส่งงาน":
    - /url: /submit
  - link "ผล":
    - /url: /results
  - text: staff1 (staff · U1)
  - button "ออกจากระบบ"
- main:
  - heading "ส่งงาน · หน่วยงาน U1" [level=1]
  - text: ภาพ (JPG หรือ PNG · 1–30 ไฟล์ · ไม่เกิน 5 MB ต่อไฟล์)
  - button "ภาพ (JPG หรือ PNG · 1–30 ไฟล์ · ไม่เกิน 5 MB ต่อไฟล์)"
  - checkbox "ด่วนทั้งชุด (ไม่เกิน 5 รายการ)"
  - text: ด่วนทั้งชุด (ไม่เกิน 5 รายการ)
  - button "ส่ง"
  - paragraph:
    - text: รับชุดแล้ว 6 รายการ (ด่วน) ·
    - link "ดูผล":
      - /url: /results
- contentinfo: hw-32a-2cab5t · mock · 81266f6 · 2026-12-19T05:38:10.455Z
- alert
```

# Test source

```ts
  84  |     const r = await submitAPI(ctx, files.slice(i, i + chunk));
  85  |     expect(r.status, `bulk batch ${i / chunk + 1} → ${JSON.stringify(r.body)}`).toBe(201);
  86  |   }
  87  | }
  88  | 
  89  | /** Log out (cookie) and P-LOGIN as another user in the recorded page. */
  90  | export async function relogin(page: Page, user: User): Promise<void> {
  91  |   await page.context().clearCookies();
  92  |   await login(page, user);
  93  | }
  94  | 
  95  | /** Open /telemetry (current page must be admin1), highlight and return telemetry-pending. */
  96  | export async function readTelemetryPending(page: Page): Promise<number> {
  97  |   await page.goto('/telemetry');
  98  |   const loc = page.getByTestId('telemetry-pending');
  99  |   await expect(loc).toBeVisible();
  100 |   await mark(loc);
  101 |   return Number((await loc.innerText()).trim());
  102 | }
  103 | 
  104 | /** Every result-row on /results with its data-* (one evaluateAll, fast for 200 rows). */
  105 | export async function uiRows(page: Page): Promise<Record<string, string>[]> {
  106 |   return page.locator('[data-testid="result-row"]').evaluateAll((els) =>
  107 |     els.map((el) => {
  108 |       const o: Record<string, string> = {};
  109 |       for (const n of el.getAttributeNames()) if (n.startsWith('data-') && n !== 'data-testid') o[n.slice(5)] = el.getAttribute(n) ?? '';
  110 |       return o;
  111 |     }),
  112 |   );
  113 | }
  114 | 
  115 | /** Highlight several rows by data-item (visible in the video). */
  116 | export async function markRows(page: Page, items: string[]): Promise<void> {
  117 |   for (const it of items) {
  118 |     const row = page.locator(`[data-testid="result-row"][data-item="${it}"]`);
  119 |     if ((await row.count()) === 1) {
  120 |       await row.evaluate((el: HTMLElement) => {
  121 |         el.style.outline = '3px solid #e11d48';
  122 |         el.style.background = '#fff1a8';
  123 |       });
  124 |     }
  125 |   }
  126 |   if (items.length) {
  127 |     const first = page.locator(`[data-testid="result-row"][data-item="${items[0]}"]`);
  128 |     if ((await first.count()) === 1) await first.scrollIntoViewIfNeeded();
  129 |   }
  130 | }
  131 | 
  132 | /**
  133 |  * Open /results and wait until the UI shows every item with a final status (page auto-updates;
  134 |  * reload as fallback every 5 s). Returns item → data-*.
  135 |  */
  136 | export async function waitRowsUI(page: Page, items: string[], timeoutMs = 60_000, final = true): Promise<Map<string, Record<string, string>>> {
  137 |   if (!new URL(page.url()).pathname.startsWith('/results')) await page.goto('/results');
  138 |   const deadline = Date.now() + timeoutMs;
  139 |   let lastReload = Date.now();
  140 |   let map = new Map<string, Record<string, string>>();
  141 |   while (Date.now() < deadline) {
  142 |     map = new Map((await uiRows(page)).map((r) => [r['item'], r]));
  143 |     if (items.every((i) => map.has(i) && (!final || isFinal(map.get(i)!['status'] ?? '')))) return map;
  144 |     if (Date.now() - lastReload > 5_000) {
  145 |       await page.reload();
  146 |       lastReload = Date.now();
  147 |     } else await page.waitForTimeout(500);
  148 |   }
  149 |   return map;
  150 | }
  151 | 
  152 | /** Wait until the API says every item is final (as reviewer1). */
  153 | export async function waitFinalAll(items: string[], timeoutMs = 60_000): Promise<Map<string, ApiRow>> {
  154 |   return asUser('reviewer1', async (c) => {
  155 |     const deadline = Date.now() + timeoutMs;
  156 |     let rows: ApiRow[] = [];
  157 |     while (Date.now() < deadline) {
  158 |       rows = await fetchResults(c);
  159 |       const m = new Map(rows.map((r) => [r.item, r]));
  160 |       if (items.every((i) => m.has(i) && isFinal(m.get(i)!.status))) return m;
  161 |       await new Promise((r) => setTimeout(r, 500));
  162 |     }
  163 |     const m = new Map(rows.map((r) => [r.item, r]));
  164 |     throw new Error(`P-WAIT timeout ${timeoutMs} ms: ${items.filter((i) => !isFinal(m.get(i)?.status ?? '')).slice(0, 10).join(', ')}`);
  165 |   });
  166 | }
  167 | 
  168 | /** P-UI-SUBMIT that does not wait for a response (e.g. client-side validation). */
  169 | export async function clickSendExpectNoRequest(page: Page, waitMs = 1500): Promise<boolean> {
  170 |   let sent = false;
  171 |   const onReq = (r: import('@playwright/test').Request) => {
  172 |     if (r.url().includes('/api/batches') && r.method() === 'POST') sent = true;
  173 |   };
  174 |   page.on('request', onReq);
  175 |   await page.getByTestId('submit-send').click();
  176 |   await page.waitForTimeout(waitMs);
  177 |   page.off('request', onReq);
  178 |   return sent;
  179 | }
  180 | 
  181 | /** submit-error visible with some text → highlight, return text. */
  182 | export async function readSubmitError(page: Page): Promise<string> {
  183 |   const e = page.getByTestId('submit-error');
> 184 |   await expect(e, 'submit-error visible').toBeVisible({ timeout: 10_000 });
      |                                           ^ Error: submit-error visible
  185 |   await mark(e);
  186 |   const t = (await e.innerText()).trim();
  187 |   expect(t.length, 'submit-error has text').toBeGreaterThan(0);
  188 |   return t;
  189 | }
  190 | 
  191 | /** Fresh state for G4/G6: P-RESET → P-PAUSE. */
  192 | export async function resetPaused(req: APIRequestContext): Promise<void> {
  193 |   await resetSystem(req);
  194 |   await pauseDispatcher(req);
  195 | }
  196 | 
  197 | // ───────────── nginx access log (only file of the system we may read) ─────────────
  198 | 
  199 | let nginxPath: string | null = null;
  200 | export function nginxLogPath(): string {
  201 |   if (!nginxPath) {
  202 |     const stack = path.resolve(__dirname, '../../tools/stack.sh');
  203 |     nginxPath = execFileSync('bash', [stack, 'nginx-log'], { encoding: 'utf8' }).trim();
  204 |   }
  205 |   return nginxPath;
  206 | }
  207 | export function nginxLines(): string[] {
  208 |   const p = nginxLogPath();
  209 |   if (!fs.existsSync(p)) return [];
  210 |   return fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim() !== '');
  211 | }
  212 | /** Fields: request_id|time|upstream_addr|upstream_response_time|request_time|status|method|uri|tag */
  213 | export function nginxStatus(line: string): string {
  214 |   return line.split('|')[5] ?? '';
  215 | }
  216 | 
  217 | export type { SubmitResult };
  218 | export { submitAPI, isFinal };
  219 | export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  220 | export type { Locator };
  221 | 
```