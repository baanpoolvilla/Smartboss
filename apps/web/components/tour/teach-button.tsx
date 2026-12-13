"use client";

import { GraduationCap } from "lucide-react";
import { startGuidedTour } from "./tour-client";

/** ปุ่ม "สอนฉัน" — เริ่มทัวร์บนหน้าจริง (step = ขั้นที่เริ่ม) แล้วกลับมาหน้านี้เมื่อจบ */
export function TeachButton({
  tour,
  step,
  label = "สอนฉัน",
  primary = false,
  testid,
}: {
  tour: string;
  step?: number;
  label?: string;
  primary?: boolean;
  testid?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testid}
      data-tour-id={tour}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        startGuidedTour(tour, { step, returnTo: window.location.pathname + window.location.search });
      }}
      className={
        primary
          ? "inline-flex items-center justify-center gap-1.5 rounded-(--radius) bg-(--brand-navy) px-4 py-2 text-sm font-semibold text-white hover:brightness-110"
          : "inline-flex shrink-0 items-center gap-1 rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-1.5 text-sm font-semibold text-(--brand-navy) hover:bg-(--bg-soft)"
      }
    >
      <GraduationCap className="h-4 w-4" />
      {label}
    </button>
  );
}
