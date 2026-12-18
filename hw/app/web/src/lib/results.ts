// รายการผล (FR-09 · FR-24 · FR-25) และการแก้ผล (FR-10 · G8)
// ใช้ relative import เพื่อให้ vitest โหลดได้โดยไม่ต้องตั้ง alias
import { query, tx } from "./db";
import { evaluateStatus, type RuleHit } from "./rules";
import type { SessionUser } from "./auth";

export const ALL_STATUSES = ["QUEUED", "PROCESSING", "OK", "WARN", "ALERT", "INVALID", "ERROR"] as const;
export type ItemStatus = (typeof ALL_STATUSES)[number];
export const FINAL_STATUSES: readonly ItemStatus[] = ["OK", "WARN", "ALERT", "INVALID", "ERROR"];
/** ค่าใหม่ของการแก้ผล (G8) */
export const OVERRIDE_STATUSES = ["OK", "WARN", "ALERT", "INVALID"] as const;
export const MIN_REASON_CHARS = 10;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(s: string): boolean {
  return UUID_RE.test(s);
}

/** G8: จำนวนตัวอักษร = จำนวน Unicode code point หลังตัดช่องว่างหัวท้าย */
export function reasonLength(reason: string): number {
  return Array.from(reason.trim()).length;
}

export type OverrideCheck =
  | { ok: true; status: (typeof OVERRIDE_STATUSES)[number]; reason: string }
  | { ok: false; error: string };

/** ตรวจ body ของการแก้ผล (ไม่แตะฐานข้อมูล) */
export function checkOverrideInput(body: unknown): OverrideCheck {
  const b = (body ?? {}) as Record<string, unknown>;
  const status = typeof b.status === "string" ? b.status.trim() : "";
  const reason = typeof b.reason === "string" ? b.reason : "";
  if (!(OVERRIDE_STATUSES as readonly string[]).includes(status)) {
    return { ok: false, error: "สถานะใหม่ต้องเป็น OK WARN ALERT หรือ INVALID" };
  }
  const n = reasonLength(reason);
  if (n < MIN_REASON_CHARS) {
    return { ok: false, error: `เหตุผลต้องมีอย่างน้อย ${MIN_REASON_CHARS} ตัวอักษร (ตอนนี้ ${n})` };
  }
  return { ok: true, status: status as (typeof OVERRIDE_STATUSES)[number], reason: reason.trim() };
}

export interface ResultReason {
  rule: string;
  status: string;
  detail: string;
}

export interface ResultRow {
  id: string;
  item: string;
  unit: string;
  urgent: boolean;
  status: ItemStatus;
  originalStatus: string;
  seq: string;
  attempts: number;
  upstream: string;
  requestId: string;
  createdAt: string;
  imgW: number;
  imgH: number;
  answer: { car: number; bus: number; truck: number } | null;
  reasons: ResultReason[];
  error: string | null;
  override: { by: string; at: string; reason: string; from: string; to: string } | null;
}

/** เหตุผลของสถานะ (US-25): กติกาที่เข้าจาก answer + ขนาดภาพจริง */
export function reasonsFor(r: {
  status: string;
  answer: { car: number; bus: number; truck: number } | null;
  img_w: number;
  img_h: number;
  error: string | null;
  attempts: number;
}): ResultReason[] {
  if (r.status === "QUEUED") return [{ rule: "-", status: "QUEUED", detail: "รอในคิว" }];
  if (r.status === "PROCESSING") return [{ rule: "-", status: "PROCESSING", detail: `กำลังประมวลผล (ครั้งที่ ${Math.max(1, r.attempts)})` }];
  if (r.status === "ERROR" && !r.answer) {
    return [{ rule: "G5", status: "ERROR", detail: `ประมวลผลไม่สำเร็จ ${r.attempts} ครั้ง${r.error ? ` · ${r.error}` : ""}` }];
  }
  const ev = evaluateStatus(r.answer ?? { car: 0, bus: 0, truck: 0 }, { width: r.img_w, height: r.img_h });
  const hits: ResultReason[] = ev.hits.map((h: RuleHit) => ({ rule: h.rule, status: h.status, detail: h.detail }));
  if (hits.length === 0) hits.push({ rule: "-", status: "OK", detail: `T = ${ev.total} · H = ${ev.heavy} ไม่เข้ากติกาใด` });
  return hits;
}

