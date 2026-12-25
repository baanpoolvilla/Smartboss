"use client";

import { useCallback, useEffect, useState } from "react";
import { leaveTypeDisabled, leaveTypeHint, usableLeaveTypes, yearlyOverMessage, type LeaveTypeChoice, type YearlyEntitlement } from "@/modules/hr/lib/leave-type-choice";
import { bangkokToday, mFetch, shortDay } from "./m-fetch";
import { LoadState, navyButton, plainButton, Screen } from "./ui";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";

/** ข้อมูลชุดเดียวกับฟอร์มลงวันหยุดบนเว็บ (GET /api/report-task/hr/leave-context) */
interface LeaveContext {
  employmentId: string | null;
  leaveTypes: (LeaveTypeChoice & { availableByMonth?: Record<string, number>; yearlyByYear?: Record<string, YearlyEntitlement> })[];
}

const field = "h-12 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-base text-(--ink)";
const MAX_DAYS = 31;

export function LeaveForm({ onClose }: { onClose: () => void }) {
  const tx = useOfficeUiTx();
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
  const over = yearlyOverMessage(type, days.length, tx.en);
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
    <button type="button" onClick={onClose} className={plainButton}>{tx.raw("k381")}</button>
  );

  if (done) {
    return (
      <Screen title={tx.raw("k382")} action={back}>
        <p role="status" className="text-sm">{tx.raw("k383")}{done.submitted}{tx.raw("k384")}</p>
        {done.lateNoticeDates.length > 0 && (
          <p className="text-sm text-(--tone-warn)">{tx.raw("k385")}{done.lateNoticeDates.map((d) => shortDay(d, tx.en)).join(", ")}</p>
        )}
        {done.submitted < done.requested && (
          <p className="text-sm text-(--danger)">{tx.raw("k386")}{done.requested - done.submitted}{tx.raw("k387")}</p>
        )}
      </Screen>
    );
  }

  return (
    <Screen title={tx.raw("k382")} action={back}>
      <LoadState error={loadError} loading={!ctx} onRetry={() => void load()} />
      {ctx && !ctx.employmentId && <p className="text-sm text-(--ink-soft)">{tx.raw("k388")}</p>}
      {ctx?.employmentId && (
        <>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">{tx.raw("k389")}<span className="flex items-center gap-2">
              <input type="date" value={picking} onChange={(e) => setPicking(e.target.value)} className={`${field} min-w-0 flex-1`} />
              <button type="button" disabled={!picking} onClick={addDay} className={`${plainButton} disabled:opacity-60`}>{tx.raw("k390")}</button>
            </span>
          </label>
          {days.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {days.map((d) => (
                <li key={d}>
                  <button
                    type="button"
                    aria-label={tx("k391", { p0: String(shortDay(d, tx.en)) })}
                    onClick={() => setDays((list) => list.filter((x) => x !== d))}
                    className="h-11 rounded-full bg-(--brand-navy) px-4 text-sm font-semibold text-white"
                  >
                    {shortDay(d, tx.en)} ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {type ? (
            <label className="flex flex-col gap-1.5 text-sm font-semibold">{tx.raw("k392")}<select value={type.id} onChange={(e) => setTypeId(e.target.value)} className={field}>
                {types.map((t) => (
                  <option key={t.id} value={t.id} disabled={leaveTypeDisabled(t)}>
                    {t.label}
                  </option>
                ))}
              </select>
              <span className="text-xs font-normal text-(--ink-soft)">{leaveTypeHint(type, days.length > 0 ? daysAhead : null, tx.en).replace(/^ — /, "")}</span>
            </label>
          ) : (
            <p className="text-sm text-(--ink-soft)">{tx.raw("k393")}</p>
          )}
          <label className="flex flex-col gap-1.5 text-sm font-semibold">{tx.raw("k394")}<input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className={field} />
          </label>
          {(over || error) && <p role="alert" className="text-sm text-(--danger)">{over ?? error}</p>}
          <button type="button" disabled={!canSend} onClick={() => void send()} className={navyButton}>
            {sending ? tx.raw("k395") : days.length > 0 ? tx("k396", { p0: String(days.length) }) : tx.raw("k397")}
          </button>
        </>
      )}
    </Screen>
  );
}
