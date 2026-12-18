// แถบบนของทุกหน้า: ลิงก์ตามบทบาท (G12) + ออกจากระบบ
import Link from "next/link";
import { currentUser } from "@/lib/auth";
import LogoutButton from "./LogoutButton";

const LINKS: Record<string, Array<[string, string]>> = {
  staff: [["/submit", "ส่งงาน"], ["/results", "ผล"]],
  reviewer: [["/results", "ผล"], ["/review", "แก้ผล"], ["/report", "รายงาน"]],
  admin: [["/telemetry", "สถานะระบบ"]],
};

export default async function NavBar() {
  let u = null;
  try {
    u = await currentUser();
  } catch {
    u = null; // ฐานข้อมูลยังไม่พร้อม → แสดงแถบแบบไม่ล็อกอิน
  }
  return (
    <header style={{ display: "flex", gap: 12, alignItems: "center", padding: "8px 0", borderBottom: "1px solid #ddd", marginBottom: 16 }}>
      <strong>RoadCount</strong>
      {u ? (
        <>
          {(LINKS[u.role] ?? []).map(([href, label]) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
          <span style={{ marginLeft: "auto" }} data-testid="nav-user" data-role={u.role} data-unit={u.unit ?? ""}>
            {u.username} ({u.role}
            {u.unit ? ` · ${u.unit}` : ""})
          </span>
          <LogoutButton />
        </>
      ) : (
        <Link href="/login" style={{ marginLeft: "auto" }}>
          เข้าสู่ระบบ
        </Link>
      )}
    </header>
  );
}
