/**
 * Shared helpers for RoadCount phase-D black-box tests (mock mode).
 * Procedures follow TEST-PLAN.md section 2.1: P-RESET · P-LOGIN · P-UI-SUBMIT · P-API-SUBMIT ·
 * P-WAIT · P-ROW · P-PAUSE/P-RESUME · P-COUNT · plus fixture creation and evidence video.
 */
import { test as base, expect, request as pwRequest } from '@playwright/test';
import type { APIRequestContext, Page, TestInfo } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

export const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3431';
export const TEST_KEY = process.env.TEST_KEY ?? 'hw-test-key';
export const PASSWORD = 'Hw-test-pass';
export const FIXTURES = path.resolve(__dirname, 'fixtures');
export const TOOLS = path.resolve(__dirname, 'tools');
export const FINAL_STATUSES = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'] as const;
export type User = 'staff1' | 'staff2' | 'reviewer1' | 'admin1';

/** Common options for every spec (works with or without playwright.config.ts). */
export const COMMON_USE = {
  baseURL: BASE,
  viewport: { width: 1280, height: 720 },
  video: { mode: 'on' as const, size: { width: 1280, height: 720 } },
  locale: 'th-TH',
  timezoneId: 'Asia/Bangkok',
};

// ───────────────────────── TC id + evidence video ─────────────────────────

/** 'TC-R1-1 R1 below 16' → 'TC-R1-1' */
export function tcId(title: string): string | null {
  const m = title.match(/^(TC-[A-Z0-9]+(?:-[A-Z0-9]+)*)\b/);
  return m ? m[1] : null;
}

/** Directory with one <TC-id>.webm per test (input of tools/to-gif.sh). */
export function evidenceVideoDir(info: TestInfo): string {
  return path.join(info.project.outputDir, 'evidence-video');
}

/**
 * `test` with an auto fixture: after each test the page is closed and its video is copied
 * to <outputDir>/evidence-video/<TC-id>.webm so tools/to-gif.sh can name the GIF.
 */
export const test = base.extend<{ evidenceVideo: void }>({
  evidenceVideo: [
    async ({ page }, use, info) => {
      await use();
      const video = page.video();
      const id = tcId(info.title);
      if (!video || !id) return;
      await page.close().catch(() => {});
      const dir = evidenceVideoDir(info);
      fs.mkdirSync(dir, { recursive: true });
      await video.saveAs(path.join(dir, `${id}.webm`)).catch(() => {});
    },
    { auto: true },
  ],
});
export { expect };

// ───────────────────────── test API ─────────────────────────

/** P-RESET: POST /api/test/reset (expect 200), then reviewer1 must see 0 rows. */
export async function resetSystem(req: APIRequestContext, verify = true): Promise<void> {
  const r = await req.post(`${BASE}/api/test/reset`, { headers: { 'X-Test-Key': TEST_KEY } });
  expect(r.status(), 'P-RESET status').toBe(200);
  if (verify) {
    const rev = await apiLogin('reviewer1');
    try {
      expect(await countResults(rev), 'rows after reset').toBe(0);
    } finally {
      await rev.dispose();
    }
  }
}

/** P-PAUSE / P-RESUME */
export async function setDispatcher(req: APIRequestContext, paused: boolean): Promise<void> {
  const r = await req.post(`${BASE}/api/test/dispatcher`, {
    headers: { 'X-Test-Key': TEST_KEY },
    data: { paused },
  });
  expect(r.status(), `dispatcher paused=${paused}`).toBe(200);
}
export const pauseDispatcher = (req: APIRequestContext) => setDispatcher(req, true);
export const resumeDispatcher = (req: APIRequestContext) => setDispatcher(req, false);

export async function health(req: APIRequestContext): Promise<{ status: number; body: string }> {
  const r = await req.get(`${BASE}/api/health`);
  return { status: r.status(), body: await r.text() };
}

// ───────────────────────── login ─────────────────────────

/** P-LOGIN via the UI (recorded in the video). */
export async function login(page: Page, user: User, password = PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.getByTestId('login-username').fill(user);
  await page.getByTestId('login-password').fill(password);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15_000 }),
    page.getByTestId('login-submit').click(),
  ]);
}

/** New request context logged in as `user` (cookie session) – not recorded. Caller disposes. */
export async function apiLogin(user: User, password = PASSWORD): Promise<APIRequestContext> {
  const ctx = await pwRequest.newContext({ baseURL: BASE });
  const r = await ctx.post('/api/auth/login', { data: { username: user, password } });
  expect(r.status(), `api login ${user}`).toBe(200);
  return ctx;
}

// ───────────────────────── submit ─────────────────────────

export interface SubmitResult {
  status: number;
  body: any;
  retryAfter: string | null;
}

