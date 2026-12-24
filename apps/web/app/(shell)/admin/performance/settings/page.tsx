import { salaryAccess } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";
import { AppScaffold } from "@/components/module/app-scaffold";
import { PerformanceSettingsForm } from "@/modules/admin/components/performance-settings-form";
import { ScorePeriodForm } from "@/modules/admin/components/score-period-form";
import { getTx } from "@/lib/i18n-server";

/**
 * ตั้งเกณฑ์คะแนนผลงานของบริษัท (หลังบ้าน)
 *
 * ฟอร์มตัวเดียวกับ /hr/settings/scoring — ดู PerformanceSettingsForm
 * บริษัทที่ยังไม่เคยตั้ง จะเห็นค่าเริ่มต้นกรอกไว้ให้ กดบันทึกครั้งแรกจึงเกิดแถวจริง
 */
export const dynamic = "force-dynamic";

export default async function PerformanceSettingsPage() {
  const tx = await getTx("people.page");
  const session = await requireOrg();
  const _data = await readData("admin.performanceSettings", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { settings, period } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold title={tx.raw("k990")} width="max-w-none" backHref="/admin/performance">
      <div className="flex flex-col gap-4">
        <ScorePeriodForm period={period} />
        <PerformanceSettingsForm settings={settings} orgId={session.orgId} canEditCommission={(await salaryAccess(session)).canEdit} />
      </div>
    </AppScaffold>
  );
}
