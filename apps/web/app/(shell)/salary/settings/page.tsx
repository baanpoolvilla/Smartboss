import { readData } from "@/lib/data-api/read";
import { requireOrg } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { AccessForm, GeneralSettingsForm, ItemsList, SsoRates, TaxAndItemsSwitch, TaxRates } from "@/modules/salary/components/settings-forms";
import { SalaryTabs } from "@/modules/salary/components/tabs";
import { CompaniesSection } from "@/modules/salary/components/company-forms";
import { companyKey } from "@/modules/salary/lib/companies";
import { DEFAULT_SSO, DEFAULT_TAX, bangkokToday, rateOn } from "@/modules/salary/lib/types";
import { getTx } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

/** ตั้งค่าเงินเดือน (ต่อบริษัท) — ทุกตัวเลขแก้ได้ที่นี่ ไม่ต้องแก้โปรแกรม · ทุกการแก้บันทึกว่าใครแก้ */
export default async function SalarySettingsPage() {
  const tx = await getTx("people.page");
  const session = await requireOrg();

  const today = bangkokToday();
  const people: Record<string, number> = {};  const _data = await readData("salary.settings", {  });
  const { access, settings, rates, items, users, companies, staff } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const orgId = session.orgId;
  // นับทุกคนในรายชื่อเงินเดือน (รวมคนที่เพิ่งออก — งวดสุดท้ายยังออกในนามบริษัทนี้) ให้ตรงกับเงื่อนไข "เลิกใช้ได้เมื่อไม่มีพนักงานผูกอยู่"
  for (const s of staff) people[companyKey(s.profile.payCompanyId)] = (people[companyKey(s.profile.payCompanyId)] ?? 0) + 1;
  return (
    <AppScaffold title={tx.raw("k39")} backHref="/salary" width="max-w-none">
      <div className="flex flex-col gap-4">
        <SalaryTabs active="settings" />
        <AccessForm
          canManage={access.canManageAccess}
          users={users.map((u) => ({ id: u.id, name: u.name, roles: u.roles.map((r) => r.role.name).join(", ") }))}
          initial={{ editorUserIds: settings.editorUserIds, superAdminAccess: settings.superAdminAccess, editorsEditOwn: settings.editorsEditOwn }}
        />
        {/* key: สวิตช์รวมเปลี่ยนภาษีแล้ว ฟอร์มนี้ต้องอ่านค่าใหม่ ไม่งั้นกดบันทึกทีหลังจะเขียนค่าเดิมทับ */}
        <GeneralSettingsForm
          key={String(settings.taxEnabled)}
          initial={{
            cutoffDay: settings.cutoffDay,
            payDay: settings.payDay,
            approvalMode: settings.approvalMode,
            changeThreshold: settings.changeThreshold,
            deductLate: settings.deductLate,
            lateMode: settings.lateMode,
            latePerTime: settings.latePerTime,
            deductAbsent: settings.deductAbsent,
            deductUnpaidLeave: settings.deductUnpaidLeave,
            otSsoBase: settings.otSsoBase,
            commissionSsoBase: settings.commissionSsoBase,
            diligenceSsoBase: settings.diligenceSsoBase,
            savingsEmployer: settings.savingsEmployer,
            taxEnabled: settings.taxEnabled,
            otMode: settings.otMode,
            diligenceEnabled: settings.diligenceEnabled,
            diligenceSteps: settings.diligenceSteps,
            diligencePartial: settings.diligencePartial,
            diligenceFromPeriod: settings.diligenceFromPeriod ?? "",
            companyTaxId: settings.companyTaxId,
            ssoEmployerNo: settings.ssoEmployerNo,
            ssoBranch: settings.ssoBranch,
            payBankName: settings.payBankName,
            payBankAccount: settings.payBankAccount,
            companyAddress: settings.companyAddress,
          }}
        />
        <CompaniesSection companies={companies} people={people} />
        <SsoRates current={rateOn(rates.sso, today, DEFAULT_SSO)} isDefault={rates.sso.length === 0} history={rates.sso.map((r) => ({ from: r.effectiveFrom, p: r.params }))} />
        <TaxAndItemsSwitch taxEnabled={settings.taxEnabled} activeItems={items.filter((i) => i.active).length} totalItems={items.length} />
        {settings.taxEnabled && <TaxRates current={rateOn(rates.tax, today, DEFAULT_TAX)} isDefault={rates.tax.length === 0} />}
        <ItemsList items={items.map((i) => ({ id: i.id, name: i.name, kind: i.kind as "earning" | "deduction", taxable: i.taxable, ssoBase: i.ssoBase, active: i.active, savings: i.savings }))} />
      </div>
    </AppScaffold>
  );
}
