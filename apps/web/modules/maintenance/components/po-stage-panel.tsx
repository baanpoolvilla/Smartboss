"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CalendarClock, ClipboardCheck } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { decidePoDueAction, inspectPoAction, requestPoDueAction } from "@/app/(shell)/maintenance/purchase-orders/actions";

/** "2026-12-10" → "10 ธ.ค. 2569" */
function fmtDay(ymd: string): string {
  return new Date(`${ymd}T12:00:00+07:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
}

/**
 * กำหนดส่งของขั้นนี้ + ขอเลื่อน/อนุมัติเลื่อน (ผู้ใช้ 7/12/2569 "ครบวงจรแบบงาน")
 * คนที่รับผิดชอบใบขอเลื่อนได้ · คนที่อนุมัติ PR ได้เป็นคนอนุมัติ · ระหว่างรอยังหักตามกำหนดเดิม
 */
export function PoDuePanel({
  id,
  stageLabel,
  dueDay,
  overdue,
  extended,
  request,
  canRequest,
  canDecide,
}: {
  id: string;
  stageLabel: string;
  dueDay: string;
  overdue: boolean;
  extended: boolean;
  request: { date: string; reason: string; byName: string } | null;
  canRequest: boolean;
  canDecide: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error ?? "บันทึกไม่สำเร็จ");
      else setOpen(false);
    });
  const minDate = new Date(new Date(`${dueDay}T12:00:00+07:00`).getTime() + 86_400_000).toISOString().slice(0, 10);

  return (
    <div className="mb-4 rounded-(--radius) border border-(--line) bg-white p-4" data-testid="po-due-panel">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <CalendarClock className="h-4 w-4 text-(--ink-soft)" />
        <p className="text-sm text-(--ink)">
          ขั้น <b>{stageLabel}</b> ต้องเสร็จภายใน{" "}
          <b className={overdue ? "text-[#b91c1c]" : ""}>{fmtDay(dueDay)}</b>
          {overdue && <span className="text-[#b91c1c]"> (เลยกำหนดแล้ว)</span>}
          {extended && <span className="text-(--ink-soft)"> · เลื่อนแล้ว</span>}
        </p>
        {canRequest && !request && !open && (
          <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={() => setOpen(true)} data-testid="po-due-request-open">
            ขอเลื่อนกำหนดส่ง
          </Button>
        )}
      </div>

      {request && (
        <div className="mt-3 rounded-md bg-[#fef3c7] px-3 py-2 text-sm text-[#7c4a03]" data-testid="po-due-request-box">
          <p>
            <b>{request.byName}</b> ขอเลื่อนเป็น <b>{fmtDay(request.date)}</b> · รออนุมัติ
          </p>
          <p className="mt-0.5 text-[13px]">เหตุผล: {request.reason}</p>
          {canDecide ? (
            <div className="mt-2 flex gap-2">
              <Button type="button" size="sm" disabled={pending} onClick={() => run(() => decidePoDueAction({ id, approve: true }))} data-testid="po-due-approve">
                อนุมัติให้เลื่อน
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => decidePoDueAction({ id, approve: false }))} data-testid="po-due-reject">
                ไม่อนุมัติ
              </Button>
            </div>
          ) : (
            <p className="mt-1 text-[12px]">ระหว่างรออนุมัติ กำหนดส่งเดิมยังมีผล</p>
          )}
        </div>
      )}

      {open && (
        <div className="mt-3 flex flex-col gap-2" data-testid="po-due-request-form">
          <div className="w-60">
            <FormDateField value={date} onChange={setDate} minDate={minDate} placeholder="เลือกวันใหม่" />
          </div>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            placeholder="เหตุผล เช่น ร้านแจ้งของเข้าอีก 10 วัน"
            className="w-full rounded-md border border-(--line) px-3 py-2 text-sm"
            data-testid="po-due-reason"
          />
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={pending} onClick={() => run(() => requestPoDueAction({ id, date, reason }))} data-testid="po-due-submit">
              ส่งคำขอ
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
              ยกเลิก
            </Button>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-[#b91c1c]">{error}</p>}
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
