import { readData } from "@/lib/data-api/read";
import { LauncherPage } from "@/components/shell/launcher-page";
import { InvitePanel } from "./invite-panel";

/** ชวนทีม (23/12/2569) — ลิงก์เดียวส่งกลุ่ม LINE · หัวหน้า/ผู้ดูแลเชิญทีละคน · บริษัทที่สมัครเอง */
export const dynamic = "force-dynamic";

export default async function StartInvitePage({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  const _data = await readData("start.invite");
  const data = _data as Exclude<typeof _data, { redirect: unknown }>;
  const mode = (await searchParams).for;
  const boss = mode === "owner" ? data.leads.find((r) => r.code === "CEO") : undefined;
  const only = boss ? ["CEO"] : mode === "lead" ? ["ADMIN", "MANAGER"] : undefined;
  return (
    <LauncherPage title={boss ? `ชวน ${boss.label} เข้ามา` : only ? "เพิ่มผู้ดูแลระบบอีกคน" : "ชวนทีมเข้ามาใช้"} width="max-w-2xl" backHref="/start" backLabel="เริ่มต้นใช้งาน">
      <InvitePanel data={data} only={only} />
    </LauncherPage>
  );
}
