// B04 · Outbox + Dispatcher (G4 · G5) + API ทดสอบ
// DESIGN.md หัวข้อ 5 (API contract ไป NGINX) · 6.2 (หยิบ G4) · 6.3 (ลองซ้ำ G5) · 6.6 (API ทดสอบ)
//
// - worker DISPATCH_CONCURRENCY ตัวใน process ของ web (เริ่มจาก src/instrumentation.ts → startDispatcher())
// - หยิบ 1 รายการต่อ 1 ทรานแซกชัน: ล็อกแถว dispatcher_state (FOR UPDATE) → เลือกชั้นตาม 4:1
//   → SELECT … FOR UPDATE SKIP LOCKED → PROCESSING + seq (ตั้งครั้งเดียวตอนหยิบครั้งแรก)
// - worker ที่หยิบเป็นผู้ลองซ้ำเอง (inline) ไม่เกิน 3 ครั้ง · ระหว่างครั้งรอ 200 ms · 60 วินาทีต่อครั้ง
// - บันทึก attempts 1 แถวต่อ 1 คำขอ HTTP (upstream = X-Upstream · request_id = X-Request-Id)
// - คิดสถานะด้วย lib/rules.ts (R1–R4 + G7) จาก answer และขนาดภาพจริง img_w/img_h
//
// ใช้ import แบบ relative เท่านั้น (vitest ไม่มี alias @/) · ไม่เรียก bugMode() ในไฟล์นี้
import { timingSafeEqual } from "node:crypto";
import { config } from "./config";
import { computeStatus, type Answer, type Status } from "./rules";

// ───────────────────────── ค่าคงที่ ─────────────────────────

export const MAX_ATTEMPTS = 3; // G5: ส่งรวมไม่เกิน 3 ครั้ง
export const ATTEMPT_TIMEOUT_MS = 60_000; // G5: เกิน 60 วินาที = ล้มเหลว 1 ครั้ง
export const RETRY_DELAY_MS = 200; // ระหว่างครั้งรอ 200 ms
export const PAUSED_POLL_MS = 250; // paused → ROLLBACK แล้วรอ 250 ms
export const IDLE_POLL_MS = 250; // คิวว่าง → รอแล้วลองใหม่
export const MAX_URGENT_STREAK = 4; // G4: เมื่อมีปกติรอ ด่วนติดกันได้ไม่เกิน 4
export const MODEL_NAME = "trained"; // เว็บใช้ค่านี้เสมอ
const DEFAULT_CONF_THRESHOLD = 0.25;
const CLASSES = ["car", "bus", "truck"] as const;

// ───────────────────────── ชนิดข้อมูล ─────────────────────────

export interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: any[]; rowCount?: number | null }>;
}
export type TxRunner = <T>(fn: (c: Queryable) => Promise<T>) => Promise<T>;
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface DispatcherDeps {
  /** คำสั่งเดี่ยว (auto-commit) */
  db: Queryable;
  /** ทรานแซกชันเดียว: COMMIT เมื่อสำเร็จ ROLLBACK เมื่อ throw */
  tx: TxRunner;
  fetch: FetchLike;
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
  retryDelayMs: number;
  pausedPollMs: number;
  idlePollMs: number;
  concurrency: number;
  sleep: (ms: number) => Promise<void>;
  log: (evt: string, fields?: Record<string, unknown>) => void;
}

export type PickClass = "urgent" | "normal";

export interface PickedItem {
  id: string;
  item_label: string;
  file: Buffer | Uint8Array;
  img_w: number;
  img_h: number;
  urgent: boolean;
  seq: number;
  attempts: number;
}

export type PickResult =
  | { kind: "paused" }
  | { kind: "empty" }
  | { kind: "picked"; item: PickedItem; cls: PickClass };

export interface AttemptOutcome {
  ok: boolean;
  /** 0 เมื่อเชื่อมต่อไม่ได้หรือหมดเวลาก่อนได้ header */
  httpStatus: number;
  upstream: string | null;
  requestId: string | null;
  error: string | null;
  raw: unknown;
  answer: Answer | null;
  tSend: Date;
  tRecv: Date;
}

export type FinalStatus = Status | "ERROR";

