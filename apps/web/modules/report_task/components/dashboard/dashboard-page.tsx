"use client";

import { DepartmentOverview, type PendingByDepartment } from "@/modules/report_task/components/dashboard/department-overview";
import { DashboardFilters } from "@/modules/report_task/components/dashboard/dashboard-filters";
import { DashboardGrid } from "@/modules/report_task/components/dashboard/dashboard-grid";
import { DashboardSkeleton } from "@/modules/report_task/components/dashboard/dashboard-skeleton";
import { StickyFilterBar } from "@/modules/report_task/components/shared/sticky-filter-bar";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import { useReportFeedStore } from "@/modules/report_task/store/report-feed-store";
import { useDirectoryReady } from "@/modules/report_task/hooks/use-directory-ready";

export function DashboardPage({ showKpi, pending }: { showKpi: boolean; pending: Promise<PendingByDepartment> }) {
  const tasksLoaded = useTaskStore((s) => s.loaded);
  // The Report widgets read report-feed-store directly — wait for its own
  // server-synced load too, so they don't flash empty/zero before
  // populating a beat after the task widgets do.
  const reportFeedLoaded = useReportFeedStore((s) => s.loaded);
  // รอรายชื่อ/แผนกด้วย — สิทธิ์ผู้จัดการ (ตัวกรองคน การ์ด KPI) ตัดสินจากข้อมูลชุดนี้
  const directoryReady = useDirectoryReady();
  const loaded = tasksLoaded && reportFeedLoaded && directoryReady;

  if (!loaded) {
    return (
      <div className="flex flex-col gap-8 pb-8">
        <DashboardSkeleton showKpi={showKpi} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 pb-8">
      {/* No page title here — the breadcrumb in Topbar already says "หน้าหลัก" */}
      <StickyFilterBar>
        <DashboardFilters />
      </StickyFilterBar>
      <DepartmentOverview pending={pending} />
      <DashboardGrid editing={false} />
    </div>
  );
}
