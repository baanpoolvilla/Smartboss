import Link from "next/link";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { LOG_SECTIONS, type LogSectionKey } from "@/modules/admin/lib/log-feed";

/**
 * แถวบนของหน้าประวัติบนจอเล็ก (ผู้ใช้ 2/1/2570 "มือถือเยอะเกินไป มันรก"): เลือกโมดูลในช่องเดียว + ปุ่มกรอง
 * ปุ่มกรองคือ label ของช่องติ๊ก `filterId` ที่หน้านั้นวางไว้ก่อนฟอร์ม (กางฟอร์มด้วย CSS ไม่ต้องใช้ JS)
 * จอใหญ่มีเมนูย่อยในแถบซ้ายและตัวกรองกางอยู่แล้ว จึงไม่แสดง
 */
export function LogSubmenu({ sections, current, en, filterId, filtered }: { sections: LogSectionKey[]; current: LogSectionKey | "all"; en: boolean; filterId: string; filtered: boolean }) {
  const items = [
    { key: "all", href: "/admin/audit", label: en ? "All modules" : "รวมทุกโมดูล" },
    ...sections.map((s) => ({ key: s, href: `/admin/audit/${s}`, label: en ? LOG_SECTIONS[s].en : LOG_SECTIONS[s].th })),
  ];
  return (
    <div className="mb-2 flex items-start gap-2 lg:hidden">
      <details key={current} className="group relative min-w-0 flex-1">
        <summary className="flex h-9 cursor-pointer list-none items-center justify-between gap-2 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm font-semibold text-(--ink) [&::-webkit-details-marker]:hidden">
          <span className="truncate">{items.find((i) => i.key === current)?.label}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-(--ink-soft) group-open:rotate-180" aria-hidden="true" />
        </summary>
        <nav className="absolute inset-x-0 top-10 z-20 overflow-hidden rounded-(--radius) border border-(--line) bg-(--bg) shadow-lg">
          {items.map((i) => (
            <Link
              key={i.key}
              href={i.href}
              aria-current={i.key === current ? "page" : undefined}
              className={`block px-3 py-2.5 text-sm ${i.key === current ? "bg-(--bg-soft) font-bold text-(--ink)" : "text-(--ink)"}`}
            >
              {i.label}
            </Link>
          ))}
        </nav>
      </details>
      <label htmlFor={filterId} className="flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm font-semibold text-(--ink) sm:hidden">
        <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
        {en ? "Filter" : "กรอง"}
        {filtered && <span className="h-2 w-2 rounded-full bg-(--brand-navy)" aria-label={en ? "filters on" : "กำลังกรองอยู่"} />}
      </label>
    </div>
  );
}
