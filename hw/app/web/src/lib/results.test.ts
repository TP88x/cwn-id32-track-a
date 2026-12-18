// G8 (TEST-DATA.md 2.7): นับ code point หลังตัดช่องว่างหัวท้าย
import { describe, expect, it } from "vitest";
import { checkOverrideInput, reasonLength } from "./results";

describe("G8 reasonLength", () => {
  it("นับ code point ไม่ใช่ grapheme", () => {
    expect(reasonLength("ภาพมืดมาก")).toBe(9);
    expect(reasonLength("ภาพมืดมากๆ")).toBe(10);
    expect(reasonLength("นับรถผิดจุด")).toBe(11);
    expect(reasonLength("   ภาพมืดมาก   ")).toBe(9);
    expect(reasonLength(" ".repeat(12))).toBe(0);
  });
});

describe("G8 checkOverrideInput", () => {
  it("TC-G8-1 · 9 ตัวอักษร → ปฏิเสธ", () => expect(checkOverrideInput({ status: "WARN", reason: "ภาพมืดมาก" }).ok).toBe(false));
  it("TC-G8-2 · 10 ตัวอักษร → รับ", () => expect(checkOverrideInput({ status: "WARN", reason: "ภาพมืดมากๆ" }).ok).toBe(true));
  it("TC-G8-3 · 11 ตัวอักษร → รับ", () => expect(checkOverrideInput({ status: "ALERT", reason: "นับรถผิดจุด" }).ok).toBe(true));
  it("TC-G8-4 · ช่องว่างหัวท้าย → ปฏิเสธ", () => expect(checkOverrideInput({ status: "WARN", reason: "   ภาพมืดมาก   " }).ok).toBe(false));
  it("TC-G8-5 · ช่องว่างล้วน → ปฏิเสธ", () => expect(checkOverrideInput({ status: "WARN", reason: " ".repeat(12) }).ok).toBe(false));
  it("สถานะใหม่ต้องเป็น OK WARN ALERT INVALID", () => {
    expect(checkOverrideInput({ status: "ERROR", reason: "นับรถผิดจุด" }).ok).toBe(false);
    expect(checkOverrideInput({ status: "QUEUED", reason: "นับรถผิดจุด" }).ok).toBe(false);
    expect(checkOverrideInput(null).ok).toBe(false);
  });
  it("เก็บเหตุผลที่ตัดช่องว่างแล้ว", () => {
    const r = checkOverrideInput({ status: "OK", reason: "  นับรถผิดจุด  " });
    expect(r.ok && r.reason).toBe("นับรถผิดจุด");
  });
});
