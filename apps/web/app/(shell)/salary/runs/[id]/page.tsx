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
import { readRates, readSettings, withSalaryTenant } from "@/modules/salary/lib/db";
import { ownSalaryLocked } from "@/modules/salary/lib/access";
import { salaryPage } from "@/modules/salary/lib/page";
import { approvalSummary, loadPayCompanies, loadRun, type ChangeItem } from "@/modules/salary/lib/views";
import { CompanyBreakdown } from "@/modules/salary/components/company-breakdown";
import { companyKey, hasMultipleCompanies } from "@/modules/salary/lib/companies";
import { DEFAULT_SSO, TH_MONTH, fmtBaht, periodLabel, rateOn, shiftPeriod, thaiDate } from "@/modules/salary/lib/types";
import { WorkDaysLine } from "@/modules/salary/components/work-days";
import { loadRequests, withRequestsTenant } from "@/modules/requests/lib/db";
import { InternRunBox } from "@/modules/requests/components/intern-run-box";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { hasPermission } from "@smartboss/auth";

import { ceoTitle } from "@/lib/ceo-title";
import { ceoText } from "@/lib/ceo-title-shared";
export const dynamic = "force-dynamic";

const TAG: Record<ChangeItem["tag"], { text: string; cls: string }> = {
  self: { text: "แก้โดยเจ้าตัว", cls: "bg-yellow-300 text-yellow-950" },
  manual: { text: "HR เพิ่ม/หักเอง", cls: "bg-sky-100 text-sky-900" },
  recurring: { text: "รายการใหม่ (ประจำ/ผ่อน)", cls: "bg-sky-100 text-sky-900" },
  override: { text: "ปรับยอดเอง", cls: "bg-amber-100 text-amber-900" },
  salary: { text: "เงินเดือนเปลี่ยน", cls: "bg-slate-100 text-slate-800" },
  ot: { text: "OT สูงกว่าปกติ", cls: "bg-orange-100 text-orange-900" },
  new: { text: "คนใหม่", cls: "bg-emerald-100 text-emerald-900" },
  left: { text: "ออก/ไม่อยู่", cls: "bg-rose-100 text-rose-900" },
  skipped: { text: "ไม่ได้เงินงวดนี้", cls: "bg-red-100 text-red-900" },
  exempt: { text: "ไม่หักประกันสังคม", cls: "bg-slate-100 text-slate-800" },
  deferred: { text: "เลื่อนหักเบิก", cls: "bg-violet-100 text-violet-900" },
  warning: { text: "ตรวจ", cls: "bg-amber-100 text-amber-900" },
};

/**
 * หน้าเอกสารรอบเงินเดือน (แบบ "สร้าง/แก้ไขรายการเงินเดือน" ของ FlowAccount):
 * วันที่ · ยอดรวมเงินเดือน/รวมจ่ายสุทธิตัวใหญ่ · ตารางรายคน (ช่องทาง · เงินเดือน · ปรับเพิ่ม ↑ · ปรับลด ↓ · สุทธิ · แก้ไข)
 * · สรุปยอดด้านล่าง · โน้ต · ประวัติ — CEO เห็นสรุป "สิ่งที่เปลี่ยน" + ปุ่มอนุมัติเมื่อรออนุมัติ
 */
