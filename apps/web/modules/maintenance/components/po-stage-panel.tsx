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

const addDay = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** "2026-12-10" → "10 ธ.ค. 2569" */
function fmtDay(ymd: string): string {
  return new Date(`${ymd}T12:00:00+07:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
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
      if (!r.ok) toast.error(r.error ?? "บันทึกไม่สำเร็จ");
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
        <p className="text-sm text-(--ink)">
          ขั้น <b>{stageLabel}</b> ต้องเสร็จภายใน{" "}
          <b className={overdue ? "text-[#b91c1c]" : ""}>{fmtDay(dueDay)}</b>
          {overdue && <span className="text-[#b91c1c]"> (เลยกำหนดแล้ว)</span>}
          {extended && <span className="text-(--ink-soft)"> · เลื่อนแล้ว</span>}
        </p>
      </div>

      {canEdit && !editing && (
        <button type="button" onClick={() => setEditing(true)} className={btn} data-testid="po-due-edit-open">
          <Pencil className="h-4 w-4" /> แก้กำหนดส่ง
        </button>
      )}

      {editing && (
        <div className="grid gap-2 rounded-xl border border-(--line) bg-(--bg-soft) p-3" data-testid="po-due-edit-form">
          <b className="text-[13.5px]">แก้กำหนดส่ง</b>
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">
            กำหนดส่งใหม่ (ไม่ก่อนวันนี้)
            <FormDateField value={editDate} minDate={today} onChange={(v) => v && setEditDate(v)} className="text-(--ink)" />
          </label>
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">
            เหตุผล (ไม่บังคับ)
            <textarea value={editReason} onChange={(e) => setEditReason(e.target.value)} rows={2} data-testid="po-due-edit-reason"
              className="w-full rounded-lg border border-(--line) bg-white px-2.5 py-1.5 text-base text-(--ink) sm:text-sm" />
          </label>
          {request && <p className="m-0 text-[12px] text-amber-800">คำขอเลื่อนที่รออนุมัติอยู่จะถูกปิดไปด้วย</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="rounded-lg px-3 py-1.5 text-[13px] text-(--ink-soft)" onClick={() => setEditing(false)}>ยกเลิก</button>
            <button type="button" disabled={pending || editDate < today || (editDate === dueDay && !request)} data-testid="po-due-edit-save"
              className="rounded-lg bg-[#2E7D32] px-4 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50"
              onClick={() => run(() => editPoDueAction({ id, date: editDate, reason: editReason }), `แก้กำหนดส่งแล้ว · ${fmtDay(editDate)}`, () => { setEditing(false); setEditReason(""); })}>
              บันทึก
            </button>
          </div>
        </div>
      )}

      {canRequest && !canEdit && !myRequest && !open && (
        <button type="button" onClick={() => setOpen(true)} className={btn} data-testid="po-due-request-open">
          <CalendarClock className="h-4 w-4" /> ขอเลื่อนกำหนดส่ง
        </button>
      )}

      {open && (
        <div className="grid gap-2 rounded-xl border border-(--line) bg-(--bg-soft) p-3" data-testid="po-due-request-form">
          <b className="text-[13.5px]">ขอเลื่อนกำหนดส่ง</b>
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">
            กำหนดส่งใหม่ (ต้องหลัง {fmtDay(dueDay)})
            <FormDateField value={date} minDate={addDay(dueDay, 1)} onChange={(v) => v && setDate(v)} className="text-(--ink)" />
          </label>
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">
            เหตุผล (เช่น ร้านแจ้งของเข้าอีก 10 วัน)
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} data-testid="po-due-reason"
              className="w-full rounded-lg border border-(--line) bg-white px-2.5 py-1.5 text-base text-(--ink) sm:text-sm" />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="rounded-lg px-3 py-1.5 text-[13px] text-(--ink-soft)" onClick={() => setOpen(false)}>ยกเลิก</button>
            <button type="button" disabled={pending || !reason.trim() || date <= dueDay} data-testid="po-due-submit"
              className="rounded-lg bg-[#2E7D32] px-4 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50"
              onClick={() => run(() => requestPoDueAction({ id, date, reason }), `ส่งคำขอแล้ว · รอ ${ceo} / คนเปิด PR อนุมัติ`, () => { setOpen(false); setReason(""); })}>
              ส่งคำขอ
            </button>
          </div>
        </div>
      )}

      {request && (
        <div className="grid gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[13px]" data-testid="po-due-request-box">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[11.5px] font-bold text-amber-900">รออนุมัติ</span>
            <span><b>{request.byName}</b> ขอเลื่อน {fmtDay(request.from ?? dueDay)} → <b>{fmtDay(request.date)}</b></span>
          </div>
          <p className="m-0 text-(--ink)">เหตุผล: {request.reason}</p>
          {canDecide && (
            <div className="grid gap-2">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="เหตุผล (ไม่อนุมัติต้องใส่ · อนุมัติไม่บังคับ)" data-testid="po-due-note"
                className="w-full rounded-lg border border-(--line) bg-white px-2.5 py-1.5 text-base text-(--ink) sm:text-sm" />
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" disabled={pending || !note.trim()} title={note.trim() ? undefined : "ใส่เหตุผลก่อนกดไม่อนุมัติ"} data-testid="po-due-reject"
                  className="rounded-lg border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-700 disabled:opacity-50"
                  onClick={() => run(() => decidePoDueAction({ id, approve: false, note }), "ไม่อนุมัติแล้ว · แจ้งคนขอแล้ว", () => setNote(""))}>
                  ไม่อนุมัติ
                </button>
                <button type="button" disabled={pending} data-testid="po-due-approve"
                  className="rounded-lg bg-[#2E7D32] px-4 py-1.5 font-semibold text-white disabled:opacity-50"
                  onClick={() => run(() => decidePoDueAction({ id, approve: true, note }), `อนุมัติแล้ว · กำหนดส่งใหม่ ${fmtDay(request.date)}`, () => setNote(""))}>
                  อนุมัติ
                </button>
              </div>
            </div>
          )}
          {myRequest && (
            <button type="button" disabled={pending} data-testid="po-due-cancel" className="justify-self-end rounded-lg px-2 py-1 text-[12.5px] text-(--ink-soft) hover:underline"
              onClick={() => run(() => cancelPoDueAction({ id }), "ยกเลิกคำขอแล้ว")}>
              ยกเลิกคำขอ
            </button>
          )}
          {!canDecide && !myRequest && <span className="text-[12px] text-(--ink-soft)">รอ {ceo} หรือคนเปิด PR อนุมัติ · ระหว่างนี้กำหนดส่งเดิมยังมีผล</span>}
          {myRequest && <span className="text-[12px] text-(--ink-soft)">ระหว่างรออนุมัติ กำหนดส่งเดิมยังมีผล</span>}
        </div>
      )}

      {history.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 text-[12.5px] text-(--ink-soft)" data-testid="po-due-history">
          <span className={r.status === "approved" ? "rounded-full bg-green-100 px-2 py-0.5 font-bold text-green-800" : "rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-700"}>
            {r.status === "approved" ? "อนุมัติแล้ว" : "ไม่อนุมัติ"}
          </span>
          <span>{r.byName} ขอ {r.from ? `${fmtDay(r.from)} → ` : ""}{fmtDay(r.to)} · โดย {r.decidedByName}{r.note ? ` · ${r.note}` : ""}</span>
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
  const [failing, setFailing] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (pass: boolean) =>
    start(async () => {
      setError(null);
      const r = await inspectPoAction({ id, pass, note });
      if (!r.ok) setError(r.error ?? "บันทึกไม่สำเร็จ");
    });

  const tone =
    status === "passed"
      ? { bg: "#e7f4ec", fg: "#166534", text: "ตรวจรับของแล้ว: ผ่าน" }
      : status === "failed"
        ? { bg: "#fdecea", fg: "#b42318", text: "ตรวจรับของแล้ว: ไม่ผ่าน" }
        : { bg: "#e6f6f4", fg: "#0f5f58", text: "ของมาถึงแล้ว รอตรวจรับ" };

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
        <Link href={`/maintenance/purchase-orders/returns/new?poId=${id}`} className="mt-2 inline-block text-sm font-semibold underline">
          เปิดคืนของ / แจ้งของมีปัญหา
        </Link>
      )}
      {status === "pending" &&
        (canInspect ? (
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-[13px]">ตรวจว่าของครบ ตรงรุ่น และใช้ได้ แล้วกดผ่านหรือไม่ผ่าน</p>
            {failing && (
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder="ของมีปัญหาอะไร เช่น ได้มาไม่ครบ 2 ชิ้น"
                className="w-full rounded-md border border-(--line) bg-white px-3 py-2 text-sm text-(--ink)"
                data-testid="po-inspect-note"
              />
            )}
            <div className="flex gap-2">
              {!failing && (
                <Button type="button" size="sm" disabled={pending} onClick={() => run(true)} data-testid="po-inspect-pass">
                  ผ่าน
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => (failing ? run(false) : setFailing(true))}
                data-testid="po-inspect-fail"
              >
                {failing ? "ยืนยันไม่ผ่าน" : "ไม่ผ่าน"}
              </Button>
              {failing && (
                <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setFailing(false)}>
                  ยกเลิก
                </Button>
              )}
            </div>
          </div>
        ) : (
          <p className="mt-1 text-[13px]">รอคนเปิด PR ตรวจรับ</p>
        ))}
      {error && <p className="mt-2 text-sm text-[#b91c1c]">{error}</p>}
    </div>
  );
}
