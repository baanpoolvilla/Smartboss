"use client";

import { useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import { Calendar } from "@/modules/report_task/components/ui/calendar";
import { enGB as enDateFns, th as thDateFns } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { cn } from "@/modules/report_task/lib/utils";
import { useBoardTx } from "@/lib/area-tx/board";

const toYMD = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Format this field's own `date` (built as LOCAL midnight below, to match
 * what the calendar widget highlights) using LOCAL getters. The shared
 * `formatDate` in lib/format.ts is deliberately UTC-forced for stored
 * date-only fields (dueDate etc., anchored to UTC midnight) — using it here
 * on a local-midnight Date rolls the displayed day back for positive UTC
 * offsets (e.g. Bangkok), which is the "picked 25th, shows 24th" bug.
 *
 * Numeric dd/mm/yyyy — same fixed format as every other date in report_task
 * (lib/format.ts's formatDate), not a spelled-out Thai month.
 */
function formatLocal(d: Date) {
  const pad2 = (n: number) => String(n).padStart(2, "0");
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

const PICKER_START = new Date(2024, 0, 1);
const PICKER_END = new Date(2036, 11, 31);

/** dd/mm/yyyy date field — replaces the native <input type="date"> whose
 *  display format follows the OS locale (mm/dd/yyyy). Value is a YYYY-MM-DD string. */
export function DatePickerField({
  value,
  onChange,
  className,
  minDate,
  maxDate,
  aboveModal = false,
  startYear,
  placeholder = "เลือกวันที่",
  display,
  trailing,
  calendarProps,
}: {
  value: string;
  onChange: (ymd: string) => void;
  className?: string;
  /** YYYY-MM-DD — dates before this are greyed out and unpickable. */
  minDate?: string;
  /** YYYY-MM-DD — วันหลังจากนี้เลือกไม่ได้ */
  maxDate?: string;
  /** ใช้ใน Modal (z-90): ปฏิทินต้องลอยเหนือหน้าต่าง ไม่งั้นเปิดอยู่ข้างหลังแล้วกดไม่ได้ */
  aboveModal?: boolean;
  /** ปีแรกที่เลือกได้ (ไม่ใส่ = 2024) — เช่น วันติดตั้งของเก่า */
  startYear?: number;
  placeholder?: string;
  /** ข้อความแทน dd/mm/yyyy เมื่อเลือกวันแล้ว */
  display?: ReactNode;
  /** ป้ายท้ายช่อง เช่น "เลือกวัน" */
  trailing?: ReactNode;
  /** หน้าตาปฏิทิน (ไม่ใส่ = แบบเดิม) */
  calendarProps?: { className?: string; showOutsideDays?: boolean; formatters?: { formatYearDropdown?: (d: Date) => string } };
}) {
  const tx = useBoardTx();
  const [open, setOpen] = useState(false);
  const date = value ? new Date(`${value}T00:00:00`) : undefined;
  const minDateObj = minDate ? new Date(`${minDate}T00:00:00`) : undefined;
  const maxDateObj = maxDate ? new Date(`${maxDate}T00:00:00`) : undefined;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            // อยู่ในฟอร์มได้ (ฟอร์มใบงาน) — ไม่ระบุ type ปุ่มจะเป็น submit กดเลือกวันแล้วฟอร์มถูกส่ง
            type="button"
            className={cn(
              // min-w-0: a flex item's default min-width is its content's own
              // width, which blocks it from ever shrinking below that no
              // matter how little room is left — next to two fixed-width time
              // inputs in a narrow dialog (see add-todo-dialog.tsx's meeting
              // row) that pushed the whole row past the dialog's own edge
              // instead of the date text just truncating.
              "flex min-w-0 items-center gap-2 w-full h-9 rounded-lg border border-[var(--line)] bg-white px-3 text-sm text-left hover:border-[var(--brand-green)] transition-colors",
              className
            )}
          >
            <CalendarDays className="h-4 w-4 text-[var(--ink-soft)] shrink-0" />
            <span className={cn("truncate", !date && "text-[var(--ink-soft)]")}>
              {date ? (display ?? formatLocal(date)) : tx.label(placeholder)}
            </span>
            {trailing}
          </button>
        }
      />
      <PopoverContent align="start" className="w-auto p-0" positionerClassName={aboveModal ? "isolate z-95" : undefined}>
        <Calendar
          mode="single"
          {...calendarProps}
          locale={tx.en ? enDateFns : thDateFns}
          weekStartsOn={0}
          captionLayout="dropdown"
          startMonth={minDateObj ?? (startYear ? new Date(startYear, 0, 1) : PICKER_START)}
          endMonth={maxDateObj ?? PICKER_END}
          selected={date}
          defaultMonth={date}
          disabled={[...(minDateObj ? [{ before: minDateObj }] : []), ...(maxDateObj ? [{ after: maxDateObj }] : [])]}
          onSelect={(d) => {
            // แตะวันที่เลือกไว้อยู่แล้ว ปฏิทินส่ง undefined มา — ค่าคงเดิม แต่ต้องปิดปฏิทินเหมือนกัน (เดิมค้างเปิดอยู่)
            if (d) onChange(toYMD(d));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
