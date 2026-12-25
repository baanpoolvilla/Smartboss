"use client";

import { useState, useTransition } from "react";
import { CalendarClock, Pencil } from "lucide-react";
import { toast } from "sonner";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { todayBangkok } from "@/modules/maintenance/lib/no-past-date";
import {
  cancelDueRequestAction,
  decideDueRequestAction,
  editDueDateAction,
  requestDueDateAction,
} from "@/app/(shell)/maintenance/work-orders/due-request-actions";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useLocale, useTranslations } from "next-intl";
export interface DueRequestView {
  id: string;
  requestedBy: string;
  requestedByName: string;
  previousDate: string | null;
  newDate: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  decidedByName: string | null;
  decisionNote: string | null;
  createdAt: string;
  /** คนที่ดูอยู่อนุมัติคำขอนี้ได้ไหม (คำนวณที่ server) */
  canDecide: boolean;
  /** ใบกลุ่ม: ขอให้ใครบ้าง (ว่าง = คนขอคนเดียว) */
  forUserIds: string[];
}

/**
 * ใบกลุ่ม: เลื่อนให้ใคร — "ทั้งกลุ่ม" (กดทีเดียวเลื่อนทุกคน) หรือ "เลือกคน" (ติ๊กทีละคน)
 * แบบเดียวกับ DueTargetPicker ของงานบนบอร์ดงาน (ผู้ใช้ 10/11/2569 "ให้เหมือนของ task") · value null = ทั้งกลุ่ม
 */
