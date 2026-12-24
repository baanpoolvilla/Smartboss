import { readData } from "@/lib/data-api/read";
import { LauncherPage } from "@/components/shell/launcher-page";
import { WorkplaceForm } from "./workplace-form";

/** ตั้งที่ทำงาน + เวลาทำงานหน้าเดียว (23/12/2569) — บริษัทที่สมัครเอง · บริษัทอื่นไปหน้าตั้งค่าเดิม */
export const dynamic = "force-dynamic";

export default async function WorkplacePage() {
  const _data = await readData("start.workplace");
  const data = _data as Exclude<typeof _data, { redirect: unknown }>;
  return (
    <LauncherPage title="ที่ทำงานและเวลาทำงาน" width="max-w-2xl" backHref="/start" backLabel="เริ่มต้นใช้งาน">
      <WorkplaceForm data={data} />
    </LauncherPage>
  );
}
