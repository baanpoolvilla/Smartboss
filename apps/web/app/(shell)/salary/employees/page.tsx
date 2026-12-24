import { readData } from "@/lib/data-api/read";
import Link from "next/link";

import { AppScaffold } from "@/components/module/app-scaffold";
import { SalaryTabs } from "@/modules/salary/components/tabs";
import { card } from "@/modules/salary/components/ui";
import { BulkCompanyMove, PayCompanySelect } from "@/modules/salary/components/company-forms";
import { companyKey, hasMultipleCompanies } from "@/modules/salary/lib/companies";
import { fmtBaht, thaiDate } from "@/modules/salary/lib/types";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

/** รายชื่อพนักงานรายเดือน (ตั้งครั้งเดียว) — บอกชัดว่าใครข้อมูลยังไม่ครบ */
export default async function SalaryEmployeesPage() {
  const tx = await getAreaTx("pay-page");
  const _data = await readData("salary.employees", {  });
  const { staff, companies } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  // มีบริษัทเดียว = หน้าตาเดิม ไม่มีคอลัมน์บริษัท
  const multi = hasMultipleCompanies(companies);
  const incomplete = staff.filter((s) => s.problems.length > 0).length;
  return (
    <AppScaffold title={tx.raw("k228")} width="max-w-none">
      <div className="flex flex-col gap-4">
        <SalaryTabs active="employees" />
        <div>
          <h1 className="text-lg font-bold text-(--ink)">{tx.raw("k229")}</h1>
          <p className="text-xs text-(--ink-soft)">{tx.raw("k230")}{incomplete > 0 && <strong className="text-amber-800">{tx.raw("k231")}{incomplete}{tx.raw("k60")}</strong>}
          </p>
        </div>
        {multi && <BulkCompanyMove staff={staff.map((s) => ({ employmentId: s.employmentId, name: s.name, companyId: companyKey(s.profile.payCompanyId) }))} companies={companies} />}
        <section className={`${card} relative overflow-x-auto`}>
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-(--bg-soft) text-left text-xs text-(--ink-soft)">
              <tr>
                <th className="px-4 py-2.5 font-semibold">{tx.raw("k232")}</th>
                {multi && <th className="px-3 py-2.5 font-semibold">{tx.raw("k233")}</th>}
                <th className="px-3 py-2.5 text-right font-semibold">{tx.raw("k228")}</th>
                <th className="px-3 py-2.5 font-semibold">{tx.raw("k234")}</th>
                <th className="px-3 py-2.5 font-semibold">{tx.raw("k235")}</th>
                <th className="px-3 py-2.5 font-semibold">{tx.raw("k78")}</th>
                <th className="px-3 py-2.5 font-semibold">{tx.raw("k79")}</th>
                <th className="px-3 py-2.5 font-semibold">{tx.raw("k236")}</th>
                <th className="px-3 py-2.5"><span className="sr-only">{tx.raw("k237")}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-(--line)">
              {staff.map((s) => (
                <tr key={s.employmentId} className="hover:bg-(--bg-soft)">
                  <td className="px-4 py-3">
                    <Link href={`/salary/employees/${s.employmentId}`} className="font-semibold text-(--ink) hover:underline">{s.name}</Link>
                    <div className="text-xs text-(--ink-soft)">
                      {[s.employeeCode, s.department, tx("k238", { p0: String(thaiDate(s.hiredOn, true, tx.en)) })].filter(Boolean).join(" · ")}
                      {s.terminatedOn ? tx("k239", { p0: String(thaiDate(s.terminatedOn, true, tx.en)) }) : ""}
                    </div>
                  </td>
                  {multi && (
                    <td className="px-3 py-3">
                      <PayCompanySelect employmentId={s.employmentId} value={companyKey(s.profile.payCompanyId)} companies={companies} name={s.name} />
                    </td>
                  )}
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{s.salary === null ? <span className="text-red-700">{tx.raw("k240")}</span> : fmtBaht(s.salary)}</td>
                  <td className="px-3 py-3 text-xs text-(--ink-soft)">{s.recurring.length ? s.recurring.map((r) => `${r.name} ${r.kind === "earning" ? "+" : "−"}${fmtBaht(r.amount)}`).join(" · ") : "—"}</td>
                  <td className="px-3 py-3 text-xs">{s.profile.payChannel === "cash" ? tx.raw("k241") : s.profile.bankAccount ? `${tx.label(s.profile.bankName)} •••${s.profile.bankAccount.slice(-4)}` : <span className="text-amber-800">{tx.raw("k242")}</span>}</td>
                  <td className="px-3 py-3 text-xs">{s.profile.ssoExempt ? tx.raw("k243") : tx.raw("k244")}</td>
                  <td className="px-3 py-3 text-xs">{s.profile.taxMode === "auto" ? tx("k246", { p0: String(s.profile.extraAllowance > 0 ? tx("k245", { p0: String(fmtBaht(s.profile.extraAllowance)) }) : "") }) : s.profile.taxMode === "fixed" ? tx("k247", { p0: String(fmtBaht(s.profile.taxFixedAmount)) }) : tx.raw("k243")}</td>
                  <td className="px-3 py-3">
                    {s.problems.length === 0 ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">{tx.raw("k248")}</span>
                    ) : (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{s.problems.join(" · ")}</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <Link href={`/salary/employees/${s.employmentId}`} className="inline-flex h-9 items-center rounded-(--radius) border border-(--line) px-3 text-xs font-medium hover:bg-(--bg)">{tx.raw("k237")}</Link>
                  </td>
                </tr>
              ))}
              {staff.length === 0 && (
                <tr><td colSpan={multi ? 9 : 8} className="px-4 py-8 text-center text-(--ink-soft)">{tx.raw("k249")}</td></tr>
              )}
            </tbody>
          </table>
        </section>
      </div>
    </AppScaffold>
  );
}
