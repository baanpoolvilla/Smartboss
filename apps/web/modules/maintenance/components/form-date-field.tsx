"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DatePickerField } from "@/modules/report_task/components/shared/date-picker-field";
import { ChevronDown } from "lucide-react";
import { cn } from "@/modules/report_task/lib/utils";
import { useLocale, useTranslations } from "next-intl";

/** "7 ธ.ค. 2569" — เดือนเป็นคำ อ่านสลับกับวันไม่ได้ */
export function thaiDateText(ymd: string, year: "numeric" | "2-digit" = "numeric", en = false): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString(en ? "en-GB" : "th-TH", { day: "numeric", month: "short", year, timeZone: "UTC" });
}

/**
 * วันที่ในช่อง ไม่ตกบรรทัด ไม่ล้น — วัดจากฟอนต์จริงของเครื่อง (Android กว้างกว่า Windows) แล้วเลือกขั้นที่พอ:
 *   1. "28 เม.ย. 2569" ปีเต็ม
 *   2. "28 เม.ย. 69" ปีสองหลัก
 *   3. ปีสองหลัก + ซ่อนลูกศรท้ายช่อง (ไอคอนปฏิทินหน้าช่องยังบอกว่ากดได้)
 *   4. ยังไม่พออีก ตัด "…" (truncate ของช่อง) เป็นทางสุดท้าย
 * ไม่ใช้ CSS container query — มันทำให้ปุ่มไม่มีความกว้างของตัวเอง วางในแถว flex แล้วหดเหลือแค่ไอคอน
 */
