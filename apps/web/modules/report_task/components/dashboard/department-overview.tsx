"use client";

import Link from "next/link";
import { Suspense, use, useMemo } from "react";
import { Building2 } from "lucide-react";

import { useReportSharedTx } from "@/lib/area-tx/report-shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/modules/report_task/components/ui/card";
import { DASHBOARD_CARD_STATIC } from "@/modules/report_task/components/dashboard/dashboard-card-style";
import { useDirectoryDeps, useVisibleTasks } from "@/modules/report_task/hooks/use-visible-tasks";
import { filterTasksByDashboard } from "@/modules/report_task/lib/date-filter";
import { departmentOverview, NO_DEPARTMENT } from "@/modules/report_task/lib/department-overview";
import { canManage, isOwner, scopedDepartments, users } from "@/modules/report_task/lib/directory";
import { useDashboardFilterStore } from "@/modules/report_task/store/dashboard-filter-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";

/** รออนุมัติของคนที่ดูอยู่ แยกตามแผนก — null = โหลดไม่สำเร็จ */
export type PendingByDepartment = { byDept: Record<string, number>; failed: boolean } | null;

function PendingNumber({ pending, departmentId }: { pending: Promise<PendingByDepartment>; departmentId: string }) {
  const data = use(pending);
  if (!data) return <>–</>;
  const n = data.byDept[departmentId] ?? 0;
  if (!n) return <>{data.failed ? "–" : 0}</>;
  return (
    <Link href={`/approvals?dept=${encodeURIComponent(departmentId)}`} className="text-[var(--brand-navy)] underline">
      {n}
    </Link>
  );
}

/** เรื่องรออนุมัติจากแผนกที่ไม่อยู่ในตาราง (หัวหน้าแผนกเห็นแถวเฉพาะแผนกตัวเอง) */
function PendingElsewhere({ pending, shown }: { pending: Promise<PendingByDepartment>; shown: string[] }) {
  const tx = useReportSharedTx();
  const data = use(pending);
  if (!data) return <p className="m-0 text-xs text-[var(--ink-soft)]">{tx.raw("deptPendingFailed")}</p>;
  const other = Object.entries(data.byDept).reduce((n, [id, count]) => (shown.includes(id) ? n : n + count), 0);
  return (
    <>
      {other > 0 && (
        <Link href="/approvals" className="text-xs font-medium text-[var(--brand-navy)] underline">
          {tx("deptPendingOther", { n: String(other) })}
        </Link>
      )}
      {data.failed && <p className="m-0 text-xs text-[var(--ink-soft)]">{tx.raw("deptPendingFailed")}</p>}
    </>
  );
}

/**
 * ภาพรวมรายแผนกเรียงเทียบกัน — เฉพาะหัวหน้าแผนก/Boss · เห็นแผนกและงานตามสิทธิ์เดียวกับแดชบอร์ด
 * (scopedDepartments + canSeeTask) และใช้ช่วงเวลา/แผนกที่เลือกด้านบน
 */
export function DepartmentOverview({ pending }: { pending: Promise<PendingByDepartment> }) {
  const tx = useReportSharedTx();
  const viewer = useIdentityStore((s) => s.viewingAsUserId);
  const allTasks = useVisibleTasks();
  const [employees, departments] = useDirectoryDeps();
  const personId = useDashboardFilterStore((s) => s.personId);
  const departmentId = useDashboardFilterStore((s) => s.departmentId);
  const preset = useDashboardFilterStore((s) => s.preset);
  const customFrom = useDashboardFilterStore((s) => s.customFrom);
  const customTo = useDashboardFilterStore((s) => s.customTo);

  const rows = useMemo(() => {
    const scoped = scopedDepartments(viewer);
    const names = new Map(scoped.map((d) => [d.id, d.name]));
    const ids = departmentId === "all" ? [...names.keys(), ...(isOwner(viewer) ? [NO_DEPARTMENT] : [])] : [departmentId].filter((id) => names.has(id));
    const tasks = filterTasksByDashboard(allTasks, { personId: "all", departmentId: "all", preset, customFrom, customTo });
    return departmentOverview(ids, [...users], tasks).map((r) => ({ ...r, name: names.get(r.id) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- employees/departments อ่านผ่าน proxy ใน directory
  }, [viewer, allTasks, departmentId, preset, customFrom, customTo, employees, departments]);

  // เลือกดูรายคนอยู่ = ไม่ใช่มุมรายแผนก
  if (!canManage(viewer) || personId !== "all") return null;
  // แถว "ไม่ระบุแผนก" ขึ้นเมื่อมีคนหรืองานค้างอยู่จริง
  const visible = rows.filter((r) => r.id !== NO_DEPARTMENT || r.people + r.open + r.done > 0);
  if (!visible.length) return null;

  const columns = [
    ["people", tx.raw("deptPeople")],
    ["open", tx.raw("deptOpen")],
    ["overdue", tx.raw("deptOverdue")],
    ["review", tx.raw("deptReview")],
    ["done", tx.raw("deptDone")],
  ] as const;

  return (
    <Card className={DASHBOARD_CARD_STATIC} data-testid="department-overview">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <Building2 className="h-4.5 w-4.5 text-[var(--ink-soft)]" />
          {tx.raw("deptTitle")}
        </CardTitle>
        <p className="mt-0.5 text-[13px] text-[var(--ink-soft)]">{tx.raw("deptSubtitle")}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {visible.map((row) => (
          <div key={row.id} data-testid="department-row" className="flex flex-col gap-2 rounded-lg border border-[var(--line)] p-3 md:flex-row md:items-center">
            <p className="m-0 min-w-0 text-sm font-semibold break-words md:w-40 md:shrink-0">{row.name ?? tx.raw("deptNone")}</p>
            <dl className="m-0 grid flex-1 grid-cols-3 gap-2 text-center md:grid-cols-6">
              {columns.map(([key, label]) => (
                <div key={key}>
                  <dt className="text-[11px] text-[var(--ink-soft)]">{label}</dt>
                  <dd className={`m-0 text-lg font-semibold tabular-nums ${key === "overdue" && row.overdue > 0 ? "text-[var(--chart-red-dark)]" : ""}`}>{row[key]}</dd>
                </div>
              ))}
              <div>
                <dt className="text-[11px] text-[var(--ink-soft)]">{tx.raw("deptPending")}</dt>
                <dd className="m-0 text-lg font-semibold tabular-nums">
                  <Suspense fallback="…">
                    <PendingNumber pending={pending} departmentId={row.id} />
                  </Suspense>
                </dd>
              </div>
            </dl>
          </div>
        ))}
        {departmentId === "all" && (
          <Suspense fallback={null}>
            <PendingElsewhere pending={pending} shown={visible.map((r) => r.id)} />
          </Suspense>
        )}
      </CardContent>
    </Card>
  );
}