/** P-UI-SUBMIT: /submit → setInputFiles(submit-files) → [urgent] → submit-send → wait POST /api/batches. */
export async function submitUI(page: Page, files: string[], opts: { urgent?: boolean } = {}): Promise<SubmitResult> {
  if (!new URL(page.url()).pathname.startsWith('/submit')) await page.goto('/submit');
  await page.getByTestId('submit-files').setInputFiles(files);
  if (opts.urgent) await page.getByTestId('submit-urgent').check();
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/batches') && r.request().method() === 'POST', {
      timeout: 30_000,
    }),
    page.getByTestId('submit-send').click(),
  ]);
  let body: any = null;
  try {
    body = await resp.json();
  } catch {
    body = await resp.text().catch(() => null);
  }
  return { status: resp.status(), body, retryAfter: resp.headers()['retry-after'] ?? null };
}

/** P-API-SUBMIT: multipart files[] (+ urgent=true) with a logged-in request context. */
export async function submitAPI(
  req: APIRequestContext,
  files: string[],
  opts: { urgent?: boolean } = {},
): Promise<SubmitResult> {
  const form = new FormData();
  for (const f of files) {
    const buf = fs.readFileSync(f);
    form.append('files[]', new Blob([buf], { type: mimeOf(f) }), path.basename(f));
  }
  if (opts.urgent) form.append('urgent', 'true');
  const r = await req.post(`${BASE}/api/batches`, { multipart: form });
  let body: any = null;
  try {
    body = await r.json();
  } catch {
    body = await r.text().catch(() => null);
  }
  return { status: r.status(), body, retryAfter: r.headers()['retry-after'] ?? null };
}

function mimeOf(f: string): string {
  const ext = path.extname(f).toLowerCase();
  return (
    { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.bmp': 'image/bmp', '.txt': 'text/plain' }[
      ext
    ] ?? 'application/octet-stream'
  );
}

// ───────────────────────── results ─────────────────────────

export interface ApiRow {
  id: string;
  item: string;
  unit: string;
  urgent: boolean;
  status: string;
  originalStatus: string;
  seq: string | null;
  attempts: number;
  upstream: string | null;
  requestId: string | null;
  [k: string]: any;
}

export async function fetchResults(req: APIRequestContext): Promise<ApiRow[]> {
  const r = await req.get(`${BASE}/api/results`);
  expect(r.status(), 'GET /api/results').toBe(200);
  const j = await r.json();
  return Array.isArray(j) ? j : j.rows ?? [];
}

/** P-COUNT */
export async function countResults(req: APIRequestContext): Promise<number> {
  return (await fetchResults(req)).length;
}

export const isFinal = (s: string) => (FINAL_STATUSES as readonly string[]).includes(s);

/** P-WAIT: poll /api/results every 500 ms until every listed item is final. Returns item → row. */
export async function waitFinal(
  req: APIRequestContext,
  items: string[],
  timeoutMs = 60_000,
): Promise<Map<string, ApiRow>> {
  const deadline = Date.now() + timeoutMs;
  let last: ApiRow[] = [];
  while (Date.now() < deadline) {
    last = await fetchResults(req);
    const byItem = new Map(last.map((r) => [r.item, r]));
    if (items.every((i) => byItem.has(i) && isFinal(byItem.get(i)!.status))) return byItem;
    await new Promise((r) => setTimeout(r, 500));
  }
  const state = items.map((i) => `${i}=${last.find((r) => r.item === i)?.status ?? 'missing'}`).join(', ');
  throw new Error(`P-WAIT timeout ${timeoutMs} ms: ${state}`);
}

/** Read every data-* attribute of an element. */
export async function readDataAttrs(loc: import('@playwright/test').Locator): Promise<Record<string, string>> {
  return loc.evaluate((el) => {
    const o: Record<string, string> = {};
    for (const n of el.getAttributeNames()) if (n.startsWith('data-') && n !== 'data-testid') o[n.slice(5)] = el.getAttribute(n) ?? '';
    return o;
  });
}

export function resultRow(page: Page, item: string) {
  return page.locator(`[data-testid="result-row"][data-item="${item.replace(/"/g, '\\"')}"]`);
}

/** Mark an element in the video (persistent outline + Playwright highlight). */
export async function mark(loc: import('@playwright/test').Locator): Promise<void> {
  await loc.scrollIntoViewIfNeeded();
  await loc.evaluate((el: HTMLElement) => {
    el.style.outline = '4px solid #e11d48';
    el.style.outlineOffset = '-2px';
    el.style.background = '#fff1a8';
  });
  await loc.highlight();
}

/**
 * P-ROW: open /results (if not there), find result-row[data-item], highlight it and return its data-*.
 * Waits until the row shows a final status in the UI (reloads once if the page does not auto-update).
 */
export async function readRow(page: Page, item: string, timeoutMs = 15_000): Promise<Record<string, string>> {
  if (!new URL(page.url()).pathname.startsWith('/results')) await page.goto('/results');
  const row = resultRow(page, item);
  try {
    await expect(row).toHaveCount(1, { timeout: 5_000 });
    await expect(row).toHaveAttribute('data-status', /^(OK|WARN|ALERT|INVALID|ERROR)$/, { timeout: timeoutMs });
  } catch {
    await page.reload();
    await expect(row).toHaveCount(1, { timeout: 5_000 });
  }
  await mark(row);
  return readDataAttrs(row);
}

