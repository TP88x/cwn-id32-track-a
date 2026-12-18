// หน้า /results (FR-09 · FR-24 · FR-25 · G12)
// ผู้ส่งงานเห็นเฉพาะหน่วยงานตัวเอง · ผู้ตรวจทานเห็นทุกหน่วยงานและมีปุ่ม override-open · บทบาทอื่นพากลับ /login
// แสดงทุกรายการในหน้าเดียว ไม่แบ่งหน้า ใหม่อยู่บน · result-row มี data-* ตาม DESIGN.md 14.4
import { requirePage } from "@/lib/auth";
import { listResults } from "@/lib/results";
import ResultsView from "@/components/ResultsView";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function ResultsPage() {
  const u = await requirePage("staff", "reviewer");
  const initial = await listResults(u);
  return (
    <main>
      <h1>ผลการนับรถ{u.role === "staff" ? ` · หน่วยงาน ${u.unit}` : " · ทุกหน่วยงาน"}</h1>
      <ResultsView initial={initial} canOverride={u.role === "reviewer"} />
    </main>
  );
}
