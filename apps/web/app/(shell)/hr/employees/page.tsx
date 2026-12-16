import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Fab } from "@/components/module/app-scaffold";
import { HrPage } from "@/modules/hr/components/hr-page";
import { HR_PERMS } from "@/modules/hr/permissions";
import { salaryAccess } from "@/modules/salary/lib/access";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { renderRegistryTab } from "./registry-tab";
import { renderScoreTab } from "./score-tab";
import { renderCommissionTab } from "./commission-tab";
import { resolveScorePeriodParam } from "@/lib/score-period";
import { loadScorePeriodConfig } from "@/lib/score-period-config";

const TAB_TITLE = { registry: "พนักงาน", score: "คะแนน & เกรด", commission: "ค่าคอม" } as const;
type TabId = keyof typeof TAB_TITLE;

/**
 * หน้าพนักงาน — รวม "พนักงาน" (ทะเบียน) กับ "ผลงานรายคน" (คะแนน/เกรด, เดิมอยู่
 * ที่ /hr/performance) เป็น tab เดียวกันตาม IA ใหม่ (ยุบเมนู 15 → 5)
 *
 * แท็บคะแนนใช้สิทธิ์ core.performance.view (ข้ามโมดูล ไม่ใช่ HR_PERMS) เหมือนเดิม
 * ทุกประการ — HrPage เช็คได้แค่สิทธิ์เดียวระดับหน้า จึงต้องเช็คสิทธิ์ของแท็บนี้
 * เองก่อนตัดสินว่าจะโชว์แท็บให้เลือกไหม (ไม่ใช่แค่ตอนกดเข้าไป)
 *
 * แท็บค่าคอมเป็นตัวเลขเงินรายคน — เห็น/แก้เฉพาะ CEO + คนที่ CEO เลือก (modules/salary/lib/access.ts)
 */
export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    status?: string;
    imported?: string;
    range?: string;
    month?: string;
    view?: string;
    year?: string;
    [monthFlag: `m${number}`]: string | undefined;
  }>;
}) {
  const session = await requireOrg();
  const canManage = hasPermission(session, HR_PERMS.employeeManage);
  const canSeeScore = hasPermission(session, ADMIN_PERMS.performanceView);
  // ค่าคอมรายคนเป็นตัวเงินรายคน — CEO + คนที่ CEO เลือก (เงินเดือน › ตั้งค่า) เท่านั้น
  const canManageCommission = (await salaryAccess(session)).canEdit;
  const canSeeCommission = canManageCommission;

  const sp = await searchParams;
  // ค่าคอมย้ายไปที่เดียว: ระบบบุคคล › การเงิน › ค่าคอม (/salary/commission) — ลิงก์/บุ๊กมาร์กเดิมพาไปที่ใหม่ (ผู้ใช้ 30/10/2569)
  if (sp.tab === "commission" && canSeeCommission) redirect(`/salary/commission${sp.month ? `?month=${encodeURIComponent(sp.month)}` : ""}`);
  const allowed: Record<TabId, boolean> = {
    registry: true,
    score: canSeeScore,
    commission: false,
  };
  const requested: TabId = sp.tab === "score" || sp.tab === "commission" ? sp.tab : "registry";
  const tab: TabId = allowed[requested] ? requested : "registry";
  const visibleTabs = (Object.keys(TAB_TITLE) as TabId[]).filter((t) => allowed[t]);

  return (
    <HrPage
      title={TAB_TITLE[tab]}
      permission={HR_PERMS.employeeView}
      fab={tab === "registry" && canManage ? <Fab href="/hr/employees/new" label="เพิ่มพนักงาน" /> : null}
      actions={
        tab === "registry" && canManage ? (
          <Link prefetch={false}
            href="/hr/employees/import"
            className="whitespace-nowrap text-sm text-(--app-strong) hover:underline"
          >
            {/* มือถือหัวแคบ — ข้อความยาวเดิมขึ้น 4 บรรทัดเบียดชื่อหน้า */}
            <span className="sm:hidden">นำเข้า</span>
            <span className="hidden sm:inline">นำเข้าจากผู้ใช้</span>
          </Link>
        ) : null
      }
      load={async () => {
        const tabBar =
          visibleTabs.length > 1 ? (
            <div className="mb-4 flex gap-1 overflow-x-auto border-b border-(--line)">
              {visibleTabs.map((t) => (
                <Link prefetch={false}
                  key={t}
                  href={t === "registry" ? "/hr/employees" : `/hr/employees?tab=${t}`}
                  className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${
                    tab === t
                      ? "border-(--app-strong,var(--ink)) text-(--ink)"
                      : "border-transparent text-(--ink-soft) hover:text-(--ink)"
                  }`}
                >
                  {t === "registry" ? "ทะเบียน" : TAB_TITLE[t]}
                </Link>
              ))}
            </div>
          ) : null;

        const body =
          tab === "score"
            ? await renderScoreTab(session, sp.range, { view: sp.view, year: sp.year, months: Array.from({ length: 12 }, (_, i) => i + 1).filter((n) => sp[`m${n}`]).map(String) })
            : tab === "commission"
              ? await renderCommissionTab(session, resolveScorePeriodParam(await loadScorePeriodConfig(session.orgId), sp.month), canManageCommission)
              : await renderRegistryTab(session, canManage, sp.status, sp.imported);

        return (
          <>
            {tabBar}
            {body}
          </>
        );
      }}
    />
  );
}
