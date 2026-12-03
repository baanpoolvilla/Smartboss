"use client";

import { useEffect, useRef, useState } from "react";
import { DatePickerField } from "@/modules/report_task/components/shared/date-picker-field";
import { cn } from "@/modules/report_task/lib/utils";

/**
 * ช่องวันที่ในฟอร์มแจ้งซ่อม: กดเลือกจากปฏิทิน แสดง วัน/เดือน/ปี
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
        <DatePickerField value={value} onChange={set} minDate={minDate} aboveModal={aboveModal} startYear={startYear} placeholder={placeholder} className={cn("h-11 font-normal text-(--ink)", className)} />
      </div>
      {clearable && value && !disabled && (
        <button type="button" onClick={() => set("")} className="shrink-0 cursor-pointer text-xs text-(--ink-soft) hover:underline">
          ล้าง
        </button>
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
