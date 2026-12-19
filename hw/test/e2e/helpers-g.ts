/**
 * Extra helpers for dispatcher.spec.ts (T09 · G1–G6). Builds on helpers.ts (T08) without modifying it.
 * Fixtures live in test/e2e/fixtures/g_dispatch/.
 */
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  expect,
  FIXTURES,
  apiLogin,
  fetchResults,
  submitAPI,
  login,
  isFinal,
  mark,
  pauseDispatcher,
  resetSystem,
  type ApiRow,
  type ImageSpec,
  type SubmitResult,
  type User,
  ensureImage,
} from './helpers';

export const G_GROUP = 'g_dispatch';
export const G_DIR = path.join(FIXTURES, G_GROUP);

/** Image fixture under fixtures/g_dispatch (Pillow via helpers.ensureImage, size asserted). */
export function gImage(name: string, spec: Omit<ImageSpec, 'group' | 'name'> = {}): string {
  if (!/^c\d+_b\d+_t\d+/.test(name)) throw new Error(`fixture name must start with c<car>_b<bus>_t<truck>: ${name}`);
  return ensureImage({ group: G_GROUP, name, ...spec });
}

/** Raw fixture (text / empty / fake extension) with exact content. */
export function gRaw(name: string, content: Buffer | string): string {
  fs.mkdirSync(G_DIR, { recursive: true });
  const out = path.join(G_DIR, name);
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content);
  if (!fs.existsSync(out) || !fs.readFileSync(out).equals(buf)) fs.writeFileSync(out, buf);
  expect(fs.statSync(out).size, `fixture ${name} size`).toBe(buf.length);
  return out;
}

/** names('c5_b0_t0_p', 1, 3, 3, '.jpg') → c5_b0_t0_p001.jpg … p003.jpg */
export function names(prefix: string, from: number, to: number, width = 2, ext = '.jpg'): string[] {
  const o: string[] = [];
  for (let i = from; i <= to; i++) o.push(`${prefix}${String(i).padStart(width, '0')}${ext}`);
  return o;
}

/** Many identical 640×640 JPEGs: create the first with Pillow, copy the bytes for the rest (fast). */
export function gImages(list: string[]): string[] {
  if (list.length === 0) return [];
  const first = gImage(list[0]);
  const bytes = fs.readFileSync(first);
  return [first, ...list.slice(1).map((n) => gRaw(n, bytes))];
}

/** Run `fn` with a fresh API context logged in as `user` (not recorded in the video). */
export async function asUser<T>(user: User, fn: (ctx: APIRequestContext) => Promise<T>): Promise<T> {
  const ctx = await apiLogin(user);
  try {
    return await fn(ctx);
  } finally {
    await ctx.dispose();
  }
}

/** P-COUNT (reviewer1 sees every unit). */
export const pCount = () => asUser('reviewer1', async (c) => (await fetchResults(c)).length);
/** All rows as reviewer1. */
export const allRows = () => asUser('reviewer1', fetchResults);

/** Normal items still QUEUED/PROCESSING (= definition of telemetry-pending, DESIGN §telemetry). */
export async function pendingNormal(): Promise<number> {
  return (await allRows()).filter((r) => !r.urgent && (r.status === 'QUEUED' || r.status === 'PROCESSING')).length;
}

/** P-API-SUBMIT in batches of ≤ 30 files, every batch must be 201. */
export async function bulkSubmit(ctx: APIRequestContext, files: string[], chunk = 30): Promise<void> {
  for (let i = 0; i < files.length; i += chunk) {
    const r = await submitAPI(ctx, files.slice(i, i + chunk));
    expect(r.status, `bulk batch ${i / chunk + 1} → ${JSON.stringify(r.body)}`).toBe(201);
  }
}

/** Log out (cookie) and P-LOGIN as another user in the recorded page. */
export async function relogin(page: Page, user: User): Promise<void> {
  await page.context().clearCookies();
  await login(page, user);
}

/** Open /telemetry (current page must be admin1), highlight and return telemetry-pending. */
export async function readTelemetryPending(page: Page): Promise<number> {
  await page.goto('/telemetry');
  const loc = page.getByTestId('telemetry-pending');
  await expect(loc).toBeVisible();
  await mark(loc);
  return Number((await loc.innerText()).trim());
}

/** Every result-row on /results with its data-* (one evaluateAll, fast for 200 rows). */
export async function uiRows(page: Page): Promise<Record<string, string>[]> {
  return page.locator('[data-testid="result-row"]').evaluateAll((els) =>
    els.map((el) => {
      const o: Record<string, string> = {};
      for (const n of el.getAttributeNames()) if (n.startsWith('data-') && n !== 'data-testid') o[n.slice(5)] = el.getAttribute(n) ?? '';
      return o;
    }),
  );
}

