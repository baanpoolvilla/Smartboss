"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CalendarClock, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { todayBangkok } from "@/modules/maintenance/lib/no-past-date";
import { expenseDaysLabel } from "@/modules/maintenance/lib/expense-deadline";
import {
  cancelExpenseExtensionAction,
  decideExpenseExtensionAction,
  requestExpenseExtensionAction,
} from "@/app/(shell)/maintenance/work-orders/expense-deadline-actions";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useLocale, useTranslations } from "next-intl";
export interface ExpenseRequestView {
  id: string;
  requestedBy: string;
  requestedByName: string;
  newDate: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  decidedByName: string | null;
  decisionNote: string | null;
}

/** YYYY-MM-DD → "18 ต.ค. 2569" */
function th(ymd: string, en: boolean): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString(en ? "en-GB" : "th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
const addDay = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/**
 * กล่อง "รอบันทึกค่าใช้จ่าย" บนหน้าใบงาน — สิ้นสุดเมื่อไร เหลือกี่วัน ปุ่มบันทึก ขอเลื่อน (ผู้บันทึก) อนุมัติ (CEO)
 * ดู lib/expense-deadline.ts · ขอเลื่อนคนละเรื่องกับกำหนดส่งใบงาน (work-order-due-request.tsx)
 */
export function ExpenseDeadlineBox({
  workOrderId,
  dueDate,
  daysLeft,
  closedLabel,
  recordHref,
  canRequest,
  canDecide,
  myId,
  noDock,
  requests,
}: {
  workOrderId: string;
  /** YYYY-MM-DD เวลาไทย */
  dueDate: string;
  daysLeft: number;
  closedLabel: string;
  /** null = ไม่มีสิทธิ์บันทึก */
  recordHref: string | null;
  canRequest: boolean;
  canDecide: boolean;
  myId: string;
  /** ของค้างเก่า ไม่หักคะแนน */
  noDock: boolean;
  requests: ExpenseRequestView[];
}) {
  const tx = useTranslations("maint");
  const en = useLocale() === "en";
  const ceo = useCeoTitle();
  const [asking, setAsking] = useState(false);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, start] = useTransition();
  const pending = requests.find((r) => r.status === "pending");
  const latest = requests.find((r) => r.status === "approved" || r.status === "rejected");
  const late = daysLeft < 0;
  const today = todayBangkok();
  const minDate = addDay(dueDate > today ? dueDate : today, dueDate >= today ? 1 : 0);

  const run = (fn: () => Promise<{ error?: string }>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.error) toast.error(r.error);
      else {
        toast.success(ok);
        after?.();
      }
    });

  return (
    <div className={`mb-4 rounded-xl border p-4 ${late ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50"}`} data-testid="expense-deadline">
      <div className="flex flex-wrap items-start gap-3">
        <ReceiptText className={`mt-0.5 h-5 w-5 shrink-0 ${late ? "text-red-600" : "text-amber-700"}`} aria-hidden="true" />
        <div className="min-w-0 flex-1 basis-60">
          <p className="text-sm font-bold text-(--ink)">{tx.raw("m351")}</p>
          <p className="mt-0.5 text-sm text-(--ink)">{tx.raw("m352")}{closedLabel}{tx.raw("m353")}<b>{th(dueDate, en)}</b> ·{" "}
            <b className={late ? "text-red-600" : "text-amber-700"}>{expenseDaysLabel(daysLeft)}</b>
          </p>
          {noDock && <p className="mt-0.5 text-xs text-(--ink-soft)">{tx.raw("m354")}</p>}
          {!noDock && late && <p className="mt-0.5 text-xs text-red-700">{tx.raw("m355")}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canRequest && !pending && (
            <button type="button" onClick={() => setAsking((v) => !v)} className="inline-flex h-9 items-center gap-1.5 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm font-medium text-(--ink) hover:bg-(--bg-soft)">
              <CalendarClock className="h-4 w-4" />{tx.raw("m356")}</button>
          )}
          {recordHref && (
            <Link href={recordHref} className="inline-flex h-9 items-center gap-1.5 rounded-(--radius) bg-[#2E7D32] px-3 text-sm font-medium text-white hover:brightness-95">
              <ReceiptText className="h-4 w-4" />{tx.raw("m357")}</Link>
          )}
        </div>
      </div>

      {asking && canRequest && !pending && (
        <div className="mt-3 flex flex-col gap-2 rounded-(--radius) border border-(--line) bg-(--bg) p-3">
          <p className="text-xs text-(--ink-soft)">{tx.raw("m358")}{ceo}{tx.raw("m359")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-(--ink)">{tx.raw("m360")}</span>
            <FormDateField value={date} minDate={minDate} onChange={setDate} className="h-9 max-w-56 text-(--ink)" />
          </div>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={500}
            aria-label={tx.raw("m361")}
            placeholder={tx.raw("m362")}
            className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink)"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => requestExpenseExtensionAction(workOrderId, date, reason), tx("m363", { p0: String(ceo) }), () => { setAsking(false); setDate(""); setReason(""); })}
              className="h-9 rounded-(--radius) bg-[#0F766E] px-4 text-sm font-medium text-white hover:brightness-95 disabled:opacity-50"
            >{tx.raw("m331")}</button>
            <button type="button" onClick={() => setAsking(false)} className="h-9 rounded-(--radius) px-3 text-sm text-(--ink-soft) hover:bg-(--bg-soft)">{tx.raw("m19")}</button>
          </div>
        </div>
      )}

      {pending && (
        <div className="mt-3 rounded-(--radius) border border-(--line) bg-(--bg) p-3 text-sm text-(--ink)">
          <p>
            <b>{pending.requestedByName}</b>{tx.raw("m364")}<b>{th(pending.newDate, en)}</b>{tx.raw("m365")}{ceo}{tx.raw("m366")}</p>
          <p className="mt-0.5 text-(--ink-soft)">{tx.raw("m335")}{pending.reason}</p>
          {canDecide && pending.requestedBy !== myId && (
            <div className="mt-2 flex flex-col gap-2">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                aria-label={tx.raw("m367")}
                placeholder={tx.raw("m368")}
                className="h-9 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)"
              />
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => run(() => decideExpenseExtensionAction(pending.id, true, note), tx.raw("m347"), () => setNote(""))} className="h-9 pointer-coarse:min-h-11 rounded-(--radius) bg-[#2E7D32] px-4 text-sm font-medium text-white hover:brightness-95 disabled:opacity-50">{tx.raw("m342")}</button>
                <button type="button" disabled={busy} onClick={() => run(() => decideExpenseExtensionAction(pending.id, false, note), tx.raw("m369"), () => setNote(""))} className="h-9 pointer-coarse:min-h-11 rounded-(--radius) border border-red-300 px-4 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">{tx.raw("m340")}</button>
              </div>
            </div>
          )}
          {pending.requestedBy === myId && (
            <button type="button" disabled={busy} onClick={() => run(() => cancelExpenseExtensionAction(pending.id), tx.raw("m343"))} className="mt-2 text-xs text-(--ink-soft) underline disabled:opacity-50">{tx.raw("m344")}</button>
          )}
        </div>
      )}

      {!pending && latest && (
        <p className="mt-2 text-xs text-(--ink-soft)">
          {latest.status === "approved" ? tx.raw("m370") : tx.raw("m371")} {th(latest.newDate, en)}{tx.raw("m372")}{latest.decidedByName ?? "-"}
          {latest.decisionNote ? ` · ${latest.decisionNote}` : ""}
        </p>
      )}
    </div>
  );
}
