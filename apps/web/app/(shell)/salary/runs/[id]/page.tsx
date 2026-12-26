import { ceoTitle } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import { requireOrg } from "@smartboss/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardList, Download, FileText, Printer } from "lucide-react";

import { AppScaffold } from "@/components/module/app-scaffold";
import { Notice } from "@/modules/requests/components/ui";
import { Example, InfoTip, PageTour, type TourStep } from "@/modules/salary/components/help";
import { IncludeButton } from "@/modules/salary/components/include-button";
import { LineEditor, type EditorData } from "@/modules/salary/components/line-editor";
import { ApproveBar, DeleteRunButton, PayDialog, RecomputeButton, RunNote } from "@/modules/salary/components/run-actions";
import { AdjustmentsDialog, type ReviewPerson } from "@/modules/salary/components/adjustments-dialog";
import { STATUS_LABEL, card, hint, outline } from "@/modules/salary/components/ui";
import { ownSalaryLocked } from "@/modules/salary/lib/access";
import { type ChangeItem } from "@/modules/salary/lib/views";
import { CompanyBreakdown } from "@/modules/salary/components/company-breakdown";
import { companyKey, hasMultipleCompanies } from "@/modules/salary/lib/companies";
import { DEFAULT_SSO, TH_MONTH, fmtBaht, periodLabel, rateOn, shiftPeriod, thaiDate } from "@/modules/salary/lib/types";
import { WorkDaysLine } from "@/modules/salary/components/work-days";
import { InternRunBox } from "@/modules/requests/components/intern-run-box";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { hasPermission } from "@smartboss/auth";

import { ceoText } from "@/lib/ceo-title-shared";
import { getTx } from "@/lib/i18n-server";
export const dynamic = "force-dynamic";

const TAG: Record<ChangeItem["tag"], { text: string; cls: string }> = {
  self: { text: "k75", cls: "bg-yellow-300 text-yellow-950" },
  manual: { text: "k76", cls: "bg-sky-100 text-sky-900" },
  recurring: { text: "k77", cls: "bg-sky-100 text-sky-900" },
  override: { text: "k78", cls: "bg-amber-100 text-amber-900" },
  salary: { text: "k79", cls: "bg-slate-100 text-slate-800" },
  ot: { text: "k80", cls: "bg-orange-100 text-orange-900" },
  new: { text: "k81", cls: "bg-emerald-100 text-emerald-900" },
  left: { text: "k82", cls: "bg-rose-100 text-rose-900" },
  skipped: { text: "k83", cls: "bg-red-100 text-red-900" },
  exempt: { text: "k84", cls: "bg-slate-100 text-slate-800" },
  deferred: { text: "k85", cls: "bg-violet-100 text-violet-900" },
  warning: { text: "k86", cls: "bg-amber-100 text-amber-900" },
};

/**
 * หน้าเอกสารรอบเงินเดือน (แบบ "สร้าง/แก้ไขรายการเงินเดือน" ของ FlowAccount):
 * วันที่ · ยอดรวมเงินเดือน/รวมจ่ายสุทธิตัวใหญ่ · ตารางรายคน (ช่องทาง · เงินเดือน · ปรับเพิ่ม ↑ · ปรับลด ↓ · สุทธิ · แก้ไข)
 * · สรุปยอดด้านล่าง · โน้ต · ประวัติ — CEO เห็นสรุป "สิ่งที่เปลี่ยน" + ปุ่มอนุมัติเมื่อรออนุมัติ
 */