export interface ProcessResult {
  status: FinalStatus | "GONE";
  attempts: number;
  answer: Answer | null;
}

// ───────────────────────── SQL (ชื่อคงที่ ใช้ทั้งโค้ดจริงและ fake ใน unit test) ─────────────────────────

export const SQL = {
  /** ล็อกแถว dispatcher_state → การหยิบเรียงกันทีละครั้ง seq จึงต่อเนื่องไม่ชนกัน */
  lockState: `SELECT paused, consecutive_urgent, next_seq FROM dispatcher_state WHERE id = 1 FOR UPDATE`,
  /** "มีปกติรออยู่" = มีรายการปกติสถานะ QUEUED ณ ตอนหยิบ */
  queueFlags: `SELECT EXISTS (SELECT 1 FROM items WHERE status = 'QUEUED' AND urgent = true) AS has_u,
       EXISTS (SELECT 1 FROM items WHERE status = 'QUEUED' AND urgent = false) AS has_n`,
  /** ในกลุ่มเดียวกันเรียงตามเวลารับ */
  selectNext: `SELECT id, seq FROM items
 WHERE status = 'QUEUED' AND urgent = $1
 ORDER BY created_at, item_label, id
 LIMIT 1 FOR UPDATE SKIP LOCKED`,
  /** seq ตั้งครั้งเดียวตอนหยิบครั้งแรก (COALESCE) */
  markProcessing: `UPDATE items SET status = 'PROCESSING', picked_at = now(), seq = COALESCE(seq, $2)
 WHERE id = $1
 RETURNING id, item_label, file, img_w, img_h, urgent, seq, attempts`,
  advanceState: `UPDATE dispatcher_state SET
       next_seq = next_seq + $1,
       consecutive_urgent = CASE WHEN $2::boolean THEN consecutive_urgent + 1 ELSE 0 END
 WHERE id = 1`,
  /** attempts += 1 และเพิ่มแถว attempts ในคำสั่งเดียว (กันนับเกิน 3 ด้วย attempts < 3) */
  beginAttempt: `WITH u AS (
  UPDATE items SET attempts = attempts + 1
   WHERE id = $1 AND status = 'PROCESSING' AND attempts < ${MAX_ATTEMPTS}
  RETURNING id, attempts
)
INSERT INTO attempts (item_id, n, t_send) SELECT id, attempts, $2 FROM u
RETURNING id, n`,
  finishAttempt: `UPDATE attempts SET upstream = $2, request_id = $3, http_status = $4, error = $5, t_recv = $6
 WHERE id = $1`,
  finishOk: `UPDATE items SET status = $2, model_status = $2, upstream = $3, request_id = $4,
       raw = $5::jsonb, answer = $6::jsonb, error = NULL, finished_at = now()
 WHERE id = $1 AND status = 'PROCESSING'`,
  finishError: `UPDATE items SET status = 'ERROR', model_status = 'ERROR', upstream = $2, request_id = $3,
       error = $4, finished_at = now()
 WHERE id = $1 AND status = 'PROCESSING'`,
  /** web เริ่มใหม่: PROCESSING → QUEUED (คง seq และ attempts) · attempts = 3 → ERROR */
  recoverItems: `UPDATE items SET
       status       = CASE WHEN attempts >= ${MAX_ATTEMPTS} THEN 'ERROR' ELSE 'QUEUED' END,
       model_status = CASE WHEN attempts >= ${MAX_ATTEMPTS} THEN 'ERROR' ELSE model_status END,
       error        = CASE WHEN attempts >= ${MAX_ATTEMPTS} THEN COALESCE(error, 'ประมวลผลไม่สำเร็จ: web เริ่มใหม่ระหว่างครั้งที่ 3') ELSE error END,
       finished_at  = CASE WHEN attempts >= ${MAX_ATTEMPTS} THEN now() ELSE finished_at END
 WHERE status = 'PROCESSING'
 RETURNING id, status`,
  recoverAttempts: `UPDATE attempts SET error = COALESCE(error, 'ถูกขัดจังหวะ: web เริ่มใหม่'), t_recv = now()
 WHERE t_recv IS NULL`,
  /** B13: reset ล็อกตามลำดับเดียวกับ worker (dispatcher_state → items → attempts) กัน deadlock */
  resetLockState: `SELECT 1 FROM dispatcher_state WHERE id = 1 FOR UPDATE`,
  resetLockTables: `LOCK TABLE items, batches, attempts, overrides IN ACCESS EXCLUSIVE MODE`,
  resetTruncate: `TRUNCATE attempts, overrides, items, batches`,
  resetState: `UPDATE dispatcher_state SET paused = false, consecutive_urgent = 0, next_seq = 1 WHERE id = 1`,
  setPaused: `UPDATE dispatcher_state SET paused = $1 WHERE id = 1 RETURNING paused, consecutive_urgent, next_seq`,
  getState: `SELECT paused, consecutive_urgent, next_seq FROM dispatcher_state WHERE id = 1`,
} as const;

