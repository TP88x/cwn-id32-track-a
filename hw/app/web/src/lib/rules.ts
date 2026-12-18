// กติกาสถานะ R1–R4 + G7 (โจทย์ข้อ 1 หัวข้อ 5 · DESIGN.md หัวข้อ 7)
// เทียบด้วยจำนวนเต็มทั้งหมด ไม่ใช้ทศนิยม · โค้ดชุดเดียวใช้ทั้ง AI_MODE=mock และ gpu
import { bugMode } from "./config";

export type Status = "INVALID" | "ALERT" | "WARN" | "OK";
export type RuleCode = "R1" | "R2" | "R3" | "R4";

export interface Answer {
  car: number;
  bus: number;
  truck: number;
}

/** ขนาดภาพจริง (อ่านจาก header ของไฟล์) */
export interface ImageSize {
  width: number;
  height: number;
}

export interface RuleHit {
  rule: RuleCode;
  status: Exclude<Status, "OK">;
  detail: string;
}

export interface StatusResult {
  status: Status;
  /** กติกาที่เข้าทั้งหมด (ใช้แสดงเหตุผลบนหน้า /results) */
  hits: RuleHit[];
  total: number; // T
  heavy: number; // H
}

/** G7: INVALID > ALERT > WARN > OK */
export const STATUS_RANK: Record<Status, number> = { INVALID: 3, ALERT: 2, WARN: 1, OK: 0 };

export const MIN_SHORT_SIDE = 320; // R4
export const R1_WARN_T = 16;
const R1_ALERT_T = 31;
export const R2_PERCENT = 40;
export const R3_TRUCK = 8;

/** เส้น ALERT ของ R1 (BUG_MODE=1 → จุดที่ 1 ของ rules.ts ตาม BUGS-SECRET.md) */
export function r1AlertThreshold(): number {
  return bugMode() ? R1_ALERT_T + 1 : R1_ALERT_T;
}

/** เงื่อนไขสัดส่วนรถใหญ่ของ R2 (BUG_MODE=1 → จุดที่ 2 ของ rules.ts ตาม BUGS-SECRET.md) */
function r2Exceeds(h: number, t: number): boolean {
  return bugMode() ? h * 100 >= R2_PERCENT * t : h * 100 > R2_PERCENT * t;
}

function count(n: unknown): number {
  const v = typeof n === "number" ? n : Number(n);
  if (!Number.isFinite(v) || v < 0) return 0;
  return Math.trunc(v);
}

/** เลือกสถานะที่สำคัญที่สุดตาม G7 · รายการว่าง → OK */
export function highestStatus(list: readonly Status[]): Status {
  let best: Status = "OK";
  for (const s of list) if (STATUS_RANK[s] > STATUS_RANK[best]) best = s;
  return best;
}

/**
 * คิดสถานะจาก answer + ขนาดภาพจริง
 * - size = null/undefined → ไม่ตรวจ R4 (ใช้กับ status_agreement ที่คิดด้วย R1–R3 + G7 เท่านั้น)
 */
export function evaluateStatus(answer: Answer, size?: ImageSize | null): StatusResult {
  const car = count(answer.car);
  const bus = count(answer.bus);
  const truck = count(answer.truck);
  const t = car + bus + truck;
  const h = bus + truck;
  const hits: RuleHit[] = [];

  // R4 ภาพเล็กเกิน (ด้านสั้น < 320)
  if (size) {
    const shortSide = Math.min(count(size.width), count(size.height));
    if (shortSide < MIN_SHORT_SIDE) {
      hits.push({ rule: "R4", status: "INVALID", detail: `ด้านสั้น ${shortSide} < ${MIN_SHORT_SIDE} px` });
    }
  }

  // R1 ความหนาแน่น
  const alertT = r1AlertThreshold();
  if (t >= alertT) {
    hits.push({ rule: "R1", status: "ALERT", detail: `T = ${t} ≥ ${alertT}` });
  } else if (t >= R1_WARN_T) {
    hits.push({ rule: "R1", status: "WARN", detail: `T = ${t} ≥ ${R1_WARN_T}` });
  }

  // R2 สัดส่วนรถใหญ่ (T ≥ 1 กันหารศูนย์ · เทียบจำนวนเต็ม)
  if (t >= 1 && r2Exceeds(h, t)) {
    hits.push({ rule: "R2", status: "WARN", detail: `H ${h} ÷ T ${t} เกิน ${R2_PERCENT}%` });
  }

  // R3 รถบรรทุกกีดขวาง
  if (truck >= R3_TRUCK) {
    hits.push({ rule: "R3", status: "ALERT", detail: `truck = ${truck} ≥ ${R3_TRUCK}` });
  }

  return { status: highestStatus(hits.map((x) => x.status)), hits, total: t, heavy: h };
}

/** ทางลัด: คืนเฉพาะสถานะ */
export function computeStatus(answer: Answer, size?: ImageSize | null): Status {
  return evaluateStatus(answer, size).status;
}
