// GET /api/results/:id/image · ไฟล์ภาพเดิม · ผู้ส่งงาน (หน่วยงานตัวเอง) · ผู้ตรวจทาน
import { requireApi } from "@/lib/auth";
import { getImage } from "@/lib/results";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await requireApi("staff", "reviewer");
  if (a.deny) return a.deny;
  const { id } = await ctx.params;
  const r = await getImage(a.user, id);
  if (r === "forbidden") return Response.json({ error: "ไม่มีสิทธิ์" }, { status: 403 });
  if (!r) return Response.json({ error: "ไม่พบรายการ" }, { status: 404 });
  return new Response(new Uint8Array(r.bytes), {
    headers: { "Content-Type": r.type, "Cache-Control": "private, max-age=3600" },
  });
}