// ───────────────────────── G4 · เลือกชั้น ─────────────────────────

/**
 * ชั้นที่หยิบ = urgent ถ้า has_u AND (consecutive_urgent < 4 OR NOT has_n) ไม่อย่างนั้น normal
 * - ด่วนติดกัน 3 → ถัดไปเป็นด่วนได้ · ด่วนติดกัน 4 → ถัดไปต้องเป็นปกติ · ไม่มีปกติรอ → ด่วนกี่รายการก็ได้
 * คืน null เมื่อคิวว่าง
 */
export function choosePickClass(hasUrgent: boolean, hasNormal: boolean, consecutiveUrgent: number): PickClass | null {
  if (hasUrgent && (consecutiveUrgent < MAX_URGENT_STREAK || !hasNormal)) return "urgent";
  if (hasNormal) return "normal";
  return null;
}

/** หยิบ 1 รายการ (ต้องเรียกภายในทรานแซกชันเดียว · ดู pickNextTx) */
export async function pickNext(c: Queryable): Promise<PickResult> {
  const st = (await c.query(SQL.lockState)).rows[0];
  if (!st) return { kind: "empty" };
  if (st.paused) return { kind: "paused" };

  const flags = (await c.query(SQL.queueFlags)).rows[0] ?? {};
  const cls = choosePickClass(!!flags.has_u, !!flags.has_n, Number(st.consecutive_urgent));
  if (!cls) return { kind: "empty" };
  const pickUrgent = cls === "urgent";

  const row = (await c.query(SQL.selectNext, [pickUrgent])).rows[0];
  if (!row) return { kind: "empty" }; // ถูกทรานแซกชันอื่นล็อกอยู่ (SKIP LOCKED) → รอบหน้า

  const firstPick = row.seq === null || row.seq === undefined;
  const nextSeq = Number(st.next_seq);
  const upd = (await c.query(SQL.markProcessing, [row.id, nextSeq])).rows[0];
  if (!upd) return { kind: "empty" };
  await c.query(SQL.advanceState, [firstPick ? 1 : 0, pickUrgent]);

  return {
    kind: "picked",
    cls,
    item: {
      id: String(upd.id),
      item_label: String(upd.item_label),
      file: upd.file,
      img_w: Number(upd.img_w),
      img_h: Number(upd.img_h),
      urgent: !!upd.urgent,
      seq: Number(upd.seq),
      attempts: Number(upd.attempts),
    },
  };
}

export function pickNextTx(deps: Pick<DispatcherDeps, "tx">): Promise<PickResult> {
  return deps.tx((c) => pickNext(c));
}

// ───────────────────────── API contract (DESIGN.md หัวข้อ 5) ─────────────────────────

/** U+FFFD (replacement character) ในรูป UTF-8 percent-encode · ใช้แทน surrogate ที่ไม่มีคู่ */
const REPLACEMENT_PCT = "%EF%BF%BD";

/**
 * header ต้องเป็น ByteString ที่พิมพ์ได้ · ชื่อไฟล์ที่มีอักขระนอก ASCII ถูก percent-encode (UTF-8) เฉพาะตัวนั้น
 * - วนทีละ code point (for…of) ไม่ใช่ทีละ UTF-16 code unit → emoji / อักขระนอก BMP (คู่ surrogate) เข้ารหัสเป็น 4 ไบต์ได้ถูก
 * - surrogate ที่ไม่มีคู่ (สตริง UTF-16 ไม่สมบูรณ์) → %EF%BF%BD แทนการโยน URIError
 * - ผลลัพธ์มีเฉพาะ 0x20–0x7e เสมอ ไม่โยน error ไม่ว่าอินพุตเป็นอะไร
 */