/** Fixed banner on the current page (visible in the video): TC id · expected vs actual · PASS/FAIL. */
export async function banner(page: Page, text: string, pass?: boolean): Promise<void> {
  await page.evaluate(
    ([t, p]) => {
      let el = document.getElementById('__tc_banner');
      if (!el) {
        el = document.createElement('div');
        el.id = '__tc_banner';
        el.setAttribute(
          'style',
          'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;padding:10px 16px;font:bold 20px sans-serif;color:#fff',
        );
        document.body.appendChild(el);
      }
      el.textContent = t as string;
      el.style.background = p === null ? '#1e3a8a' : p ? '#15803d' : '#b91c1c';
    },
    [text, pass === undefined ? null : pass] as const,
  );
}

// ───────────────────────── summary screen for the GIF ─────────────────────────

export interface SummaryLine {
  name: string;
  expected: string;
  actual: string;
  pass?: boolean;
}

/** Show expected vs actual with PASS/FAIL on the recorded page (TEST-PLAN 2.2), hold `holdMs`. */
export async function showSummary(page: Page, title: string, lines: SummaryLine[], holdMs = 3000): Promise<void> {
  const esc = (s: string) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
  const rows = lines
    .map((l) => {
      const ok = l.pass ?? l.expected === l.actual;
      return `<tr><td>${esc(l.name)}</td><td>${esc(l.expected)}</td><td>${esc(l.actual)}</td><td class="${ok ? 'p' : 'f'}">${ok ? 'PASS' : 'FAIL'}</td></tr>`;
    })
    .join('');
  await page.setContent(
    `<html><body style="font-family:sans-serif;padding:24px"><h2>${esc(title)}</h2>
     <table border="1" cellpadding="8" style="border-collapse:collapse;font-size:20px">
     <tr><th>check</th><th>expected</th><th>actual</th><th>result</th></tr>${rows}</table>
     <style>.p{background:#bbf7d0}.f{background:#fecaca}</style></body></html>`,
  );
  await page.waitForTimeout(holdMs);
}

// ───────────────────────── fixtures (images) ─────────────────────────

export interface ImageSpec {
  /** sub folder under fixtures/, e.g. 'rules' */
  group: string;
  name: string;
  w?: number;
  h?: number;
  format?: 'jpeg' | 'png' | 'gif' | 'bmp';
  progressive?: boolean;
  /** exact file size in bytes (JPEG COM padding) */
  padTo?: number;
}

/** Create (if missing) a fixture image via tools/make-image.py (Pillow) and assert size/dimensions. */
export function ensureImage(spec: ImageSpec): string {
  const w = spec.w ?? 640;
  const h = spec.h ?? 640;
  const fmt = spec.format ?? (/\.png$/i.test(spec.name) ? 'png' : 'jpeg');
  const out = path.join(FIXTURES, spec.group, spec.name);
  const okNow = () => {
    if (!fs.existsSync(out)) return false;
    const d = readImageSize(out);
    if (!d || d.w !== w || d.h !== h) return false;
    if (spec.padTo && fs.statSync(out).size !== spec.padTo) return false;
    if (spec.progressive && d.sof !== 0xc2) return false;
    return true;
  };
  if (!okNow()) {
    const args = [path.join(TOOLS, 'make-image.py'), out, String(w), String(h), '--format', fmt];
    if (spec.progressive) args.push('--progressive');
    if (spec.padTo) args.push('--pad-to', String(spec.padTo));
    execFileSync('python3', ['-I', ...args], { stdio: 'pipe' });
  }
  const d = readImageSize(out);
  if (!d || d.w !== w || d.h !== h) throw new Error(`fixture ${out}: expected ${w}x${h}, got ${JSON.stringify(d)}`);
  if (spec.padTo && fs.statSync(out).size !== spec.padTo) throw new Error(`fixture ${out}: size != ${spec.padTo}`);
  if (spec.progressive && d.sof !== 0xc2) throw new Error(`fixture ${out}: not progressive (SOF ${d.sof})`);
  return out;
}

/** Read width/height from file header: PNG IHDR · JPEG SOFn · GIF · BMP. */
export function readImageSize(file: string): { w: number; h: number; type: string; sof?: number } | null {
  const b = fs.readFileSync(file);
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47) return { type: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length >= 10 && b.toString('ascii', 0, 3) === 'GIF') return { type: 'gif', w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (b.length >= 26 && b.toString('ascii', 0, 2) === 'BM') return { type: 'bmp', w: b.readInt32LE(18), h: Math.abs(b.readInt32LE(22)) };
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) {
        i += 2;
        continue;
      }
      const len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
        return { type: 'jpeg', sof: m, h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}
