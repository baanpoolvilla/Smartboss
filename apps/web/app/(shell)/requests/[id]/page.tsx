import Link from "next/link";
import { canSeePay, hideBaht, maskRequest, payPrivacy, usesSalaryModule, HIDDEN_PAY_LABEL } from "@/modules/requests/lib/pay-privacy";
import { notFound } from "next/navigation";
import { FileText, Pencil } from "lucide-react";
import { fileUrlWithName } from "@/lib/doc-thumb";
import { DocThumbMini } from "@/modules/report_task/components/report-feed/doc-attachment-card";
import { prisma } from "@smartboss/database";

import { AppScaffold } from "@/components/module/app-scaffold";
import { loadScorePeriodConfig } from "@/lib/score-period-config";
import { scorePeriodOf } from "@/lib/score-period";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { borrowOwedOf, canDecide, canSee, canSetOtAmount, isUnlinkedOt, isUnlinkedPerson, listPeople, needsOtAmount, unlinkedBorrowLeft, workerCompanyOtPercent, workerRateOn } from "@/modules/requests/lib/data";
import { RepayForm, RepaymentList } from "@/modules/requests/components/repay-form";
import { otScanNote } from "@/modules/requests/lib/ot-scan";
import { personKeyOf } from "@/modules/requests/lib/people-summary";
import { LinkPersonPanel } from "@/modules/requests/components/link-person";
import { LinkWorkerPanel } from "@/modules/requests/components/link-worker";
import { SetOtAmountPanel } from "@/modules/requests/components/set-ot-amount";
import { EditStaffOtAmountPanel } from "@/modules/requests/components/edit-staff-ot-amount";
import { staffOtEditState } from "@/modules/requests/lib/ot-edit";
import { WorkerOtAmountPanel } from "@/modules/requests/components/worker-ot-amount";
import { loadRequests, pettyBalances, readSettings, withRequestsTenant, type RequestView } from "@/modules/requests/lib/db";
import { listPettyHolders } from "@/modules/requests/lib/holders";
import { beneficiaryLabel, requestsPage, statusOf } from "@/modules/requests/lib/page";
import { amountMismatch, bangkokToday, baht, contractorBreakdown, hoursText, receiptFlags, round2, multText, thaiDate, thaiDateTime, type Attachment, type PaymentMethod, otCalc, FLAT_OT_RATE, kindMeta, methodLabel } from "@/modules/requests/lib/types";
import { readSettings as readSalarySettings, withSalaryTenant } from "@/modules/salary/lib/db";
import { PERIOD_RE, periodDates, periodLabel as salaryPeriodLabel, periodOfDate, thaiDate as salaryThaiDate } from "@/modules/salary/lib/types";
import { KindChip, MoneyRow, Notice, StatusChip, Steps } from "@/modules/requests/components/ui";
import {
  CancelButton,
  ClearingConfirm,
  ClearingSubmit,
  ConfirmReceivedButton,
  DecidePanel,
  HolderChangeButton,
  PayPanel,
  VoidPaymentButton,
  type PettyHolder,
} from "@/modules/requests/components/request-actions";
import { amountsByProperty, clearingMatches, type NoReceipt } from "@/modules/requests/lib/spend-rules";

import { ceoTitle } from "@/lib/ceo-title";
import { ceoText } from "@/lib/ceo-title-shared";
import { getTx } from "@/lib/i18n-server";
export const dynamic = "force-dynamic";

/** ใบรับรองแทนใบเสร็จรับเงิน (บก.111) — ร้านไม่มีบิล */
async function NoReceiptCard({ nr }: { nr: NoReceipt }) {
  const tx = await getTx("req");
  const en = tx.raw("lang") === "en";
  return (
    <div className="mt-1 rounded-(--radius) border border-amber-200 bg-amber-50/70 p-3 text-sm">
      <div className="font-semibold text-(--ink)">{tx.raw("k79")}</div>
      <div className="mt-1 text-xs text-(--ink-soft)">{tx.raw("k80")}{thaiDate(nr.date, en)}{tx.raw("k81")}{nr.seller}{nr.sellerAddress ? ` (${nr.sellerAddress})` : ""}{tx.raw("k82")}{nr.reason}
      </div>
      <ul className="mt-2 flex flex-col gap-0.5">
        {nr.items.map((x, i) => (
          <li key={i} className="flex justify-between gap-2 tabular-nums"><span>{x.item}</span><span>{baht(x.amount)}</span></li>
        ))}
      </ul>
      <div className="mt-1 flex justify-between border-t border-amber-200 pt-1 font-semibold tabular-nums"><span>{tx.raw("k83")}</span><span>{baht(nr.total)}</span></div>
      <div className="mt-1 text-xs text-(--ink-soft)">{tx.raw("k84")}{nr.signedName}{tx.raw("k85")}{thaiDateTime(nr.signedAt, en)}</div>
    </div>
  );
}