export function headerSafe(v: string): string {
  let out = "";
  for (const ch of v) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x20 && cp <= 0x7e) out += ch;
    else if (cp >= 0xd800 && cp <= 0xdfff) out += REPLACEMENT_PCT;
    else out += encodeURIComponent(ch);
  }
  return out;
}

function round4(x: number): number {
  return Math.round(x * 10_000);
}

/**
 * แปลง raw → answer · คืน null เมื่อแปลงไม่ได้ (ไม่มี boxes)
 * answer = จำนวนกรอบที่ conf ≥ conf_threshold ของแต่ละคลาส (เทียบที่ทศนิยม 4 ตำแหน่ง)
 */
export function toAnswer(raw: unknown): Answer | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { boxes?: unknown; conf_threshold?: unknown };
  if (!Array.isArray(r.boxes)) return null;
  const th =
    typeof r.conf_threshold === "number" && Number.isFinite(r.conf_threshold)
      ? r.conf_threshold
      : DEFAULT_CONF_THRESHOLD;
  const out: Answer = { car: 0, bus: 0, truck: 0 };
  for (const b of r.boxes) {
    if (!b || typeof b !== "object") continue;
    const { cls, conf } = b as { cls?: unknown; conf?: unknown };
    if (typeof cls !== "string" || !(CLASSES as readonly string[]).includes(cls)) continue;
    const cf = typeof conf === "number" ? conf : Number(conf);
    if (!Number.isFinite(cf)) continue;
    if (round4(cf) >= round4(th)) out[cls as keyof Answer]++;
  }
  return out;
}

function isAbort(e: unknown): boolean {
  return !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";
}

function errText(e: unknown): string {
  if (e && typeof e === "object") {
    const any = e as { message?: string; cause?: { code?: string; message?: string } };
    const cause = any.cause?.code ?? any.cause?.message;
    return cause ? `${any.message ?? "error"} (${cause})` : String(any.message ?? e);
  }
  return String(e);
}

/**
 * ส่ง 1 คำขอ (= 1 ครั้งของ G5) ไป POST {AI_BASE_URL}/v1/detect
 * ล้มเหลว = HTTP ไม่ใช่ 200 · เกิน 60 วินาที (AbortController) · เชื่อมต่อไม่ได้ (http_status 0) · JSON แปลงไม่ได้
 */
