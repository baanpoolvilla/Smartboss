"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Notice } from "@/modules/requests/components/ui";
import { savingsPayoutAction, setSavingsOpeningAction } from "../actions";
import type { SavingsBook } from "../lib/savings";
import { fmtBaht, thaiDate } from "../lib/types";
import { card, field, hint, label, labelText, navy, outline } from "./ui";
import { useRun } from "./use-run";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

/** 6. เงินสะสม — สมุดรายคน: ยอดยกมา (ก่อนมีระบบ) + ยอดจากรอบที่จ่ายแล้ว − จ่ายคืน */
export function SavingsSection({ employmentId, books, today, employerOn = false }: { employmentId: string; books: SavingsBook[]; today: string; employerOn?: boolean }) {
  if (books.length === 0) return null;
  return (
    <>
      {books.map((b) => (
        // ปิดส่วนสมทบ = เก็บแค่ยอดฝาก · ถ้ามียอดบริษัทค้างจากตอนเปิดไว้ ยังโชว์คอลัมน์บริษัท (ไม่ซ่อนเงิน)
        <Book key={b.itemId} employmentId={employmentId} b={b} today={today} withEmployer={employerOn || b.rows.some((r) => r.employer > 0)} />
      ))}
    </>
  );
}

const num = (s: string) => Number(s.replace(/,/g, "").trim() || 0);

function Book({ employmentId, b, today, withEmployer }: { employmentId: string; b: SavingsBook; today: string; withEmployer: boolean }) {
  const tx = useTranslations("people.ui");
  const [mode, setMode] = useState<"" | "opening" | "payout">("");
  const [emp, setEmp] = useState(b.opening ? String(b.opening.employee) : "");
  const [com, setCom] = useState(b.opening ? String(b.opening.employer) : "");
  const [note, setNote] = useState(b.opening?.note ?? "");
  const [onDate, setOnDate] = useState(today);
  const [payNote, setPayNote] = useState("");
  const { busy, error, run } = useRun();
  const cell = "px-2 py-2 text-right tabular-nums";
  return (
    <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k228")}{b.name}</h2>
        <div className="flex gap-3 text-sm font-semibold">
          {mode !== "opening" && <button type="button" className="text-(--app-strong) underline" onClick={() => setMode("opening")}>{b.opening ? tx.raw("k229") : tx.raw("k230")}</button>}
          {b.total > 0 && mode !== "payout" && <button type="button" className="text-(--app-strong) underline" onClick={() => setMode("payout")}>{tx.raw("k231")}</button>}
        </div>
      </div>
      <p className={hint}>{tx.raw("k232")}</p>

      {b.rows.length === 0 ? (
        <p className="text-sm text-(--ink-soft)">{tx.raw("k233")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={`w-full text-sm ${withEmployer ? "min-w-[520px]" : ""}`}>
            <thead>
              <tr className="text-xs text-(--ink-soft)">
                <th className="px-2 py-1.5 text-left font-semibold">{tx.raw("k234")}</th>
                {withEmployer ? (
                  <>
                    <th className="px-2 py-1.5 text-right font-semibold">{tx.raw("k235")}</th>
                    <th className="px-2 py-1.5 text-right font-semibold">{tx.raw("k236")}</th>
                    <th className="px-2 py-1.5 text-right font-semibold">{tx.raw("k237")}</th>
                  </>
                ) : (
                  <th className="px-2 py-1.5 text-right font-semibold">{tx.raw("k238")}</th>
                )}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r) => {
                const sign = r.kind === "payout" ? "−" : "";
                return (
                  <tr key={r.key} className={`border-t border-(--line) ${r.kind === "opening" ? "bg-amber-50" : r.kind === "payout" ? "bg-(--bg-soft)" : ""}`}>
                    <td className="px-2 py-2">
                      <div className={r.kind === "payroll" ? "" : "font-semibold"}>{r.label}</div>
                      {(r.note || r.by || r.kind !== "payroll") && (
                        <div className="text-xs text-(--ink-soft)">{[r.kind !== "payroll" ? thaiDate(r.date) : "", r.note, r.by ? tx("k239", { p0: String(r.by) }) : ""].filter(Boolean).join(" · ")}</div>
                      )}
                    </td>
                    <td className={cell}>{sign}{fmtBaht(r.employee)}</td>
                    {withEmployer && <td className={cell}>{sign}{fmtBaht(r.employer)}</td>}
                    {withEmployer && <td className={cell}>{sign}{fmtBaht(r.employee + r.employer)}</td>}
                  </tr>
                );
              })}
              <tr className="border-t-2 border-(--brand-navy,#1b2537) font-bold">
                <td className="px-2 py-2">{tx.raw("k240")}</td>
                <td className={withEmployer ? cell : `${cell} text-base`}>{fmtBaht(b.employee)}</td>
                {withEmployer && <td className={cell}>{fmtBaht(b.employer)}</td>}
                {withEmployer && <td className={`${cell} text-base`}>{fmtBaht(b.total)}</td>}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {mode === "opening" && (
        <div className="grid grid-cols-1 gap-3 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3 sm:grid-cols-2">
          <p className={`${hint} sm:col-span-2`}>{tx.raw("k241")}</p>
          <label className={label}>
            <span className={labelText}>{withEmployer ? tx.raw("k242") : tx.raw("k243")}</span>
            <input inputMode="decimal" className={field} value={emp} onChange={(e) => setEmp(e.target.value)} placeholder="0.00" />
          </label>
          {withEmployer && (
            <label className={label}>
              <span className={labelText}>{tx.raw("k244")}</span>
              <input inputMode="decimal" className={field} value={com} onChange={(e) => setCom(e.target.value)} placeholder="0.00" />
            </label>
          )}
          <label className={`${label} sm:col-span-2`}>
            <span className={labelText}>{tx.raw("k245")}</span>
            <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx.raw("k246")} />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" className={outline} onClick={() => setMode("")} disabled={busy}>{tx.raw("k20")}</button>
            <button type="button" className={navy} disabled={busy} onClick={() => run(() => setSavingsOpeningAction({ employmentId, itemId: b.itemId, employee: num(emp), employer: withEmployer ? num(com) : 0, note }), () => setMode(""))}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k247")}</button>
          </div>
        </div>
      )}

      {mode === "payout" && (
        <div className="grid grid-cols-1 gap-3 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3 sm:grid-cols-2">
          <p className={`${hint} sm:col-span-2`}>{tx.raw("k248")}{fmtBaht(b.total)}{withEmployer ? tx("k249", { p0: String(fmtBaht(b.employee)), p1: String(fmtBaht(b.employer)) }) : ""}{tx.raw("k250")}</p>
          <label className={label}>
            <span className={labelText}>{tx.raw("k251")}</span>
            <input type="date" className={field} value={onDate} onChange={(e) => setOnDate(e.target.value)} />
          </label>
          <label className={label}>
            <span className={labelText}>{tx.raw("k245")}</span>
            <input className={field} value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder={tx.raw("k252")} />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" className={outline} onClick={() => setMode("")} disabled={busy}>{tx.raw("k20")}</button>
            <button type="button" className={navy} disabled={busy || !onDate} onClick={() => run(() => savingsPayoutAction({ employmentId, itemId: b.itemId, onDate, note: payNote }), () => setMode(""))}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k253")}</button>
          </div>
        </div>
      )}
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
    </section>
  );
}
