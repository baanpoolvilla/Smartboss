import { unstable_rethrow } from "next/navigation";

import { callData } from "@/lib/data-api/call";
import { readData } from "@/lib/data-api/read";
import { DashboardPage } from "@/modules/report_task/components/dashboard/dashboard-page";

export default async function ReportTaskDashboard() {
  // ใช้แค่เลือกรูปโครงรอโหลด — ถามไม่สำเร็จต้องไม่ทำให้แดชบอร์ดพังทั้งหน้า (redirect/notFound ยังทำงานตามเดิม)
  const showKpi = await callData("dashboardIsManager").catch((error: unknown) => {
    unstable_rethrow(error);
    console.error("[dashboard] manager check failed", error);
    return false;
  });
  // ไม่ await — ตัวเลขรออนุมัติรายแผนกตามมาทีหลัง ไม่ให้แดชบอร์ดช้าลง
  const pending = showKpi
    ? readData("approvals.byDept")
        .then((d) => ("byDept" in d ? d : null))
        .catch(() => null)
    : Promise.resolve(null);
  return <DashboardPage showKpi={showKpi} pending={pending} />;
}
