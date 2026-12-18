import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { computeStatus, evaluateStatus, highestStatus, type Status } from "./rules";
import { detectImageKind, readImageSize } from "./admission";

// header จริงจาก Pillow: Image.new("RGB",(640,319)) → PNG (signature + IHDR) และ JPEG progressive q90 (ถึงท้าย SOF2)
// R4 ต้องใช้ขนาดที่อ่านจาก header เสมอ (TEST-DATA.md TC-R4-5 · TC-R4-6)
const PNG_640x319 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAoAAAAE/CAIAAABZ2+VJ", "base64");
const PROG_JPEG_640x319 = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wgARCAE/AoADASIAAhEBAxEB",
  "base64",
);
type HeaderRow = [id: string, file: string, bytes: Uint8Array, kind: "png" | "jpeg", marker: number];
const HEADER_CASES: HeaderRow[] = [
  ["TC-R4-5", "c5_b0_t0_s319.png", PNG_640x319, "png", 0x49], // "I" ของ IHDR
  ["TC-R4-6", "c5_b0_t0_prog319.jpg", PROG_JPEG_640x319, "jpeg", 0xc2], // SOF2
];
function sizeFromHeader(bytes: Uint8Array) {
  const kind = detectImageKind(bytes);
  if (!kind) throw new Error("ไม่รู้จักชนิดไฟล์");
  return readImageSize(kind, bytes);
}

const SQ = { width: 640, height: 640 };
type Row = [id: string, car: number, bus: number, truck: number, w: number, h: number, ok: Status, bug: Status];

// TEST-DATA.md หัวข้อ 1 · คอลัมน์สุดท้าย = ผลที่คาดเมื่อ BUG_MODE=1 (BUGS-SECRET.md BUG-1 · BUG-2)
const CASES: Row[] = [
  ["TC-R1-1", 15, 0, 0, 640, 640, "OK", "OK"],
  ["TC-R1-2", 16, 0, 0, 640, 640, "WARN", "WARN"],
  ["TC-R1-3", 17, 0, 0, 640, 640, "WARN", "WARN"],
  ["TC-R1-4", 30, 0, 0, 640, 640, "WARN", "WARN"],
  ["TC-R1-5", 31, 0, 0, 640, 640, "ALERT", "WARN"], // BUG-1
  ["TC-R1-6", 32, 0, 0, 640, 640, "ALERT", "ALERT"],
  ["TC-R2-1", 7, 3, 0, 640, 640, "OK", "OK"],
  ["TC-R2-2", 6, 4, 0, 640, 640, "OK", "WARN"], // BUG-2
  ["TC-R2-3", 5, 5, 0, 640, 640, "WARN", "WARN"],
  ["TC-R2-4", 0, 0, 0, 640, 640, "OK", "OK"],
  ["TC-R3-1", 9, 0, 7, 640, 640, "WARN", "WARN"],
  ["TC-R3-2", 8, 0, 8, 640, 640, "ALERT", "ALERT"],
  ["TC-R3-3", 7, 0, 9, 640, 640, "ALERT", "ALERT"],
  ["TC-R4-1", 5, 0, 0, 640, 319, "INVALID", "INVALID"],
  ["TC-R4-2", 5, 0, 0, 640, 320, "OK", "OK"],
  ["TC-R4-3", 5, 0, 0, 640, 321, "OK", "OK"],
  ["TC-R4-4", 5, 0, 0, 319, 640, "INVALID", "INVALID"],
  ["TC-PRI-1", 2, 0, 8, 640, 319, "INVALID", "INVALID"],
  ["TC-G7-2", 10, 0, 8, 640, 640, "ALERT", "ALERT"],
  ["TC-G7-3", 25, 8, 0, 640, 640, "ALERT", "ALERT"],
  ["TC-G7-4", 20, 10, 0, 640, 640, "WARN", "WARN"],
  ["TC-MOCK-2", 12, 1, 3, 640, 640, "WARN", "WARN"],
];

const saved = process.env.BUG_MODE;
afterEach(() => {
  if (saved === undefined) delete process.env.BUG_MODE;
  else process.env.BUG_MODE = saved;
});

