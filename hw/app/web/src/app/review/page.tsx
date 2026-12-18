// หน้า /review · ผู้ตรวจทานเท่านั้น (G8 · G12): รายการที่มีผลสุดท้าย + กล่องแก้ผล + ประวัติการแก้ (สถานะเดิม ผู้แก้ เวลา เหตุผล)
import { requirePage } from "@/lib/auth";
import { listOverrides, listResults } from "@/lib/results";
import ResultsView from "@/components/ResultsView";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function ReviewPage() {
  const u = await requirePage("reviewer");
  const [initial, history] = await Promise.all([listResults(u), listOverrides()]);
  return (
    <main>
      <h1>แก้ผล</h1>
      <ResultsView initial={initial} canOverride finalOnly />
      <h2>ประวัติการแก้ผล ({history.length})</h2>
      <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #333" }}>
            <th>เวลา (UTC)</th>
            <th>ไฟล์</th>
            <th>หน่วยงาน</th>
            <th>สถานะเดิม</th>
            <th>สถานะใหม่</th>
            <th>ผู้แก้</th>
            <th>เหตุผล</th>
          </tr>
        </thead>
        <tbody>
          {history.map((h) => (
            <tr
              key={h.id}
              data-testid="override-history-row"
              data-item={h.item}
              data-old-status={h.from}
              data-new-status={h.to}
              data-by={h.by}
              data-at={h.at}
              style={{ borderBottom: "1px solid #eee" }}
            >
              <td>{h.at}</td>
              <td>{h.item}</td>
              <td>{h.unit}</td>
              <td>{h.from}</td>
              <td>{h.to}</td>
              <td>{h.by}</td>
              <td>{h.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
