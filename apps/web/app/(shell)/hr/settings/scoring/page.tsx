import { salaryAccess } from "@/modules/salary/lib/access";
import { requireOrg } from "@smartboss/auth";
import { HrPage } from "@/modules/hr/components/hr-page";
import { SettingsSubnav } from "@/modules/hr/components/design-kit";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { PerformanceSettingsForm } from "@/modules/admin/components/performance-settings-form";
import { loadPerformanceSettings } from "@/lib/performance";
import { loadScorePeriodConfig } from "@/lib/score-period-config";
import { ScorePeriodForm } from "@/modules/admin/components/score-period-form";

/**
 * เกณฑ์คะแนนผลงาน ในหน้าตั้งค่าของระบบบุคคล — เดิมเมนูนี้ลิงก์ออกไปหลังบ้าน
 * (/admin/performance/settings) ทำให้หลุดออกจากหน้าตั้งค่าที่กำลังใช้อยู่
 *
 * ฟอร์มและ action ตัวเดียวกับหลังบ้าน (ข้อมูลชุดเดียว core.performance_settings)
 * สิทธิ์เท่าเดิมทุกประการ: ตั้งเกณฑ์คะแนนผลงานของบริษัท ไม่ใช่ hr.setting.manage
 */
export const dynamic = "force-dynamic";

export default async function HrScoringSettingsPage() {
  const session = await requireOrg();

  return (
    <HrPage
      title="เกณฑ์คะแนน"
      backHref="/hr/settings"
      permission={ADMIN_PERMS.performanceSettingManage}
      load={async () => {
        const [settings, period] = await Promise.all([
          loadPerformanceSettings(session.orgId),
          loadScorePeriodConfig(session.orgId),
        ]);
        return (
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <SettingsSubnav active="/hr/settings/scoring" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-col gap-4">
                <ScorePeriodForm period={period} />
                <PerformanceSettingsForm settings={settings} orgId={session.orgId} canEditCommission={(await salaryAccess(session)).canEdit} />
              </div>
            </div>
          </div>
        );
      }}
    />
  );
}
