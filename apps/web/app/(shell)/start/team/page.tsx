import { readData } from "@/lib/data-api/read";
import { LauncherPage } from "@/components/shell/launcher-page";
import { TeamList } from "./team-list";
import { getAreaTx } from "@/lib/area-tx/server";

/** ตรวจรายชื่อคนที่เข้ามา (23/12/2569) — ชื่อ แผนก วันเริ่มงานที่แต่ละคนกรอกเอง · บริษัทที่สมัครเอง */
export const dynamic = "force-dynamic";

export default async function StartTeamPage() {
  const tx = await getAreaTx("office-ui");
  const _data = await readData("start.team");
  const data = _data as Exclude<typeof _data, { redirect: unknown }>;
  return (
    <LauncherPage title={tx.raw("k270")} width="max-w-2xl" backHref="/start" backLabel={tx.raw("k251")}>
      <TeamList data={data} />
    </LauncherPage>
  );
}