function DueTargetPicker({ members, value, onChange, label }: { members: { id: string; name: string }[]; value: string[] | null; onChange: (v: string[] | null) => void; label: string }) {
  const tx = useTranslations("maint");
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${active ? "border-(--brand-navy) bg-(--brand-navy) text-white" : "border-(--line) bg-white text-(--ink) hover:bg-(--bg-soft)"}`;
  return (
    <div className="grid gap-1.5 text-[12.5px] text-(--ink-soft)" data-testid="due-target-picker">
      {label}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={chip(value === null)} onClick={() => onChange(null)}>{tx.raw("m310")}{members.length}{tx.raw("m311")}</button>
        <button type="button" className={chip(value !== null)} onClick={() => onChange(value ?? members.map((m) => m.id))}>{tx.raw("m33")}</button>
      </div>
      {value !== null && (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-(--ink)">
          {members.map((m) => (
            <label key={m.id} className="flex items-center gap-1.5 text-[13px]">
              <input type="checkbox" className="h-4 w-4" checked={value.includes(m.id)} onChange={(e) => onChange(e.target.checked ? [...value, m.id] : value.filter((x) => x !== m.id))} />
              {m.name}
            </label>
          ))}
        </div>
      )}
      {value !== null && value.length === 0 && <p className="m-0 text-[11.5px] text-red-600">{tx.raw("m312")}</p>}
    </div>
  );
}

/** YYYY-MM-DD → "18 ต.ค. 2569" */
function th(ymd: string | null, en: boolean): string {
  if (!ymd) return "-";
  const d = new Date(`${ymd}T00:00:00Z`);
  return d.toLocaleDateString(en ? "en-GB" : "th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
const addDay = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/**
 * ขอเลื่อนกำหนดส่งใบงาน (แบบเดียวกับงานบนบอร์ดงาน) — ใต้แถว "กำหนดส่ง" ในหน้ารายละเอียดใบงาน
 * ผู้รับผิดชอบ: ปุ่ม "ขอเลื่อนกำหนดส่ง" → เลือกวันใหม่ + เหตุผล · ยกเลิกคำขอได้
 * CEO / คนเปิดใบงาน: เห็นคำขอที่รออนุมัติ พร้อมปุ่มอนุมัติ / ไม่อนุมัติ (ใส่หมายเหตุได้)
 *   + ปุ่ม "แก้" กำหนดส่งตรง ๆ (เลื่อนออก/เข้าได้ ไม่ก่อนวันนี้) — ผู้ใช้ขอ 19/10/2569
 */
export function WorkOrderDueRequest({
  workOrderId,
  dueDate,
  canRequest,
  canEdit = false,
  myId,
  requests,
  members,
  requestForAllByDefault = false,
}: {
  workOrderId: string;
  /** กำหนดส่งปัจจุบัน YYYY-MM-DD (เวลาไทย) */
  dueDate: string;
  canRequest: boolean;
  /** CEO / คนเปิดใบงาน แก้กำหนดส่งเองได้เลย (คำนวณที่ server) */
  canEdit?: boolean;
  myId: string;
  requests: DueRequestView[];
  /** ใบกลุ่มเท่านั้น — สมาชิกทุกคน (คนแรก = ผู้รับผิดชอบหลัก) · ไม่ส่ง = ใบเดี่ยว เหมือนเดิม */
  members?: { id: string; name: string }[];
  /** ใบ "ช่วยกันทำ": ขอเลื่อนเริ่มที่ทั้งกลุ่ม · แบบอื่นเริ่มที่ตัวเอง (เหมือนงาน) */
  requestForAllByDefault?: boolean;
}) {
  const tx = useTranslations("maint");
  const en = useLocale() === "en";
  const ceo = useCeoTitle();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const today = todayBangkok();
  const [editDate, setEditDate] = useState(dueDate < today ? today : dueDate);
  const [editReason, setEditReason] = useState("");
  const [date, setDate] = useState(addDay(dueDate, 3));
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const isGroup = !!members && members.length > 1;
  const allIds = members?.map((m) => m.id) ?? [];
  const nameOf = (id: string) => members?.find((m) => m.id === id)?.name ?? "?";
  // null = ทั้งกลุ่ม
  const [editFor, setEditFor] = useState<string[] | null>(null);
  const [requestFor, setRequestFor] = useState<string[] | null>(requestForAllByDefault ? null : [myId]);
  // คนอนุมัติปรับ "อนุมัติให้ใคร" ต่อคำขอ — ไม่มีคีย์ = ตามที่ขอ
  const [approveFor, setApproveFor] = useState<Record<string, string[] | null>>({});
  const forLabel = (ids: string[]) => (ids.length === allIds.length && ids.length > 1 ? tx("m313", { p0: String(ids.length) }) : ids.map(nameOf).join(", "));
  const editSome = isGroup && editFor !== null;
  const [pending, start] = useTransition();
  // ใบกลุ่มมีคำขอค้างพร้อมกันได้หลายคน · ใบเดี่ยวมีได้ใบเดียว
  const pendingReqs = requests.filter((r) => r.status === "pending");
  const hasPending = pendingReqs.length > 0;
  const myPending = pendingReqs.some((r) => r.requestedBy === myId);
  const history = requests.filter((r) => r.status === "approved" || r.status === "rejected").slice(0, 3);

  const run = (fn: () => Promise<{ error?: string }>, ok: string) =>
    start(async () => {
      const res = await fn();
      if (res.error) toast.error(res.error);
      else toast.success(ok);
    });

  return (
    <div className="grid gap-2">
      {canEdit && !editing && (
        <button type="button" onClick={() => setEditing(true)}
          className="inline-flex w-max items-center gap-1.5 rounded-lg border border-(--line) bg-white px-3 py-1.5 text-[13px] font-semibold text-(--ink) hover:bg-(--bg-soft)">
          <Pencil className="h-4 w-4" />{tx.raw("m314")}</button>
      )}

      {editing && (
        <div className="grid gap-2 rounded-xl border border-(--line) bg-(--bg-soft) p-3">
          <b className="text-[13.5px]">{tx.raw("m315")}</b>
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">{tx.raw("m316")}<FormDateField value={editDate} minDate={today} onChange={(v) => v && setEditDate(v)} className="text-(--ink)" />
          </label>
          {isGroup && <DueTargetPicker members={members!} value={editFor} onChange={setEditFor} label={tx.raw("m317")} />}
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">{tx.raw("m318")}<textarea value={editReason} onChange={(e) => setEditReason(e.target.value)} rows={2}
              className="w-full rounded-lg border border-(--line) bg-white px-2.5 py-1.5 text-base text-(--ink) sm:text-sm" />
          </label>
          {hasPending && <p className="m-0 text-[12px] text-amber-800">{tx.raw("m319")}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="rounded-lg px-3 py-1.5 text-[13px] text-(--ink-soft)" onClick={() => setEditing(false)}>{tx.raw("m19")}</button>
            <button type="button" disabled={pending || editDate < today || (!isGroup && editDate === dueDate) || (editSome && editFor!.length === 0)}
              className="rounded-lg bg-[#2E7D32] px-4 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50"
              onClick={() => run(async () => { const r = await editDueDateAction(workOrderId, editDate, editReason, editSome ? editFor! : undefined); if (!r.error) { setEditing(false); setEditReason(""); } return r; }, tx("m320", { p0: String(th(editDate, en)) }))}>
              {isGroup ? (editSome ? tx("m321", { p0: String(editFor!.length) }) : tx("m322", { p0: String(allIds.length) })) : tx.raw("m300")}
            </button>
          </div>
        </div>
      )}

      {canRequest && !canEdit && !myPending && !open && (
        <button type="button" onClick={() => setOpen(true)}
          className="inline-flex w-max items-center gap-1.5 rounded-lg border border-(--line) bg-white px-3 py-1.5 text-[13px] font-semibold text-(--ink) hover:bg-(--bg-soft)">
          <CalendarClock className="h-4 w-4" />{tx.raw("m323")}</button>
      )}

      {open && (
        <div className="grid gap-2 rounded-xl border border-(--line) bg-(--bg-soft) p-3">
          <b className="text-[13.5px]">{tx.raw("m324")}</b>
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">{tx.raw("m325")}{th(dueDate, en)})
            <FormDateField value={date} minDate={addDay(dueDate, 1)} onChange={(v) => v && setDate(v)} className="text-(--ink)" />
          </label>
          {isGroup && (
            <>
              <DueTargetPicker members={members!} value={requestFor} onChange={setRequestFor} label={tx.raw("m326")} />
              <p className="m-0 text-[11.5px] text-(--ink-soft)">
                {requestForAllByDefault ? tx.raw("m327") : tx.raw("m328")}
              </p>
            </>
          )}
          <label className="grid gap-1 text-[12.5px] text-(--ink-soft)">{tx.raw("m329")}<textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2}
              className="w-full rounded-lg border border-(--line) bg-white px-2.5 py-1.5 text-base text-(--ink) sm:text-sm" />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="rounded-lg px-3 py-1.5 text-[13px] text-(--ink-soft)" onClick={() => setOpen(false)}>{tx.raw("m19")}</button>
            <button type="button" disabled={pending || !reason.trim() || date <= dueDate || (isGroup && requestFor !== null && requestFor.length === 0)}
              className="rounded-lg bg-[#2E7D32] px-4 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50"
              onClick={() => run(async () => { const r = await requestDueDateAction(workOrderId, date, reason, isGroup ? (requestFor ?? allIds) : undefined); if (!r.error) { setOpen(false); setReason(""); } return r; }, tx("m330", { p0: String(ceo) }))}>{tx.raw("m331")}</button>
          </div>
        </div>
      )}

      {pendingReqs.map((pendingReq) => (
        <div key={pendingReq.id} className="grid gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[11.5px] font-bold text-amber-900">{tx.raw("m332")}</span>
            <span><b>{pendingReq.requestedByName}</b>{tx.raw("m333")}{th(pendingReq.previousDate, en)} → <b>{th(pendingReq.newDate, en)}</b></span>
          </div>
          {isGroup && (
            <p className="m-0 text-(--ink)" data-testid="due-request-for">{tx.raw("m334")}<b>{forLabel(pendingReq.forUserIds.length ? pendingReq.forUserIds : [pendingReq.requestedBy])}</b>
            </p>
          )}
          <p className="m-0 text-(--ink)">{tx.raw("m335")}{pendingReq.reason}</p>
          {pendingReq.canDecide && (
            <div className="grid gap-2">
              {isGroup && (() => {
                const asked = pendingReq.forUserIds.length ? pendingReq.forUserIds : [pendingReq.requestedBy];
                const v = approveFor[pendingReq.id] !== undefined ? approveFor[pendingReq.id]! : asked.length === allIds.length ? null : asked;
                return <DueTargetPicker members={members!} value={v} onChange={(nv) => setApproveFor({ ...approveFor, [pendingReq.id]: nv })} label={tx.raw("m336")} />;
              })()}
              <input value={notes[pendingReq.id] ?? ""} onChange={(e) => setNotes({ ...notes, [pendingReq.id]: e.target.value })} placeholder={tx.raw("m337")}
                className="w-full rounded-lg border border-(--line) bg-white px-2.5 py-1.5 text-base text-(--ink) sm:text-sm" />
              <div className="flex flex-wrap justify-end gap-2">
                {/* ไม่อนุมัติต้องบอกเหตุผล (ผู้ใช้ 2/11/2569) — คนขอต้องรู้ว่าทำไม จะได้ทำทันหรือหาทางอื่น */}
                <button type="button" disabled={pending || !(notes[pendingReq.id] ?? "").trim()} title={(notes[pendingReq.id] ?? "").trim() ? undefined : tx.raw("m338")} className="pointer-coarse:min-h-11 rounded-lg border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-700 disabled:opacity-50"
                  onClick={() => run(() => decideDueRequestAction(pendingReq.id, false, notes[pendingReq.id] ?? ""), tx.raw("m339"))}>{tx.raw("m340")}</button>
                <button type="button" disabled={pending || (approveFor[pendingReq.id] ?? null)?.length === 0} className="pointer-coarse:min-h-11 rounded-lg bg-[#2E7D32] px-4 py-1.5 font-semibold text-white disabled:opacity-50"
                  onClick={() => run(() => decideDueRequestAction(pendingReq.id, true, notes[pendingReq.id] ?? "", isGroup && approveFor[pendingReq.id] !== undefined ? (approveFor[pendingReq.id] ?? allIds) : undefined), tx("m341", { p0: String(th(pendingReq.newDate, en)) }))}>{tx.raw("m342")}</button>
              </div>
            </div>
          )}
          {pendingReq.requestedBy === myId && (
            <button type="button" disabled={pending} className="justify-self-end rounded-lg px-2 py-1 text-[12.5px] text-(--ink-soft) hover:underline"
              onClick={() => run(() => cancelDueRequestAction(pendingReq.id), tx.raw("m343"))}>{tx.raw("m344")}</button>
          )}
          {!pendingReq.canDecide && pendingReq.requestedBy !== myId && <span className="text-[12px] text-(--ink-soft)">{tx.raw("m345")}{ceo}{tx.raw("m346")}</span>}
        </div>
      ))}

      {history.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 text-[12.5px] text-(--ink-soft)">
          <span className={r.status === "approved" ? "rounded-full bg-green-100 px-2 py-0.5 font-bold text-green-800" : "rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-700"}>
            {r.status === "approved" ? tx.raw("m347") : tx.raw("m348")}
          </span>
          <span>{r.requestedByName}{tx.raw("m349")}{th(r.previousDate, en)} → {th(r.newDate, en)}{r.decidedByName ? tx("m350", { p0: String(r.decidedByName) }) : ""}{r.decisionNote ? ` · ${r.decisionNote}` : ""}</span>
        </div>
      ))}
    </div>
  );
}
