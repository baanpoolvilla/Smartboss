import { readData } from "@/lib/data-api/read";
import { LauncherPage } from "@/components/shell/launcher-page";
import { InvitePanel } from "./invite-panel";
import { getAreaTx } from "@/lib/area-tx/server";

/** ชวนทีม (23/12/2569) — ลิงก์เดียวส่งกลุ่ม LINE · หัวหน้า/ผู้ดูแลเชิญทีละคน · บริษัทที่สมัครเอง */
export const dynamic = "force-dynamic";

export default async function StartInvitePage({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  const tx = await getAreaTx("office-ui");
  const _data = await readData("start.invite");
  const data = _data as Exclude<typeof _data, { redirect: unknown }>;
  const mode = (await searchParams).for;
  const boss = mode === "owner" ? data.leads.find((r) => r.code === "CEO") : undefined;
  const only = boss ? ["CEO"] : mode === "lead" ? ["ADMIN", "MANAGER"] : undefined;
  return (
    <LauncherPage title={boss ? tx("k248", { p0: String(boss.label) }) : only ? tx.raw("k249") : tx.raw("k250")} width="max-w-2xl" backHref="/start" backLabel={tx.raw("k251")}>
      <InvitePanel data={data} only={only} />
    </LauncherPage>
  );
}
