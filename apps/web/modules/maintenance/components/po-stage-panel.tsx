"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CalendarClock, ClipboardCheck, Pencil } from "lucide-react";
import { toast } from "sonner";
import { todayBangkok } from "@/modules/maintenance/lib/no-past-date";
import { useCeoTitle } from "@/lib/ceo-title-client";
import { Button } from "@smartboss/ui/components/button";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { cancelPoDueAction, decidePoDueAction, editPoDueAction, inspectPoAction, requestPoDueAction } from "@/app/(shell)/maintenance/purchase-orders/actions";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import { errorText } from "@/lib/error-text";

const addDay = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** "2026-12-10" → "10 ธ.ค. 2569" */
function fmtDay(ymd: string, en = false): string {
  return new Date(`${ymd}T12:00:00+07:00`).toLocaleDateString(en ? "en-GB" : "th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
}

/**
 * กำหนดส่งของขั้นนี้ (ผู้ใช้ 7/12/2569 "ครบวงจรแบบงาน") — ปุ่ม/กติกาเหมือนใบงานทุกจุด (ผู้ใช้ 13/12/2569)
 * Boss / คนเปิด PR: "แก้กำหนดส่ง" ได้เลย (ไม่ก่อนวันนี้) + อนุมัติ/ไม่อนุมัติคำขอ (ไม่อนุมัติต้องใส่เหตุผล)
 * คนที่รับผิดชอบใบ: "ขอเลื่อนกำหนดส่ง" (ต้องหลังกำหนดเดิม + เหตุผล) · ยกเลิกคำขอของตัวเองได้ · ระหว่างรอยังหักตามกำหนดเดิม
 */
export function PoDuePanel({
  id,
  stageLabel,
  dueDay,
  overdue,
  extended,
  request,
  canEdit,
  canRequest,
  canDecide,
  myId,
  history,
}: {
  id: string;
  stageLabel: string;
  dueDay: string;
  overdue: boolean;
  extended: boolean;
  request: { date: string; from: string | null; reason: string; by: string; byName: string } | null;
  canEdit: boolean;
  canRequest: boolean;
  canDecide: boolean;
  myId: string;
  history: { status: "approved" | "rejected"; byName: string; from: string | null; to: string; decidedByName: string; note: string | null }[];
}) {
  const tx = useHrUiTx();
  const ceo = useCeoTitle();
  const today = todayBangkok();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDate, setEditDate] = useState(dueDay < today ? today : dueDay);
  const [editReason, setEditReason] = useState("");
  const [date, setDate] = useState(addDay(dueDay, 3));
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error ?? tx.raw("k370"));
      else {
        toast.success(ok);
        after?.();
      }
    });
  const myRequest = !!request && request.by === myId;
  const btn = "inline-flex w-max items-center gap-1.5 rounded-lg border border-(--line) bg-white px-3 py-1.5 text-[13px] font-semibold text-(--ink) hover:bg-(--bg-soft)";

  return (
    <div className="mb-4 grid gap-2 rounded-(--radius) border border-(--line) bg-white p-4" data-testid="po-due-panel">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <CalendarClock className="h-4 w-4 text-(--ink-soft)" />
        <p className="text-sm text-(--ink)">{tx.raw("k371")}<b>{stageLabel}</b>{tx.raw("k372")}{" "}
          <b className={overdue ? "text-[#b91c1c]" : ""}>{fmtDay(dueDay, tx.en)}</b>
          {overdue && <span className="text-[#b91c1c]">{tx.raw("k373")}</span>}
          {extended && <span className="text-(--ink-soft)">{tx.raw("k374")}</span>}
        </p>
      </div>

      {canEdit && !editing && (
        <button type="button" onClick={() => setEditing(true)} className={btn} data-testid="po-due-edit-open">
          <Pencil className="h-4 w-4" />{tx.raw("k375")}</button>
      )}

      {editing && (
        <div className="grid gap-2 rounded-xl border border-(--line) bg-(--bg-soft) p-3" data-testid="po-due-edit-form">
          <b className="text-[13.5px]">{tx.raw("k376")}</b>
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">{tx.raw("k377")}<FormDateField value={editDate} minDate={today} onChange={(v) => v && setEditDate(v)} className="text-(--ink)" />
          </label>
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">{tx.raw("k378")}<textarea value={editReason} onChange={(e) => setEditReason(e.target.value)} rows={2} data-testid="po-due-edit-reason"
              className="w-full rounded-lg border border-(--line) bg-white px-2.5 py-1.5 text-base text-(--ink) sm:text-sm" />
          </label>
          {request && <p className="m-0 text-[12px] text-amber-800">{tx.raw("k379")}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="rounded-lg px-3 py-1.5 text-[13px] text-(--ink-soft)" onClick={() => setEditing(false)}>{tx.raw("k8")}</button>
            <button type="button" disabled={pending || editDate < today || (editDate === dueDay && !request)} data-testid="po-due-edit-save"
              className="rounded-lg bg-[#2E7D32] px-4 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50"
              onClick={() => run(() => editPoDueAction({ id, date: editDate, reason: editReason }), tx("k380", { p0: String(fmtDay(editDate, tx.en)) }), () => { setEditing(false); setEditReason(""); })}>{tx.raw("k156")}</button>
          </div>
        </div>
      )}

      {canRequest && !canEdit && !myRequest && !open && (
        <button type="button" onClick={() => setOpen(true)} className={btn} data-testid="po-due-request-open">
          <CalendarClock className="h-4 w-4" />{tx.raw("k381")}</button>
      )}

      {open && (
        <div className="grid gap-2 rounded-xl border border-(--line) bg-(--bg-soft) p-3" data-testid="po-due-request-form">
          <b className="text-[13.5px]">{tx.raw("k382")}</b>
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">{tx.raw("k383")}{fmtDay(dueDay, tx.en)})
            <FormDateField value={date} minDate={addDay(dueDay, 1)} onChange={(v) => v && setDate(v)} className="text-(--ink)" />
          </label>
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">{tx.raw("k384")}<textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} data-testid="po-due-reason"
              className="w-full rounded-lg border border-(--line) bg-white px-2.5 py-1.5 text-base text-(--ink) sm:text-sm" />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="rounded-lg px-3 py-1.5 text-[13px] text-(--ink-soft)" onClick={() => setOpen(false)}>{tx.raw("k8")}</button>
            <button type="button" disabled={pending || !reason.trim() || date <= dueDay} data-testid="po-due-submit"
              className="rounded-lg bg-[#2E7D32] px-4 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50"
              onClick={() => run(() => requestPoDueAction({ id, date, reason }), tx("k385", { p0: String(ceo) }), () => { setOpen(false); setReason(""); })}>{tx.raw("k386")}</button>
          </div>
        </div>
      )}

      {request && (
        <div className="grid gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[13px]" data-testid="po-due-request-box">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[11.5px] font-bold text-amber-900">{tx.raw("k387")}</span>
            <span><b>{request.byName}</b>{tx.raw("k388")}{fmtDay(request.from ?? dueDay, tx.en)} → <b>{fmtDay(request.date, tx.en)}</b></span>
          </div>
          <p className="m-0 text-(--ink)">{tx.raw("k389")}{request.reason}</p>
          {canDecide && (
            <div className="grid gap-2">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx.raw("k390")} data-testid="po-due-note"
                className="w-full rounded-lg border border-(--line) bg-white px-2.5 py-1.5 text-base text-(--ink) sm:text-sm" />
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" disabled={pending || !note.trim()} title={note.trim() ? undefined : tx.raw("k391")} data-testid="po-due-reject"
                  className="pointer-coarse:min-h-11 rounded-lg border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-700 disabled:opacity-50"
                  onClick={() => run(() => decidePoDueAction({ id, approve: false, note }), tx.raw("k392"), () => setNote(""))}>{tx.raw("k65")}</button>
                <button type="button" disabled={pending} data-testid="po-due-approve"
                  className="pointer-coarse:min-h-11 rounded-lg bg-[#2E7D32] px-4 py-1.5 font-semibold text-white disabled:opacity-50"
                  onClick={() => run(() => decidePoDueAction({ id, approve: true, note }), tx("k393", { p0: String(fmtDay(request.date, tx.en)) }), () => setNote(""))}>{tx.raw("k64")}</button>
              </div>
            </div>
          )}
          {myRequest && (
            <button type="button" disabled={pending} data-testid="po-due-cancel" className="justify-self-end rounded-lg px-2 py-1 text-[12.5px] text-(--ink-soft) hover:underline"
              onClick={() => run(() => cancelPoDueAction({ id }), tx.raw("k394"))}>{tx.raw("k395")}</button>
          )}
          {!canDecide && !myRequest && <span className="text-[12px] text-(--ink-soft)">{tx.raw("k396")}{ceo}{tx.raw("k397")}</span>}
          {myRequest && <span className="text-[12px] text-(--ink-soft)">{tx.raw("k398")}</span>}
        </div>
      )}

      {history.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 text-[12.5px] text-(--ink-soft)" data-testid="po-due-history">
          <span className={r.status === "approved" ? "rounded-full bg-green-100 px-2 py-0.5 font-bold text-green-800" : "rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-700"}>
            {r.status === "approved" ? tx.raw("k210") : tx.raw("k65")}
          </span>
          <span>{r.byName}{tx.raw("k399")}{r.from ? `${fmtDay(r.from, tx.en)} → ` : ""}{fmtDay(r.to, tx.en)}{tx.raw("k400")}{r.decidedByName}{r.note ? ` · ${r.note}` : ""}</span>
        </div>
      ))}
    </div>
  );
}