function iso(v: unknown): string {
  return v instanceof Date ? v.toISOString() : v ? String(v) : "";
}

const LIST_SQL = `
SELECT i.id, i.item_label, i.unit, i.urgent, i.status, i.seq, i.attempts, i.upstream, i.request_id,
       i.created_at, i.img_w, i.img_h, i.answer, i.error,
       CASE WHEN i.model_status IS NOT NULL THEN i.model_status
            WHEN fo.old_status IS NOT NULL THEN fo.old_status
            WHEN i.status IN ('OK','WARN','ALERT','INVALID','ERROR') THEN i.status
            ELSE '' END AS original_status,
       lo.old_status AS lo_old, lo.new_status AS lo_new, lo.reason AS lo_reason, lo.at AS lo_at, lu.username AS lo_by
  FROM items i
  LEFT JOIN LATERAL (SELECT old_status FROM overrides o WHERE o.item_id = i.id ORDER BY o.id ASC LIMIT 1) fo ON true
  LEFT JOIN LATERAL (SELECT * FROM overrides o WHERE o.item_id = i.id ORDER BY o.id DESC LIMIT 1) lo ON true
  LEFT JOIN users lu ON lu.id = lo.user_id
`;

function toRow(r: any): ResultRow {
  const answer = r.answer
    ? { car: Number(r.answer.car ?? 0), bus: Number(r.answer.bus ?? 0), truck: Number(r.answer.truck ?? 0) }
    : null;
  return {
    id: r.id,
    item: r.item_label,
    unit: r.unit,
    urgent: !!r.urgent,
    status: r.status,
    originalStatus: r.original_status ?? "",
    seq: r.seq == null ? "" : String(r.seq),
    attempts: Number(r.attempts ?? 0),
    upstream: r.upstream ?? "",
    requestId: r.request_id ?? "",
    createdAt: iso(r.created_at),
    imgW: Number(r.img_w),
    imgH: Number(r.img_h),
    answer,
    reasons: reasonsFor({ status: r.status, answer, img_w: r.img_w, img_h: r.img_h, error: r.error, attempts: Number(r.attempts ?? 0) }),
    error: r.error ?? null,
    override: r.lo_new
      ? { by: r.lo_by ?? "", at: iso(r.lo_at), reason: r.lo_reason, from: r.lo_old, to: r.lo_new }
      : null,
  };
}

/** WHERE ตามสิทธิ์ (G12) */
function scope(u: SessionUser, params: unknown[]): string {
  if (u.role === "reviewer") return "true";
  if (u.role === "staff" && u.unit) {
    params.push(u.unit);
    return `i.unit = $${params.length}`;
  }
  return "false";
}

/** ทุกรายการที่ผู้ใช้เห็นได้ ไม่แบ่งหน้า ใหม่อยู่บน · counts นับทุกสถานะก่อนกรอง */
export async function listResults(
  u: SessionUser,
  status?: string | null,
): Promise<{ rows: ResultRow[]; counts: Record<string, number> }> {
  const params: unknown[] = [];
  const where = [scope(u, params)];
  const countWhere = where[0];
  const countParams = [...params];
  if (status && (ALL_STATUSES as readonly string[]).includes(status)) {
    params.push(status);
    where.push(`i.status = $${params.length}`);
  }
  const [list, cnt] = await Promise.all([
    query(`${LIST_SQL} WHERE ${where.join(" AND ")} ORDER BY i.created_at DESC, i.item_label DESC, i.id DESC`, params),
    query(`SELECT i.status, count(*)::int AS n FROM items i WHERE ${countWhere} GROUP BY i.status`, countParams),
  ]);
  const counts: Record<string, number> = Object.fromEntries(ALL_STATUSES.map((s) => [s, 0]));
  for (const c of cnt.rows) counts[c.status] = Number(c.n);
  return { rows: list.rows.map(toRow), counts };
}

