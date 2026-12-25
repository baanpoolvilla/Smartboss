import { ceoTitle } from "@/lib/data-api/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";
import { readData } from "@/lib/data-api/read";
import { ChevronRight } from "lucide-react";

import { AppScaffold } from "@/components/module/app-scaffold";
import { CreateRun } from "@/modules/salary/components/create-run";
import { SalaryTabs } from "@/modules/salary/components/tabs";
import { STATUS_LABEL, card } from "@/modules/salary/components/ui";
import { MySlipList } from "@/modules/salary/components/my-slips";
import { bangkokToday, fmtBaht, periodDates, periodLabel, shiftPeriod, thaiDate } from "@/modules/salary/lib/types";
import { bangkokDay, scorePeriodRange } from "@/lib/score-period";

import { ceoText } from "@/lib/ceo-title-shared";
import { getTx } from "@/lib/i18n-server";
export const dynamic = "force-dynamic";

/**
 * เงินเดือน — พนักงานทั่วไปเห็นสลิปของตัวเอง · CEO + คนที่ CEO เลือกเห็น "รายการเงินเดือน"
 * (แบบหน้า รายการเงินเดือน/ค่าจ้าง ของ FlowAccount: ช่วงวันที่ · วันที่ชำระ · รวมเงินเดือน · ยอดจ่ายสุทธิ · สถานะ)
 */
