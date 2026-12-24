"use client";

import { useState } from "react";
import { useLocale } from "next-intl";

const cls = "h-11 w-full min-w-0 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-base text-(--ink) sm:text-sm";
const pad = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(Date.UTC(y || 2024, m || 1, 0)).getUTCDate();

/**
 * เลือกวันที่แบบ 3 ช่อง วัน / เดือน (เป็นคำ) / ปี — สำหรับวันที่ย้อนหลังหลายปี เช่น วันเริ่มงาน
 * ช่องวันที่ของเบราว์เซอร์เรียงตามภาษาเครื่อง สลับวันกับเดือนได้ และเลื่อนปฏิทินย้อนหลายปีลำบาก
 * ค่าเป็น YYYY-MM-DD · ยังเลือกไม่ครบ = ""
 */
export function DateSelects({
  label,
  value,
  onChange,
  text,
  hint,
  testid,
  years = 50,
}: {
  label: string;
  value: string;
  onChange: (ymd: string) => void;
  /** today ไม่ใส่ = ไม่มีปุ่มลัด */
  text: { day: string; month: string; year: string; today?: string };
  hint?: string;
  testid?: string;
  years?: number;
}) {
  const locale = useLocale();
  const thai = locale === "th";
  const [part, setPart] = useState(() => ({ y: Number(value.slice(0, 4)) || 0, m: Number(value.slice(5, 7)) || 0, d: Number(value.slice(8, 10)) || 0 }));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const thisYear = Number(today.slice(0, 4));
  const set = (next: typeof part) => {
    // เปลี่ยนเดือนแล้ววันเกิน (31 → ก.พ.) = เลื่อนเป็นวันสุดท้ายของเดือน
    const p = { ...next, d: Math.min(next.d, daysIn(next.y, next.m)) };
    setPart(p);
    onChange(p.y && p.m && p.d ? `${p.y}-${pad(p.m)}-${pad(p.d)}` : "");
  };
  const lang = thai ? "th-TH" : "en-GB";
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0" data-testid={testid}>
      <legend className="mb-1 p-0 text-sm text-(--ink-soft)">{label}</legend>
      <div className="grid grid-cols-[1fr_1.7fr_1.2fr] gap-2">
        <select aria-label={text.day} value={part.d || ""} onChange={(e) => set({ ...part, d: Number(e.target.value) })} className={cls}>
          <option value="">{text.day}</option>
          {Array.from({ length: daysIn(part.y, part.m) }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
        <select aria-label={text.month} value={part.m || ""} onChange={(e) => set({ ...part, m: Number(e.target.value) })} className={cls}>
          <option value="">{text.month}</option>
          {Array.from({ length: 12 }, (_, i) => (
            <option key={i} value={i + 1}>
              {new Date(Date.UTC(2024, i, 1)).toLocaleDateString(lang, { month: "long", timeZone: "UTC" })}
            </option>
          ))}
        </select>
        <select aria-label={text.year} value={part.y || ""} onChange={(e) => set({ ...part, y: Number(e.target.value) })} className={cls}>
          <option value="">{text.year}</option>
          {Array.from({ length: years + 2 }, (_, i) => thisYear + 1 - i).map((y) => (
            <option key={y} value={y}>
              {thai ? y + 543 : y}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
        {hint && <p className="m-0 text-xs text-(--ink-soft)">{hint}</p>}
        {text.today && value !== today && (
          <button
            type="button"
            data-testid={testid ? `${testid}-today` : undefined}
            onClick={() => set({ y: thisYear, m: Number(today.slice(5, 7)), d: Number(today.slice(8, 10)) })}
            className="min-h-9 cursor-pointer text-sm font-medium text-(--brand-navy) underline"
          >
            {text.today}
          </button>
        )}
      </div>
    </fieldset>
  );
}