describe("BUG_MODE=0 · ผลถูกทุกค่าขอบ", () => {
  beforeEach(() => {
    process.env.BUG_MODE = "0";
  });
  it.each(CASES)("%s c%i_b%i_t%i %ix%i → %s", (_id, car, bus, truck, w, h, ok) => {
    expect(computeStatus({ car, bus, truck }, { width: w, height: h })).toBe(ok);
  });

  it.each(HEADER_CASES)("%s %s ขนาดจาก header 640×319 → INVALID", (_id, _file, bytes, kind, marker) => {
    expect(detectImageKind(bytes)).toBe(kind);
    expect(Array.from(bytes)).toContain(marker);
    const size = sizeFromHeader(bytes);
    expect(size).toEqual({ width: 640, height: 319 });
    const r = evaluateStatus({ car: 5, bus: 0, truck: 0 }, size);
    expect(r.status).toBe("INVALID");
    expect(r.hits.map((x) => x.rule)).toEqual(["R4"]);
  });

  it("ไม่ตั้ง BUG_MODE ถือเป็นค่าปกติ", () => {
    delete process.env.BUG_MODE;
    expect(computeStatus({ car: 31, bus: 0, truck: 0 }, SQ)).toBe("ALERT");
    expect(computeStatus({ car: 6, bus: 4, truck: 0 }, SQ)).toBe("OK");
  });

  it("TC-PRI-1 คืนกติกาที่เข้าทั้งหมด R4 · R2 · R3", () => {
    const r = evaluateStatus({ car: 2, bus: 0, truck: 8 }, { width: 640, height: 319 });
    expect(r.status).toBe("INVALID");
    expect(r.hits.map((x) => x.rule).sort()).toEqual(["R2", "R3", "R4"]);
    expect(r.total).toBe(10);
    expect(r.heavy).toBe(8);
  });

  it("ไม่ส่งขนาดภาพ → ไม่ตรวจ R4 (ใช้กับ status_agreement)", () => {
    expect(computeStatus({ car: 2, bus: 0, truck: 8 })).toBe("ALERT");
    expect(computeStatus({ car: 5, bus: 0, truck: 0 }, null)).toBe("OK");
  });

  it("ตัวอย่างคำนวณด้วยมือในโจทย์หัวข้อ 6", () => {
    expect(computeStatus({ car: 12, bus: 1, truck: 2 })).toBe("OK");
    expect(computeStatus({ car: 13, bus: 1, truck: 2 })).toBe("WARN");
    expect(computeStatus({ car: 20, bus: 0, truck: 1 })).toBe("WARN");
    expect(computeStatus({ car: 3, bus: 1, truck: 8 })).toBe("ALERT");
    expect(computeStatus({ car: 3, bus: 1, truck: 7 })).toBe("WARN");
  });

  it("G7 ลำดับ INVALID > ALERT > WARN > OK", () => {
    expect(highestStatus([])).toBe("OK");
    expect(highestStatus(["WARN", "OK"])).toBe("WARN");
    expect(highestStatus(["WARN", "ALERT"])).toBe("ALERT");
    expect(highestStatus(["ALERT", "INVALID", "WARN"])).toBe("INVALID");
  });
});

describe("BUG_MODE=1 · ผิดเฉพาะ TC-R1-5 และ TC-R2-2", () => {
  beforeEach(() => {
    process.env.BUG_MODE = "1";
  });
  it.each(CASES)("%s c%i_b%i_t%i %ix%i (ปกติ %s) → %s", (_id, car, bus, truck, w, h, _ok, bug) => {
    expect(computeStatus({ car, bus, truck }, { width: w, height: h })).toBe(bug);
  });

  it.each(HEADER_CASES)("%s %s ยังเป็น INVALID (R4 ไม่อยู่ใน 2 จุดของ BUG_MODE)", (_id, _file, bytes) => {
    expect(computeStatus({ car: 5, bus: 0, truck: 0 }, sizeFromHeader(bytes))).toBe("INVALID");
  });

  it("มีผลต่างจากค่าปกติเพียง 2 Test Case", () => {
    const diff = CASES.filter((c) => c[6] !== c[7]).map((c) => c[0]);
    expect(diff).toEqual(["TC-R1-5", "TC-R2-2"]);
  });
});
