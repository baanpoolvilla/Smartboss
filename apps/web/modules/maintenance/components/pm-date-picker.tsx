"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

import { cleanFixedDates } from "@/modules/maintenance/lib/pm-schedule";
import { useLocale, useTranslations } from "next-intl";

const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const MONTHS_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const DOW = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

const pad = (n: number) => String(n).padStart(2, "0");
const EN_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const EN_DOW = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const monthName = (m: number, en: boolean) => (en ? EN_MONTHS[m] : MONTHS[m]);

/** "03-05" → "5 มี.ค." */
export function mdShort(md: string, en = false): string {
  const m = Number(md.slice(0, 2)) - 1;
  return `${Number(md.slice(3, 5))} ${en ? EN_MONTHS[m]!.slice(0, 3) : MONTHS_SHORT[m]}`;
}

/**
 * ปฏิทินเลือกวัน PM (หลายวัน) — กดวันเพื่อเลือก/เอาออก · วันที่เลือกเป็นวงกลมสีกรมท่าเข้มเต็ม
 * ต่างจากวันธรรมดาและวันนี้ (วันนี้ = เส้นขอบ) · เก็บเป็น MM-DD ซ้ำทุกปี ตามระบบล็อกวัน PM เดิม
 * วันเดียวกันของเดือนอื่น ๆ ไม่เกี่ยว: กดแล้วเลือกเฉพาะเดือนนั้น (เช่น 5 ม.ค. ไม่ใช่ทุกวันที่ 5)
 */
export function PmDatePicker({
  value,
  onChange,
  today,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  /** YYYY-MM-DD ตามเวลาไทย */
  today: string;
}) {
  const tx = useTranslations("maint");
  const en = useLocale() === "en";
  const [ty, tm] = today.split("-").map(Number) as [number, number];
  const [view, setView] = useState({ y: ty, m: tm - 1 });
  const selected = new Set(value);

  const first = new Date(Date.UTC(view.y, view.m, 1)).getUTCDay();
  const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array<null>(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];

  function shift(delta: number) {
    const t = view.y * 12 + view.m + delta;
    setView({ y: Math.floor(t / 12), m: ((t % 12) + 12) % 12 });
  }
  function toggle(day: number) {
    const md = `${pad(view.m + 1)}-${pad(day)}`;
    onChange(cleanFixedDates(selected.has(md) ? value.filter((v) => v !== md) : [...value, md]));
  }

  return (
    <div className="flex flex-col gap-3" data-testid="pm-date-picker">
      <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-3 sm:max-w-sm">
        <div className="mb-2 flex items-center justify-between">
          <button type="button" onClick={() => shift(-1)} aria-label={tx.raw("m387")} className="rounded-full p-2 text-(--ink-soft) hover:bg-(--bg-soft)">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="text-sm font-semibold text-(--ink)">
            {monthName(view.m, en)} {en ? view.y : view.y + 543}
          </div>
          <button type="button" onClick={() => shift(1)} aria-label={tx.raw("m388")} className="rounded-full p-2 text-(--ink-soft) hover:bg-(--bg-soft)">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-xs text-(--ink-soft)">
          {(en ? EN_DOW : DOW).map((d) => (
            <div key={d} className="py-1">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-1 text-center">
          {cells.map((day, i) => {
            if (day == null) return <div key={`b${i}`} />;
            const md = `${pad(view.m + 1)}-${pad(day)}`;
            const on = selected.has(md);
            const isToday = view.y === ty && view.m === tm - 1 && day === Number(today.slice(8, 10));
            return (
              <button
                key={day}
                type="button"
                onClick={() => toggle(day)}
                aria-pressed={on}
                aria-label={`${day} ${monthName(view.m, en)}`}
                className={`mx-auto flex h-9 w-9 items-center justify-center rounded-full text-sm transition-colors ${
                  on
                    ? "bg-(--brand-navy) font-bold text-white"
                    : isToday
                      ? "border border-(--ink-soft) text-(--ink) hover:bg-(--bg-soft)"
                      : "text-(--ink) hover:bg-(--bg-soft)"
                }`}
              >
                {day}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-(--ink)">{tx.raw("m440")}{value.length}{tx.raw("m441")}</span>
          {value.length > 0 && (
            <button type="button" onClick={() => onChange([])} className="text-xs font-medium text-(--ink-soft) hover:underline">{tx.raw("m182")}</button>
          )}
        </div>
        {value.length === 0 ? (
          <span className="text-xs text-(--ink-soft)">{tx.raw("m442")}</span>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {value.map((md) => (
              <button
                key={md}
                type="button"
                onClick={() => onChange(value.filter((v) => v !== md))}
                aria-label={tx("m397", { p0: String(mdShort(md, en)) })}
                className="inline-flex items-center gap-1 rounded-full bg-(--brand-navy) px-2.5 py-1 text-xs font-medium text-white"
              >
                {mdShort(md, en)} <X className="h-3 w-3" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
