"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { setWorkerOtAmountAction } from "../actions";
import { WORKER_OT_PRESETS, baht, multText, otCalc, parseMoney, parseWorkerOtPercent, round2 } from "../lib/types";
import { parseDayHours } from "@/modules/daily_worker/lib/types";
import { Notice } from "./ui";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

const field = "h-11 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) focus-visible:border-(--app) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--app)/25";

/**
 * ค่า OT ของคนงานที่มีในระบบ — HR เลือก "คิดจากค่าแรงในระบบ (ปกติ)" หรือ "กรอกยอดเอง (เหมาจ่าย)" (ผู้ใช้ 6/11/2569)
 * ไม่แตะอะไร = คิดจากค่าแรงเหมือนเดิม · กรอกเอง = อนุมัติแล้วบัญชีค่าแรงใช้ยอดนี้แทนสูตรชั่วโมง
 */
export function WorkerOtAmountPanel({
  id,
  system,
  current,
}: {
  id: string;
  /** ค่าแรงในระบบ + อัตราที่ตั้งไว้ของคนงาน (null = ยังไม่ตั้งค่าแรง) — คิดยอดตามอัตราที่ HR เลือกได้ทันที */
  system: { wage: number; ownPct: number; dayHours: number; minutes: number; roundBaht: boolean } | null;
  /** pct = อัตราที่ใบใช้อยู่ (คิดจากค่าแรง) */
  current: { manual: boolean; amount: number; pct: number | null; dayHours: number | null };
}) {
  const tx = useTranslations("req");
  const router = useRouter();
  const [mode, setMode] = useState<"system" | "manual">(current.manual ? "manual" : "system");
  const [amount, setAmount] = useState(current.manual ? String(current.amount) : "");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  // อัตรา ×1.5 / ×2 / ... (2/12/2569) — เริ่มที่อัตราที่ใบใช้อยู่
  const startPct = current.pct ?? system?.ownPct ?? 150;
  const [pct, setPct] = useState<number | null>(startPct);
  const [custom, setCustom] = useState(!(WORKER_OT_PRESETS as readonly number[]).includes(startPct) && startPct !== system?.ownPct ? String(startPct / 100) : "");

  const startHours = current.dayHours ?? system?.dayHours ?? 8;
  const [hours, setHours] = useState(String(startHours));
  const h = parseDayHours(hours);

  const a = parseMoney(amount);
  const calc = system && pct !== null && h !== null ? otCalc("daily", system.wage, pct, system.minutes, system.roundBaht, true, h) : null;
  const result = mode === "system" ? (calc?.amount ?? null) : Number.isFinite(a) && a > 0 ? round2(a) : null;
  // ต้องกดบันทึกเมื่อเปลี่ยนจากที่บันทึกไว้
  const dirty = mode === "manual" ? !current.manual || round2(a) !== current.amount : current.manual || (pct !== null && Math.abs(pct - startPct) > 0.001) || (h !== null && Math.abs(h - startHours) > 0.001);
  const chip = (on: boolean) => `h-9 min-w-12 rounded-full px-3 text-sm tabular-nums ${on ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg)"}`;

  return (
    <section className="flex flex-col gap-3 rounded-(--radius-lg) border-2 border-(--app) bg-blue-50 p-4">
      <h2 className="text-base font-bold text-(--ink)">{tx.raw("k377")}</h2>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold text-(--ink)">{tx.raw("k378")}</span>
        <select className={`${field} w-full font-semibold`} value={mode} onChange={(e) => setMode(e.target.value as "system" | "manual")}>
          <option value="system">{tx.raw("k379")}</option>
          <option value="manual">{tx.raw("k380")}</option>
        </select>
      </label>
      {mode === "system" && system && (
        <div className="flex flex-col gap-1.5 text-sm">
          <label className="flex flex-wrap items-center gap-2 text-sm text-(--ink)">
            <span>{tx.raw("k381")}</span>
            <input inputMode="decimal" aria-label={tx.raw("k382")} className={`${field} w-20 text-right`} value={hours} onChange={(e) => setHours(e.target.value)} />
            <span>{tx.raw("k383")}</span>
            {h === null && <span className="text-xs text-red-700">{tx.raw("k384")}</span>}
          </label>
          <span className="font-semibold text-(--ink)">{tx.raw("k385")}</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label={tx.raw("k386")}>
            {[...new Set([system.ownPct, ...WORKER_OT_PRESETS])].map((x) => (
              <button key={x} type="button" aria-pressed={pct === x && !custom} onClick={() => { setPct(x); setCustom(""); }} className={chip(pct === x && !custom)}>
                {multText(x)}{x === system.ownPct ? tx.raw("k387") : ""}
              </button>
            ))}
            <label className={`flex h-9 items-center gap-1 rounded-full px-3 text-sm ${custom ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg)"}`}>
              ×
              <input
                inputMode="decimal"
                aria-label={tx.raw("k388")}
                placeholder={tx.raw("k389")}
                value={custom}
                onChange={(e) => {
                  const v = e.target.value.replace(/[^\d.]/g, "").slice(0, 4);
                  setCustom(v);
                  setPct(v ? parseWorkerOtPercent(Number(v) * 100) : system.ownPct);
                }}
                className="w-12 bg-transparent text-center outline-hidden placeholder:text-(--ink-soft)"
              />
            </label>
          </div>
          {custom && pct === null && <span className="text-xs text-red-700">{tx.raw("k390")}</span>}
        </div>
      )}
      {mode === "manual" && (
        <>
          <label className="flex flex-wrap items-center gap-2 text-sm text-(--ink)">
            <span>{tx.raw("k391")}</span>
            <input inputMode="decimal" className={`${field} w-32 text-right text-base`} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" autoFocus />
            <span>{tx.raw("k392")}</span>
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold text-(--ink)">{tx.raw("k393")}<span className="font-normal text-(--ink-soft)">{tx.raw("k394")}</span>
            </span>
            <input className={`${field} w-full`} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx.raw("k395")} maxLength={200} />
          </label>
        </>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-(--radius) bg-emerald-50 px-3 py-2.5">
        <span className="text-sm text-(--ink)">{tx.raw("k396")}</span>
        <span className="text-2xl font-bold tabular-nums text-emerald-700">{result !== null ? baht(result) : "—"}</span>
        <span className="basis-full text-xs text-(--ink-soft)">
          {mode === "system"
            ? (calc ? tx("k397", { p0: String(calc.formula) }) : system ? tx.raw("k398") : tx.raw("k399"))
            : tx("k401", { p0: String(system ? tx("k400", { p0: String(multText(system.ownPct)), p1: String(baht(otCalc("daily", system.wage, system.ownPct, system.minutes, system.roundBaht, true, system.dayHours).amount)) }) : "") })}
        </span>
      </div>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      {dirty && <span className="text-xs font-semibold text-amber-700">{tx.raw("k402")}</span>}
      {dirty && (
        <button
          type="button"
          disabled={busy || result === null}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-(--radius) bg-(--app) px-4 text-sm font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
          onClick={() =>
            start(async () => {
              setError(null);
              const res = await setWorkerOtAmountAction({ id, mode, value: mode === "manual" ? round2(a) : undefined, note, percent: mode === "system" ? pct : null, dayHours: mode === "system" ? h : null });
              if (!res.ok) {
                setError(res.error);
                return;
              }
              router.refresh();
            })
          }
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k403")}</button>
      )}
    </section>
  );
}