/** รายการเดียว + กรอบรถ (raw) สำหรับดูภาพ · null เมื่อไม่มีหรือไม่มีสิทธิ์ */
export async function getResultDetail(
  u: SessionUser,
  id: string,
): Promise<{ row: ResultRow; raw: unknown; history: Array<Record<string, unknown>> } | "forbidden" | null> {
  if (!isUuid(id)) return null;
  const r = await query(`${LIST_SQL} WHERE i.id = $1`, [id]);
  if (!r.rows[0]) return null;
  const row = toRow(r.rows[0]);
  if (!(u.role === "reviewer" || (u.role === "staff" && u.unit === row.unit))) return "forbidden";
  const extra = await query("SELECT raw FROM items WHERE id = $1", [id]);
  const hist = await query(
    `SELECT o.old_status, o.new_status, o.reason, o.at, us.username
       FROM overrides o JOIN users us ON us.id = o.user_id WHERE o.item_id = $1 ORDER BY o.id`,
    [id],
  );
  return {
    row,
    raw: extra.rows[0]?.raw ?? null,
    history: hist.rows.map((h) => ({ from: h.old_status, to: h.new_status, reason: h.reason, at: iso(h.at), by: h.username })),
  };
}

export type OverrideResult =
  | { status: 200; row: { id: string; status: string; originalStatus: string } }
  | { status: 400 | 404; error: string };

/**
 * แก้ผล (G8) ในทรานแซกชันเดียว: ล็อกแถว → ตรวจว่าเป็นสถานะสุดท้าย → บันทึก overrides
 * (สถานะเดิม สถานะใหม่ เหตุผล ผู้แก้ เวลา) → เปลี่ยน items.status · model_status ไม่เปลี่ยน
 */
export async function applyOverride(u: SessionUser, id: string, body: unknown): Promise<OverrideResult> {
  if (!isUuid(id)) return { status: 404, error: "ไม่พบรายการ" };
  const chk = checkOverrideInput(body);
  if (!chk.ok) return { status: 400, error: chk.error };
  return tx(async (c) => {
    const r = await c.query("SELECT id, status, model_status FROM items WHERE id = $1 FOR UPDATE", [id]);
    const it = r.rows[0];
    if (!it) return { status: 404 as const, error: "ไม่พบรายการ" };
    if (!FINAL_STATUSES.includes(it.status)) {
      return { status: 400 as const, error: "รายการนี้ยังไม่มีผลสุดท้ายให้แก้" };
    }
    await c.query(
      "INSERT INTO overrides (item_id, user_id, old_status, new_status, reason) VALUES ($1, $2, $3, $4, $5)",
      [id, u.id, it.status, chk.status, chk.reason],
    );
    const up = await c.query(
      `UPDATE items SET status = $2, model_status = COALESCE(model_status, $3)
        WHERE id = $1 RETURNING status, model_status`,
      [id, chk.status, it.status],
    );
    return { status: 200 as const, row: { id, status: up.rows[0].status, originalStatus: up.rows[0].model_status } };
  });
}

/** ไฟล์ภาพเดิม · ตรวจสิทธิ์หน่วยงาน */
export async function getImage(
  u: SessionUser,
  id: string,
): Promise<{ bytes: Buffer; type: string } | "forbidden" | null> {
  if (!isUuid(id)) return null;
  const r = await query("SELECT unit, file FROM items WHERE id = $1", [id]);
  const it = r.rows[0];
  if (!it) return null;
  if (!(u.role === "reviewer" || (u.role === "staff" && u.unit === it.unit))) return "forbidden";
  const b: Buffer = it.file;
  const type = b[0] === 0x89 && b[1] === 0x50 ? "image/png" : "image/jpeg";
  return { bytes: b, type };
}

/** ประวัติการแก้ผลทั้งหมด ใหม่อยู่บน (หน้า /review) */
export async function listOverrides(): Promise<
  Array<{ id: string; item: string; unit: string; from: string; to: string; reason: string; by: string; at: string }>
> {
  const r = await query(
    `SELECT o.id, i.item_label, i.unit, o.old_status, o.new_status, o.reason, u.username, o.at
       FROM overrides o JOIN items i ON i.id = o.item_id JOIN users u ON u.id = o.user_id
      ORDER BY o.id DESC`,
  );
  return r.rows.map((h) => ({
    id: String(h.id),
    item: h.item_label,
    unit: h.unit,
    from: h.old_status,
    to: h.new_status,
    reason: h.reason,
    by: h.username,
    at: iso(h.at),
  }));
}
