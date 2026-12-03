"use client";

import { useEffect, useRef, useState } from "react";
import { DatePickerField } from "@/modules/report_task/components/shared/date-picker-field";
import { Calendar } from "@/modules/report_task/components/ui/calendar";
import { th } from "date-fns/locale";
import { cn } from "@/modules/report_task/lib/utils";

/** "7 ธ.ค. 2569" — เดือนเป็นคำ อ่านสลับกับวันไม่ได้ (weekday = ใส่วันในสัปดาห์นำหน้า) */
export function thaiDateText(ymd: string, weekday = false): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString("th-TH", { ...(weekday ? { weekday: "long" as const } : {}), day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

// ปฏิทินของแจ้งซ่อม: ช่องวันใหญ่ขึ้น ปีเป็น พ.ศ. ตรงกับวันที่ที่โชว์ วันที่เลือกเป็นสีกรมท่า
const calendarProps = {
  className: "[--cell-size:--spacing(10)] [&_[data-selected-single=true]]:bg-(--brand-navy-fill,#1b2537) [&_[data-selected-single=true]]:text-white [&_[data-selected-single=true]]:font-bold",
  formatters: { formatYearDropdown: (d: Date) => String(d.getFullYear() + 543) },
};

const END = new Date(2036, 11, 31);

/** ปฏิทินกางไว้เลย กดวันได้ทันที ไม่ต้องกดเปิดก่อน + บอกวันที่เลือกเป็นคำ */
export function InlineDatePicker({ value, onChange, minDate, label }: { value: string; onChange: (ymd: string) => void; minDate: string; label: string }) {
  const min = new Date(`${minDate}T00:00:00`);
  const date = value ? new Date(`${value}T00:00:00`) : undefined;
  return (
    <div role="group" aria-label={label} className="w-fit max-w-full overflow-hidden rounded-lg border border-(--line) bg-(--bg) font-normal">
      <p className="border-b border-(--line) px-3 py-2 text-sm text-(--ink)" aria-live="polite" data-testid="inline-date-text">
        {value ? (
          <>
            เลือกไว้: <b>{thaiDateText(value, true)}</b>
          </>
        ) : (
          "กดวันที่ในปฏิทิน"
        )}
      </p>
      <Calendar
        mode="single"
        {...calendarProps}
        locale={th}
        weekStartsOn={0}
        captionLayout="dropdown"
        startMonth={min}
        endMonth={END}
        selected={date}
        defaultMonth={date}
        disabled={{ before: min }}
        onSelect={(d) => d && onChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`)}
      />
    </div>
  );
}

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
    <div id={id} role="group" aria-label={label} className="@container relative flex min-w-0 items-center gap-2">
      <div inert={disabled} className={cn("min-w-0 flex-1", disabled && "opacity-60")}>
        <DatePickerField value={value} onChange={set} minDate={minDate} aboveModal={aboveModal} startYear={startYear} placeholder={placeholder}
          display={value ? thaiDateText(value) : undefined}
          calendarProps={calendarProps}
          trailing={
            disabled ? undefined : (
              <span className="ml-auto hidden shrink-0 rounded-md @[14rem]:inline bg-(--brand-navy,#1b2537) px-2.5 py-1 text-xs font-semibold text-white">{value ? "เปลี่ยน" : "เลือกวัน"}</span>
            )
          }
          className={cn("h-11 font-normal text-(--ink)", className)} />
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
