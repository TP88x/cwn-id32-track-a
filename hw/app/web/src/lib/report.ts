// B07 · รายงานรายวัน (G9 G10 G11) + /telemetry — DESIGN.md หัวข้อ 9 และ 10
import { promises as dns } from "node:dns";
import { config } from "./config";

export type ReportCounts = {
  unit: string;
  total: number;
  ok: number;
  warn: number;
  alert: number;
  invalid: number;
  error: number;
};
export type ReportRow = ReportCounts & { okRate: string; tenths: number | null; alertRed: boolean };

export const UNITS = ["U1", "U2"] as const;
export const CSV_HEADER = "date,unit,total,ok,warn,alert,invalid,error,ok_rate";

/** tenths = floor((2000·ok + d) / (2d)) เมื่อ d = ok+warn+alert > 0 · ไม่งั้น null (NA) — จำนวนเต็มล้วน */
export function okRateTenths(ok: number, warn: number, alert: number): number | null {
  const d = ok + warn + alert;
  if (d <= 0) return null;
  return Math.floor((2000 * ok + d) / (2 * d));
}
export function formatTenths(t: number | null): string {
  return t === null ? "NA" : `${Math.floor(t / 10)}.${t % 10}`;
}
export function isRed(t: number | null): boolean {
  return t !== null && t < 700;
}

export function buildRow(c: Partial<ReportCounts> & { unit: string }): ReportRow {
  const base: ReportCounts = {
    unit: c.unit,
    total: Number(c.total ?? 0),
    ok: Number(c.ok ?? 0),
    warn: Number(c.warn ?? 0),
    alert: Number(c.alert ?? 0),
    invalid: Number(c.invalid ?? 0),
    error: Number(c.error ?? 0),
  };
  const tenths = okRateTenths(base.ok, base.warn, base.alert);
  return { ...base, tenths, okRate: formatTenths(tenths), alertRed: isRed(tenths) };
}

/** แสดง U1 และ U2 เสมอ (ไม่มีรายการ = 0 และ NA) */
export function buildRows(found: Partial<ReportCounts> & { unit: string }[] | any[]): ReportRow[] {
  const byUnit = new Map<string, any>(found.map((r: any) => [r.unit, r]));
  const units = [...UNITS, ...[...byUnit.keys()].filter((u) => !(UNITS as readonly string[]).includes(u)).sort()];
  return units.map((u) => buildRow({ unit: u, ...(byUnit.get(u) ?? {}) }));
}

export function toCsv(date: string, rows: ReportRow[]): string {
  const lines = rows.map((r) =>
    [date, r.unit, r.total, r.ok, r.warn, r.alert, r.invalid, r.error, r.okRate].join(","),
  );
  return [CSV_HEADER, ...lines].join("\r\n") + "\r\n";
}