export default async function SalaryHome() {
  const tx = await getTx("people.page");
  const session = await requireOrg();
  const [ceo, data] = await Promise.all([ceoTitle(), readData("salary.home")]);
  if ("redirect" in data) redirect(data.redirect);
  const { access } = data;
  if (!access.canEdit) {
    return (
      <AppScaffold title={tx.raw("k33")} width="max-w-none">
        {access.blocked && (
          <div role="alert" className="mb-4 rounded-(--radius) border border-(--tone-warn) p-3 sm:p-4">
            <p className="text-sm font-semibold text-(--ink)">
              {access.blocked === "ip" ? tx.raw("k34") : tx.raw("k35")}
            </p>
            <p className="mt-1 text-sm text-(--ink-soft)">
              {access.blocked === "ip"
                ? tx.raw("k36")
                : tx.raw("k37")}
            </p>
            {access.blocked === "two_factor" && (
              <Link href="/account/security?setup=required" className="mt-3 inline-flex h-11 items-center rounded-(--radius) bg-(--brand-navy,var(--ink)) px-4 text-sm font-semibold text-white">{tx.raw("k38")}</Link>
            )}
          </div>
        )}
        <MySlipList orgId={session.orgId} userId={session.userId} />
      </AppScaffold>
    );
  }
  const { settings, runs, internTotals, grade, carried, staff } = data;
  // internTotals = null เมื่อไม่มีค่าแรงเด็กฝึกงาน (ค่าปกติ)
  if (!settings || !runs || internTotals === undefined || !grade || !staff) return null;
  const open = runs.find((r) => r.status !== "paid");
  // งวดถัดไป: ต่อจากงวดล่าสุด · ยังไม่มีเลย = งวดที่วันนี้อยู่
  const today = bangkokToday();
  const thisPeriod = (() => {
    const p = today.slice(0, 7);
    return periodDates(p, settings.cutoffDay, settings.payDay).endsOn >= today ? p : shiftPeriod(p, 1);
  })();
  const nextPeriod = runs[0] ? shiftPeriod(runs[0].period, 1) : thisPeriod;
  const d = periodDates(nextPeriod, settings.cutoffDay, settings.payDay);
  // งวดแรก: ไม่เริ่มก่อนรอบเกรด — รอบเกรดแรกเริ่ม 1 ต.ค. (ก.ย. ตัดแบบเดือนเต็มไปแล้ว) ⇒ ไม่นับ 26–30 ก.ย. ซ้ำกับเงินเดือนแบบเดิม
  if (runs.length === 0) {
    const gradeStart = bangkokDay(scorePeriodRange(grade, nextPeriod).from);
    if (gradeStart > d.startsOn && gradeStart <= d.endsOn) d.startsOn = gradeStart;
  }
  const noSalary = staff.filter((s) => s.salary === null).length;
  const noBank = staff.filter((s) => s.profile.payChannel === "transfer" && !s.profile.bankAccount && s.salary !== null).length;

  return (
    <AppScaffold title={tx.raw("k39")} width="max-w-none">
      <div className="flex flex-col gap-4">
        <SalaryTabs active="runs" />
        {/* เตือนเฉพาะคนที่ปิดเองได้ — สวิตช์นี้เปิดไว้ตั้งแต่ติดตั้ง ถ้าไม่มีใครบอก จะไม่มีใครรู้ว่ายังเปิดอยู่ */}
        {access.canManageAccess && access.isCeo && settings.superAdminAccess && (
          <div role="status" className="flex flex-col gap-2 rounded-(--radius) border border-(--tone-warn) p-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-(--ink)">
              <strong>{tx.raw("k40")}</strong>
              <span className="text-(--ink-soft)">{tx.raw("k41")}</span>
            </p>
            <Link href="/salary/settings" className="inline-flex h-10 shrink-0 items-center justify-center rounded-(--radius) border border-(--line) px-3 text-sm font-medium text-(--ink) hover:bg-(--bg-soft)">{tx.raw("k42")}</Link>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-(--ink)">{tx.raw("k43")}</h1>
            <p className="text-xs text-(--ink-soft)">{tx.raw("k44")}{ceo}{tx.raw("k45")}{ceo}{tx.raw("k46")}{access.via === "super_admin" ? tx.raw("k47") : ""}
            </p>
          </div>
          <CreateRun
            defaults={{ period: nextPeriod, periodLabel: periodLabel(nextPeriod, false, tx.en), ...d }}
            blocked={open ? tx("k48", { p0: String(periodLabel(open.period, false, tx.en)) }) : null}
            grade={grade}
            lastEndsOn={runs[0]?.endsOn ?? null}
            carried={carried}
          />
        </div>

        {runs.length === 0 && (
          <section className={`${card} p-4`}>
            <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k49")}</h2>
            <ol className="mt-2 flex flex-col gap-2 text-sm">
              <li>
                1. <Link href="/salary/settings" className="font-semibold text-(--app-strong) underline">{tx.raw("k50")}</Link>{tx.raw("k51")}{" "}
                {settings.ssoEmployerNo ? <span className="text-emerald-700">{tx.raw("k52")}</span> : <span className="text-amber-700">{tx.raw("k53")}</span>}
              </li>
              <li>
                2. <Link href="/salary/employees" className="font-semibold text-(--app-strong) underline">{tx.raw("k54")}</Link>{tx.raw("k55")}{" "}
                {staff.length === 0 ? null : noSalary + noBank === 0 ? <span className="text-emerald-700">{tx.raw("k56")}{staff.length}{tx.raw("k57")}</span> : <span className="text-amber-700">{tx.raw("k58")}{noSalary}{tx.raw("k59")}{noBank}{tx.raw("k57")}</span>}
                <span className="block text-xs text-(--ink-soft)">{tx.raw("k60")}</span>
              </li>
              <li>{tx.raw("k61")}{ceo}{tx.raw("k62")}</li>
            </ol>
            <p className="mt-3 text-sm">{tx.raw("k63")}<Link href="/salary/guide" className="font-semibold text-(--app-strong) underline">{tx.raw("k64")}</Link>{tx.raw("k65")}</p>
          </section>
        )}

        {runs.length > 0 && (
          <section className={`${card} relative overflow-x-auto`}>
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-(--bg-soft) text-left text-xs text-(--ink-soft)">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">{tx.raw("k66")}</th>
                  <th className="px-3 py-2.5 font-semibold">{tx.raw("k67")}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{tx.raw("k68")}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{tx.raw("k69")}</th>
                  {internTotals && <th className="px-3 py-2.5 text-right font-semibold">{tx.raw("k70")}</th>}
                  {internTotals && <th className="px-3 py-2.5 text-right font-semibold">{tx.raw("k71")}</th>}
                  <th className="px-3 py-2.5 font-semibold">{tx.raw("k72")}</th>
                  <th className="px-3 py-2.5"><span className="sr-only">{tx.raw("k73")}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--line)">
                {runs.map((r, i) => {
                  const st = { ...STATUS_LABEL[r.status]!, label: ceoText(STATUS_LABEL[r.status]!.label, ceo) };
                  return (
                    <tr key={r.id} className="hover:bg-(--bg-soft)">
                      <td className="px-4 py-3">
                        <Link href={`/salary/runs/${r.id}`} className="font-semibold text-(--ink) hover:underline">
                          {periodLabel(r.period, false, tx.en)}
                        </Link>
                        <div className="text-xs text-(--ink-soft)">{thaiDate(r.startsOn, false, tx.en)} – {thaiDate(r.endsOn, true, tx.en)}</div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">{thaiDate(r.paidOn ?? r.payDate, true, tx.en)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{fmtBaht(r.totals?.gross ?? 0)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums">
                        {fmtBaht(r.totals?.net ?? 0)}
                        <div className="text-[11px] font-normal text-(--ink-soft)">{r.totals?.people ?? 0}{tx.raw("k57")}</div>
                      </td>
                      {internTotals && <td className="px-3 py-3 text-right tabular-nums">{fmtBaht(internTotals[i]!)}</td>}
                      {internTotals && <td className="px-3 py-3 text-right font-bold tabular-nums">{fmtBaht((r.totals?.net ?? 0) + internTotals[i]!)}</td>}
                      <td className="px-3 py-3">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${st.cls}`}>{st.label}</span>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <Link href={`/salary/runs/${r.id}`} aria-label={tx("k74", { p0: String(periodLabel(r.period, false, tx.en)) })} className="inline-flex h-9 w-9 items-center justify-center rounded-(--radius) border border-(--line) hover:bg-(--bg)">
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </AppScaffold>
  );
}
