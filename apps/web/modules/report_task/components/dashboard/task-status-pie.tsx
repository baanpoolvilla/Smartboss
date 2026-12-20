"use client";

import { taskKpiBuckets, taskBucketsByAssignee } from "@/modules/report_task/lib/kpi-buckets";
import { displayName } from "@/modules/report_task/lib/directory";
import { useDashboardTasks } from "@/modules/report_task/hooks/use-dashboard-tasks";
import { useVisibleTasks } from "@/modules/report_task/hooks/use-visible-tasks";
import { useDashboardFilterStore } from "@/modules/report_task/store/dashboard-filter-store";
import { filterTasksByDashboard } from "@/modules/report_task/lib/date-filter";
import { previousPeriodRange } from "@/modules/report_task/lib/dashboard-trend";
import { localDateStr } from "@/modules/report_task/lib/now";
import { rankedPeople } from "@/modules/report_task/lib/ranked-people";
import { KanbanSquare } from "lucide-react";
import { StatusOverviewDonut } from "./status-overview-donut";
import { useTranslations } from "next-intl";

/** Everyone tied for the most tasks in `map` — named, for "ตัวปัญหาหลัก" to
 * point at whoever's actually behind the bucket instead of just a total.
 * Usually one person; more than one only when they're genuinely tied. */
function topPeopleOf(map: Map<string, number>): { name: string; count: number }[] {
  const ranked = [...map.entries()].sort((a, b) => b[1] - a[1]);
  const topCount = ranked[0]?.[1];
  return ranked.filter(([, count]) => count === topCount).map(([id, count]) => ({ name: displayName(id), count }));
}

/** "ภาพรวมงาน (Task)" — the Analytics section's left twin (§2.6; Report
 * Overview is its right-hand pair, same StatusOverviewDonut shape). */
export function TaskStatusPie() {
  const tx = useTranslations("rt");
  const tasks = useDashboardTasks();
  const allTasks = useVisibleTasks();
  const personId = useDashboardFilterStore((s) => s.personId);
  const departmentId = useDashboardFilterStore((s) => s.departmentId);
  const preset = useDashboardFilterStore((s) => s.preset);
  const customFrom = useDashboardFilterStore((s) => s.customFrom);
  const customTo = useDashboardFilterStore((s) => s.customTo);

  const buckets = taskKpiBuckets(tasks);
  const byAssignee = taskBucketsByAssignee(tasks);

  // Same previous-period comparison as the KPI card's own successRate trend
  // — null (no comparison shown) for the unbounded "ทั้งหมด" preset.
  const prevRange = previousPeriodRange(preset, customFrom, customTo);
  const prevSuccessRate = prevRange
    ? taskKpiBuckets(
        filterTasksByDashboard(allTasks, {
          personId,
          departmentId,
          preset: "custom",
          customFrom: localDateStr(prevRange.from),
          customTo: localDateStr(prevRange.to),
        })
      ).successRate
    : null;

  return (
    <StatusOverviewDonut
      title={tx.raw("k171")}
      subtitle={tx.raw("k172")}
      icon={<KanbanSquare className="h-4.5 w-4.5 text-[var(--ink-soft)]" />}
      domain="task"
      buckets={buckets}
      labels={{
        onTime: tx.raw("k173"),
        lateDone: tx.raw("k174"),
        pending: tx.raw("k175"),
        overdue: tx.raw("k176"),
        exempt: tx.raw("k177"),
      }}
      unitLabel={tx.raw("k178")}
      centerLabel={tx.raw("k179")}
      totalLabel={tx("k180", { p0: String(buckets.total) })}
      emptyMessage={tx.raw("k181")}
      topPersonByBucket={{ overdue: topPeopleOf(byAssignee.overdue), pending: topPeopleOf(byAssignee.pending) }}
      prevSuccessRate={prevSuccessRate}
      peopleByBucket={{
        onTime: rankedPeople(byAssignee.onTime),
        lateDone: rankedPeople(byAssignee.lateDone),
        pending: rankedPeople(byAssignee.pending),
        overdue: rankedPeople(byAssignee.overdue),
      }}
    />
  );
}
