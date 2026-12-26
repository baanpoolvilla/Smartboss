"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { saveDwSettingsAction, savePayRateAction } from "../actions";
import { baht, parseDayHours } from "../lib/types";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";
import { errorText } from "@/lib/error-text";

interface Row {
  employmentId: string;
  name: string;
  employeeCode: string | null;
  dailyWage: number | null;
  otPercent: number | null;
  dayHours: number;
}

/**
 * ตั้งค่าแรงคนงาน (ผู้ใช้ขอ 19/10/2569 — "ตั้งค่าเงินเดือน และค่า OT ได้ เฉพาะของคนงาน")
 *   - % OT กลางของบริษัท (ค่าเริ่มต้น 150)
 *   - ค่าแรงต่อวัน + % OT เฉพาะคน (เว้นว่าง = ใช้ % กลาง) — เลือกหลายคนตั้งพร้อมกันได้ · มีผลตั้งแต่วันที่เลือก
 * OT ต่อชั่วโมง = ค่าแรงวัน ÷ 8 × % · หักสาย/กลับก่อน นาทีละ ค่าแรงวัน ÷ 480
 * otPerPerson ปิด = ทุกคนใช้ % กลาง ซ่อนช่อง % รายคน (ค่ารายคนยังเก็บไว้ เปิดกลับมาก็ได้ค่าเดิม) — ผู้ใช้ 20/11/2569
 */