/** Highlight several rows by data-item (visible in the video). */
export async function markRows(page: Page, items: string[]): Promise<void> {
  for (const it of items) {
    const row = page.locator(`[data-testid="result-row"][data-item="${it}"]`);
    if ((await row.count()) === 1) {
      await row.evaluate((el: HTMLElement) => {
        el.style.outline = '3px solid #e11d48';
        el.style.background = '#fff1a8';
      });
    }
  }
  if (items.length) {
    const first = page.locator(`[data-testid="result-row"][data-item="${items[0]}"]`);
    if ((await first.count()) === 1) await first.scrollIntoViewIfNeeded();
  }
}

/**
 * Open /results and wait until the UI shows every item with a final status (page auto-updates;
 * reload as fallback every 5 s). Returns item → data-*.
 */
export async function waitRowsUI(page: Page, items: string[], timeoutMs = 60_000, final = true): Promise<Map<string, Record<string, string>>> {
  if (!new URL(page.url()).pathname.startsWith('/results')) await page.goto('/results');
  const deadline = Date.now() + timeoutMs;
  let lastReload = Date.now();
  let map = new Map<string, Record<string, string>>();
  while (Date.now() < deadline) {
    map = new Map((await uiRows(page)).map((r) => [r['item'], r]));
    if (items.every((i) => map.has(i) && (!final || isFinal(map.get(i)!['status'] ?? '')))) return map;
    if (Date.now() - lastReload > 5_000) {
      await page.reload();
      lastReload = Date.now();
    } else await page.waitForTimeout(500);
  }
  return map;
}

/** Wait until the API says every item is final (as reviewer1). */
export async function waitFinalAll(items: string[], timeoutMs = 60_000): Promise<Map<string, ApiRow>> {
  return asUser('reviewer1', async (c) => {
    const deadline = Date.now() + timeoutMs;
    let rows: ApiRow[] = [];
    while (Date.now() < deadline) {
      rows = await fetchResults(c);
      const m = new Map(rows.map((r) => [r.item, r]));
      if (items.every((i) => m.has(i) && isFinal(m.get(i)!.status))) return m;
      await new Promise((r) => setTimeout(r, 500));
    }
    const m = new Map(rows.map((r) => [r.item, r]));
    throw new Error(`P-WAIT timeout ${timeoutMs} ms: ${items.filter((i) => !isFinal(m.get(i)?.status ?? '')).slice(0, 10).join(', ')}`);
  });
}

/** P-UI-SUBMIT that does not wait for a response (e.g. client-side validation). */
export async function clickSendExpectNoRequest(page: Page, waitMs = 1500): Promise<boolean> {
  let sent = false;
  const onReq = (r: import('@playwright/test').Request) => {
    if (r.url().includes('/api/batches') && r.method() === 'POST') sent = true;
  };
  page.on('request', onReq);
  await page.getByTestId('submit-send').click();
  await page.waitForTimeout(waitMs);
  page.off('request', onReq);
  return sent;
}

/** submit-error visible with some text → highlight, return text. */
export async function readSubmitError(page: Page): Promise<string> {
  const e = page.getByTestId('submit-error');
  await expect(e, 'submit-error visible').toBeVisible({ timeout: 10_000 });
  await mark(e);
  const t = (await e.innerText()).trim();
  expect(t.length, 'submit-error has text').toBeGreaterThan(0);
  return t;
}

/** Fresh state for G4/G6: P-RESET → P-PAUSE. */
export async function resetPaused(req: APIRequestContext): Promise<void> {
  await resetSystem(req);
  await pauseDispatcher(req);
}

// ───────────── nginx access log (only file of the system we may read) ─────────────

let nginxPath: string | null = null;
export function nginxLogPath(): string {
  if (!nginxPath) {
    const stack = path.resolve(__dirname, '../../tools/stack.sh');
    nginxPath = execFileSync('bash', [stack, 'nginx-log'], { encoding: 'utf8' }).trim();
  }
  return nginxPath;
}
export function nginxLines(): string[] {
  const p = nginxLogPath();
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim() !== '');
}
/** Fields: request_id|time|upstream_addr|upstream_response_time|request_time|status|method|uri|tag */
export function nginxStatus(line: string): string {
  return line.split('|')[5] ?? '';
}

export type { SubmitResult };
export { submitAPI, isFinal };
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export type { Locator };