export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; co?: string }> }) {
  const tx = await getTx("people.page");
  const ceo = await ceoTitle();
  const session = await requireOrg();

  const { id } = await params;
  const sp = await searchParams;
  const steps = [
    { id: "draft", text: tx.raw("k87") },
    { id: "submitted", text: tx("k88", { p0: String(ceo) }) },
    { id: "approved", text: tx.raw("k89") },
    { id: "paid", text: tx.raw("k90") },
  ];  const _data = await readData("salary.runDetail", { id });
  if ("notFound" in _data) notFound();
  const { access, run, settings, rates, items, laterAdvances, summary, companies } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const orgId = session.orgId;
  const ssoP = rateOn(rates.sso, run.payDate, DEFAULT_SSO);
  // เดือนที่ต้องยื่นภาษี/ส่งประกันสังคม = เดือนถัดจากวันจ่าย
  const fileMonth = tx.en
    ? periodLabel(shiftPeriod(run.payDate.slice(0, 7), 1), false, true)
    : `${TH_MONTH[Number(run.payDate.slice(5, 7)) % 12]} ${Number(run.payDate.slice(0, 4)) + (run.payDate.slice(5, 7) === "12" ? 1 : 0) + 543}`;
  const st = { ...STATUS_LABEL[run.status]!, label: ceoText(STATUS_LABEL[run.status]!.label, ceo) };
  const editable = run.status === "draft";
  const t = run.totals ?? { people: 0, gross: 0, deductions: 0, net: 0, ssoEmployee: 0, ssoEmployer: 0, tax: 0, transferNet: 0, cashNet: 0, skipped: [], warnings: 0, negatives: 0 };
  const salaryTotal = run.lines.reduce((s, l) => s + (l.lines.find((x) => x.source === "salary")?.amount ?? 0), 0);
  const editLine = sp.edit ? run.lines.find((l) => l.employmentId === sp.edit) : undefined;
  const runCompanyIds = new Set(run.lines.map((l) => companyKey(l.companyId)));
  const multiCo = hasMultipleCompanies(companies) || runCompanyIds.size > 1;
  const co = multiCo && sp.co && runCompanyIds.has(sp.co) ? sp.co : null;
  const shownLines = co ? run.lines.filter((l) => companyKey(l.companyId) === co) : run.lines;
  const coName = (id: string | null) => companies.find((c) => c.id === companyKey(id))?.name ?? "";
  const editor: EditorData | null = editLine
    ? {
        runId: run.id,
        employmentId: editLine.employmentId,
        name: editLine.name,
        department: editLine.department,
        employeeCode: editLine.employeeCode,
        // คนทำเงินเดือน (ไม่ใช่ CEO) แก้บรรทัดของตัวเองไม่ได้ — server กันซ้ำ
        editable: editable && !ownSalaryLocked(access, editLine.userId === session.userId),
        ownLocked: editable && ownSalaryLocked(access, editLine.userId === session.userId),
        expectUpdatedAt: editLine.updatedAt,
        lines: editLine.lines,
        adjustments: editLine.adjustments,
        overrides: { sso: editLine.info?.overrides?.sso, tax: editLine.info?.overrides?.tax, commission: editLine.info?.overrides?.commission, diligence: editLine.info?.overrides?.diligence },
        diligenceComputed: editLine.info?.diligence ? (editLine.info.diligence.computed ?? editLine.info.diligence.amount) : null,
        deferred: editLine.info?.deferredAdvances ?? [],
        items: items.map((i) => ({ id: i.id, name: i.name, kind: i.kind as "earning" | "deduction", taxable: i.taxable, ssoBase: i.ssoBase, savings: i.savings })),
        gross: editLine.gross,
        deductions: editLine.deductions,
        net: editLine.net,
        ssoEmployer: editLine.ssoEmployer,
        ssoComputed: editLine.info?.ssoComputed ?? editLine.ssoEmployee,
        taxComputed: editLine.info?.taxComputed ?? editLine.tax,
        commissionComputed: editLine.info?.commissionComputed ?? 0,
        warnings: editLine.warnings,
        taxBreak: editLine.info?.taxBreak,
        sso: ssoP,
        taxEnabled: settings.taxEnabled,
        savingsEmployer: settings.savingsEmployer,
        closeHref: `/salary/runs/${run.id}`,
        employeeHref: `/salary/employees/${editLine.employmentId}`,
        slipHref: `/salary/runs/${run.id}/slip/${editLine.employmentId}`,
      }
    : null;
  const stepIdx = steps.findIndex((s) => s.id === run.status);
  const firstWarn = run.lines.findIndex((l) => l.warnings.length > 0);
  // ข้อที่ต้องแก้ก่อนสรุป (ข้อมูลค่าคอมไม่ครบ ฯลฯ) — ข้อความเดียวกันหลายคน แสดงครั้งเดียว
  const blocks = [...new Set(run.lines.flatMap((l) => l.info?.blocks ?? []))];
  const reviewPeople: ReviewPerson[] = run.lines.map((l) => ({
    employmentId: l.employmentId,
    name: l.name,
    department: l.department,
    updatedAt: l.updatedAt,
    locked: l.userId === session.userId && !access.isCeo,
    adjustments: l.adjustments,
    net: l.net,
  }));
  const reviewItems = items.map((i) => ({ id: i.id, name: i.name, kind: i.kind as "earning" | "deduction", taxable: i.taxable, ssoBase: i.ssoBase, savings: i.savings, employer: i.savings && settings.savingsEmployer }));
  const plusTotal = Math.round((t.gross - salaryTotal) * 100) / 100;
  const stepHelp: Record<string, React.ReactNode> = {
    draft: (
      <>
        <span>{tx.raw("k91")}</span>
        <span>{tx.raw("k92")}</span>
        <span>{tx.raw("k93")}{ceo}{tx.raw("k94")}{ceo}{tx.raw("k95")}</span>
      </>
    ),
    submitted: (
      <>
        <span><strong>{tx.raw("k96")}</strong>{tx.raw("k97")}</span>
        <span><strong>{tx.raw("k98")}</strong>{tx.raw("k99")}</span>
        <span>{tx.raw("k100")}</span>
      </>
    ),
    approved: (
      <>
        <span>{tx.raw("k101")}</span>
        <span>{tx.raw("k102")}</span>
        <Example>{tx.raw("k103")}{ceo}{tx.raw("k104")}</Example>
      </>
    ),
    paid: (
      <>
        <span>{tx.raw("k105")}</span>
        <span>{tx.raw("k106")}</span>
        <span>{tx.raw("k107")}{fileMonth}{tx.raw("k108")}</span>
      </>
    ),
  };
  const tourSteps: TourStep[] =
    run.status === "draft"
      ? [
          { target: "row-name", title: tx.raw("k109"), body: tx.raw("k110") },
          { target: "row-warn", title: tx.raw("k111"), body: tx.raw("k112") },
          { target: "recompute", title: tx.raw("k113"), body: tx.raw("k114") },
          { target: "submit", title: tx("k115", { p0: String(ceo) }), body: tx("k116", { p0: String(ceo) }) },
        ]
      : run.status === "submitted"
        ? [
            { target: "review", title: tx.raw("k117"), body: tx.raw("k118") },
            { target: "row-name", title: tx.raw("k119"), body: tx.raw("k120") },
            { target: "approve", title: tx.raw("k121"), body: tx.raw("k122") },
          ]
        : run.status === "approved"
          ? [
              { target: "bankfile", title: tx.raw("k123"), body: tx.raw("k124") },
              { target: "pay", title: tx.raw("k125"), body: tx.raw("k126") },
            ]
          : [{ target: "downloads", title: tx.raw("k127"), body: tx("k128", { p0: String(fileMonth) }) }];

  return (
    <AppScaffold title={tx("k129", { p0: String(periodLabel(run.period, false, tx.en)) })} backHref="/salary" width="max-w-none">
      <div className="flex flex-col gap-4">
        {/* หัวเอกสาร */}
        <section className={`${card} flex flex-col gap-4 p-4 sm:p-5`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-(--ink)">{tx.raw("k130")}{periodLabel(run.period, true)}</h1>
                <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${st.cls}`}>{st.label}</span>
              </div>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
                <div><dt className={hint}>{tx.raw("k66")}</dt><dd className="font-medium text-(--ink)">{thaiDate(run.startsOn, false, tx.en)} – {thaiDate(run.endsOn, true, tx.en)}</dd></div>
                <div><dt className={hint}>{tx.raw("k67")}</dt><dd className="font-medium text-(--ink)">{thaiDate(run.paidOn ?? run.payDate, true, tx.en)}</dd></div>
                <div><dt className={hint}>{tx.raw("k131")}</dt><dd className="text-(--ink)">{run.computedAt ? new Date(run.computedAt).toLocaleString(tx.en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" }) : "—"}</dd></div>
              </dl>
            </div>
            <div className="flex gap-6 text-right">
              <div>
                <div className={`${hint} flex items-center justify-end`}>{tx.raw("k132")}<InfoTip label={tx.raw("k132")} title={tx.raw("k133")} align="right">
                    <span>{tx.raw("k134")}<strong>{tx.raw("k135")}</strong>{tx.raw("k136")}</span>
                    <Example>{tx.raw("k137")}{fmtBaht(salaryTotal)}{tx.raw("k138")}{fmtBaht(plusTotal)} = <strong>{fmtBaht(t.gross)}</strong></Example>
                    <span className="text-(--ink-soft)">{tx.raw("k139")}</span>
                  </InfoTip>
                </div>
                <div className="text-2xl font-bold tabular-nums text-(--ink-soft)">{fmtBaht(t.gross)}</div>
              </div>
              <div>
                <div className={`${hint} flex items-center justify-end`}>{tx.raw("k140")}<InfoTip label={tx.raw("k140")} title={tx.raw("k141")} align="right">
                    <span>{tx.raw("k142")}</span>
                    <Example>{fmtBaht(t.gross)} − {fmtBaht(t.deductions)} = <strong>{fmtBaht(t.net)}</strong>{tx.raw("k143")}{fmtBaht(t.transferNet)}{tx.raw("k144")}{fmtBaht(t.cashNet)}</Example>
                    <span className="text-(--ink-soft)">{tx.raw("k145")}{fmtBaht(t.ssoEmployer)}{tx.raw("k146")}</span>
                  </InfoTip>
                </div>
                <div className="text-3xl font-bold tabular-nums text-(--ink)">{fmtBaht(t.net)}</div>
              </div>
            </div>
          </div>
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label={tx.raw("k147")}>
            {steps.map((s, i) => (
              <li key={s.id} className={`flex items-center gap-2 rounded-(--radius) border px-3 py-2 text-xs font-semibold ${i < stepIdx ? "border-emerald-200 bg-emerald-50 text-emerald-900" : i === stepIdx ? "border-(--brand-navy,#1b2537) text-(--ink)" : "border-(--line) text-(--ink-soft)"}`} aria-current={i === stepIdx ? "step" : undefined}>
                <span aria-hidden="true">{i < stepIdx ? "✓" : i + 1}</span> {s.text}
                {i === stepIdx && (
                  <InfoTip label={tx("k148", { p0: String(s.text) })} title={tx("k149", { p0: String(s.text) })}>
                    {stepHelp[run.status]}
                  </InfoTip>
                )}
              </li>
            ))}
          </ol>
          {run.returnedReason && run.status === "draft" && <Notice tone="warn">{tx.raw("k150")}{run.returnedReason}</Notice>}
          {laterAdvances.length > 0 && (
            <Notice tone="info">{tx.raw("k151")}{laterAdvances.length}{tx.raw("k152")}{thaiDate(run.endsOn, true, tx.en)}) — <strong>{tx.raw("k153")}{periodLabel(shiftPeriod(run.period, 1), false, tx.en)}</strong>:{" "}
              {laterAdvances.map((r) => tx("k154", { p0: String(r.beneficiaryName), p1: String(fmtBaht(r.deductAmount)), p2: String(r.code), p3: String(thaiDate(r.workDate, false, tx.en)) })).join(" · ")}
            </Notice>
          )}
          {editable && blocks.length > 0 && (
            <Notice tone="danger">
              <strong>{tx.raw("k155")}</strong>
              <ul className="mt-1 list-disc pl-5">
                {blocks.map((b) => <li key={b}>{b}</li>)}
              </ul>
              <span className="mt-1 block text-xs">{tx.raw("k156")}</span>
            </Notice>
          )}
          {/* ปุ่มตามขั้น */}
          <div className="flex flex-wrap items-start justify-end gap-2">
            <PageTour id={`run-${run.status}`} steps={tourSteps} />
            {run.status === "draft" && (
              <>
                <DeleteRunButton runId={run.id} period={periodLabel(run.period, false, tx.en)} />
                <span data-tour="recompute" className="inline-flex"><RecomputeButton runId={run.id} /></span>
                <AdjustmentsDialog runId={run.id} people={reviewPeople} items={reviewItems} editable trigger={tx.raw("k157")} />
                <span data-tour="submit" className="inline-flex">
                  <AdjustmentsDialog
                    runId={run.id}
                    people={reviewPeople}
                    items={reviewItems}
                    editable
                    trigger={settings.approvalMode === "hr" ? tx.raw("k158") : tx("k159", { p0: String(ceo) })}
                    submit={{ mode: settings.approvalMode, blocks, negatives: run.lines.filter((l) => l.net < 0).map((l) => l.name), warnings: t.warnings }}
                  />
                </span>
              </>
            )}
            <Link href={`/salary/runs/${run.id}/report`} className={outline}><ClipboardList className="h-4 w-4" aria-hidden="true" />{tx.raw("k160")}</Link>
            {run.status === "submitted" && !access.canApprove && <Notice tone="info">{tx.raw("k161")}{ceo}{tx.raw("k162")}{run.submittedByName ? tx("k163", { p0: String(run.submittedByName) }) : ""}{tx.raw("k164")}</Notice>}
            {run.status === "approved" && (
              <>
                {access.canApprove && <ApproveBar runId={run.id} net={t.net} canApprove approved />}
                {/* ขั้น 3 โอนเงิน: ต้องได้ไฟล์โอนก่อนโอนจริง แล้วค่อยกดบันทึกจ่าย */}
                <a data-tour="bankfile" href={`/salary/runs/${run.id}/export?type=bank`} className={outline}><Download className="h-4 w-4" aria-hidden="true" />{tx.raw("k165")}</a>
                <span data-tour="pay" className="inline-flex"><PayDialog
                  runId={run.id}
                  period={`${thaiDate(run.startsOn, true, tx.en)} – ${thaiDate(run.endsOn, true, tx.en)}`}
                  payDate={run.payDate}
                  people={t.people}
                  transferNet={t.transferNet}
                  cashNet={t.cashNet}
                  rows={run.lines.map((l) => ({ name: l.name, channel: l.payChannel === "cash" ? tx.raw("k166") : `${l.bankName || tx.raw("k167")} ${l.bankAccount ? `•••${l.bankAccount.slice(-4)}` : tx.raw("k168")}`, net: l.net }))}
                /></span>
              </>
            )}
            {run.status === "paid" && (
              <div data-tour="downloads" className="flex flex-wrap gap-2">
                <Link href={`/salary/slips/${run.id}`} className={outline} target="_blank"><Printer className="h-4 w-4" aria-hidden="true" />{tx.raw("k169")}</Link>
                <a href={`/salary/runs/${run.id}/export?type=bank`} className={outline}><Download className="h-4 w-4" aria-hidden="true" />{tx.raw("k165")}</a>
                <a href={`/salary/runs/${run.id}/export?type=sso`} className={outline}><Download className="h-4 w-4" aria-hidden="true" />{tx.raw("k170")}</a>
                {settings.taxEnabled && <a href={`/salary/runs/${run.id}/export?type=pnd1`} className={outline}><Download className="h-4 w-4" aria-hidden="true" />{tx.raw("k171")}</a>}
                <a href={`/salary/runs/${run.id}/export?type=summary`} className={outline}><FileText className="h-4 w-4" aria-hidden="true" />{tx.raw("k172")}</a>
              </div>
            )}
          </div>
        </section>

        {/* CEO: สรุปสิ่งที่เปลี่ยน + อนุมัติ */}
        {run.status === "submitted" && summary && (
          <section className={`${card} flex flex-col gap-3 border-2 border-(--brand-navy,#1b2537) p-4 sm:p-5`}>
            <div data-tour="review" className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-(--ink)">{access.canApprove ? tx.raw("k173") : tx("k174", { p0: String(ceo) })}</h2>
                <p className="text-sm text-(--ink-soft)">{tx.raw("k175")}{t.people}{tx.raw("k176")}<strong className="text-(--ink)">{fmtBaht(t.net)}</strong>
                  {summary.prevNet !== null && (
                    <>{tx.raw("k177")}{periodLabel(summary.prevPeriod!, false, tx.en)}) {fmtBaht(summary.prevNet)} ({t.net - summary.prevNet >= 0 ? "+" : ""}{fmtBaht(t.net - summary.prevNet)})</>
                  )}
                  {" "}{tx.raw("k178")}{fmtBaht(t.ssoEmployee + t.ssoEmployer)}{settings.taxEnabled ? tx("k179", { p0: String(fmtBaht(t.tax)) }) : ""}
                </p>
              </div>
            </div>
            <div>
              <h3 className="text-sm font-bold text-(--ink)">{tx.raw("k180")}{summary.changes.length})</h3>
              {summary.changes.length === 0 ? (
                <p className={hint}>{tx.raw("k181")}</p>
              ) : (
                <ul className="mt-1 divide-y divide-(--line)">
                  {summary.changes.map((c, i) => (
                    <li key={i} className="flex flex-wrap items-start justify-between gap-2 py-2">
                      <div className="min-w-0 flex-1">
                        <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[11px] font-bold ${TAG[c.tag].cls}`}>{tx.raw(TAG[c.tag].text)}</span>
                        <span className="text-sm font-semibold text-(--ink)">{c.who}</span>
                        <div className="text-xs text-(--ink-soft)">{c.detail}</div>
                      </div>
                      {c.amount !== null && <span className="text-sm font-bold tabular-nums">{c.amount > 0 ? "+" : ""}{fmtBaht(c.amount)}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {summary.changes.some((c) => c.tag === "self") && (
              <div className="rounded-(--radius) border-2 border-yellow-400 bg-yellow-50 px-3 py-2 text-sm text-yellow-950">
                <strong>{tx.raw("k182")}</strong>{tx.raw("k183")}</div>
            )}
            <p className={hint}>{tx.raw("k184")}</p>
            <div data-tour="approve"><ApproveBar runId={run.id} net={t.net} canApprove={access.canApprove} approved={false} /></div>
          </section>
        )}

        {multiCo && (
          <CompanyBreakdown
            runId={run.id}
            selected={co}
            companies={companies}
            lines={run.lines}
            filesReady={run.status === "approved" || run.status === "paid"}
            paid={run.status === "paid"}
            taxEnabled={settings.taxEnabled}
          />
        )}

        {/* ตารางรายคน */}
        <section className={`${card} relative overflow-x-auto`}>
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-(--bg-soft) text-left text-xs text-(--ink-soft)">
              <tr>
                <th className="w-10 px-3 py-2.5 font-semibold">#</th>
                <th className="px-3 py-2.5 font-semibold">{tx.raw("k185")}</th>
                {multiCo && <th className="px-3 py-2.5 font-semibold">{tx.raw("k186")}</th>}
                <th className="px-3 py-2.5 font-semibold">{tx.raw("k187")}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{tx.raw("k188")}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{tx.raw("k189")}</th>
                <th className="px-3 py-2.5 text-right font-semibold">
                  <span className="inline-flex items-center">{tx.raw("k190")}<InfoTip label={tx.raw("k190")} title={tx.raw("k191")} align="right">
                      <span>{tx.raw("k192")}</span>
                      <span>{tx.raw("k193")}</span>
                      <span>{tx.raw("k194")}</span>
                      <span className="text-(--ink-soft)">{tx.raw("k195")}</span>
                    </InfoTip>
                  </span>
                </th>
                <th className="px-3 py-2.5 text-right font-semibold">{tx.raw("k196")}</th>
                <th className="px-3 py-2.5"><span className="sr-only">{tx.raw("k197")}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-(--line)">
              {shownLines.map((l, i) => {
                const sal = l.lines.find((x) => x.source === "salary")?.amount ?? 0;
                const plus = Math.round((l.gross - sal) * 100) / 100;
                const manual = l.adjustments.length > 0 || Object.keys(l.info?.overrides ?? {}).length > 0;
                return (
                  <tr key={l.id} className={manual ? "bg-sky-50/60" : undefined}>
                    <td className="px-3 py-3 text-(--ink-soft)">{i + 1}</td>
                    <td className="px-3 py-3">
                      <Link data-tour={i === 0 ? "row-name" : undefined} href={`/salary/runs/${run.id}?edit=${l.employmentId}`} className="font-semibold text-(--ink) hover:underline">{l.name}</Link>
                      <div className="text-xs text-(--ink-soft)">{[l.employeeCode, l.department].filter(Boolean).join(" · ")}</div>
                      <WorkDaysLine info={l.info} />
                      {/* มือถือ: เห็นยอดสุทธิเลยโดยไม่ต้องเลื่อนตารางไปขวา */}
                      <div className="mt-0.5 text-xs tabular-nums text-(--ink) sm:hidden">{tx.raw("k198")}<strong>{fmtBaht(l.net)}</strong>{tx.raw("k199")}</div>
                      {l.warnings.length > 0 && (
                        <div data-tour={i === firstWarn ? "row-warn" : undefined} className="mt-0.5 flex items-center text-xs font-medium text-amber-800">
                          <span>⚠ {l.warnings[0]}{l.warnings.length > 1 ? ` (+${l.warnings.length - 1})` : ""}</span>
                          {l.warnings[0]!.startsWith("ยังไม่มียอดยกมา") && (
                            <InfoTip label={tx.raw("k200")} title={tx.raw("k201")}>
                              <span>{tx.raw("k202")}</span>
                              <Example>
                                <span className="block"><strong>{tx.raw("k203")}</strong>{tx.raw("k204")}</span>
                                <span className="block"><strong>{tx.raw("k205")}</strong>{tx.raw("k206")}</span>
                              </Example>
                              <span>{tx.raw("k207")}</span>
                              <Link href={`/salary/employees/${l.employmentId}`} className="font-semibold text-(--brand-navy,#1b2537) underline">{tx.raw("k208")}{l.name} →</Link>
                            </InfoTip>
                          )}
                        </div>
                      )}
                    </td>
                    {multiCo && <td className="px-3 py-3 text-xs">{coName(l.companyId)}</td>}
                    <td className="px-3 py-3 text-xs">
                      {l.payChannel === "cash" ? tx.raw("k166") : l.bankAccount ? <>{l.bankName || tx.raw("k167")}<div className="text-(--ink-soft)">•••{l.bankAccount.slice(-4)}</div></> : <span className="text-amber-800">{tx.raw("k168")}</span>}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{fmtBaht(sal)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-emerald-800">{plus > 0 ? `${fmtBaht(plus)} ↑` : "0.00"}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-red-800">({fmtBaht(l.deductions)})</td>
                    <td className={`px-3 py-3 text-right font-bold tabular-nums ${l.net < 0 ? "text-red-700" : "text-(--ink)"}`}>{fmtBaht(l.net)}</td>
                    <td className="px-3 py-3 text-right">
                      <Link href={`/salary/runs/${run.id}?edit=${l.employmentId}`} className="inline-flex h-9 items-center rounded-(--radius) border border-(--line) px-3 text-xs font-medium hover:bg-(--bg-soft)">
                        {editable ? tx.raw("k197") : tx.raw("k209")}
                      </Link>
                    </td>
                  </tr>
                );
              })}
              {run.lines.length === 0 && (
                <tr><td colSpan={multiCo ? 9 : 8} className="px-4 py-8 text-center text-(--ink-soft)">{tx.raw("k210")}</td></tr>
              )}
            </tbody>
          </table>
        </section>

        <InternRunBox orgId={orgId} period={run.period} salaryNet={t.net} canPay={hasPermission(session, REQ_PERMS.pay)} />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex flex-col gap-4">
            {(t.skipped?.length ?? 0) > 0 && (
              <section className={`${card} p-4`}>
                <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k211")}{t.skipped.length})</h2>
                <ul className="mt-2 flex flex-col gap-1.5 text-sm">
                  {t.skipped.map((s, i) => {
                    const ex = run.excluded.find((x) => x.name === s.name && s.reason.startsWith("ไม่จ่ายงวดนี้"));
                    return (
                      <li key={i} className="flex flex-wrap items-center justify-between gap-2">
                        <span><strong>{s.name}</strong> — <span className="text-(--ink-soft)">{s.reason}</span></span>
                        {ex && editable && <IncludeButton runId={run.id} employmentId={ex.employmentId} />}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            <section className={`${card} p-4`}>
              <h2 className="mb-2 text-sm font-bold text-(--ink)">{tx.raw("k212")}</h2>
              <RunNote runId={run.id} note={run.note} editable={run.status !== "paid"} />
            </section>
            <section className={`${card} p-4`}>
              <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k213")}</h2>
              <ol className="mt-2 flex flex-col gap-2">
                {run.events.map((e) => (
                  <li key={e.id} className="text-xs">
                    <span className="text-(--ink-soft)">{new Date(e.at).toLocaleString(tx.en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" })} · {e.byName}</span>
                    <div className="text-sm text-(--ink)">{e.summary}</div>
                  </li>
                ))}
              </ol>
            </section>
          </div>
          <section className={`${card} flex h-fit flex-col gap-1.5 p-4 text-sm`}>
            <div className="flex justify-between"><span>{tx.raw("k214")}</span><span className="font-semibold">{t.people}{tx.raw("k57")}</span></div>
            <div className="flex justify-between"><span>{tx.raw("k215")}</span><span className="tabular-nums">{fmtBaht(salaryTotal)}</span></div>
            <div className="flex justify-between"><span>{tx.raw("k216")}</span><span className="tabular-nums text-emerald-800">{fmtBaht(t.gross - salaryTotal)}</span></div>
            <div className="flex justify-between"><span>{tx.raw("k217")}</span><span className="tabular-nums text-red-800">({fmtBaht(t.deductions)})</span></div>
            <div className="flex justify-between border-t border-(--line) pt-1.5 text-base font-bold"><span>{tx.raw("k140")}</span><span className="tabular-nums">{fmtBaht(t.net)}</span></div>
            <div className="mt-2 flex justify-between text-xs text-(--ink-soft)"><span>{tx.raw("k218")}</span><span className="tabular-nums">{fmtBaht(t.transferNet)} / {fmtBaht(t.cashNet)}</span></div>
            <div className="flex items-center justify-between text-xs text-(--ink-soft)">
              <span className="flex items-center">{tx.raw("k219")}<InfoTip label={tx.raw("k220")} title={tx.raw("k221")}>
                  <span>{tx.raw("k222")}{ssoP.employeeRate}{tx.raw("k223")}{fmtBaht(ssoP.wageFloor)}{tx.raw("k224")}{fmtBaht(ssoP.wageCeiling)}{tx.raw("k225")}{fmtBaht(ssoP.maxContribution)}{tx.raw("k226")}{ssoP.employerRate}%</span>
                  <Example>
                    {run.lines.slice(0, 6).map((l) => {
                      const x = l.lines.find((y) => y.key === "sso");
                      return <span key={l.id} className="block">{l.name}: {x?.how} = {fmtBaht(x?.amount ?? 0)}</span>;
                    })}
                    {run.lines.length > 6 && <span className="block">{tx.raw("k227")}{run.lines.length - 6}{tx.raw("k228")}</span>}
                    <span className="mt-1 block font-semibold">{tx.raw("k229")}{fmtBaht(t.ssoEmployee)}{tx.raw("k230")}{fmtBaht(t.ssoEmployer)}{tx.raw("k231")}{fmtBaht(t.ssoEmployee + t.ssoEmployer)}</span>
                  </Example>
                  <span className="text-amber-900">{tx.raw("k232")}{fileMonth}</span>
                </InfoTip>
              </span>
              <span className="tabular-nums">{fmtBaht(t.ssoEmployee)} + {fmtBaht(t.ssoEmployer)}</span>
            </div>
            {settings.taxEnabled && (
            <div className="flex items-center justify-between text-xs text-(--ink-soft)">
              <span className="flex items-center">{tx.raw("k233")}<InfoTip label={tx.raw("k234")} title={tx.raw("k235")}>
                  <span>{tx.raw("k236")}<strong>{tx.raw("k237")}</strong>{tx.raw("k238")}{fileMonth}{tx.raw("k239")}</span>
                  <Example>
                    {t.tax > 0 ? <>{tx.raw("k240")}<strong>{fmtBaht(t.tax)}</strong>{tx.raw("k241")}{run.lines.filter((l) => l.tax > 0).length}{tx.raw("k228")}</> : <>{tx.raw("k242")}</>}
                  </Example>
                  <span className="text-(--ink-soft)">{tx.raw("k243")}<Link href="/salary/guide" className="underline">{tx.raw("k244")}</Link></span>
                </InfoTip>
              </span>
              <span className="tabular-nums">{fmtBaht(t.tax)}</span>
            </div>
            )}
            {run.status === "paid" && <div className="flex justify-between text-xs text-(--ink-soft)"><span>{tx.raw("k245")}</span><span className="tabular-nums">{fmtBaht(run.bankFee)}</span></div>}
            {/* วิธีคิดที่บริษัทตั้งไว้ — HR เห็นทันทีโดยไม่ต้องเปิดหน้าตั้งค่า */}
            <div className="mt-3 flex flex-col gap-1 border-t border-(--line) pt-3 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-(--ink)">{tx.raw("k246")}</span>
                <Link href="/salary/settings" className="text-(--app-strong) underline">{tx.raw("k247")}</Link>
              </div>
              <span>
                <strong>{tx.raw("k220")}</strong> {ssoP.employeeRate}{tx.raw("k248")}{[tx.raw("k249"), settings.commissionSsoBase && tx.raw("k250"), settings.otSsoBase && "OT", settings.diligenceSsoBase && tx.raw("k251")].filter(Boolean).join(" + ")}
                {" "}{tx.raw("k252")}{fmtBaht(ssoP.maxContribution)})
                {(() => {
                  const off = [!settings.commissionSsoBase && tx.raw("k250"), !settings.otSsoBase && "OT", !settings.diligenceSsoBase && tx.raw("k251")].filter(Boolean);
                  return off.length > 0 ? <span className="text-(--ink-soft)">{tx.raw("k253")}{off.join(", ")}</span> : null;
                })()}
              </span>
              <span><strong>{tx.raw("k254")}</strong> {settings.taxEnabled ? tx.raw("k255") : tx.raw("k256")}</span>
              <span>
                <strong>{tx.raw("k257")}</strong>{" "}
                {[settings.deductUnpaidLeave && tx.raw("k258"), settings.deductAbsent && tx.raw("k259"), settings.deductLate && tx.raw("k260")].filter(Boolean).join(", ") || tx.raw("k261")}
                {" "}{tx.raw("k262")}{(!settings.deductAbsent || !settings.deductLate) && <span className="text-(--ink-soft)"> · {[!settings.deductAbsent && tx.raw("k263"), !settings.deductLate && tx.raw("k264")].filter(Boolean).join("/")}{tx.raw("k265")}</span>}
              </span>
              <span><strong>OT</strong> {settings.otMode === "days" ? tx.raw("k266") : tx.raw("k267")} · <strong>{tx.raw("k268")}</strong> {settings.diligenceEnabled ? tx.raw("k269") : tx.raw("k270")}</span>
            </div>
          </section>
        </div>
      </div>
      {editor && <LineEditor d={editor} />}
    </AppScaffold>
  );
}