/** ตรวจรับของ (สวิตช์ตรวจรับของเปิด) — คนเปิด PR กดผ่าน/ไม่ผ่าน · ไม่ผ่านแล้วเปิดคืนของต่อได้ */
export function PoInspectPanel({
  id,
  status,
  canInspect,
  result,
}: {
  id: string;
  status: "pending" | "passed" | "failed";
  canInspect: boolean;
  result: { byName: string; at: string; note: string | null } | null;
}) {
  const tx = useHrUiTx();
  const [failing, setFailing] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (pass: boolean) =>
    start(async () => {
      setError(null);
      const r = await inspectPoAction({ id, pass, note });
      if (!r.ok) setError(r.error ?? tx.raw("k370"));
    });

  const tone =
    status === "passed"
      ? { bg: "#e7f4ec", fg: "#166534", text: tx.raw("k401") }
      : status === "failed"
        ? { bg: "#fdecea", fg: "#b42318", text: tx.raw("k402") }
        : { bg: "#e6f6f4", fg: "#0f5f58", text: tx.raw("k403") };

  return (
    <div className="mb-4 rounded-(--radius) border border-(--line) p-4" style={{ background: tone.bg, color: tone.fg }} data-testid="po-inspect-panel">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <ClipboardCheck className="h-4 w-4" /> {tone.text}
      </p>
      {result && (
        <p className="mt-1 text-[13px]">
          {result.byName} · {result.at}
          {result.note ? ` · ${result.note}` : ""}
        </p>
      )}
      {status === "failed" && (
        <Link href={`/maintenance/purchase-orders/returns/new?poId=${id}`} className="mt-2 inline-block text-sm font-semibold underline">{tx.raw("k404")}</Link>
      )}
      {status === "pending" &&
        (canInspect ? (
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-[13px]">{tx.raw("k405")}</p>
            {failing && (
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder={tx.raw("k406")}
                className="w-full rounded-md border border-(--line) bg-white px-3 py-2 text-sm text-(--ink)"
                data-testid="po-inspect-note"
              />
            )}
            <div className="flex gap-2">
              {!failing && (
                <Button type="button" size="sm" disabled={pending} onClick={() => run(true)} data-testid="po-inspect-pass">{tx.raw("k407")}</Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => (failing ? run(false) : setFailing(true))}
                data-testid="po-inspect-fail"
              >
                {failing ? tx.raw("k408") : tx.raw("k409")}
              </Button>
              {failing && (
                <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setFailing(false)}>{tx.raw("k8")}</Button>
              )}
            </div>
          </div>
        ) : (
          <p className="mt-1 text-[13px]">{tx.raw("k410")}</p>
        ))}
      {error && <p className="mt-2 text-sm text-[#b91c1c]">{errorText(error)}</p>}
    </div>
  );
}
