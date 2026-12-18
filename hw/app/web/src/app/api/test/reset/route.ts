// POST /api/test/reset (DESIGN.md 6.6 · 14.3) · ต้องมี ENABLE_TEST_API=1 และ header X-Test-Key
// TRUNCATE attempts, overrides, items, batches · paused=false · consecutive_urgent=0 · next_seq=1
// import แบบ relative เพื่อให้ vitest เรียก route นี้ได้โดยไม่ต้องมี alias @/
import { handleTestReset } from "../../../../lib/dispatcher";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  return handleTestReset(req);
}
