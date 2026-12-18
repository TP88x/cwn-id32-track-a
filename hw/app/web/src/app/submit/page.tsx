import { requirePage } from "@/lib/auth";
import SubmitForm from "@/components/SubmitForm";

export const dynamic = "force-dynamic";

// G12: ผู้ส่งงานเท่านั้น · บทบาทอื่นพากลับ /login
export default async function SubmitPage() {
  const u = await requirePage("staff");
  return (
    <main>
      <h1>ส่งงาน · หน่วยงาน {u.unit}</h1>
      <SubmitForm />
    </main>
  );
}