export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; co?: string }> }) {
  const ceo = await ceoTitle();
  const { session, access } = await salaryPage({ edit: true });
  const { id } = await params;
  const sp = await searchParams;
  const orgId = session.orgId;
  const run = await loadRun(orgId, id);
  if (!run) notFound();
  const { settings, rates } = await withSalaryTenant(orgId, async (tx) => ({ settings: await readSettings(tx, orgId), rates: await readRates(tx, orgId) }));
  const ssoP = rateOn(rates.sso, run.payDate, DEFAULT_SSO);
  // เดือนที่ต้องยื่นภาษี/ส่งประกันสังคม = เดือนถัดจากวันจ่าย
  const fileMonth = `${TH_MONTH[Number(run.payDate.slice(5, 7)) % 12]} ${Number(run.payDate.slice(0, 4)) + (run.payDate.slice(5, 7) === "12" ? 1 : 0) + 543}`;
  const items = await withSalaryTenant(orgId, (tx) => tx.salaryItem.findMany({ where: { orgId, active: true }, orderBy: [{ sort: "asc" }, { name: "asc" }] }));
  // เงินเบิกที่เบิกหลังวันตัดรอบ — ไม่หักรอบนี้ รอหักรอบถัดไป (บอกให้ชัดว่าไม่ได้หายไป)
  const laterAdvances = run.status === "draft"
    ? await withRequestsTenant(orgId, (tx) =>
        loadRequests(tx, orgId, { beneficiaryKind: "staff", deductedAt: null, deductAmount: { gt: 0 }, workDate: { gt: new Date(`${run.endsOn}T00:00:00Z`) } }, 200),
      )
    : [];
  const st = { ...STATUS_LABEL[run.status]!, label: ceoText(STATUS_LABEL[run.status]!.label, ceo) };
  const editable = run.status === "draft";
  const t = run.totals ?? { people: 0, gross: 0, deductions: 0, net: 0, ssoEmployee: 0, ssoEmployer: 0, tax: 0, transferNet: 0, cashNet: 0, skipped: [], warnings: 0, negatives: 0 };
  const summary = run.status === "submitted" || run.status === "approved" ? await approvalSummary(orgId, run) : null;
  const salaryTotal = run.lines.reduce((s, l) => s + (l.lines.find((x) => x.source === "salary")?.amount ?? 0), 0);
  const editLine = sp.edit ? run.lines.find((l) => l.employmentId === sp.edit) : undefined;
  // หลายบริษัท (27/11/2569): แถบเลือกดูทีละบริษัท — บริษัทเดียว = หน้าตาเดิม
  const companies = await loadPayCompanies(orgId);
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
  const steps = [
    { id: "draft", text: "เตรียม · ตรวจ" },
    { id: "submitted", text: `${ceo} อนุมัติ` },
    { id: "approved", text: "โอนเงิน" },
    { id: "paid", text: "จ่ายแล้ว · ส่งสลิป" },
  ];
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
        <span>HR ตรวจและแก้ได้ทุกอย่างในขั้นนี้ — กดชื่อคนเพื่อเพิ่ม/หักรายการ</span>
        <span>อนุมัติ OT/เบิกเพิ่มทีหลัง หรือแก้เงินเดือน → กด &quot;ดึงข้อมูลใหม่&quot; (รายการที่เพิ่มเองไม่หาย)</span>
        <span>เสร็จแล้วกด &quot;ส่งให้ {ceo} อนุมัติ&quot; — ส่งแล้วแก้ไม่ได้จนกว่า {ceo} ส่งกลับ</span>
      </>
    ),
    submitted: (
      <>
        <span><strong>อนุมัติจ่าย</strong> — ตัวเลขล็อก แล้วโหลดไฟล์โอนได้</span>
        <span><strong>ส่งกลับให้ HR แก้</strong> — ใส่เหตุผล HR เห็นแล้วแก้ส่งใหม่</span>
        <span>ดูกล่อง &quot;ควรดู&quot; ก่อน — รวมทุกอย่างที่ต่างจากเดือนก่อนหรือ HR ใส่เอง</span>
      </>
    ),
    approved: (
      <>
        <span>1. โหลด &quot;ไฟล์โอนธนาคาร&quot; → โอนในแอปธนาคาร (คนรับเงินสดอยู่ท้ายไฟล์)</span>
        <span>2. โอนเสร็จจริงแล้วค่อยกด &quot;บันทึกการจ่ายเงินเดือน&quot; → สลิปส่งถึงพนักงานเอง</span>
        <Example>เจอผิดก่อนกดบันทึกจ่าย? {ceo} กด &quot;ยกเลิกอนุมัติ (ส่งกลับแก้)&quot; ได้</Example>
      </>
    ),
    paid: (
      <>
        <span>รอบนี้ล็อกถาวร (กันตัวเลขเปลี่ยนหลังโอนแล้ว)</span>
        <span>เจอผิดภายหลัง → แก้ในรอบเดือนถัดไปด้วยรายการ &quot;ปรับปรุงงวดก่อน&quot; (จ่ายขาดใส่ปรับเพิ่ม จ่ายเกินใส่ปรับลด)</span>
        <span>ยื่น ภ.ง.ด.1 และส่งประกันสังคมภายใน {fileMonth} ด้วยไฟล์สรุปด้านบน</span>
      </>
    ),
  };
  const tourSteps: TourStep[] =
    run.status === "draft"
      ? [
          { target: "row-name", title: "กดชื่อเพื่อดูทีละบรรทัด", body: "ทุกตัวเลขบอกที่มา — เงินเดือน ประกันสังคม ภาษี OT เบิกล่วงหน้า · เพิ่ม/หักเฉพาะคนที่ต่างจากปกติตรงนั้น" },
          { target: "row-warn", title: "ดูแถวที่มี ⚠ ก่อน", body: "ระบบเตือนเมื่อมีอะไรต้องเช็ก เช่น ไม่มีเลขบัญชี ยังไม่มียอดยกมา ยอดติดลบ · แถวที่ไม่มี ⚠ ปกติไม่ต้องแตะ" },
          { target: "recompute", title: "อนุมัติใบ OT เพิ่ม? กดดึงข้อมูลใหม่", body: "OT เบิกล่วงหน้า ลา และเงินเดือนที่เปลี่ยน ดึงมาใหม่ทั้งหมด · รายการที่คุณเพิ่มเองไม่หาย" },
          { target: "submit", title: `เสร็จแล้วส่งให้ ${ceo}`, body: `${ceo} ได้แจ้งเตือน ดูสรุป “ควรดู” แล้วอนุมัติหรือส่งกลับพร้อมเหตุผล` },
        ]
      : run.status === "submitted"
        ? [
            { target: "review", title: "ดูกล่อง “ควรดู”", body: "รวมทุกอย่างที่ต่างจากเดือนก่อน หรือ HR ใส่เอง พร้อมเหตุผล — ไม่ต้องไล่ดูทุกคน" },
            { target: "row-name", title: "อยากดูละเอียด กดชื่อ", body: "เห็นทุกบรรทัดว่าได้อะไร หักอะไร คิดยังไง" },
            { target: "approve", title: "อนุมัติ หรือส่งกลับ", body: "อนุมัติแล้วตัวเลขล็อก HR โหลดไฟล์โอนได้ · ส่งกลับต้องใส่เหตุผล" },
          ]
        : run.status === "approved"
          ? [
              { target: "bankfile", title: "โหลดไฟล์โอนก่อน", body: "เอาไปโอนในแอป/เว็บธนาคาร · คนรับเงินสดหรือยังไม่มีเลขบัญชีอยู่ท้ายไฟล์" },
              { target: "pay", title: "โอนเสร็จแล้วค่อยกดบันทึกจ่าย", body: "รอบล็อกถาวร สลิปส่งถึงพนักงานเอง ใบ OT/เบิกในรอบปิดให้เอง" },
            ]
          : [{ target: "downloads", title: "ไฟล์สำหรับยื่นและเก็บ", body: `สรุปประกันสังคมและ ภ.ง.ด.1 ใช้ยื่นภายใน ${fileMonth} · พิมพ์สลิปทั้งหมดได้ที่นี่` }];

  return (
    <AppScaffold title={`เงินเดือน ${periodLabel(run.period)}`} backHref="/salary" width="max-w-none">
      <div className="flex flex-col gap-4">
        {/* หัวเอกสาร */}
        <section className={`${card} flex flex-col gap-4 p-4 sm:p-5`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-(--ink)">เงินเดือน {periodLabel(run.period, true)}</h1>
                <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${st.cls}`}>{st.label}</span>
              </div>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
                <div><dt className={hint}>ช่วงวันที่</dt><dd className="font-medium text-(--ink)">{thaiDate(run.startsOn, false)} – {thaiDate(run.endsOn)}</dd></div>
                <div><dt className={hint}>วันที่จ่าย</dt><dd className="font-medium text-(--ink)">{thaiDate(run.paidOn ?? run.payDate)}</dd></div>
                <div><dt className={hint}>คำนวณล่าสุด</dt><dd className="text-(--ink)">{run.computedAt ? new Date(run.computedAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" }) : "—"}</dd></div>
              </dl>
            </div>
            <div className="flex gap-6 text-right">
              <div>
                <div className={`${hint} flex items-center justify-end`}>
                  ยอดรวมเงินได้
                  <InfoTip label="ยอดรวมเงินได้" title="ยอดรวมเงินได้ คือ" align="right">
                    <span>เงินทุกอย่างที่พนักงานได้ <strong>ก่อนหัก</strong> = เงินเดือน + OT + ค่าตำแหน่ง + โบนัส ฯลฯ</span>
                    <Example>รอบนี้: เงินเดือน {fmtBaht(salaryTotal)} + ปรับเพิ่ม {fmtBaht(plusTotal)} = <strong>{fmtBaht(t.gross)}</strong></Example>
                    <span className="text-(--ink-soft)">ยอดที่ต้องโอนจริงคือ &quot;รวมจ่ายสุทธิ&quot; (หลังหักแล้ว)</span>
                  </InfoTip>
                </div>
                <div className="text-2xl font-bold tabular-nums text-(--ink-soft)">{fmtBaht(t.gross)}</div>
              </div>
              <div>
                <div className={`${hint} flex items-center justify-end`}>
                  รวมจ่ายสุทธิ
                  <InfoTip label="รวมจ่ายสุทธิ" title="รวมจ่ายสุทธิ คือ" align="right">
                    <span>เงินที่เข้ากระเป๋าพนักงานจริง = เงินได้ − ประกันสังคม − ภาษี − รายการหักอื่น (เบิกล่วงหน้า ผ่อนของ)</span>
                    <Example>{fmtBaht(t.gross)} − {fmtBaht(t.deductions)} = <strong>{fmtBaht(t.net)}</strong> → โอน {fmtBaht(t.transferNet)} · เงินสด {fmtBaht(t.cashNet)}</Example>
                    <span className="text-(--ink-soft)">บริษัทยังต้องจ่ายประกันสังคมส่วนบริษัทอีก {fmtBaht(t.ssoEmployer)} แยกต่างหาก (ไม่หักจากพนักงาน)</span>
                  </InfoTip>
                </div>
                <div className="text-3xl font-bold tabular-nums text-(--ink)">{fmtBaht(t.net)}</div>
              </div>
            </div>
          </div>
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="ขั้นตอน">
            {steps.map((s, i) => (
              <li key={s.id} className={`flex items-center gap-2 rounded-(--radius) border px-3 py-2 text-xs font-semibold ${i < stepIdx ? "border-emerald-200 bg-emerald-50 text-emerald-900" : i === stepIdx ? "border-(--brand-navy,#1b2537) text-(--ink)" : "border-(--line) text-(--ink-soft)"}`} aria-current={i === stepIdx ? "step" : undefined}>
                <span aria-hidden="true">{i < stepIdx ? "✓" : i + 1}</span> {s.text}
                {i === stepIdx && (
                  <InfoTip label={`ขั้น ${s.text}`} title={`ขั้นนี้: ${s.text}`}>
                    {stepHelp[run.status]}
                  </InfoTip>
                )}
              </li>
            ))}
          </ol>
          {run.returnedReason && run.status === "draft" && <Notice tone="warn">ถูกส่งกลับให้แก้: {run.returnedReason}</Notice>}
          {laterAdvances.length > 0 && (
            <Notice tone="info">
              เงินเบิกล่วงหน้า {laterAdvances.length} ใบเบิกหลังวันตัดรอบ ({thaiDate(run.endsOn)}) — <strong>ไม่หักรอบนี้ จะหักรอบ {periodLabel(shiftPeriod(run.period, 1))}</strong>:{" "}
              {laterAdvances.map((r) => `${r.beneficiaryName} ${fmtBaht(r.deductAmount)} (${r.code} เบิก ${thaiDate(r.workDate, false)})`).join(" · ")}
            </Notice>
          )}
          {editable && blocks.length > 0 && (
            <Notice tone="danger">
              <strong>ยังสรุป/ส่งรอบนี้ไม่ได้ — แก้ก่อน:</strong>
              <ul className="mt-1 list-disc pl-5">
                {blocks.map((b) => <li key={b}>{b}</li>)}
              </ul>
              <span className="mt-1 block text-xs">แก้ที่ต้นทาง (ระบบบุคคล › การเงิน › ค่าคอม) แล้วกด &quot;ดึงข้อมูลใหม่&quot; · หรือกดชื่อคนแล้ว &quot;ปรับยอด&quot; ค่าคอมเองพร้อมเหตุผล</span>
            </Notice>
          )}
          {/* ปุ่มตามขั้น */}
          <div className="flex flex-wrap items-start justify-end gap-2">
            <PageTour id={`run-${run.status}`} steps={tourSteps} />
            {run.status === "draft" && (
              <>
                <DeleteRunButton runId={run.id} period={periodLabel(run.period)} />
                <span data-tour="recompute" className="inline-flex"><RecomputeButton runId={run.id} /></span>
                <AdjustmentsDialog runId={run.id} people={reviewPeople} items={reviewItems} editable trigger="รายเพิ่ม–รายหัก" />
                <span data-tour="submit" className="inline-flex">
                  <AdjustmentsDialog
                    runId={run.id}
                    people={reviewPeople}
                    items={reviewItems}
                    editable
                    trigger={settings.approvalMode === "hr" ? "ตรวจแล้วยืนยันยอด" : `ตรวจแล้วส่งให้ ${ceo}`}
                    submit={{ mode: settings.approvalMode, blocks, negatives: run.lines.filter((l) => l.net < 0).map((l) => l.name), warnings: t.warnings }}
                  />
                </span>
              </>
            )}
            <Link href={`/salary/runs/${run.id}/report`} className={outline}><ClipboardList className="h-4 w-4" aria-hidden="true" /> รายงานเงินเดือน</Link>
            {run.status === "submitted" && !access.canApprove && <Notice tone="info">ส่งให้ {ceo} แล้ว{run.submittedByName ? ` โดย ${run.submittedByName}` : ""} — รออนุมัติ</Notice>}
            {run.status === "approved" && (
              <>
                {access.canApprove && <ApproveBar runId={run.id} net={t.net} canApprove approved />}
                {/* ขั้น 3 โอนเงิน: ต้องได้ไฟล์โอนก่อนโอนจริง แล้วค่อยกดบันทึกจ่าย */}
                <a data-tour="bankfile" href={`/salary/runs/${run.id}/export?type=bank`} className={outline}><Download className="h-4 w-4" aria-hidden="true" /> ไฟล์โอนธนาคาร</a>
                <span data-tour="pay" className="inline-flex"><PayDialog
                  runId={run.id}
                  period={`${thaiDate(run.startsOn)} – ${thaiDate(run.endsOn)}`}
                  payDate={run.payDate}
                  people={t.people}
                  transferNet={t.transferNet}
                  cashNet={t.cashNet}
                  rows={run.lines.map((l) => ({ name: l.name, channel: l.payChannel === "cash" ? "เงินสด" : `${l.bankName || "ธนาคาร"} ${l.bankAccount ? `•••${l.bankAccount.slice(-4)}` : "ยังไม่มีเลขบัญชี"}`, net: l.net }))}
                /></span>
              </>
            )}
            {run.status === "paid" && (
              <div data-tour="downloads" className="flex flex-wrap gap-2">
                <Link href={`/salary/slips/${run.id}`} className={outline} target="_blank"><Printer className="h-4 w-4" aria-hidden="true" /> พิมพ์/ดาวน์โหลดสลิปทั้งหมด</Link>
                <a href={`/salary/runs/${run.id}/export?type=bank`} className={outline}><Download className="h-4 w-4" aria-hidden="true" /> ไฟล์โอนธนาคาร</a>
                <a href={`/salary/runs/${run.id}/export?type=sso`} className={outline}><Download className="h-4 w-4" aria-hidden="true" /> สรุปประกันสังคม</a>
                {settings.taxEnabled && <a href={`/salary/runs/${run.id}/export?type=pnd1`} className={outline}><Download className="h-4 w-4" aria-hidden="true" /> สรุป ภ.ง.ด.1</a>}
                <a href={`/salary/runs/${run.id}/export?type=summary`} className={outline}><FileText className="h-4 w-4" aria-hidden="true" /> Excel สรุปทั้งงวด</a>
              </div>
            )}
          </div>
        </section>

        {/* CEO: สรุปสิ่งที่เปลี่ยน + อนุมัติ */}
        {run.status === "submitted" && summary && (
          <section className={`${card} flex flex-col gap-3 border-2 border-(--brand-navy,#1b2537) p-4 sm:p-5`}>
            <div data-tour="review" className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-(--ink)">{access.canApprove ? "รอคุณอนุมัติ" : `รอ ${ceo} อนุมัติ`}</h2>
                <p className="text-sm text-(--ink-soft)">
                  ต้องโอนให้พนักงาน {t.people} คน รวม <strong className="text-(--ink)">{fmtBaht(t.net)}</strong>
                  {summary.prevNet !== null && (
                    <> · งวดก่อน ({periodLabel(summary.prevPeriod!)}) {fmtBaht(summary.prevNet)} ({t.net - summary.prevNet >= 0 ? "+" : ""}{fmtBaht(t.net - summary.prevNet)})</>
                  )}
                  {" "}· ส่งประกันสังคม {fmtBaht(t.ssoEmployee + t.ssoEmployer)}{settings.taxEnabled ? ` · ภาษีที่หักไว้ ${fmtBaht(t.tax)}` : ""}
                </p>
              </div>
            </div>
            <div>
              <h3 className="text-sm font-bold text-(--ink)">ควรดู ({summary.changes.length})</h3>
              {summary.changes.length === 0 ? (
                <p className={hint}>ไม่มีอะไรต่างจากงวดก่อน</p>
              ) : (
                <ul className="mt-1 divide-y divide-(--line)">
                  {summary.changes.map((c, i) => (
                    <li key={i} className="flex flex-wrap items-start justify-between gap-2 py-2">
                      <div className="min-w-0 flex-1">
                        <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[11px] font-bold ${TAG[c.tag].cls}`}>{TAG[c.tag].text}</span>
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
                <strong>มีคนทำเงินเดือนแก้ข้อมูลเงินเดือนของตัวเองในรอบนี้</strong> — ดูรายการ “แก้โดยเจ้าตัว” ด้านบน แล้วกดชื่อคนนั้นในตารางเพื่อตรวจยอดก่อนอนุมัติ
              </div>
            )}
            <p className={hint}>กดชื่อในตารางด้านล่างเพื่อดูว่าแต่ละคนได้อะไร หักอะไร คิดยังไง</p>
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
                <th className="px-3 py-2.5 font-semibold">ชื่อ / รหัสพนักงาน</th>
                {multiCo && <th className="px-3 py-2.5 font-semibold">บริษัท</th>}
                <th className="px-3 py-2.5 font-semibold">ช่องทางรับชำระ</th>
                <th className="px-3 py-2.5 text-right font-semibold">เงินเดือน</th>
                <th className="px-3 py-2.5 text-right font-semibold">รวมปรับเพิ่ม</th>
                <th className="px-3 py-2.5 text-right font-semibold">
                  <span className="inline-flex items-center">
                    รวมปรับลด
                    <InfoTip label="รวมปรับลด" title="รวมปรับลด รวมอะไรบ้าง" align="right">
                      <span>• ประกันสังคม และภาษีหัก ณ ที่จ่าย (ระบบคิดให้)</span>
                      <span>• เบิกล่วงหน้า (ดึงจากเบิกจ่าย &amp; OT เอง)</span>
                      <span>• รายการหักที่ตั้งไว้หรือ HR ใส่ เช่น ผ่อนของ ค่าเสียหาย</span>
                      <span className="text-(--ink-soft)">ตัวเลขในวงเล็บ = ยอดที่หักออก · กดชื่อคนเพื่อดูทีละบรรทัด</span>
                    </InfoTip>
                  </span>
                </th>
                <th className="px-3 py-2.5 text-right font-semibold">ยอดจ่ายสุทธิ</th>
                <th className="px-3 py-2.5"><span className="sr-only">แก้ไข</span></th>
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
                      <div className="mt-0.5 text-xs tabular-nums text-(--ink) sm:hidden">สุทธิ <strong>{fmtBaht(l.net)}</strong> · เลื่อนตารางดูรายละเอียด →</div>
                      {l.warnings.length > 0 && (
                        <div data-tour={i === firstWarn ? "row-warn" : undefined} className="mt-0.5 flex items-center text-xs font-medium text-amber-800">
                          <span>⚠ {l.warnings[0]}{l.warnings.length > 1 ? ` (+${l.warnings.length - 1})` : ""}</span>
                          {l.warnings[0]!.startsWith("ยังไม่มียอดยกมา") && (
                            <InfoTip label="ยอดยกมา" title="ยอดยกมา คืออะไร ทำไมต้องใส่">
                              <span>ภาษีเงินเดือนคิด &quot;ทั้งปี&quot; แล้วเฉลี่ยหักทุกเดือน แต่ระบบไม่มีข้อมูลเดือนก่อนเริ่มใช้ระบบ จึงไม่รู้ว่าเดือนเหล่านั้นได้เงินเท่าไหร่ หักภาษีไปเท่าไหร่</span>
                              <Example>
                                <span className="block"><strong>ไม่ใส่</strong> → ระบบประมาณจากเงินเดือนตอนนี้ (หักไม่ขาด แต่อาจคลาดเล็กน้อย)</span>
                                <span className="block"><strong>ใส่</strong> → ภาษีตรงเป๊ะ · ใส่ครั้งเดียวต่อปี</span>
                              </Example>
                              <span>เอาตัวเลขจาก Excel/ระบบเงินเดือนเดิม หรือ 50 ทวิ ของที่ทำงานเดิม (คนเข้ากลางปี)</span>
                              <Link href={`/salary/employees/${l.employmentId}`} className="font-semibold text-(--brand-navy,#1b2537) underline">ไปใส่ยอดยกมาของ {l.name} →</Link>
                            </InfoTip>
                          )}
                        </div>
                      )}
                    </td>
                    {multiCo && <td className="px-3 py-3 text-xs">{coName(l.companyId)}</td>}
                    <td className="px-3 py-3 text-xs">
                      {l.payChannel === "cash" ? "เงินสด" : l.bankAccount ? <>{l.bankName || "ธนาคาร"}<div className="text-(--ink-soft)">•••{l.bankAccount.slice(-4)}</div></> : <span className="text-amber-800">ยังไม่มีเลขบัญชี</span>}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{fmtBaht(sal)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-emerald-800">{plus > 0 ? `${fmtBaht(plus)} ↑` : "0.00"}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-red-800">({fmtBaht(l.deductions)})</td>
                    <td className={`px-3 py-3 text-right font-bold tabular-nums ${l.net < 0 ? "text-red-700" : "text-(--ink)"}`}>{fmtBaht(l.net)}</td>
                    <td className="px-3 py-3 text-right">
                      <Link href={`/salary/runs/${run.id}?edit=${l.employmentId}`} className="inline-flex h-9 items-center rounded-(--radius) border border-(--line) px-3 text-xs font-medium hover:bg-(--bg-soft)">
                        {editable ? "แก้ไข" : "ดู"}
                      </Link>
                    </td>
                  </tr>
                );
              })}
              {run.lines.length === 0 && (
                <tr><td colSpan={multiCo ? 9 : 8} className="px-4 py-8 text-center text-(--ink-soft)">ยังไม่มีพนักงานรายเดือนที่มีเงินเดือนในงวดนี้ — ใส่เงินเดือนที่ &quot;รายชื่อพนักงาน&quot; แล้วกด &quot;ดึงข้อมูลใหม่&quot;</td></tr>
              )}
            </tbody>
          </table>
        </section>

        <InternRunBox orgId={orgId} period={run.period} salaryNet={t.net} canPay={hasPermission(session, REQ_PERMS.pay)} />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex flex-col gap-4">
            {(t.skipped?.length ?? 0) > 0 && (
              <section className={`${card} p-4`}>
                <h2 className="text-sm font-bold text-(--ink)">ไม่อยู่ในรอบนี้ ({t.skipped.length})</h2>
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
              <h2 className="mb-2 text-sm font-bold text-(--ink)">โน้ตของรอบ</h2>
              <RunNote runId={run.id} note={run.note} editable={run.status !== "paid"} />
            </section>
            <section className={`${card} p-4`}>
              <h2 className="text-sm font-bold text-(--ink)">ประวัติ</h2>
              <ol className="mt-2 flex flex-col gap-2">
                {run.events.map((e) => (
                  <li key={e.id} className="text-xs">
                    <span className="text-(--ink-soft)">{new Date(e.at).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" })} · {e.byName}</span>
                    <div className="text-sm text-(--ink)">{e.summary}</div>
                  </li>
                ))}
              </ol>
            </section>
          </div>
          <section className={`${card} flex h-fit flex-col gap-1.5 p-4 text-sm`}>
            <div className="flex justify-between"><span>จำนวนพนักงาน</span><span className="font-semibold">{t.people} คน</span></div>
            <div className="flex justify-between"><span>ยอดรวมเงินเดือน</span><span className="tabular-nums">{fmtBaht(salaryTotal)}</span></div>
            <div className="flex justify-between"><span>รวมรายการปรับเพิ่ม</span><span className="tabular-nums text-emerald-800">{fmtBaht(t.gross - salaryTotal)}</span></div>
            <div className="flex justify-between"><span>รวมรายการปรับลด</span><span className="tabular-nums text-red-800">({fmtBaht(t.deductions)})</span></div>
            <div className="flex justify-between border-t border-(--line) pt-1.5 text-base font-bold"><span>รวมจ่ายสุทธิ</span><span className="tabular-nums">{fmtBaht(t.net)}</span></div>
            <div className="mt-2 flex justify-between text-xs text-(--ink-soft)"><span>โอนเข้าบัญชี / เงินสด</span><span className="tabular-nums">{fmtBaht(t.transferNet)} / {fmtBaht(t.cashNet)}</span></div>
            <div className="flex items-center justify-between text-xs text-(--ink-soft)">
              <span className="flex items-center">
                ประกันสังคม ลูกจ้าง + บริษัท
                <InfoTip label="ประกันสังคม" title="ประกันสังคม (มาตรา 33)">
                  <span>หัก {ssoP.employeeRate}% ของค่าจ้าง โดยคิดจากค่าจ้างไม่ต่ำกว่า {fmtBaht(ssoP.wageFloor)} และไม่เกิน {fmtBaht(ssoP.wageCeiling)} → หักมากสุด {fmtBaht(ssoP.maxContribution)}/เดือน · บริษัทจ่ายเพิ่มอีก {ssoP.employerRate}%</span>
                  <Example>
                    {run.lines.slice(0, 6).map((l) => {
                      const x = l.lines.find((y) => y.key === "sso");
                      return <span key={l.id} className="block">{l.name}: {x?.how} = {fmtBaht(x?.amount ?? 0)}</span>;
                    })}
                    {run.lines.length > 6 && <span className="block">… และอีก {run.lines.length - 6} คน</span>}
                    <span className="mt-1 block font-semibold">ลูกจ้าง {fmtBaht(t.ssoEmployee)} + บริษัท {fmtBaht(t.ssoEmployer)} = นำส่ง {fmtBaht(t.ssoEmployee + t.ssoEmployer)}</span>
                  </Example>
                  <span className="text-amber-900">นำส่งประกันสังคม (สปส.1-10) ภายในวันที่ 15 {fileMonth}</span>
                </InfoTip>
              </span>
              <span className="tabular-nums">{fmtBaht(t.ssoEmployee)} + {fmtBaht(t.ssoEmployer)}</span>
            </div>
            {settings.taxEnabled && (
            <div className="flex items-center justify-between text-xs text-(--ink-soft)">
              <span className="flex items-center">
                ภาษีหัก ณ ที่จ่าย (นำส่ง)
                <InfoTip label="ภาษีนำส่ง" title="ภาษีที่หักไว้ ต้องนำส่งสรรพากร">
                  <span>ยื่น <strong>ภ.ง.ด.1</strong> พร้อมเงินภาษีที่หักไว้ ภายในวันที่ 7 {fileMonth} (ยื่นออนไลน์ได้ถึงวันที่ 15)</span>
                  <Example>
                    {t.tax > 0 ? <>รอบนี้หักไว้รวม <strong>{fmtBaht(t.tax)}</strong> จาก {run.lines.filter((l) => l.tax > 0).length} คน</> : <>รอบนี้ไม่มีภาษีที่หักไว้ — ทุกคนเงินได้สุทธิทั้งปียังไม่ถึงเกณฑ์เสียภาษี</>}
                  </Example>
                  <span className="text-(--ink-soft)">กดชื่อคน → ภาษี → &quot;ดูวิธีคิดทีละขั้น&quot; · <Link href="/salary/guide" className="underline">อ่านในคู่มือ</Link></span>
                </InfoTip>
              </span>
              <span className="tabular-nums">{fmtBaht(t.tax)}</span>
            </div>
            )}
            {run.status === "paid" && <div className="flex justify-between text-xs text-(--ink-soft)"><span>ค่าธรรมเนียมโอน</span><span className="tabular-nums">{fmtBaht(run.bankFee)}</span></div>}
            {/* วิธีคิดที่บริษัทตั้งไว้ — HR เห็นทันทีโดยไม่ต้องเปิดหน้าตั้งค่า */}
            <div className="mt-3 flex flex-col gap-1 border-t border-(--line) pt-3 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-(--ink)">บริษัทตั้งไว้ว่า</span>
                <Link href="/salary/settings" className="text-(--app-strong) underline">แก้ที่ตั้งค่า</Link>
              </div>
              <span>
                <strong>ประกันสังคม</strong> {ssoP.employeeRate}% ของ{["เงินเดือน", settings.commissionSsoBase && "ค่าคอม", settings.otSsoBase && "OT", settings.diligenceSsoBase && "เบี้ยขยัน"].filter(Boolean).join(" + ")}
                {" "}(หักไม่เกิน {fmtBaht(ssoP.maxContribution)})
                {(() => {
                  const off = [!settings.commissionSsoBase && "ค่าคอม", !settings.otSsoBase && "OT", !settings.diligenceSsoBase && "เบี้ยขยัน"].filter(Boolean);
                  return off.length > 0 ? <span className="text-(--ink-soft)"> · ไม่นับ {off.join(", ")}</span> : null;
                })()}
              </span>
              <span><strong>ภาษี</strong> {settings.taxEnabled ? "เปิด — คิดจากเงินได้ทุกอย่าง แบบขั้นบันไดทั้งปี" : "ปิด — ไม่หักภาษีใคร"}</span>
              <span>
                <strong>หักเงิน</strong>{" "}
                {[settings.deductUnpaidLeave && "ลาไม่รับค่าจ้าง", settings.deductAbsent && "ขาดงาน", settings.deductLate && "มาสาย"].filter(Boolean).join(", ") || "ไม่หักลา/ขาด/สาย"}
                {" "}+ เบิกล่วงหน้า + ที่ HR ใส่เอง
                {(!settings.deductAbsent || !settings.deductLate) && <span className="text-(--ink-soft)"> · {[!settings.deductAbsent && "ขาด", !settings.deductLate && "สาย"].filter(Boolean).join("/")}ไม่หักเงิน (มีผลแค่คะแนน)</span>}
              </span>
              <span><strong>OT</strong> {settings.otMode === "days" ? "นับเป็นวัน" : "ตามชั่วโมงในใบ OT"} · <strong>เบี้ยขยัน</strong> {settings.diligenceEnabled ? "เปิด" : "ปิด"}</span>
            </div>
          </section>
        </div>
      </div>
      {editor && <LineEditor d={editor} />}
    </AppScaffold>
  );
}
