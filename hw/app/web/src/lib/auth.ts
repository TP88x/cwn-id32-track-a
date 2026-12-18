// เซสชัน + สิทธิ์ (FR-01 · FR-02 · G12) · cookie httpOnly ลงลายเซ็น JWT HS256 ด้วย jose
// ชื่อ cookie `rc_session` และ claim `uid` ตรงกับตัวอ่านใน api/batches/route.ts (B03)
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { config } from "./config";
import { query } from "./db";

export const SESSION_COOKIE = "rc_session";
const MAX_AGE_S = 12 * 60 * 60;

export type Role = "staff" | "reviewer" | "admin";
export interface SessionUser {
  id: number;
  username: string;
  role: Role;
  unit: string | null;
}

function key(): Uint8Array {
  return new TextEncoder().encode(config.sessionSecret);
}

/** หน้าหลักของแต่ละบทบาทหลังเข้าสู่ระบบ (FR-01) */
export function homeFor(role: Role): string {
  return role === "staff" ? "/submit" : role === "reviewer" ? "/results" : "/telemetry";
}

/** ตรวจชื่อผู้ใช้ + รหัสผ่าน (bcrypt) · ผิด → null */
export async function verifyLogin(username: string, password: string): Promise<SessionUser | null> {
  if (!username || !password) return null;
  const r = await query("SELECT id, username, password_hash, role, unit FROM users WHERE username = $1", [username]);
  const u = r.rows[0];
  if (!u) return null;
  if (!(await bcrypt.compare(password, u.password_hash))) return null;
  return { id: u.id, username: u.username, role: u.role, unit: u.unit };
}

export async function signSession(u: SessionUser): Promise<string> {
  return new SignJWT({ uid: u.id, username: u.username, role: u.role, unit: u.unit })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(u.id))
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE_S}s`)
    .sign(key());
}

export function sessionCookie(token: string) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: MAX_AGE_S,
  };
}

/** อ่านผู้ใช้จาก cookie · role/unit อ่านจากตาราง users เสมอ (ไม่เชื่อ claim) */
export async function currentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    const id = Number(payload.uid ?? payload.sub);
    if (!Number.isInteger(id) || id <= 0) return null;
    const r = await query("SELECT id, username, role, unit FROM users WHERE id = $1", [id]);
    const u = r.rows[0];
    return u ? { id: u.id, username: u.username, role: u.role, unit: u.unit } : null;
  } catch {
    return null;
  }
}

/** สำหรับหน้าเว็บ (server component): ไม่มีสิทธิ์ → พากลับ /login */
export async function requirePage(...roles: Role[]): Promise<SessionUser> {
  const u = await currentUser();
  if (!u || !roles.includes(u.role)) redirect("/login");
  return u;
}

/** สำหรับ API: 401 ยังไม่เข้าสู่ระบบ · 403 บทบาทไม่ได้รับอนุญาต */
export async function requireApi(
  ...roles: Role[]
): Promise<{ user: SessionUser; deny?: undefined } | { user?: undefined; deny: Response }> {
  const u = await currentUser();
  if (!u) return { deny: Response.json({ error: "ยังไม่ได้เข้าสู่ระบบ" }, { status: 401 }) };
  if (!roles.includes(u.role)) return { deny: Response.json({ error: "ไม่มีสิทธิ์" }, { status: 403 }) };
  return { user: u };
}

/** G12: ผู้ส่งงานเห็นเฉพาะหน่วยงานตัวเอง · ผู้ตรวจทานเห็นทุกหน่วยงาน */
export function canSeeUnit(u: SessionUser, unit: string): boolean {
  if (u.role === "reviewer") return true;
  if (u.role === "staff") return u.unit === unit;
  return false;
}
