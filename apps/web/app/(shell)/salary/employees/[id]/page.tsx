import { ceoTitle } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import { requireOrg } from "@smartboss/auth";
import { notFound } from "next/navigation";

import { AppScaffold } from "@/components/module/app-scaffold";
import { ProfileSection, RecurringSection, SalarySection } from "@/modules/salary/components/employee-forms";
import { ownSalaryLocked } from "@/modules/salary/lib/access";
import { PayCompanySelect } from "@/modules/salary/components/company-forms";
import { card } from "@/modules/salary/components/ui";
import { companyKey, hasMultipleCompanies } from "@/modules/salary/lib/companies";
import { SavingsSection } from "@/modules/salary/components/savings-section";
import { bangkokToday, periodDates, shiftPeriod, thaiDate } from "@/modules/salary/lib/types";

export const dynamic = "force-dynamic";

/** ข้อมูลเงินเดือนรายคน — 5 หมวด (เงินเดือน · การรับเงิน · ประกันสังคม · ภาษี · รายการประจำ) */
export default async function SalaryEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const ceo = await ceoTitle();
  const session = await requireOrg();

  const { id } = await params;
  const today = bangkokToday();
  const p = today.slice(0, 7);  const _data = await readData("salary.employeeDetail", { id });
  if ("notFound" in _data) notFound();
  const { access, row, items, settings, lastDiligence, savings, salaryLog, companies } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const orgId = session.orgId;
  // คนทำเงินเดือน (ไม่ใช่ CEO) ดูของตัวเองได้แต่แก้ไม่ได้ — server ก็กันซ้ำใน actions
  const ownLocked = ownSalaryLocked(access, row.userId === session.userId);
  const thisPeriod = periodDates(p, settings.cutoffDay, settings.payDay).endsOn >= today ? p : shiftPeriod(p, 1);
  return (
    <AppScaffold title="ข้อมูลเงินเดือน" backHref="/salary/employees" width="max-w-none">
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="text-xl font-bold text-(--ink)">{row.name}</h1>
          <p className="text-sm text-(--ink-soft)">
            {[row.employeeCode, row.department, `เริ่มงาน ${thaiDate(row.hiredOn)}`].filter(Boolean).join(" · ")}
            {row.terminatedOn ? ` · ทำงานวันสุดท้าย ${thaiDate(row.terminatedOn)}` : ""} (จากระบบบุคคล)
          </p>
        </div>
        {ownLocked ? (
          <div className="rounded-(--radius) border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            <strong>นี่คือข้อมูลเงินเดือนของคุณเอง</strong> — แก้เองไม่ได้ ให้ {ceo} เป็นคนแก้ให้ (หลักแยกหน้าที่: คนทำเงินเดือนห้ามแก้ของตัวเอง)
            <div className="mt-1 tabular-nums">เงินเดือนปัจจุบัน {row.salary !== null ? `${row.salary.toLocaleString("th-TH", { minimumFractionDigits: 2 })} บาท` : "ยังไม่ได้ตั้ง"}</div>
          </div>
        ) : (
        <>
        {hasMultipleCompanies(companies) && (
          <section className={`${card} flex flex-col gap-2 p-4 sm:p-5`}>
            <h2 className="text-base font-bold text-(--ink)">ออกเงินเดือนในนามบริษัท</h2>
            <div className="max-w-md">
              <PayCompanySelect employmentId={row.employmentId} value={companyKey(row.profile.payCompanyId)} companies={companies} name={row.name} />
            </div>
            <p className="text-xs text-(--ink-soft)">ใช้กับหัวสลิป ไฟล์ประกันสังคม ภ.ง.ด.1 และไฟล์โอน · มีผลกับรอบที่ยังเป็นร่างเมื่อกดคำนวณใหม่ · รอบที่ส่งอนุมัติ/จ่ายแล้วไม่เปลี่ยน</p>
          </section>
        )}
        <SalarySection employmentId={row.employmentId} salary={row.salary} history={row.history} hiredOn={row.hiredOn} today={today} log={salaryLog} />
        <ProfileSection
          employmentId={row.employmentId}
          year={Number(today.slice(0, 4))}
          taxEnabled={settings.taxEnabled}
          diligence={settings.diligenceEnabled ? { steps: settings.diligenceSteps, lastPaid: lastDiligence } : undefined}
          initial={{
            payChannel: row.profile.payChannel,
            bankName: row.profile.bankName,
            bankAccount: row.profile.bankAccount,
            accountName: row.profile.accountName || row.name,
            ssoExempt: row.profile.ssoExempt,
            ssoExemptReason: row.profile.ssoExemptReason,
            taxMode: row.profile.taxMode,
            taxFixedAmount: row.profile.taxFixedAmount,
            taxNoneReason: row.profile.taxNoneReason,
            allowances: row.profile.allowances,
            prevIncome: row.profile.prevIncome,
            prevTax: row.profile.prevTax,
            prevSso: row.profile.prevSso,
            prevYear: row.profile.prevYear,
            diligenceEligible: row.profile.diligenceEligible,
            diligenceOpening: row.profile.diligenceOpening,
          }}
        />
        <RecurringSection employmentId={row.employmentId} rows={row.recurring} items={items.map((i) => ({ id: i.id, name: i.name, kind: i.kind, savings: i.savings && settings.savingsEmployer }))} thisPeriod={thisPeriod} />
        <SavingsSection employmentId={row.employmentId} books={savings} today={today} employerOn={settings.savingsEmployer} />
        </>
        )}
      </div>
    </AppScaffold>
  );
}