/** วันนี้ตามเวลา Asia/Bangkok (YYYY-MM-DD) */
export function todayBangkok(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** ใช้สถานะปัจจุบันของ items (หลังการแก้ผล) */
export async function getReport(date: string): Promise<ReportRow[]> {
  const { query } = await import("./db");
  const r = await query(
    `SELECT unit,
       count(*) FILTER (WHERE status IN ('OK','WARN','ALERT','INVALID','ERROR'))::int AS total,
       count(*) FILTER (WHERE status = 'OK')::int      AS ok,
       count(*) FILTER (WHERE status = 'WARN')::int    AS warn,
       count(*) FILTER (WHERE status = 'ALERT')::int   AS alert,
       count(*) FILTER (WHERE status = 'INVALID')::int AS invalid,
       count(*) FILTER (WHERE status = 'ERROR')::int   AS error
     FROM items
     WHERE (created_at AT TIME ZONE 'Asia/Bangkok')::date = $1::date
     GROUP BY unit`,
    [date],
  );
  return buildRows(r.rows);
}
export async function getReportCsv(date: string): Promise<string> {
  return toCsv(date, await getReport(date));
}

// ───────────────────────── /telemetry ─────────────────────────

export type AttemptEvt = { upstream: string | null; http_status: number | null; t: number };
export type UpstreamInfo = { upstream: string; state: "up" | "down"; count: number };
const STALE_MS = 30_000;

export function splitUpstreams(h: string | null | undefined): string[] {
  return (h ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** events เรียงเก่า→ใหม่ · known = ที่อยู่ที่จำไว้จาก DNS */
export function computeUpstreams(events: AttemptEvt[], known: string[], now: number): UpstreamInfo[] {
  type S = { count: number; lastFail: boolean | null; lastAt: number; lastAnswer: number };
  const m = new Map<string, S>();
  const get = (a: string) => {
    let s = m.get(a);
    if (!s) m.set(a, (s = { count: 0, lastFail: null, lastAt: -1, lastAnswer: -1 }));
    return s;
  };
  for (const k of known) get(k);
  for (const e of events) {
    const addrs = splitUpstreams(e.upstream);
    addrs.forEach((a, i) => {
      const s = get(a);
      const last = i === addrs.length - 1;
      const st = e.http_status ?? 0;
      const fail = !last || st === 0 || st === 502 || st === 504;
      if (e.t >= s.lastAt) {
        s.lastAt = e.t;
        s.lastFail = fail;
      }
      if (last && st === 200) {
        s.count++;
        s.lastAnswer = Math.max(s.lastAnswer, e.t);
      }
    });
  }
  const anyRecent = [...m.values()].some((s) => s.lastAnswer >= 0 && now - s.lastAnswer <= STALE_MS);
  return [...m.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([upstream, s]) => {
      const recent = s.lastAnswer >= 0 && now - s.lastAnswer <= STALE_MS;
      const down = s.lastFail === true || (!recent && anyRecent);
      return { upstream, state: down ? "down" : "up", count: s.count };
    });
}

// จำที่อยู่ที่ DNS ตอบตั้งแต่เริ่ม — ไม่ลบแม้ container หยุด
// B13: ใช้ dns.Resolver (c-ares · ไม่ใช้ libuv threadpool) + timeout + ถามซ้ำไม่เกินทุก 10 วินาที
// เดิมใช้ dns.lookup (getaddrinfo ใน threadpool 4 เธรด) — เมื่อ mock-ai-1 หยุด ชื่อนี้ค้างหลายวินาที
// หน้า /telemetry ที่ดึงทุก 1 วินาทีจึงกินเธรดจนหมด และ Dispatcher resolve "nginx" ไม่ได้ (UND_ERR_CONNECT_TIMEOUT) → V16 ล้ม
const g = globalThis as unknown as { __rcKnownUp?: Set<string>; __rcKnownAt?: number; __rcKnownP?: Promise<void> };
const knownSet = () => (g.__rcKnownUp ??= new Set<string>());
const REFRESH_MS = 10_000;

async function resolveAll(): Promise<void> {
  const set = knownSet();
  const r = new dns.Resolver({ timeout: 500, tries: 1 });
  await Promise.all(
    config.mockUpstreamHosts.map(async (h) => {
      try {
        for (const a of await r.resolve4(h)) set.add(`${a}:${config.mockUpstreamPort}`);
      } catch {}
    }),
  );
}

export async function refreshKnownUpstreams(): Promise<string[]> {
  const now = Date.now();
  if (!g.__rcKnownP && now - (g.__rcKnownAt ?? 0) >= REFRESH_MS) {
    g.__rcKnownAt = now;
    g.__rcKnownP = resolveAll().finally(() => {
      g.__rcKnownP = undefined;
    });
  }
  // รอผลครั้งแรกไม่เกิน 1.5 วินาที · ครั้งต่อไปใช้ค่าที่จำไว้ทันที
  if (g.__rcKnownP && knownSet().size === 0) {
    await Promise.race([g.__rcKnownP, new Promise((r) => setTimeout(r, 1500))]);
  }
  return [...knownSet()];
}

export async function getTelemetry(): Promise<{ pending: number; upstreams: UpstreamInfo[] }> {
  const { query } = await import("./db");
  const known = config.aiMode === "mock" ? await refreshKnownUpstreams() : [];
  const p = await query(`SELECT count(*)::int AS n FROM items WHERE NOT urgent AND status IN ('QUEUED','PROCESSING')`);
  const a = await query(
    `SELECT upstream, http_status, extract(epoch from coalesce(t_recv, t_send))*1000 AS t
       FROM attempts WHERE upstream IS NOT NULL AND upstream <> '' ORDER BY id`,
  );
  const events = a.rows.map((r: any) => ({ upstream: r.upstream, http_status: r.http_status, t: Number(r.t) }));
  return { pending: p.rows[0].n, upstreams: computeUpstreams(events, known, Date.now()) };
}
