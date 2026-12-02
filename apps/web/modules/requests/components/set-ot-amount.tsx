"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { setUnlinkedOtAmountAction } from "../actions";
import { WORKER_OT_PRESETS, baht, hoursText, multText, otCalc, parseMoney, parseWorkerOtPercent, round2 } from "../lib/types";
import { parseDayHours } from "@/modules/daily_worker/lib/types";
import { Notice } from "./ui";

const field = "h-11 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) focus-visible:border-(--app) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--app)/25";

/**
 * HR ใส่เงินค่า OT ให้คนที่ยังไม่มีในระบบ — ปกติกรอกยอดเองช่องเดียว (ผู้ใช้ 6/11/2569)
 * คนงาน: กด "คิดจากค่าแรงรายวัน" ได้ — ใส่ค่าแรง/วัน + อัตรา ระบบคิดต่อชั่วโมงให้ (ผู้ใช้ 2/12/2569)
 */
export function SetOtAmountPanel({
  id,
  minutes,
  current,
  worker = null,
}: {
  id: string;
  minutes: number;
  /** ยอดเดิม (ใส่ไปแล้ว = แก้ยอด) */
  current: number | null;
  /** คนงานที่พิมพ์ชื่อไว้: ค่าแรงที่ใส่ไว้ + อัตราที่เลือกในใบ (ไม่เลือก = ของบริษัท) · null = กรอกยอดอย่างเดียว */
  worker?: { wage: number | null; pct: number; roundBaht: boolean; dayHours: number } | null;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"manual" | "daily">(worker?.wage ? "daily" : "manual");
  const [amount, setAmount] = useState(current ? String(current) : "");
  const [wage, setWage] = useState(worker?.wage ? String(worker.wage) : "");
  const [pct, setPct] = useState<number | null>(worker?.pct ?? 150);
  const [custom, setCustom] = useState("");
  const [hours, setHours] = useState(String(worker?.dayHours ?? 8));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const a = parseMoney(amount);
  const w = parseMoney(wage);
  const h = parseDayHours(hours);
  const calc = worker && mode === "daily" && h !== null && Number.isFinite(w) && w > 0 && pct !== null ? otCalc("daily", round2(w), pct, minutes, worker.roundBaht, true, h) : null;
  const result = mode === "daily" ? (calc?.amount ?? null) : Number.isFinite(a) && a > 0 ? round2(a) : null;
  const chip = (on: boolean) => `h-9 min-w-12 rounded-full px-3 text-sm tabular-nums ${on ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg)"}`;

  return (
    <section className="flex flex-col gap-3 rounded-(--radius-lg) border-2 border-(--app) bg-blue-50 p-4">
      <h2 className="text-base font-bold text-(--ink)">{current ? "แก้เงินค่า OT" : "ใส่เงินค่า OT"}</h2>
      {worker && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="วิธีใส่เงิน">
          <button type="button" aria-pressed={mode === "manual"} onClick={() => setMode("manual")} className={chip(mode === "manual")}>กรอกยอดเอง</button>
          <button type="button" aria-pressed={mode === "daily"} onClick={() => setMode("daily")} className={chip(mode === "daily")}>คิดจากค่าแรงรายวัน</button>
        </div>
      )}
      {mode === "daily" && worker ? (
        <>
          <label className="flex flex-wrap items-center gap-2 text-sm text-(--ink)">
            <span>ค่าแรงวันละ</span>
            <input inputMode="decimal" className={`${field} w-28 text-right text-base`} value={wage} onChange={(e) => setWage(e.target.value)} placeholder="0" />
            <span>บาท</span>
          </label>
          <label className="flex flex-wrap items-center gap-2 text-sm text-(--ink)">
            <span>ทำงานปกติวันละ</span>
            <input inputMode="decimal" className={`${field} w-20 text-right text-base`} value={hours} onChange={(e) => setHours(e.target.value)} />
            <span>ชม.</span>
            {h === null && <span className="text-xs text-red-700">ใส่ได้ 1–24</span>}
          </label>
          <div className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold text-(--ink)">อัตรา OT</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="อัตรา OT">
              {[...new Set([worker.pct, ...WORKER_OT_PRESETS])].sort((x, y) => x - y).map((x) => (
                <button key={x} type="button" aria-pressed={pct === x && !custom} onClick={() => { setPct(x); setCustom(""); }} className={chip(pct === x && !custom)}>{multText(x)}</button>
              ))}
              <label className={`flex items-center gap-1 ${chip(!!custom)}`}>
                ×
                <input
                  inputMode="decimal"
                  aria-label="อัตราอื่น (เท่า)"
                  placeholder="อื่น ๆ"
                  value={custom}
                  onChange={(e) => {
                    const v = e.target.value.replace(/[^\d.]/g, "").slice(0, 4);
                    setCustom(v);
                    setPct(v ? parseWorkerOtPercent(Number(v) * 100) : worker.pct);
                  }}
                  className="w-12 bg-transparent text-center outline-hidden placeholder:text-(--ink-soft)"
                />
              </label>
            </div>
            {custom && pct === null && <span className="text-xs text-red-700">ใส่ได้ตั้งแต่ ×1 ถึง ×5 (เช่น 2.5)</span>}
          </div>
          <span className="text-xs text-(--ink-soft)">{calc ? `คิดจาก ${calc.formula}` : "ใส่ค่าแรงต่อวัน ระบบคิดค่าแรงต่อชั่วโมงให้"}</span>
        </>
      ) : (
        <>
          <label className="flex flex-wrap items-center gap-2 text-sm text-(--ink)">
            <span>จ่าย OT ครั้งนี้</span>
            <input inputMode="decimal" className={`${field} w-32 text-right text-base`} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" autoFocus />
            <span>บาท</span>
            <span className="text-xs text-(--ink-soft)">({hoursText(minutes)})</span>
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold text-(--ink)">
              หมายเหตุ <span className="font-normal text-(--ink-soft)">(ไม่บังคับ)</span>
            </span>
            <input className={`${field} w-full`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น ตกลงเหมาจ่าย" maxLength={200} />
          </label>
        </>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <button
        type="button"
        disabled={busy || result === null || result <= 0}
        className="inline-flex h-11 items-center justify-center gap-2 rounded-(--radius) bg-(--app) px-4 text-sm font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await setUnlinkedOtAmountAction(mode === "daily" ? { id, mode, value: round2(w), percent: pct, dayHours: h } : { id, mode, value: round2(a), note });
            if (!res.ok) {
              setError(res.error);
              return;
            }
            router.refresh();
          })
        }
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        บันทึกยอด{result ? ` ${baht(result)}` : ""}
      </button>
    </section>
  );
}