async function Files({ files, title, flagsFor }: { files: Attachment[]; title: string; flagsFor?: (a: Attachment) => { level: "block" | "warn"; text: string }[] }) {
  const tx = await getTx("req");
  const en = tx.raw("lang") === "en";
  if (files.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="text-sm font-semibold text-(--ink)">{title}</div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {files.map((f, i) => {
          const flags = flagsFor?.(f) ?? [];
          return (
            <li key={f.sha256 + i} className="flex gap-3 rounded-(--radius) border border-(--line) p-2">
              <a href={fileUrlWithName(f.url, f.name)} target="_blank" rel="noreferrer" className="shrink-0">
                {f.mime.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={f.url} alt={f.name} className="h-20 w-20 rounded-md object-cover" />
                ) : (
                  <DocThumbMini
                    media={{ url: f.url, name: f.name }}
                    className="h-20 w-16"
                    fallback={
                      <span className="flex h-20 w-20 items-center justify-center rounded-md bg-(--bg-soft)">
                        <FileText className="h-7 w-7 text-(--ink-soft)" aria-hidden="true" />
                      </span>
                    }
                  />
                )}
              </a>
              <div className="min-w-0 text-xs">
                <a href={fileUrlWithName(f.url, f.name)} target="_blank" rel="noreferrer" className="block truncate font-medium text-(--ink) hover:underline">{f.name}</a>
                <div className="text-(--ink-soft)">{f.by} · {thaiDateTime(f.at, en)}</div>
                {f.ai && (f.ai.amount || f.ai.date) && (
                  <div className="mt-0.5 text-(--ink-soft)">{tx.raw("k86")}{[f.ai.amount ? baht(f.ai.amount) : null, f.ai.date ? thaiDate(f.ai.date, en) : null, f.ai.vendor, f.ai.receiptNo ? tx("k87", { p0: String(f.ai.receiptNo) }) : null].filter(Boolean).join(" · ")}</div>
                )}
                {flags.map((fl, k) => (
                  <div key={k} className={`mt-0.5 font-medium ${fl.level === "block" ? "text-red-700" : "text-amber-700"}`}>! {fl.text}</div>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default async function RequestDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string; edited?: string }> }) {
  const tx = await getTx("req");
  const en = tx.raw("lang") === "en";
  const ceo = await ceoTitle();
  const { session, viewer } = await requestsPage();
  const { id } = await params;
  const sp = await searchParams;
  const orgId = session.orgId;
  const loaded = await withRequestsTenant(orgId, async (tx) => {
    const [r] = await loadRequests(tx, orgId, { id }, 1);
    if (!r) return null;
    const events = await tx.moneyRequestEvent.findMany({ where: { orgId, requestId: id }, orderBy: { at: "asc" } });
    const settings = await readSettings(tx, orgId);
    const balances = await pettyBalances(tx, orgId);
    // ไฟล์ซ้ำกับใบอื่น (ไม่นับใบนี้เอง)
    const hashes = r.attachments.map((a) => a.sha256);
    const dupRows = hashes.length
      ? await tx.$queryRawUnsafe<{ code: string; sha: string }[]>(
          `SELECT r.code, a->>'sha256' AS sha FROM requests.requests r, jsonb_array_elements(r.attachments) a
            WHERE r.org_id = $1 AND r.id <> $2 AND r.status NOT IN ('rejected','cancelled') AND a->>'sha256' = ANY($3::text[])`,
          orgId,
          id,
          hashes,
        )
      : [];
    return { r, events, settings, balances, dups: new Map(dupRows.map((d) => [d.sha, d.code])) };
  });
  if (!loaded || !canSee(loaded.r, viewer)) notFound();
  const { r, events, settings, balances, dups } = loaded;
  // ยอด OT พนักงานประจำ: คนที่ไม่ใช่เจ้าตัว/CEO/ผู้ดูแลเงินเดือนเห็นแค่ชั่วโมง (lib/pay-privacy.ts)
  // ตัวเลขที่ส่งลงหน้าเว็บมาจาก `shown` (ถูกตัดแล้ว) — `r` ใช้คิดขั้นตอนฝั่งเซิร์ฟเวอร์เท่านั้น
  const privacy = await payPrivacy(session);
  const payHidden = !canSeePay(privacy, r);
  const shown = maskRequest(privacy, r);
  const today = bangkokToday();
  const st = statusOf(r, ceo, en);
  const meta = kindMeta(r.kind, en);

  const scanNote = await otScanNote(orgId, r);

  // ผู้ถือเงินสดย่อย (สำหรับจ่ายจากเงินสดย่อย / รับเงินทอน)
  const holderUsers = await listPettyHolders(orgId);
  const holders: PettyHolder[] = holderUsers.map((u) => ({ userId: u.id, name: u.name, balance: balances.get(u.id) ?? 0 }));
  const period = scorePeriodOf(await loadScorePeriodConfig(orgId), new Date());

  const isBeneficiary = r.beneficiaryUserId === session.userId;
  const outstanding = round2(r.netAmount - r.paidTotal);
  // OT คนงานที่ยังไม่มีในระบบ ไม่มีบัญชีค่าแรง — อนุมัติแล้วจ่ายเงินสด/โอนแบบใบทั่วไป
  const workerOt = r.kind === "ot" && r.beneficiaryKind === "worker" && !!r.beneficiaryUserId;
  const noAccount = r.kind === "ot" && !r.beneficiaryUserId;
  // ยอดซ่อน = จ่ายผ่านรอบเงินเดือน (ผู้ดูแลเงินเดือนทำ) ไม่ใช่ที่หน้านี้ — จ่ายเงินโดยไม่รู้ยอดไม่ได้
  const canPayHere = r.status === "approved" && !workerOt && !isBeneficiary && !payHidden && (viewer.canPay || viewer.isPettyHolder) && outstanding > 0.005;
  const methods: PaymentMethod[] = viewer.canPay
    ? (["transfer", "cash", ...(holders.length ? (["petty_cash"] as PaymentMethod[]) : []), ...(r.beneficiaryKind === "staff" && !!r.beneficiaryUserId && r.kind !== "advance" && !(await usesSalaryModule(orgId)) ? (["payroll"] as PaymentMethod[]) : [])] as PaymentMethod[])
    : ["petty_cash"];
  const payHolders = viewer.canPay ? holders : holders.filter((h) => h.userId === session.userId);
  const manager = viewer.canApprove || viewer.canApproveCeo || viewer.canPay;
  const canCancel =
    (r.status === "pending" && (r.createdBy === session.userId || manager)) ||
    ((r.status === "approved" || (r.status === "paid" && workerOt)) && manager && !r.payments.some((p) => !p.voided && p.method !== "worker_ledger"));

  // ส่งเคลียร์แล้วยอดตรง (lib/spend-rules.ts) — คนถือเงินที่จ่ายใบนี้จากเงินสดย่อยกดรับทอนแล้วใบปิดเองได้
  const clearMatch =
    r.kind === "cash_advance" && r.clearStatus === "submitted" && r.clearSpent !== null &&
    clearingMatches({ paid: r.paidTotal, spent: r.clearSpent, returned: r.clearReturned ?? 0, receiptAmounts: r.attachments.filter((a) => a.role === "clearing").map((a) => a.ai?.amount), noReceiptTotal: r.clearNoReceipt?.total ?? null });
  const changeHolderId = r.payments.find((p) => !p.voided && p.method === "petty_cash" && p.pettyHolderId)?.pettyHolderId ?? null;
  const holderChange = settings.autoCloseClear && clearMatch && changeHolderId === session.userId && (r.clearReturned ?? 0) > 0;
  const limitRule = r.limitRuleId ? settings.spendLimits.find((x) => x.id === r.limitRuleId) : null;
  const receipts = r.attachments.filter((a) => a.role === "receipt");
  const flagsFor = (a: Attachment) => receiptFlags(a, { claimDate: r.workDate, today, maxAgeDays: settings.receiptMaxAgeDays, duplicateOf: dups.get(a.sha256) ?? null });
  const mismatch = r.kind === "expense" ? amountMismatch(receipts, r.amount) : null;

  // เงินเบิกหักตามรอบของวันที่เบิก (วันหลังวันตัดรอบ = รอบถัดไป) — บอกให้รู้ล่วงหน้าว่าจะหักรอบไหน
  const deductRound =
    r.deductAmount > 0 && !r.deductedAt && r.beneficiaryKind === "staff" && (await usesSalaryModule(orgId))
      ? await withSalaryTenant(orgId, async (db) => {
          const { cutoffDay, payDay } = await readSalarySettings(db, orgId);
          const p = periodOfDate(r.workDate, cutoffDay);
          const d = periodDates(p, cutoffDay, payDay);
          return tx("k88", { p0: String(salaryPeriodLabel(p)), p1: String(salaryThaiDate(d.startsOn, false)), p2: String(salaryThaiDate(d.endsOn, false)) });
        })
      : null;
  const steps: { title: string; sub?: string; state: "done" | "now" | "todo" | "stop" }[] = [
    { title: tx("k89", { p0: String(r.createdByName) }), sub: thaiDateTime(r.createdAt, en), state: "done" },
    r.status === "rejected"
      ? { title: tx("k90", { p0: String(r.decidedByName) }), sub: r.decisionNote ?? "", state: "stop" }
      : r.status === "cancelled" && !r.decidedAt
        ? { title: tx.raw("k91"), sub: `${r.cancelledByName} · ${r.cancelReason}`, state: "stop" }
        : r.decidedAt
          ? { title: tx("k92", { p0: String(r.decidedByName) }), sub: `${thaiDateTime(r.decidedAt, en)}${r.decisionNote ? ` · ${r.decisionNote}` : ""}`, state: "done" }
          : r.needCeo && !r.firstDecidedAt
            ? { title: tx.raw("k93"), sub: tx("k94", { p0: String(ceo) }), state: "now" }
            : { title: tx("k95", { p0: String(r.approverLevel === "ceo" ? ceo : "HR") }), sub: tx.raw("k96"), state: "now" },
  ];
  // อนุมัติสองขั้น (ยอดเกินเกณฑ์): แทรกขั้น HR ที่ผ่านแล้ว / ขั้น CEO ที่ยังไม่ถึง
  if (r.firstDecidedAt) steps.splice(1, 0, { title: tx("k97", { p0: String(r.firstDecidedByName) }), sub: `${thaiDateTime(r.firstDecidedAt, en)}${r.firstDecisionNote ? ` · ${r.firstDecisionNote}` : ""}`, state: "done" });
  else if (r.needCeo && r.status === "pending") steps.push({ title: tx("k98", { p0: String(ceo) }), sub: tx.raw("k99"), state: "todo" });
  if (r.status !== "rejected" && !(r.status === "cancelled" && !r.decidedAt)) {
    if (workerOt) steps.push({ title: tx.raw("k100"), sub: r.status === "paid" ? tx.raw("k101") : undefined, state: r.status === "paid" ? "done" : "todo" });
    else {
      steps.push({ title: tx.raw("k102"), sub: payHidden ? (r.kind === "ot" ? tx.raw("k103") : undefined) : r.paidTotal > 0 ? tx("k105", { p0: String(baht(r.paidTotal)), p1: String(outstanding > 0.005 ? tx("k104", { p0: baht(outstanding) }) : "") }) : undefined, state: r.status === "paid" ? "done" : r.status === "approved" ? "now" : "todo" });
      if (r.kind === "cash_advance") steps.push({ title: tx.raw("k106"), sub: r.clearedAt ? tx("k107", { p0: String(r.clearedByName) }) : r.clearStatus === "submitted" ? tx.raw("k108") : r.clearDueDate ? tx("k109", { p0: String(thaiDate(r.clearDueDate, en)) }) : undefined, state: r.clearedAt ? "done" : r.status === "paid" ? "now" : "todo" });
      if (r.beneficiaryKind !== "vendor" && !noAccount && !!r.beneficiaryUserId) steps.push({ title: tx.raw("k110"), sub: r.receivedAt ? thaiDateTime(r.receivedAt, en) : undefined, state: r.receivedAt ? "done" : r.paidTotal > 0 && !r.payments.every((p) => p.method === "payroll") ? "now" : "todo" });
      if (r.kind === "advance" && !r.beneficiaryUserId) {
        // คนที่ยังไม่มีในระบบ: HR กด "หักคืนแล้ว" เอง หรือผูกชื่อให้ระบบหักต่อ (2/12/2569)
        const left = round2(r.paidTotal - r.repaidTotal);
        steps.push(
          r.status === "paid" && r.repaidTotal > 0 && left <= 0.005
            ? { title: tx.raw("k111"), sub: tx("k112", { p0: String(baht(r.repaidTotal)) }), state: "done" }
            : {
                title: r.repaidTotal > 0 ? tx("k113", { p0: String(baht(left)) }) : tx.raw("k114"),
                sub: tx("k116", { p0: String(r.repaidTotal > 0 ? tx("k115", { p0: baht(r.repaidTotal) }) : "") }),
                state: r.status === "paid" ? "now" : "todo",
              },
        );
      }
      else if (r.kind === "advance" && r.beneficiaryKind === "worker") steps.push({ title: tx.raw("k117"), sub: tx.raw("k118"), state: r.status === "paid" ? "done" : "todo" });
      else if (r.deductAmount > 0) steps.push({ title: r.beneficiaryKind === "worker" ? tx.raw("k119") : tx.raw("k120"), sub: r.deductedAt ? tx("k121", { p0: String(r.deductedPeriod && PERIOD_RE.test(r.deductedPeriod) ? salaryPeriodLabel(r.deductedPeriod) : r.deductedPeriod) }) : `${baht(r.deductAmount)}${deductRound ? ` · ${deductRound}` : ""}`, state: r.deductedAt || r.beneficiaryKind === "worker" ? "done" : "now" });
    }
  }
  if (r.status === "cancelled" && r.decidedAt) steps.push({ title: tx.raw("k122"), sub: `${r.cancelledByName} · ${r.cancelReason}`, state: "stop" });

  // OT ที่พิมพ์ชื่อคนงานไว้ก่อน — คนลงใบ/HR/CEO ผูกกับคนงานจริงได้
  const unlinked = isUnlinkedOt(r);
  const unlinkedStaff = unlinked && r.beneficiaryKind === "staff";
  const canLink = unlinked && !unlinkedStaff && (r.createdBy === session.userId || viewer.canApprove || viewer.canApproveCeo);
  const linkWorkers = canLink
    ? (await listPeople(orgId))
        .filter((p) => p.isWorker && p.userId !== r.createdBy)
        .map((p) => ({ id: p.userId, name: p.name, badge: tx.raw("k123"), sub: [p.departmentName, p.email].filter(Boolean).join(" · "), keywords: p.email ?? "" }))
    : [];
  // ใบเบิกที่พิมพ์ชื่อไว้ก่อน (ทาง ข 22/11/2569) — คนลงใบ / HR / คนจ่าย ผูกกับคนในระบบได้ทุกสถานะ
  const unlinkedPerson = isUnlinkedPerson(r);
  // เงินยืมของคนที่ยังไม่มีในระบบ: HR กด "หักคืนแล้ว" ตอนหักจากค่าแรง/เงินเดือนที่จ่ายเงินสดเอง (2/12/2569)
  const borrowOwed = unlinkedPerson ? borrowOwedOf(r) : 0;
  const borrowLeft = unlinkedPerson ? unlinkedBorrowLeft(r) : 0;
  const repayments = unlinkedPerson && borrowOwed > 0
    ? (await withRequestsTenant(orgId, (tx) => tx.moneyRepayment.findMany({ where: { orgId, requestId: r.id, voidedAt: null }, orderBy: { repaidOn: "asc" } }))).map((x) => ({ id: x.id, amount: Number(x.amount), repaidOn: x.repaidOn.toISOString().slice(0, 10), note: x.note, byName: x.byName }))
    : [];
  const canLinkPerson = unlinkedPerson && (r.createdBy === session.userId || viewer.canApprove || viewer.canApproveCeo || viewer.canPay);
  const linkPeople = canLinkPerson
    ? (await listPeople(orgId))
        .filter((p) => p.userId !== r.createdBy)
        .sort((a, b) => Number(b.isWorker === (r.beneficiaryKind === "worker")) - Number(a.isWorker === (r.beneficiaryKind === "worker")))
        .map((p) => ({ id: p.userId, name: p.name, badge: p.isWorker ? tx.raw("k124") : undefined, sub: [p.departmentName, p.isWorker ? tx.raw("k125") : tx.raw("k126"), p.email].filter(Boolean).join(" · "), keywords: p.email ?? "" }))
    : [];
  // HR ใส่เงินค่า OT ในใบ (คนลงใบใส่แค่ชื่อ+เวลา) — HR/CEO ที่ไม่ใช่คนลงใบ
  // + พนักงานที่ยังไม่มีเงินเดือนในระบบ ยื่นแบบไม่มียอด (ผู้ใช้ 8/11/2569) — ยอดพนักงานประจำใส่ได้เฉพาะคนที่เห็นยอด
  const staffNoSalary = r.kind === "ot" && !unlinked && r.otBaseKind === "manual";
  const canSetAmount = canSetOtAmount(r, viewer) && (unlinked || !payHidden);
  // ยอด OT พนักงาน: แก้ได้/ไม่ได้ + เหตุผล (16/11/2569) — ใบที่รอใส่ยอด (canSetAmount) ใช้กล่องเดิม · คนที่ไม่เห็นเงินไม่ได้กล่องนี้
  const otEdit = !canSetAmount && !payHidden && r.netAmount > 0 ? await staffOtEditState(session, r) : null;
  // คนงานที่มีในระบบ: HR เลือกคิดจากค่าแรง หรือกรอกยอดเอง (ก่อนอนุมัติ)
  const canSetWorker =
    r.kind === "ot" && r.status === "pending" && !r.firstDecidedAt && r.beneficiaryKind === "worker" && !!r.beneficiaryUserId && !!r.employmentId &&
    (viewer.canApprove || viewer.canApproveCeo) && r.createdBy !== session.userId && r.beneficiaryUserId !== session.userId;
  const workerSystem = canSetWorker
    ? await workerRateOn(orgId, r.employmentId!, r.workDate).then((rate) =>
        rate.wage ? { wage: rate.wage, ownPct: rate.otPercent, dayHours: rate.dayHours, minutes: r.otMinutes ?? 0, roundBaht: settings.otRoundBaht } : null,
      )
    : null;
  if (unlinked && r.netAmount <= 0) {
    steps.splice(1, 0, { title: tx.raw("k127"), sub: unlinkedStaff ? tx.raw("k128") : tx.raw("k129"), state: "now" });
    for (const x of steps.slice(2)) if (x.state === "now") x.state = "todo";
  } else if (staffNoSalary && needsOtAmount(r)) {
    steps.splice(1, 0, { title: tx.raw("k130"), sub: tx.raw("k131"), state: "now" });
    for (const x of steps.slice(2)) if (x.state === "now") x.state = "todo";
  } else if (unlinked && !unlinkedStaff) {
    steps.splice(1, 0, { title: tx("k132", { p0: String(r.beneficiaryName) }), sub: tx.raw("k133"), state: "todo" });
  }

  const breakdown = r.kind === "contractor" && !r.whtBorne ? contractorBreakdown(r.amount, r.vatPercent, r.whtPercent) : null;
  // จ่ายร้านไปเต็มแล้ว บริษัทออกภาษีให้: amount = เงินได้ (รวมภาษี) · wht = ภาษีที่นำส่งเอง · net = ที่จ่ายร้านไป
  const borne = r.kind === "contractor" && r.whtBorne ? { paidBase: round2(r.amount - r.whtAmount), vat: r.vatAmount, paid: r.netAmount, tax: r.whtAmount, income: r.amount, cost: round2(r.netAmount + r.whtAmount) } : null;
  const vendor = r.vendorId ? await withRequestsTenant(orgId, (tx) => tx.moneyVendor.findFirst({ where: { orgId, id: r.vendorId! } })) : null;

  return (
    <AppScaffold title={r.code} backHref="/requests" width="max-w-none">
      <div className="flex flex-col gap-4">
        {sp.created && <Notice tone="ok">{tx.raw("k134")}{st.next}</Notice>}
        {sp.edited && <Notice tone="ok">{tx.raw("k135")}</Notice>}
        {/* มือถือ: หัวเรื่อง → แผงอนุมัติ/จ่าย → รายละเอียด (ไม่ต้องเลื่อนผ่านประวัติก่อนถึงปุ่ม)
            จอ ≥1024: รายละเอียดคอลัมน์ซ้าย · ขั้นตอน + ปุ่มคอลัมน์ขวา */}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          {/* ───────── ซ้าย: ข้อมูล ───────── */}
          <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
            <section className="order-1 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <KindChip kind={r.kind} en={en} />
                    <StatusChip info={st} />
                  </div>
                  <h1 className="mt-1.5 text-lg font-bold text-(--ink)">{r.title}</h1>
                  <div className="text-xs text-(--ink-soft)">{r.code} · {meta.label}</div>
                </div>
                <div className="sm:text-right">
                  <div className="text-xs text-(--ink-soft)">{r.kind === "contractor" ? (r.whtBorne ? tx.raw("k136") : tx.raw("k137")) : tx.raw("k138")}</div>
                  {unlinked ? (
                    r.netAmount > 0 ? (
                      <div>
                        <div className="text-2xl font-bold tabular-nums text-(--ink)">{baht(r.netAmount)}</div>
                        <div className="text-xs font-medium text-amber-700">{unlinkedStaff ? tx.raw("k139") : tx.raw("k140")}</div>
                      </div>
                    ) : (
                      <div className="text-sm font-medium text-amber-700">{tx.raw("k141")}</div>
                    )
                  ) : payHidden ? (
                    <div className="max-w-[14rem] text-sm font-medium text-(--ink-soft)">{tx.raw("k142")}{ceoText(HIDDEN_PAY_LABEL, ceo)}</div>
                  ) : (
                    <div className="text-2xl font-bold tabular-nums text-(--ink)">{baht(r.netAmount)}</div>
                  )}
                </div>
              </div>
              <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                <div><dt className="text-xs text-(--ink-soft)">{tx.raw("k143")}</dt><dd className="font-medium text-(--ink)">{r.beneficiaryName} <span className="font-normal text-(--ink-soft)">({beneficiaryLabel(r)})</span>{(unlinked || unlinkedPerson) && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900">{tx.raw("k144")}</span>}</dd></div>
                <div><dt className="text-xs text-(--ink-soft)">{tx.raw("k145")}</dt><dd className="text-(--ink)">{r.createdByName} · {thaiDateTime(r.createdAt, en)}</dd></div>
                <div><dt className="text-xs text-(--ink-soft)">{r.kind === "ot" ? tx.raw("k146") : r.kind === "advance" ? tx.raw("k147") : tx.raw("k148")}</dt><dd className="text-(--ink)">{thaiDate(r.workDate, en)}{r.kind === "ot" && r.otMinutes ? ` · ${r.otStart}–${r.otEnd} (${hoursText(r.otMinutes, en)})` : ""}</dd></div>
                {r.category && <div><dt className="text-xs text-(--ink-soft)">{tx.raw("k149")}</dt><dd className="text-(--ink)">{r.category}</dd></div>}
                {r.limitRuleId && (
                  <div>
                    <dt className="text-xs text-(--ink-soft)">{tx.raw("k150")}</dt>
                    <dd><span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">{tx.raw("k151")}{limitRule?.name ?? "—"}”</span></dd>
                  </div>
                )}
                {(r.noReceipt || r.clearNoReceipt) && (
                  <div><dt className="text-xs text-(--ink-soft)">{tx.raw("k152")}</dt><dd><span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{tx.raw("k153")}</span></dd></div>
                )}
                {(r.propertyName || r.workOrderCode) && (
                  <div>
                    <dt className="text-xs text-(--ink-soft)">{tx.raw("k154")}</dt>
                    <dd className="text-(--ink)">
                      {r.propertyName ?? "—"}
                      {r.workOrderId && (
                        <>
                          {" · "}
                          <Link href={`/maintenance/work-orders/${r.workOrderId}`} className="font-medium text-(--app-strong) hover:underline">{r.workOrderCode}</Link>
                        </>
                      )}
                    </dd>
                  </div>
                )}
              </dl>
              {shown.detail && <p className="mt-3 whitespace-pre-line rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">{shown.detail}</p>}
            </section>

            {/* ตัวเลข */}
            <section className="order-3 flex flex-col gap-2 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:p-5">
              <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k155")}</h2>
              {r.kind === "ot" && payHidden && (
                <>
                  <div className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">
                    {hoursText(r.otMinutes ?? 0, en)}{r.otRateLabel === FLAT_OT_RATE.label ? "" : ` × ${r.otPercent}%`} ({r.otRateLabel})
                    <div className="text-xs text-(--ink-soft)">{tx.raw("k156")}{ceoText(HIDDEN_PAY_LABEL, ceo)}{tx.raw("k157")}</div>
                  </div>
                  {scanNote && <Notice tone={scanNote.tone}>{scanNote.text}</Notice>}
                </>
              )}
              {r.kind === "ot" && !payHidden && unlinked && (
                r.netAmount > 0 ? (
                  <>
                    <div className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">
                      {r.otBase && r.otBaseKind === "daily"
                        ? <>{tx.raw("k158")}{baht(r.otBase)}{tx.raw("k159")}{r.otDayHours ?? 8} = {baht(round2(r.otBase / (r.otDayHours ?? 8)))}{tx.raw("k160")}{multText(r.otPercent ?? 150).slice(1)}{tx.raw("k161")}{hoursText(r.otMinutes ?? 0, en)}</>
                        : <>{tx.raw("k162")}{hoursText(r.otMinutes ?? 0, en)}</>}
                      <div className="text-xs text-(--ink-soft)">{r.otRateLabel}</div>
                    </div>
                    <MoneyRow strong label={tx.raw("k163")} value={r.netAmount} />
                  </>
                ) : (
                  <div className="text-sm text-amber-700">{tx.raw("k164")}{hoursText(r.otMinutes ?? 0, en)}{!unlinkedStaff && (r.otRateLabel ?? "").includes("เลือกในใบ") ? ` · ${r.otRateLabel}` : ""}</div>
                )
              )}
              {r.kind === "ot" && !payHidden && !unlinked && (
                <>
                  {r.otBaseKind === "manual" ? (
                    r.netAmount > 0 ? (
                      <div className="text-sm text-(--ink-soft)">{r.beneficiaryKind === "worker" ? tx.raw("k165") : tx.raw("k166")}{tx.raw("k167")}{hoursText(r.otMinutes ?? 0, en)}{r.otRateLabel ? <div className="text-xs">{r.otRateLabel}</div> : null}</div>
                    ) : (
                      <div className="text-sm text-amber-700">{tx.raw("k168")}{hoursText(r.otMinutes ?? 0, en)}</div>
                    )
                  ) : r.otBase ? (
                    <div className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">
                      {r.otBaseKind === "monthly" ? tx("k169", { p0: String(baht(r.otBase)) }) : tx("k170", { p0: String(baht(r.otBase)), p1: String(r.otDayHours ?? 8) })} = {baht(round2(r.otBaseKind === "monthly" ? r.otBase / 240 : r.otBase / (r.otDayHours ?? 8)))}{tx.raw("k171")}{r.otRateLabel === FLAT_OT_RATE.label ? "" : r.otBaseKind === "daily" ? tx("k172", { p0: String(multText(r.otPercent ?? 150).slice(1)) }) : ` × ${r.otPercent}%`} × {hoursText(r.otMinutes ?? 0, en)}
                      <div className="text-xs text-(--ink-soft)">{r.otRateLabel}{tx.raw("k173")}</div>
                    </div>
                  ) : (
                    <div className="text-sm text-amber-700">{tx.raw("k174")}</div>
                  )}
                  <MoneyRow strong label={tx.raw("k175")} value={r.netAmount} />
                  {scanNote && <Notice tone={scanNote.tone}>{scanNote.text}</Notice>}
                </>
              )}
              {r.kind === "expense" && (
                <>
                  {r.lines.length > 0 ? r.lines.map((l, i) => <MoneyRow key={i} label={l.propertyName ? `${l.item} · ${l.propertyName}` : l.item} value={l.amount} />) : <MoneyRow label={r.title} value={r.amount} />}
                  <MoneyRow strong label={tx.raw("k176")} value={r.amount} />
                  {r.lines.some((l) => l.propertyName) && (
                    <div className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-xs text-(--ink-soft)">{tx.raw("k177")}{amountsByProperty(r.lines, { id: r.propertyId, name: r.propertyName }).map((x) => `${x.name} ${baht(x.amount)}`).join(" · ")}
                    </div>
                  )}
                  {mismatch && <Notice tone="warn">{mismatch}</Notice>}
                  {r.noReceipt && <NoReceiptCard nr={r.noReceipt} />}
                </>
              )}
              {r.kind === "advance" && (
                <>
                  <MoneyRow strong label={tx.raw("k178")} value={r.amount} />
                  <div className="text-xs text-(--ink-soft)">{!r.beneficiaryUserId ? tx.raw("k179") : r.beneficiaryKind === "worker" ? tx.raw("k180") : tx.raw("k181")}</div>
                </>
              )}
              {r.kind === "cash_advance" && (
                <>
                  <MoneyRow label={tx.raw("k182")} value={r.amount} />
                  {r.paidTotal > 0 && <MoneyRow label={tx.raw("k183")} value={r.paidTotal} />}
                  {r.clearSpent !== null && <MoneyRow label={tx.raw("k184")} value={r.clearSpent} minus />}
                  {r.clearReturned !== null && r.clearReturned > 0 && <MoneyRow label={tx.raw("k185")} value={r.clearReturned} minus />}
                  {r.clearSpent !== null && (() => {
                    const diff = round2(r.paidTotal - (r.clearSpent ?? 0) - (r.clearReturned ?? 0));
                    return <MoneyRow strong label={diff > 0.005 ? tx.raw("k186") : diff < -0.005 ? tx.raw("k187") : tx.raw("k188")} value={Math.abs(diff)} />;
                  })()}
                  {r.clearNote && <div className="text-xs text-(--ink-soft)">{tx.raw("k189")}{r.clearNote}</div>}
                  {r.clearNoReceipt && <NoReceiptCard nr={r.clearNoReceipt} />}
                </>
              )}
              {borne && (
                <>
                  <Notice tone="warn">{tx.raw("k190")}{r.whtPercent}{tx.raw("k191")}{baht(borne.tax)}{tx.raw("k192")}</Notice>
                  <MoneyRow label={tx.raw("k193")} value={borne.paidBase} />
                  {borne.vat > 0 && <MoneyRow label={`VAT ${r.vatPercent}%`} value={borne.vat} />}
                  <MoneyRow strong label={tx.raw("k194")} value={borne.paid} />
                  <MoneyRow label={tx("k195", { p0: String(r.whtPercent) })} hint={tx("k196", { p0: String(baht(borne.paidBase)), p1: String(r.whtPercent), p2: String(100 - r.whtPercent), p3: String(baht(borne.income)) })} value={borne.tax} />
                  <MoneyRow label={tx.raw("k197")} value={borne.cost} />
                  {vendor && (
                    <div className="mt-1 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-xs text-(--ink-soft)">
                      {vendor.name}{vendor.taxId ? tx("k198", { p0: String(vendor.taxId) }) : tx.raw("k199")}
                    </div>
                  )}
                </>
              )}
              {breakdown && (
                <>
                  <MoneyRow label={tx.raw("k200")} value={breakdown.base} />
                  {breakdown.vat > 0 && <MoneyRow label={`VAT ${breakdown.vatPercent}%`} value={breakdown.vat} />}
                  <MoneyRow label={tx.raw("k201")} value={breakdown.gross} />
                  {breakdown.wht > 0 && <MoneyRow label={tx("k202", { p0: String(breakdown.whtPercent) })} hint={tx.raw("k203")} value={breakdown.wht} minus />}
                  <MoneyRow strong label={tx.raw("k204")} value={breakdown.net} />
                  {vendor && (
                    <div className="mt-1 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-xs text-(--ink-soft)">
                      {vendor.name}{vendor.taxId ? tx("k205", { p0: String(vendor.taxId) }) : tx.raw("k206")}
                      {vendor.bankAccount ? ` · ${vendor.bankName} ${vendor.bankAccount} (${vendor.accountName || vendor.name})` : ""}
                    </div>
                  )}
                </>
              )}
            </section>

            {/* หลักฐาน */}
            {r.attachments.length > 0 && (
              <section className="order-3 flex flex-col gap-4 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:p-5">
                <Files title={tx.raw("k207")} files={receipts} flagsFor={flagsFor} />
                <Files title={tx.raw("k208")} files={r.attachments.filter((a) => a.role === "evidence")} flagsFor={(a) => (dups.get(a.sha256) ? [{ level: "warn", text: tx("k209", { p0: String(dups.get(a.sha256)) }) }] : [])} />
                <Files title={tx.raw("k210")} files={r.attachments.filter((a) => a.role === "clearing")} flagsFor={(a) => receiptFlags(a, { claimDate: r.workDate, today, maxAgeDays: settings.receiptMaxAgeDays, duplicateOf: dups.get(a.sha256) ?? null }).filter((f) => !f.text.startsWith("วันที่บนใบเสร็จ") || f.level === "block")} />
              </section>
            )}

            {/* การจ่าย */}
            {r.payments.length > 0 && (
              <section className="order-3 flex flex-col gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:p-5">
                <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k211")}</h2>
                {shown.payments.map((p) => (
                  <div key={p.id} className={`rounded-(--radius) border border-(--line) p-3 ${p.voided ? "opacity-60" : ""}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="text-sm">
                        <span className={`font-bold tabular-nums ${p.voided ? "line-through" : ""}`}>{payHidden ? "฿•••" : baht(p.amount)}</span> · {methodLabel(p.method, en)}
                        {p.payrollPeriod ? tx("k212", { p0: String(p.payrollPeriod) }) : ""}
                        {p.pettyHolderId ? ` (${holders.find((h) => h.userId === p.pettyHolderId)?.name ?? ""})` : ""}
                        {p.companyAccountLabel ? <span className="block text-xs text-(--ink-soft)">{tx.raw("k213")}{p.companyAccountLabel}</span> : null}
                      </div>
                      <div className="text-xs text-(--ink-soft)">{thaiDate(p.paidOn, en)}{tx.raw("k214")}{p.byName}</div>
                    </div>
                    {p.note && <div className="mt-1 text-xs text-(--ink-soft)">{p.note}</div>}
                    {p.voided && <div className="mt-1 text-xs font-medium text-red-700">{tx.raw("k215")}{p.voided.byName} · {p.voided.reason}</div>}
                    {p.slips.length > 0 && <div className="mt-2"><Files title={tx.raw("k216")} files={p.slips} /></div>}
                    {!p.voided && p.method !== "worker_ledger" && (viewer.canPay || p.byUserId === session.userId) && <div className="mt-2"><VoidPaymentButton paymentId={p.id} /></div>}
                  </div>
                ))}
              </section>
            )}

            {/* คืนเงินยืม — คนที่ยังไม่มีในระบบ */}
            {borrowOwed > 0 && (
              <section className="order-3 flex flex-col gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k217")}</h2>
                  <span className={`text-sm font-semibold tabular-nums ${borrowLeft > 0 ? "text-amber-800" : "text-(--ink)"}`}>{borrowLeft > 0 ? tx("k218", { p0: String(baht(borrowLeft)), p1: String(baht(borrowOwed)) }) : tx("k219", { p0: String(baht(borrowOwed)) })}</span>
                </div>
                <p className="text-xs text-(--ink-soft)">{r.beneficiaryName}{tx.raw("k220")}</p>
                <RepaymentList items={repayments} canVoid={viewer.canPay} />
                {viewer.canPay && borrowLeft > 0 && <RepayForm requestId={r.id} left={borrowLeft} today={today} />}
                <Link href={`/requests/people?p=${encodeURIComponent(personKeyOf(r))}`} className="text-xs text-(--app-strong) hover:underline">{tx.raw("k221")}{r.beneficiaryName}</Link>
              </section>
            )}

            {/* ประวัติ */}
            <section className="order-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:p-5">
              <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k222")}</h2>
              <ol className="mt-2 flex flex-col gap-2">
                {events.map((e) => (
                  <li key={e.id} className="text-xs">
                    <span className="text-(--ink-soft)">{thaiDateTime(e.at.toISOString(), en)} · {e.byName}</span>
                    <div className="text-sm text-(--ink)">{payHidden ? hideBaht(e.summary) : e.summary}</div>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          {/* ───────── ขวา: ขั้นตอน + ปุ่ม ───────── */}
          <aside className="order-2 flex min-w-0 flex-col gap-3 lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1">
            {canSetAmount && !canSetWorker && (
              <SetOtAmountPanel
                id={r.id}
                minutes={r.otMinutes ?? 0}
                current={r.netAmount > 0 ? r.netAmount : null}
                worker={unlinked && !unlinkedStaff ? { wage: r.otBaseKind === "daily" ? r.otBase : null, pct: r.otPercent ?? (await workerCompanyOtPercent(orgId)), roundBaht: settings.otRoundBaht, dayHours: r.otDayHours ?? 8 } : null}
              />
            )}
            {otEdit?.show && <EditStaffOtAmountPanel id={r.id} current={r.netAmount} canEdit={otEdit.canEdit} reason={otEdit.reason} />}
            {canSetWorker && <WorkerOtAmountPanel id={r.id} system={workerSystem} current={{ manual: r.otBaseKind === "manual", amount: r.netAmount, pct: r.otBaseKind === "daily" ? r.otPercent : null, dayHours: r.otBaseKind === "daily" && r.otBase ? (r.otDayHours ?? 8) : null }} />}
            {canLink && <LinkWorkerPanel id={r.id} typedName={r.beneficiaryName} workers={linkWorkers} optional />}
            {canLinkPerson && <LinkPersonPanel id={r.id} typedName={r.beneficiaryName} typedKind={r.beneficiaryKind === "worker" ? "worker" : "staff"} people={linkPeople} paid={r.paidTotal > 0} />}
            {noAccount && r.status === "pending" && r.netAmount > 0 && canDecide(r, viewer) && (
              <Notice tone="warn">
                <b>{r.beneficiaryName}</b>{tx.raw("k223")}</Notice>
            )}
            {canDecide(r, viewer) && (
              <DecidePanel id={r.id} version={r.updatedAt} level={r.approverLevel} isOt={r.kind === "ot"} forwardsToCeo={r.approverLevel === "hr" && r.needCeo && !viewer.canApproveCeo} firstBy={r.firstDecidedByName} />
            )}
            {canPayHere && (
              <PayPanel
                id={r.id}
                outstanding={outstanding}
                methods={methods}
                holders={payHolders}
                myUserId={session.userId}
                today={today}
                payrollPeriod={period}
                title={r.kind === "cash_advance" && r.clearedAt ? tx.raw("k224") : tx.raw("k225")}
                noPhotoOk={settings.cashConfirmMode && r.beneficiaryKind === "staff" && !!r.beneficiaryUserId}
                companyAccounts={settings.companyAccounts}
                needCompanyAccount={settings.whtCompanyOnly && r.whtAmount > 0.005 && !r.whtBorne}
              />
            )}
            {r.kind === "cash_advance" && r.status === "paid" && !r.clearStatus && (isBeneficiary || r.createdBy === session.userId) && (
              <ClearingSubmit id={r.id} paid={r.paidTotal} dueDate={r.clearDueDate ?? null} today={today} maxAgeDays={settings.receiptMaxAgeDays} noReceiptMax={settings.noReceiptMax} title={r.title} />
            )}
            {r.kind === "cash_advance" && r.clearStatus === "submitted" && holderChange && !viewer.canPay && (
              <HolderChangeButton id={r.id} returned={r.clearReturned ?? 0} spent={r.clearSpent ?? 0} />
            )}
            {r.kind === "cash_advance" && r.clearStatus === "submitted" && viewer.canPay && !isBeneficiary && (
              <>
                {clearMatch && settings.autoCloseClear && <Notice tone="ok">{tx.raw("k226")}{r.clearNoReceipt ? tx.raw("k227") : ""}{tx.raw("k228")}</Notice>}
                <ClearingConfirm id={r.id} paid={r.paidTotal} spent={r.clearSpent ?? 0} returned={r.clearReturned ?? 0} holders={holders} worker={r.beneficiaryKind === "worker"} />
              </>
            )}
            {r.kind === "contractor" && r.whtAmount > 0 && r.paidTotal > 0 && (viewer.canPay || viewer.canViewAll) && (
              <a href={`/requests/wht-cert/${r.id}`} target="_blank" rel="noopener" className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-(--radius) border border-(--line) bg-(--bg) text-sm font-semibold text-(--ink) hover:bg-(--bg-soft)">{tx.raw("k229")}</a>
            )}
            {(r.kind === "expense" || r.kind === "cash_advance") && (r.createdBy === session.userId || isBeneficiary) && r.status !== "pending" && (
              <Link href={`/requests/new?from=${r.id}`} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-(--radius) border border-(--line) bg-(--bg) text-sm font-semibold text-(--ink) hover:bg-(--bg-soft)">{tx.raw("k230")}</Link>
            )}
            {isBeneficiary && r.paidTotal > 0 && !r.receivedAt && r.payments.some((p) => !p.voided && p.method !== "payroll" && p.method !== "worker_ledger") && (
              <ConfirmReceivedButton id={r.id} amount={r.paidTotal} />
            )}
            <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
              <h2 className="mb-3 text-sm font-bold text-(--ink)">{tx.raw("k231")}</h2>
              <Steps steps={steps} />
              <p className="mt-3 border-t border-(--line) pt-2 text-xs text-(--ink-soft)">{tx.raw("k232")}{steps.find((x) => x.state === "now")?.title ?? st.next}</p>
            </section>
            {r.status === "pending" && !r.firstDecidedAt && r.createdBy === session.userId && !unlinked && (
              <Link href={`/requests/${r.id}/edit`} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-(--radius) border border-(--line) bg-(--bg) text-sm font-semibold text-(--ink) hover:bg-(--bg-soft)">
                <Pencil className="h-4 w-4" aria-hidden="true" />{tx.raw("k233")}</Link>
            )}
            {canCancel && <CancelButton id={r.id} label={r.status === "pending" ? tx.raw("k234") : tx.raw("k235")} />}
          </aside>
        </div>
      </div>
    </AppScaffold>
  );
}

