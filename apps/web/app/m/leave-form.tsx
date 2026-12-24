"use client";

import { useCallback, useEffect, useState } from "react";
import { leaveTypeDisabled, leaveTypeHint, usableLeaveTypes, yearlyOverMessage, type LeaveTypeChoice, type YearlyEntitlement } from "@/modules/hr/lib/leave-type-choice";
import { bangkokToday, mFetch, shortDay } from "./m-fetch";
import { LoadState, navyButton, plainButton, Screen } from "./ui";

/** ข้อมูลชุดเดียวกับฟอร์มลงวันหยุดบนเว็บ (GET /api/report-task/hr/leave-context) */
interface LeaveContext {
  employmentId: string | null;
  leaveTypes: (LeaveTypeChoice & { availableByMonth?: Record<string, number>; yearlyByYear?: Record<string, YearlyEntitlement> })[];
}

const field = "h-12 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-base text-(--ink)";
const MAX_DAYS = 31;

export function LeaveForm({ onClose }: { onClose: () => void }) {
  const [ctx, setCtx] = useState<LeaveContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [typeId, setTypeId] = useState("");
  const [days, setDays] = useState<string[]>([]);
  const [picking, setPicking] = useState("");
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ requested: number; submitted: number; lateNoticeDates: string[] } | null>(null);

  const load = useCallback(async () => {
    try {
      setCtx(await mFetch("/api/report-task/hr/leave-context"));
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ดึงข้อมูลจากเซิร์ฟเวอร์ตอนเปิดหน้า
    void load();
  }, [load]);

  // สิทธิ์ขึ้นกับเดือน/ปีของวันแรกที่เลือก — แบบเดียวกับฟอร์มบนเว็บ
  const today = bangkokToday();
  const first = days[0] ?? today;
  const types = usableLeaveTypes(
    (ctx?.leaveTypes ?? []).map((t) => ({
      ...t,
      availableDays: t.availableByMonth ? (t.availableByMonth[first.slice(0, 7)] ?? 0) : null,
      yearly: t.yearlyByYear ? (t.yearlyByYear[first.slice(0, 4)] ?? { entitled: 0, used: 0, available: 0 }) : null,
    })),
  );
  const type = types.find((t) => t.id === typeId) ?? types[0];
  const daysAhead = Math.round((Date.parse(first) - Date.parse(today)) / 86_400_000);
  const over = yearlyOverMessage(type, days.length);
  const canSend = !!type && !leaveTypeDisabled(type) && days.length > 0 && !over && !sending;

  // กดปุ่มเพิ่มเอง ไม่เพิ่มตอน onChange — ตัวเลือกวันของ iPhone เปลี่ยนค่าทุกครั้งที่เลื่อน
  function addDay() {
    const day = picking;
    setPicking("");
    if (day) setDays((list) => (list.includes(day) || list.length >= MAX_DAYS ? list : [...list, day].sort()));
  }

  async function send() {
    if (!type || !canSend) return;
    setSending(true);
    setError(null);
    try {
      setDone(await mFetch("/api/m/leave", { leaveTypeId: type.id, days, reason }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  const back = (
    <button type="button" onClick={onClose} className={plainButton}>
      กลับ
    </button>
  );

  if (done) {
    return (
      <Screen title="ลงวันหยุด / ลา" action={back}>
        <p role="status" className="text-sm">ส่งแล้ว {done.submitted} วัน ดูผลได้ที่แท็บวันหยุด</p>
        {done.lateNoticeDates.length > 0 && (
          <p className="text-sm text-(--tone-warn)">ลงกระชั้นชิด ต้องรออนุมัติ: {done.lateNoticeDates.map(shortDay).join(", ")}</p>
        )}
        {done.submitted < done.requested && (
          <p className="text-sm text-(--danger)">อีก {done.requested - done.submitted} วันลงไม่ได้ ดูแท็บวันหยุดว่าวันไหนยังไม่ขึ้น</p>
        )}
      </Screen>
    );
  }

  return (
    <Screen title="ลงวันหยุด / ลา" action={back}>
      <LoadState error={loadError} loading={!ctx} onRetry={() => void load()} />
      {ctx && !ctx.employmentId && <p className="text-sm text-(--ink-soft)">บัญชีนี้ยังไม่ผูกกับทะเบียนพนักงาน แจ้งฝ่ายบุคคล</p>}
      {ctx?.employmentId && (
        <>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            เลือกวัน (เลือกได้หลายวัน)
            <span className="flex items-center gap-2">
              <input type="date" value={picking} onChange={(e) => setPicking(e.target.value)} className={`${field} min-w-0 flex-1`} />
              <button type="button" disabled={!picking} onClick={addDay} className={`${plainButton} disabled:opacity-60`}>
                เพิ่มวัน
              </button>
            </span>
          </label>
          {days.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {days.map((d) => (
                <li key={d}>
                  <button
                    type="button"
                    aria-label={`เอาวันที่ ${shortDay(d)} ออก`}
                    onClick={() => setDays((list) => list.filter((x) => x !== d))}
                    className="h-11 rounded-full bg-(--brand-navy) px-4 text-sm font-semibold text-white"
                  >
                    {shortDay(d)} ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {type ? (
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              ประเภท
              <select value={type.id} onChange={(e) => setTypeId(e.target.value)} className={field}>
                {types.map((t) => (
                  <option key={t.id} value={t.id} disabled={leaveTypeDisabled(t)}>
                    {t.label}
                  </option>
                ))}
              </select>
              <span className="text-xs font-normal text-(--ink-soft)">{leaveTypeHint(type, days.length > 0 ? daysAhead : null).replace(/^ — /, "")}</span>
            </label>
          ) : (
            <p className="text-sm text-(--ink-soft)">เดือนนี้ไม่มีสิทธิ์วันหยุดเหลือ เลือกวันในเดือนอื่น</p>
          )}
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            เหตุผล (ไม่ใส่ก็ได้)
            <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className={field} />
          </label>
          {(over || error) && <p role="alert" className="text-sm text-(--danger)">{over ?? error}</p>}
          <button type="button" disabled={!canSend} onClick={() => void send()} className={navyButton}>
            {sending ? "กำลังส่ง…" : days.length > 0 ? `ส่ง ${days.length} วัน` : "ส่ง"}
          </button>
        </>
      )}
    </Screen>
  );
}