export function PaySettings({ rows, otPercent, otPerPerson: savedPerPerson = true, today, ot: otDays = [] }: { rows: Row[]; otPercent: number; otPerPerson?: boolean; today: string; ot?: { employmentId: string; date: string }[] }) {
  const tx = usePayUiTx();
  // กดแล้วเปลี่ยนทันที (ไม่รอรีเฟรช) · บันทึกไม่ได้ = กลับค่าเดิม
  const [otPerPerson, setOtPerPerson] = useState(savedPerPerson);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [wage, setWage] = useState("");
  const [ot, setOt] = useState("");
  const [hours, setHours] = useState("");
  const [from, setFrom] = useState(today);
  const [companyOt, setCompanyOt] = useState(String(otPercent));
  const [status, setStatus] = useState<string | null>(null);

  const run = (task: () => Promise<{ error?: string; done?: number }>, ok: string) =>
    startTransition(async () => {
      const r = await task();
      if (r.error) setStatus(`⚠ ${errorText(r.error)}`);
      else {
        setStatus(ok);
        setSel(new Set());
        router.refresh();
      }
    });

  const toggle = (id: string) => {
    const next = new Set(sel);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSel(next);
  };
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.employmentId));
  const wageNum = Number(wage);
  const hoursNum = hours.trim() ? parseDayHours(hours) : null;
  // ตั้งย้อนหลัง = ค่าแรงและ OT ตั้งแต่วันนั้นคิดใหม่ — ต้องติ๊กรับรู้ก่อนบันทึก
  const [ack, setAck] = useState("");
  const hitOt = otDays.filter((o) => sel.has(o.employmentId) && from && o.date >= from && o.date <= today).length;
  const backdated = sel.size > 0 && !!from && (from < today || hitOt > 0);
  const ackKey = `${from}:${[...sel].sort().join()}`;
  const badHours = hours.trim() !== "" && hoursNum === null;
  // เว้นค่าแรงว่าง ใส่แค่ชั่วโมง = เปลี่ยนแค่ชั่วโมง ค่าแรงของแต่ละคนคงเดิม
  const onlyHours = !wage.trim() && hoursNum !== null;

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-(--line) bg-(--bg) p-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          <h2 className="text-base font-semibold">{tx.raw("k176")}</h2>
          <p className="text-xs text-(--ink-soft)">{tx.raw("k177")}</p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          {otPerPerson ? tx.raw("k178") : tx.raw("k179")}
          <input
            id="dw-company-ot"
            type="number"
            min={1}
            max={1000}
            value={companyOt}
            onChange={(e) => setCompanyOt(e.target.value)}
            className="w-20 rounded-lg border border-(--line) bg-(--bg) px-2 py-1 text-right tabular-nums"
          />
          %
        </label>
        <button
          type="button"
          disabled={pending || Number(companyOt) === otPercent || !(Number(companyOt) > 0)}
          onClick={() => run(() => saveDwSettingsAction({ otPercent: Number(companyOt) }), tx("k180", { p0: String(companyOt) }))}
          className="rounded-full border border-(--line) px-3 py-1.5 text-sm hover:bg-(--bg-soft) disabled:opacity-40"
        >{tx.raw("k181")}</button>
      </div>

      <div role="radiogroup" aria-label={tx.raw("k182")} className="flex flex-col gap-2 sm:flex-row">
        {([
          { v: false, title: tx.raw("k183"), body: tx("k184", { p0: String(otPercent) }) },
          { v: true, title: tx.raw("k185"), body: tx.raw("k186") },
        ] as const).map((o) => (
          <label key={String(o.v)} className={`flex flex-1 cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm ${otPerPerson === o.v ? "border-(--brand-navy,#1b2537) bg-(--bg-soft)" : "border-(--line)"}`}>
            <input
              type="radio"
              name="dw-ot-mode"
              className="mt-1 h-4 w-4"
              checked={otPerPerson === o.v}
              disabled={pending}
              onChange={() => {
                setOtPerPerson(o.v);
                run(async () => {
                  const r = await saveDwSettingsAction({ otPercent, otPerPerson: o.v });
                  if (r.error) setOtPerPerson(!o.v);
                  return r;
                }, o.v ? tx.raw("k187") : tx("k188", { p0: String(otPercent) }));
              }}
            />
            <span className="flex flex-col">
              <span className="font-semibold">% OT: {o.title}</span>
              <span className="text-xs text-(--ink-soft)">{o.body}</span>
            </span>
          </label>
        ))}
      </div>
      {!otPerPerson && rows.some((r) => r.otPercent !== null) && (
        <p className="text-xs text-(--ink-soft)">{tx.raw("k189")}</p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-(--ink-soft)">
            <tr>
              <th className="w-8 py-1.5 text-left">
                <input
                  type="checkbox"
                  checked={allOn}
                  onChange={() => setSel(allOn ? new Set() : new Set(rows.map((r) => r.employmentId)))}
                  aria-label={tx.raw("k190")}
                />
              </th>
              <th className="py-1.5 text-left font-semibold">{tx.raw("k138")}</th>
              <th className="py-1.5 text-right font-semibold">{tx.raw("k191")}</th>
              <th className="py-1.5 text-right font-semibold">{tx.raw("k192")}</th>
              <th className="hidden py-1.5 text-right font-semibold sm:table-cell">{tx.raw("k193")}</th>
              <th className="py-1.5 text-right font-semibold">% OT</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const pct = (otPerPerson ? r.otPercent : null) ?? otPercent;
              return (
                <tr key={r.employmentId} className="border-t border-(--line)">
                  <td className="py-1.5">
                    <input type="checkbox" checked={sel.has(r.employmentId)} onChange={() => toggle(r.employmentId)} aria-label={tx("k194", { p0: String(r.name) })} />
                  </td>
                  <td className="py-1.5">
                    <button type="button" onClick={() => toggle(r.employmentId)} className="text-left font-medium">
                      {r.name}
                    </button>
                    {r.employeeCode && <span className="ml-1 text-xs text-(--ink-soft)">{r.employeeCode}</span>}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">
                    {r.dailyWage === null ? <span className="text-(--tone-warn)">{tx.raw("k195")}</span> : tx("k196", { p0: String(baht(r.dailyWage)) })}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{r.dayHours}</td>
                  <td className="hidden py-1.5 text-right tabular-nums text-(--ink-soft) sm:table-cell">
                    {r.dailyWage === null ? "—" : tx("k196", { p0: String(baht(Math.round(((r.dailyWage / r.dayHours) * pct) / 100 * 100) / 100)) })}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">
                    {pct}%
                    {otPerPerson && r.otPercent === null && <span className="text-xs text-(--ink-soft)">{tx.raw("k197")}</span>}
                    {!otPerPerson && r.otPercent !== null && r.otPercent !== otPercent && <span className="text-xs text-(--ink-soft)">{tx.raw("k198")}{r.otPercent}%)</span>}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="py-4 text-center text-(--ink-soft)">{tx.raw("k199")}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl bg-(--bg-soft) p-3 text-sm">
        <span className="pb-1.5 font-semibold">{sel.size === 0 ? tx.raw("k200") : tx("k201", { p0: String(sel.size) })}</span>
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k202")}<input id="dw-wage" type="number" min={1} value={wage} onChange={(e) => setWage(e.target.value)} placeholder={tx.raw("k203")} className="w-28 rounded-lg border border-(--line) bg-(--bg) px-2 py-1 text-sm text-(--ink) tabular-nums" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k204")}<input id="dw-hours" type="number" min={1} max={24} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} placeholder="8" className="w-28 rounded-lg border border-(--line) bg-(--bg) px-2 py-1 text-sm text-(--ink) tabular-nums" />
        </label>
        {otPerPerson && <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k205")}{otPercent}%)
          <input id="dw-ot-pct" type="number" min={1} max={1000} value={ot} onChange={(e) => setOt(e.target.value)} placeholder={String(otPercent)} className="w-28 rounded-lg border border-(--line) bg-(--bg) px-2 py-1 text-sm text-(--ink) tabular-nums" />
        </label>}
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k206")}<input id="dw-wage-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-(--line) bg-(--bg) px-2 py-1 text-sm text-(--ink)" />
        </label>
        <button
          type="button"
          disabled={pending || sel.size === 0 || (backdated && ack !== ackKey) || badHours || !(wageNum > 0 || onlyHours) || !from}
          onClick={() =>
            run(
              () => savePayRateAction({ employmentIds: [...sel], dailyWage: wageNum, otPercent: otPerPerson && ot.trim() ? Number(ot) : null, from, keepOt: !otPerPerson, dayHours: hoursNum, keepWage: onlyHours }),
              onlyHours ? tx("k207", { p0: String(hoursNum), p1: String(sel.size), p2: String(from) }) : tx("k208", { p0: String(baht(wageNum)), p1: String(sel.size), p2: String(from) }),
            )
          }
          className="rounded-full bg-(--ink) px-4 py-1.5 font-semibold text-(--bg) disabled:opacity-40"
        >
          {onlyHours ? tx.raw("k209") : tx.raw("k210")}
        </button>
        {wageNum > 0 && (
          <span className="pb-1.5 text-xs text-(--ink-soft)">{tx.raw("k211")}{baht(Math.round((wageNum / 480) * 100) / 100)}{tx.raw("k212")}{baht(Math.round(((wageNum / (hoursNum ?? 8)) * (otPerPerson && ot.trim() ? Number(ot) : otPercent)) / 100 * 100) / 100)}{tx.raw("k213")}</span>
        )}
      </div>
      {backdated && (
        <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <input id="dw-back-ack" type="checkbox" className="mt-1 h-4 w-4" checked={ack === ackKey} onChange={(e) => setAck(e.target.checked ? ackKey : "")} />
          <span>
            <b>{tx.raw("k214")}</b>{tx.raw("k215")}{from.split("-").reverse().join("/")}{tx.raw("k216")}{hitOt > 0 ? tx("k217", { p0: String(hitOt) }) : ""}{tx.raw("k218")}</span>
        </label>
      )}
      {badHours && <p className="text-xs text-red-700">{tx.raw("k219")}</p>}
      <p className="text-xs text-(--ink-soft)">{tx.raw("k220")}</p>
      <p className="text-xs text-(--ink-soft)">{tx.raw("k221")}</p>
      {status && <p role="status" className="text-sm">{status}</p>}
    </section>
  );
}
