import { readData } from "@/lib/data-api/read";
import { LauncherPage } from "@/components/shell/launcher-page";
import { TeamList } from "./team-list";

/** ตรวจรายชื่อคนที่เข้ามา (23/12/2569) — ชื่อ แผนก วันเริ่มงานที่แต่ละคนกรอกเอง · บริษัทที่สมัครเอง */
export const dynamic = "force-dynamic";

export default async function StartTeamPage() {
  const _data = await readData("start.team");
  const data = _data as Exclude<typeof _data, { redirect: unknown }>;
  return (
    <LauncherPage title="ตรวจรายชื่อทีม" width="max-w-2xl" backHref="/start" backLabel="เริ่มต้นใช้งาน">
      <TeamList data={data} />
    </LauncherPage>
  );
}