export async function callModel(
  item: Pick<PickedItem, "id" | "item_label" | "file">,
  attempt: number,
  deps: Pick<DispatcherDeps, "fetch" | "baseUrl" | "apiKey" | "timeoutMs">,
): Promise<AttemptOutcome> {
  const url = `${deps.baseUrl.replace(/\/+$/, "")}/v1/detect`;
  const body = JSON.stringify({
    image_b64: Buffer.from(item.file as Uint8Array).toString("base64"),
    model: MODEL_NAME,
  });
  const ac = new AbortController();
  const tSend = new Date();
  const timer = setTimeout(() => ac.abort(), deps.timeoutMs);
  let httpStatus = 0;
  let upstream: string | null = null;
  let requestId: string | null = null;
  const done = (o: Partial<AttemptOutcome>): AttemptOutcome => ({
    ok: false,
    httpStatus,
    upstream,
    requestId,
    error: null,
    raw: null,
    answer: null,
    tSend,
    tRecv: new Date(),
    ...o,
  });
  try {
    const res = await deps.fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${deps.apiKey}`,
        "Content-Type": "application/json",
        "X-Item-Id": item.id,
        "X-Item-Name": headerSafe(item.item_label),
        "X-Attempt": String(attempt),
      },
      body,
      signal: ac.signal,
    });
    httpStatus = res.status;
    upstream = res.headers.get("x-upstream");
    requestId = res.headers.get("x-request-id");
    const text = await res.text(); // ยังอยู่ใต้ตัวจับเวลา 60 วินาที
    if (res.status !== 200) return done({ error: `HTTP ${res.status}` });
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return done({ error: "คำตอบไม่ใช่ JSON" });
    }
    const answer = toAnswer(raw);
    if (!answer) return done({ error: "คำตอบไม่มี boxes", raw });
    return done({ ok: true, raw, answer });
  } catch (e) {
    if (ac.signal.aborted || isAbort(e)) {
      return done({ error: `หมดเวลา ${Math.round(deps.timeoutMs / 1000)} วินาที` });
    }
    return done({ error: `เชื่อมต่อไม่ได้: ${errText(e)}` });
  } finally {
    clearTimeout(timer);
  }
}

// ───────────────────────── G5 · ลองซ้ำ inline ─────────────────────────

/**
 * ประมวลผล 1 รายการที่หยิบแล้ว (สถานะ PROCESSING)
 * ทุกครั้ง: attempts += 1 → ส่ง X-Attempt = attempts → บันทึก 1 แถวใน attempts
 * สำเร็จ → answer + สถานะจาก rules.ts · ครบ 3 ครั้งไม่สำเร็จ → ERROR (ไม่มีครั้งที่ 4)
 */
export async function processItem(
  item: PickedItem,
  deps: Pick<DispatcherDeps, "db" | "fetch" | "baseUrl" | "apiKey" | "timeoutMs" | "retryDelayMs" | "sleep" | "log">,
): Promise<ProcessResult> {
  let n = item.attempts;
  let last: AttemptOutcome | null = null;

  if (n >= MAX_ATTEMPTS) {
    await deps.db.query(SQL.finishError, [item.id, null, null, "ประมวลผลไม่สำเร็จครบ 3 ครั้ง"]);
    return { status: "ERROR", attempts: n, answer: null };
  }

  while (n < MAX_ATTEMPTS) {
    const begun = (await deps.db.query(SQL.beginAttempt, [item.id, new Date()])).rows[0];
    if (!begun) {
      // รายการหายไป (reset) หรือไม่ได้อยู่ใน PROCESSING แล้ว → เลิกทำ
      deps.log("item_gone", { item_id: item.id, item: item.item_label });
      return { status: "GONE", attempts: n, answer: null };
    }
    n = Number(begun.n);
    const out = await callModel(item, n, deps);
    last = out;
    await deps.db.query(SQL.finishAttempt, [
      begun.id,
      out.upstream,
      out.requestId,
      out.httpStatus,
      out.error,
      out.tRecv,
    ]);
    deps.log("attempt", {
      item_id: item.id,
      item: item.item_label,
      seq: item.seq,
      n,
      ok: out.ok,
      http_status: out.httpStatus,
      upstream: out.upstream,
      request_id: out.requestId,
      ms: out.tRecv.getTime() - out.tSend.getTime(),
      error: out.error,
    });

    if (out.ok && out.answer) {
      const status = computeStatus(out.answer, { width: item.img_w, height: item.img_h });
      await deps.db.query(SQL.finishOk, [
        item.id,
        status,
        out.upstream,
        out.requestId,
        JSON.stringify(out.raw),
        JSON.stringify(out.answer),
      ]);
      deps.log("done", { item_id: item.id, item: item.item_label, seq: item.seq, status, attempts: n });
      return { status, attempts: n, answer: out.answer };
    }
    if (n < MAX_ATTEMPTS) await deps.sleep(deps.retryDelayMs);
  }

  const reason = `ประมวลผลไม่สำเร็จครบ ${MAX_ATTEMPTS} ครั้ง: ${last?.error ?? "ไม่ทราบสาเหตุ"}`;
  await deps.db.query(SQL.finishError, [item.id, last?.upstream ?? null, last?.requestId ?? null, reason]);
  deps.log("done", { item_id: item.id, item: item.item_label, seq: item.seq, status: "ERROR", attempts: n });
  return { status: "ERROR", attempts: n, answer: null };
}

// ───────────────────────── worker ─────────────────────────

/** 1 รอบของ worker: หยิบ → ประมวลผล · คืนชนิดผลการหยิบ */
export async function runOnce(deps: DispatcherDeps): Promise<PickResult["kind"]> {
  const r = await pickNextTx(deps);
  if (r.kind === "picked") await processItem(r.item, deps);
  return r.kind;
}

/** ทำจนคิวว่างหรือ paused (ใช้ใน unit test และงานแบบ batch) · คืนจำนวนรายการที่ทำ */
export async function drain(deps: DispatcherDeps, concurrency = deps.concurrency): Promise<number> {
  let count = 0;
  const one = async () => {
    for (;;) {
      const k = await runOnce(deps);
      if (k !== "picked") return;
      count++;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, one));
  return count;
}

async function workerLoop(id: number, deps: DispatcherDeps, h: DispatcherHandle): Promise<void> {
  while (!h.stopped) {
    try {
      const k = await runOnce(deps);
      if (k === "picked") continue;
      await deps.sleep(k === "paused" ? deps.pausedPollMs : deps.idlePollMs);
    } catch (e) {
      deps.log("worker_error", { worker: id, error: errText(e) });
      await deps.sleep(1000);
    }
  }
}

/** web เริ่มใหม่ขณะมี PROCESSING → QUEUED (คง seq/attempts) · attempts = 3 → ERROR */
export async function recoverProcessing(deps: Pick<DispatcherDeps, "tx">): Promise<{ requeued: number; errored: number }> {
  return deps.tx(async (c) => {
    const rows = (await c.query(SQL.recoverItems)).rows;
    await c.query(SQL.recoverAttempts);
    const errored = rows.filter((r) => r.status === "ERROR").length;
    return { requeued: rows.length - errored, errored };
  });
}

// ───────────────────────── ค่าเริ่มต้น + startDispatcher ─────────────────────────

export function logLine(evt: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), tag: config.studentTag, src: "dispatcher", evt, ...fields }));
}

const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function defaultDeps(over: Partial<DispatcherDeps> = {}): Promise<DispatcherDeps> {
  // import ./db เฉพาะเมื่อไม่ได้ส่ง db/tx มา (unit test ไม่ต้องสร้าง pg Pool)
  const dbm = !over.db || !over.tx ? await import("./db") : null;
  return {
    db: (over.db ?? dbm?.pool) as Queryable,
    tx: (over.tx ?? dbm?.tx) as TxRunner,
    fetch: (u, i) => fetch(u, i),
    baseUrl: config.aiBaseUrl,
    apiKey: config.aiApiKey,
    timeoutMs: ATTEMPT_TIMEOUT_MS,
    retryDelayMs: RETRY_DELAY_MS,
    pausedPollMs: PAUSED_POLL_MS,
    idlePollMs: IDLE_POLL_MS,
    concurrency: Math.max(1, config.dispatchConcurrency),
    sleep: sleepReal,
    log: logLine,
    ...over,
  };
}

export interface DispatcherHandle {
  stopped: boolean;
  workers: Promise<void>[];
  stop: () => Promise<void>;
}

const G = globalThis as unknown as { __rcDispatcher?: DispatcherHandle };

/**
 * เริ่ม Dispatcher (เรียกจาก src/instrumentation.ts หลัง initDatabase())
 * เรียกซ้ำได้ — มี worker ชุดเดียวต่อ process
 */
export async function startDispatcher(over: Partial<DispatcherDeps> = {}): Promise<DispatcherHandle> {
  if (G.__rcDispatcher && !G.__rcDispatcher.stopped) return G.__rcDispatcher;
  const deps = await defaultDeps(over);
  const h: DispatcherHandle = {
    stopped: false,
    workers: [],
    stop: async () => {
      h.stopped = true;
      await Promise.allSettled(h.workers);
      if (G.__rcDispatcher === h) G.__rcDispatcher = undefined;
    },
  };
  G.__rcDispatcher = h;

  for (let i = 0; ; i++) {
    try {
      const r = await recoverProcessing(deps);
      deps.log("recover", r);
      break;
    } catch (e) {
      deps.log("recover_error", { error: errText(e), try: i + 1 });
      if (i >= 29) break;
      await deps.sleep(1000);
    }
  }

  for (let i = 0; i < deps.concurrency; i++) h.workers.push(workerLoop(i, deps, h));
  deps.log("start", {
    concurrency: deps.concurrency,
    ai_mode: config.aiMode,
    base_url: deps.baseUrl,
  });
  return h;
}

export async function stopDispatcher(): Promise<void> {
  await G.__rcDispatcher?.stop();
}

// ───────────────────────── API ทดสอบ (DESIGN.md 6.6 · 14.3) ─────────────────────────

/** reset: ล้างรายการ ผล การแก้ผล (คงบัญชี) · ตั้ง Dispatcher ทำงาน · next_seq = 1 · ตัวนับ /telemetry มาจาก attempts จึงล้างไปด้วย */
export async function resetAll(deps: Pick<DispatcherDeps, "tx">): Promise<void> {
  await deps.tx(async (c) => {
    // B13: ล็อกตามลำดับเดียวกับ worker (dispatcher_state → items → attempts) กัน deadlock กับ pick/beginAttempt
    await c.query(SQL.resetLockState);
    await c.query(SQL.resetLockTables);
    await c.query(SQL.resetTruncate);
    await c.query(SQL.resetState);
  });
}

export interface DispatcherState {
  paused: boolean;
  consecutive_urgent: number;
  next_seq: number;
}

function toState(r: any): DispatcherState {
  return { paused: !!r?.paused, consecutive_urgent: Number(r?.consecutive_urgent ?? 0), next_seq: Number(r?.next_seq ?? 1) };
}

/** หยุด/เปิด Dispatcher · worker ที่กำลังเรียกโมเดลทำรายการนั้นจนจบ แต่ไม่หยิบรายการใหม่ */
export async function setPaused(paused: boolean, deps: Pick<DispatcherDeps, "db">): Promise<DispatcherState> {
  return toState((await deps.db.query(SQL.setPaused, [paused])).rows[0]);
}

export async function getDispatcherState(deps: Pick<DispatcherDeps, "db">): Promise<DispatcherState> {
  return toState((await deps.db.query(SQL.getState)).rows[0]);
}

function sameKey(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** 404 เมื่อ ENABLE_TEST_API ไม่ใช่ 1 · 403 เมื่อ X-Test-Key ไม่ตรง TEST_KEY · ผ่าน → null (อ่าน env สดทุกครั้ง) */
export function testApiGuard(req: Request): Response | null {
  if (process.env.ENABLE_TEST_API !== "1") return Response.json({ error: "not found" }, { status: 404 });
  const want = process.env.TEST_KEY ?? config.testKey;
  const got = req.headers.get("x-test-key") ?? "";
  if (!want || !sameKey(got, want)) return Response.json({ error: "X-Test-Key ไม่ถูกต้อง" }, { status: 403 });
  return null;
}

/** POST /api/test/reset */
export async function handleTestReset(req: Request, over: Partial<DispatcherDeps> = {}): Promise<Response> {
  const g = testApiGuard(req);
  if (g) return g;
  const deps = await defaultDeps(over);
  await resetAll(deps);
  deps.log("test_reset", {});
  return Response.json({ ok: true, paused: false, next_seq: 1 });
}

/** POST /api/test/dispatcher body {"paused": true|false} */
export async function handleTestDispatcher(req: Request, over: Partial<DispatcherDeps> = {}): Promise<Response> {
  const g = testApiGuard(req);
  if (g) return g;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const paused = (body as { paused?: unknown } | null)?.paused;
  if (typeof paused !== "boolean") {
    return Response.json({ error: 'body ต้องเป็น {"paused": true} หรือ {"paused": false}' }, { status: 400 });
  }
  const deps = await defaultDeps(over);
  const st = await setPaused(paused, deps);
  deps.log("test_dispatcher", { paused: st.paused });
  return Response.json({ ok: true, ...st });
}

/** GET /api/test/dispatcher → สถานะปัจจุบัน (ช่วยตรวจ) */
export async function handleTestDispatcherGet(req: Request, over: Partial<DispatcherDeps> = {}): Promise<Response> {
  const g = testApiGuard(req);
  if (g) return g;
  const deps = await defaultDeps(over);
  return Response.json(await getDispatcherState(deps));
}
