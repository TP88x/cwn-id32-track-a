/**
 * Helpers for T10 (ops.spec.ts): seeding result sets, override API, report/CSV, nginx log, mock-ai-1 control.
 * Builds on helpers.ts (T08) without modifying it.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import { BASE, FIXTURES, TEST_KEY, apiLogin, ensureImage, expect, fetchResults, submitAPI, waitFinal } from './helpers';
import type { ApiRow, User } from './helpers';

export const APP_DIR = path.resolve(__dirname, '../..');
export const STACK_SH = path.join(APP_DIR, 'tools', 'stack.sh');
export const REASON_OK = 'นับรถผิดจุด'; // 11 chars

/** "วันนี้" ตาม Asia/Bangkok รูปแบบ YYYY-MM-DD */
export const todayBkk = (offsetDays = 0): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(Date.now() + offsetDays * 86_400_000));

// ───────────── fixtures ─────────────
export type Kind = 'OK' | 'WARN' | 'ALERT' | 'INVALID' | 'ERROR';
const KIND_SPEC: Record<Kind, { prefix: string; ext: string; h: number }> = {
  OK: { prefix: 'c5_b0_t0_', ext: 'o', h: 640 },
  WARN: { prefix: 'c16_b0_t0_', ext: 'w', h: 640 },
  ALERT: { prefix: 'c5_b0_t8_', ext: 'a', h: 640 },
  INVALID: { prefix: 'c5_b0_t0_', ext: 'i', h: 319 },
  ERROR: { prefix: 'c5_b0_t0_', ext: 'e', h: 640 },
};

/** Create fixture images (one Pillow build per group/size, others are copies). Returns absolute paths. */
export function ensureFixtureFile(group: string, name: string, h = 640): string {
  const base = ensureImage({ group, name: `_base_${h}.jpg`, w: 640, h });
  const out = path.join(FIXTURES, group, name);
  if (!fs.existsSync(out)) fs.copyFileSync(base, out);
  return out;
}

export function kindNames(kind: Kind, n: number, tag = ''): string[] {
  const s = KIND_SPEC[kind];
  return Array.from({ length: n }, (_, i) => {
    const k = String(i + 1).padStart(3, '0');
    const suffix = kind === 'INVALID' ? `${tag}${s.ext}${k}_s319` : kind === 'ERROR' ? `${tag}${s.ext}${k}_poison` : `${tag}${s.ext}${k}`;
    return `${s.prefix}${suffix}.jpg`;
  });
}

export type Counts = Partial<Record<Kind, number>>;

/** Submit (API, not recorded) the given counts as `user`, in batches ≤ 30, then P-WAIT. Returns names. */
export async function seed(user: User, counts: Counts, tag = '', group = 'ops_report'): Promise<string[]> {
  const ctx = await apiLogin(user);
  try {
    const names: string[] = [];
    const files: string[] = [];
    for (const kind of Object.keys(counts) as Kind[]) {
      for (const n of kindNames(kind, counts[kind] ?? 0, tag)) {
        names.push(n);
        files.push(ensureFixtureFile(group, n, KIND_SPEC[kind].h));
      }
    }
    for (let i = 0; i < files.length; i += 30) {
      const r = await submitAPI(ctx, files.slice(i, i + 30));
      expect(r.status, `seed batch ${i / 30} → ${JSON.stringify(r.body)}`).toBe(201);
    }
    await waitFinal(ctx, names, counts.ERROR ? 90_000 : 60_000);
    return names;
  } finally {
    await ctx.dispose();
  }
}

// ───────────── override API ─────────────
export async function override(req: APIRequestContext, id: string, status: string, reason: string) {
  const r = await req.post(`${BASE}/api/results/${id}/override`, { data: { status, reason } });
  let body: any = null;
  try {
    body = await r.json();
  } catch {
    body = await r.text().catch(() => null);
  }
  return { status: r.status(), body };
}

export async function rowByItem(req: APIRequestContext, item: string): Promise<ApiRow> {
  const rows = await fetchResults(req);
  const row = rows.find((r) => r.item === item);
  expect(row, `row ${item}`).toBeTruthy();
  return row!;
}

// ───────────── report / CSV ─────────────
export function parseCsv(text: string): string[][] {
  return text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => l.split(','));
}
export const CSV_HEADER = 'date,unit,total,ok,warn,alert,invalid,error,ok_rate';

// ───────────── telemetry ─────────────
export async function readUpstreams(page: Page): Promise<{ upstream: string; state: string; count: number }[]> {
  const rows = page.getByTestId('upstream-row');
  const n = await rows.count();
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = rows.nth(i);
    out.push({
      upstream: (await r.getAttribute('data-upstream')) ?? '',
      state: (await r.getAttribute('data-state')) ?? '',
      count: Number((await r.getAttribute('data-count')) ?? 'NaN'),
    });
  }
  return out;
}
export async function readPending(page: Page): Promise<number> {
  return Number(((await page.getByTestId('telemetry-pending').first().innerText()) || '').replace(/\D/g, ''));
}

// ───────────── nginx log ─────────────
export function nginxLogPath(): string {
  return execFileSync('bash', [STACK_SH, 'nginx-log'], { encoding: 'utf8' }).trim();
}
export function logLineCount(): number {
  const p = nginxLogPath();
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).length : 0;
}
export interface LogLine {
  requestId: string; time: string; upstreamAddr: string; urt: string; rt: string; status: string; method: string; uri: string; tag: string; fields: number;
}
export function logLinesSince(skip: number): LogLine[] {
  const p = nginxLogPath();
  return fs
    .readFileSync(p, 'utf8')
    .split('\n')
    .filter(Boolean)
    .slice(skip)
    .map((l) => {
      const f = l.split('|');
      return { requestId: f[0], time: f[1], upstreamAddr: f[2], urt: f[3], rt: f[4], status: f[5], method: f[6], uri: f[7], tag: f[8], fields: f.length };
    });
}

// ───────────── mock-ai-1 ─────────────
export function stack(cmd: 'stop-mock1' | 'start-mock1' | 'status'): string {
  return execFileSync('bash', [STACK_SH, cmd], { encoding: 'utf8', timeout: 120_000 });
}

export async function resetKey(req: APIRequestContext) {
  return req.post(`${BASE}/api/test/reset`, { headers: { 'X-Test-Key': TEST_KEY } });
}
