import { callData } from "@/lib/data-api/call";
import { DashboardPage } from "@/modules/report_task/components/dashboard/dashboard-page";

export default async function ReportTaskDashboard() {
  return <DashboardPage showKpi={await callData("dashboardIsManager")} />;
}