function DateText({ ymd, tight, onTight }: { ymd: string; tight: boolean; onTight: (v: boolean) => void }) {
  const en = useLocale() === "en";
  const full = thaiDateText(ymd, "numeric", en);
  const short = thaiDateText(ymd, "2-digit", en);
  const fullRef = useRef<HTMLSpanElement>(null);
  const shortRef = useRef<HTMLSpanElement>(null);
  const chevW = useRef(0);
  const tightRef = useRef(tight);
  useLayoutEffect(() => {
    tightRef.current = tight;
  }, [tight]);
  const [useShort, setUseShort] = useState(false);
  useLayoutEffect(() => {
    const m = fullRef.current;
    const btn = m?.closest("button");
    if (!m || !btn) return;
    const check = () => {
      const cs = getComputedStyle(btn);
      const gap = parseFloat(cs.columnGap) || 0;
      const shown = (k: Element) => getComputedStyle(k).display !== "none";
      const chev = btn.querySelector("[data-date-chevron]");
      // ความกว้างลูกศร: วัดตอนมันโชว์ · ตอนเราซ่อนเองใช้ค่าที่จำไว้ (ซ่อนโดยหน้าที่เรียก = 0) — ห้ามคิดจากสภาพที่ซ่อนอยู่ ไม่งั้นสลับไปมา
      if (chev && shown(chev)) chevW.current = chev.getBoundingClientRect().width + gap;
      else if (!tightRef.current) chevW.current = 0;
      const others = [...btn.children].filter((k) => !k.contains(m) && k !== chev && shown(k));
      const base = btn.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
        - others.reduce((n, k) => n + k.getBoundingClientRect().width + gap, 0);
      const room = base - chevW.current;
      const fw = m.getBoundingClientRect().width;
      const sw = shortRef.current!.getBoundingClientRect().width;
      setUseShort(fw > room + 0.5);
      onTight(sw > room + 0.5 && chevW.current > 0);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(btn);
    return () => ro.disconnect();
  }, [full, short, onTight]);
  return (
    <>
      {/* ตัววัดความกว้างข้อความ — มองไม่เห็น ไม่กินที่ */}
      <span ref={fullRef} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 whitespace-nowrap">{full}</span>
      <span ref={shortRef} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 whitespace-nowrap">{short}</span>
      {useShort ? short : full}
    </>
  );
}

// ปฏิทินของแจ้งซ่อม: ช่องวันใหญ่ขึ้น ไม่โชว์วันของเดือนอื่น ปีเป็น พ.ศ. ตรงกับวันที่ที่โชว์ วันที่เลือกเป็นสีกรมท่า
const calendarProps = {
  className: "[--cell-size:--spacing(9)] bg-transparent [&_[data-selected-single=true]]:bg-(--brand-navy-fill,#1b2537) [&_[data-selected-single=true]]:text-white [&_[data-selected-single=true]]:font-bold [&_[data-selected-single=true]]:ring-0!",
  showOutsideDays: false,
  formatters: { formatYearDropdown: (d: Date) => String(d.getFullYear() + 543) },
};

/**
 * ช่องวันที่ในฟอร์มแจ้งซ่อม: กดเลือกจากปฏิทิน แสดงวันเป็นคำไทย
 * ช่องวันที่ของเบราว์เซอร์เรียงตามภาษาเครื่อง (เดือน/วัน/ปี) พิมพ์แล้วสลับวันกับเดือน (ผู้ใช้ 3/12/2569)
 * ส่งค่า YYYY-MM-DD ในชื่อช่องเดิม
 */
export function FormDateField({
  name,
  defaultValue = "",
  value: controlled,
  onChange,
  minDate,
  required,
  disabled,
  clearable,
  aboveModal,
  startYear,
  className,
  id,
  label,
  placeholder,
}: {
  name?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (ymd: string) => void;
  minDate?: string;
  required?: boolean;
  disabled?: boolean;
  clearable?: boolean;
  aboveModal?: boolean;
  startYear?: number;
  className?: string;
  id?: string;
  /** ชื่อช่องให้โปรแกรมอ่านจอ เมื่อไม่มีหัวข้อบนจอ */
  label?: string;
  placeholder?: string;
}) {
  const tx = useTranslations("maint");
  const en = useLocale() === "en";
  const [inner, setInner] = useState(defaultValue);
  const [from, setFrom] = useState(defaultValue);
  if (from !== defaultValue) {
    setFrom(defaultValue);
    setInner(defaultValue);
  }
  const value = controlled ?? inner;
  const set = (v: string) => {
    setInner(v);
    onChange?.(v);
  };
  const ref = useRef<HTMLInputElement>(null);
  const [tight, setTight] = useState(false);
  // บันทึกแล้วฟอร์มล้างช่องอื่นเอง — ช่องนี้ล้างตาม
  useEffect(() => {
    const form = ref.current?.form;
    if (!form || controlled !== undefined) return;
    const reset = () => setInner(defaultValue);
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [defaultValue, controlled]);

  return (
    <div id={id} role="group" aria-label={label} className="relative flex min-w-0 items-center gap-2">
      <div inert={disabled} className={cn("min-w-0 flex-1", disabled && "opacity-60")}>
        <DatePickerField value={value} onChange={set} minDate={minDate} aboveModal={aboveModal} startYear={startYear} placeholder={placeholder ?? tx.raw("k13")}
          display={value ? <DateText ymd={value} tight={tight} onTight={setTight} /> : undefined}
          calendarProps={en ? { ...calendarProps, formatters: undefined } : calendarProps}
          trailing={<ChevronDown data-date-chevron="" className={cn("ml-auto h-4 w-4 shrink-0 text-(--ink-soft)", tight && value && "hidden")} aria-hidden="true" />}
          className={cn("h-11 whitespace-nowrap font-normal text-(--ink)", className)} />
      </div>
      {clearable && value && !disabled && (
        <button type="button" onClick={() => set("")} className="shrink-0 cursor-pointer text-xs text-(--ink-soft) hover:underline">{tx.raw("k14")}</button>
      )}
      {/* ช่องที่ส่งค่าจริง — ไม่ใช้ hidden เพราะเบราว์เซอร์ไม่เตือนช่องบังคับให้ */}
      <input
        ref={ref}
        type="text"
        name={name}
        value={value}
        onChange={() => {}}
        required={required}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-4 h-px w-px opacity-0"
      />
    </div>
  );
}
