"use client";

import { Button } from "@/modules/report_task/components/ui/button";
import { DatePickerField } from "@/modules/report_task/components/shared/date-picker-field";
import { type DatePreset } from "@/modules/report_task/lib/date-filter";
import { cn } from "@/modules/report_task/lib/utils";
import { CalendarDays, CalendarRange, CalendarClock, LayoutGrid, SlidersHorizontal } from "lucide-react";
import { useReportSharedTx } from "@/lib/area-tx/report-shared";

// One flat segmented control, not "3 primary pills + divider + 2 plain-text
// buttons" (the previous split) — that read as two different controls stuck
// together, and the divider style put every one of these on the same footing
// as a genuinely different, disjointed thing next to it. All five presets
// are the same kind of choice (which window of time), so they get the same
// pill treatment, in the order someone's most to least likely to reach for
// them.
const presets: { id: DatePreset; label: string; icon: typeof CalendarDays }[] = [
  { id: "today", label: "รายวัน", icon: CalendarDays },
  { id: "week", label: "รายสัปดาห์", icon: CalendarRange },
  { id: "month", label: "รายเดือน", icon: CalendarClock },
  { id: "all", label: "ทั้งหมด", icon: LayoutGrid },
  { id: "custom", label: "กำหนดเอง", icon: SlidersHorizontal },
];

/**
 * Pure presentational date-range picker — the same preset/custom-range UI
 * used by both the Task report filter (useReportFilterStore) and the Report
 * (report-feed) filter (useReportFeedFilterStore). Each domain keeps its own
 * store (a Task cross-filter dim doesn't mean anything for report-feed posts,
 * so they can't share one store) but both get the identical control here
 * instead of two hand-copied implementations drifting apart.
 */
export function DatePresetPicker({
  preset,
  customFrom,
  customTo,
  onPresetChange,
  onCustomRangeChange,
  /** "inline" drops the card chrome (border/bg/padding) — for a filter bar
   * that already supplies its own surface (e.g. ภาพรวมทั้งหมด's `--bg-soft`
   * strip), so it doesn't end up card-inside-a-card. */
  variant = "card",
  /** Skips this component's own "ล้างตัวกรอง" button — for a caller that
   * already has its own clear-all control elsewhere (e.g. a popover panel
   * with a "ล้างตัวกรอง" link in its header) and would otherwise show two of
   * them stacked awkwardly close together ("ปุ่มล้างตัวกรองก็ทับ"). */
  hideClearButton = false,
  /** Extra classes on the outer wrapper — e.g. `w-full min-w-0 sm:w-auto` so
   * a caller placing this inside a flex row can force it onto its own line
   * on a narrow screen instead of it overflowing/getting clipped past a
   * sibling (a flex item won't shrink below its content width, and thus
   * won't let the segmented control's own `overflow-x-auto` below kick in,
   * without `min-w-0` from the caller). */
  className,
}: {
  preset: DatePreset;
  customFrom: string;
  customTo: string;
  onPresetChange: (preset: DatePreset) => void;
  onCustomRangeChange: (from: string, to: string) => void;
  variant?: "card" | "inline";
  hideClearButton?: boolean;
  className?: string;
}) {
  const tx = useReportSharedTx();
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 print:hidden",
        variant === "card" && "rounded-xl border border-[var(--line)] bg-white p-2",
        className
      )}
    >
      <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-soft)] p-1 max-w-full overflow-x-auto">
        {presets.map((p) => {
          const Icon = p.icon;
          const active = preset === p.id;
          return (
            <button
              key={p.id}
              onClick={() => onPresetChange(p.id)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-all shrink-0",
                // Active always reads as a white pill lifted off this
                // group's own bg-soft tray — that contrast holds regardless
                // of what surface the picker itself sits on (a white card,
                // or an already-bg-soft filter strip like ภาพรวมทั้งหมด's),
                // unlike keying the active state off the *outer* background
                // which used to go invisible whenever the two matched.
                active
                  ? "bg-[var(--brand-green)] text-white shadow-sm"
                  : "text-[var(--ink-soft)] hover:bg-white/70 hover:text-[var(--ink)]"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {tx.label(p.label)}
            </button>
          );
        })}
      </div>

      {preset === "custom" && (
        <div className="flex items-center gap-2 flex-wrap">
          <DatePickerField
            value={customFrom}
            onChange={(v) => onCustomRangeChange(v, customTo)}
            className="w-[150px] max-w-full"
          />
          <span className="text-[var(--ink-soft)] text-sm">{tx.raw("k138")}</span>
          <DatePickerField
            value={customTo}
            onChange={(v) => onCustomRangeChange(customFrom, v)}
            className="w-[150px] max-w-full"
            minDate={customFrom || undefined}
          />
        </div>
      )}

      {preset !== "all" && !hideClearButton && (
        <Button variant="ghost" size="sm" className="ml-auto text-[var(--ink-soft)]" onClick={() => onPresetChange("all")}>{tx.raw("k139")}</Button>
      )}
    </div>
  );
}
