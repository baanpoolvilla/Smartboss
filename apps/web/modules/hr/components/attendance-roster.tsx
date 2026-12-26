"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Avatar } from "@smartboss/ui/components/avatar";
import { Icon } from "@/components/icon";
import { FilterChips, type FilterChipOption } from "./design-kit-client";
import { AttendanceTimeline } from "./attendance-timeline";
import { TimeEventOriginDialog, type LoadOrigin } from "./time-event-origin-dialog";
import { eventSourceIcon, eventSourceLabel, formatTime } from "../lib/labels";
import type { TimeEvent } from "../lib/api";
import { useLocale, useTranslations } from "next-intl";
import { labelIn } from "@/lib/area-tx/labels";

export type RosterCategory = "ok" | "late" | "absent" | "off" | "noshift" | "starting";

export interface RosterRow {
  employmentId: string;
  name: string;
  code: string;
  category: RosterCategory;
  scheduledStartMinutes: number | null;
  firstScanAt?: string;
  /** สแกนครั้งล่าสุดของวัน (เมื่อสแกนมากกว่าหนึ่งครั้ง) = เวลาออกงาน */
  lastScanAt?: string;
  lateMinutes?: number;
  offLabel?: string;
  sourceType?: string | null;
}

const CATEGORY_DEFS: { key: RosterCategory; label: string; tone: string }[] = [
  { key: "ok", label: "มาแล้ว", tone: "var(--tone-ok)" },
  { key: "late", label: "สาย", tone: "var(--tone-warn)" },
  { key: "absent", label: "ขาด", tone: "var(--tone-danger)" },
  { key: "off", label: "หยุด/ลา", tone: "var(--tone-info)" },
  { key: "noshift", label: "ยังไม่ผูกกะ", tone: "var(--tone-muted)" },
  { key: "starting", label: "ยังไม่เริ่มนับเวลา", tone: "var(--tone-info)" },
];

/** 480 → "08:00" — เวลาเข้ากะเก็บเป็นนาทีจากเที่ยงคืน */
function fromMinutes(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/**
 * รายชื่อวันนี้แบบรวมเดียว — แทนที่การแยก "ลงเวลาแล้ว" กับ "ยังไม่ลงเวลา"
 * เป็นคนละ SectionCard ที่อยู่ไกลกัน (สเปคข้อ 4.1) ใช้ FilterChips กรองแทน
 * checkbox เล็กๆ ที่ไม่มีคำอธิบายว่ากดแล้วเกิดอะไร
 *
 * รายละเอียดการสแกนทีละครั้ง (Timeline เดิม) ไม่ได้ถูกตัดทิ้ง — ยุบไว้ใต้ปุ่ม
 * "ดูทุกครั้งที่มีการสแกน" เพราะเป็นข้อมูลที่มีค่าจริง (เห็นการตอกกลางวัน เช่น
 * พัก/ออกไซต์งานแล้วกลับ ซึ่งรายชื่อสรุปแบบคนละแถวบอกไม่ได้)
 */
export function AttendanceRoster({
  rows,
  timelineEvents,
  loadOrigin,
}: {
  rows: RosterRow[];
  timelineEvents: TimeEvent[];
  /** server action ส่งมาจากหน้า — ไม่ส่ง = ไอคอนช่องทางเป็นแค่ไอคอน กดไม่ได้ */
  loadOrigin?: LoadOrigin;
}) {
  const en = useLocale() === "en";
  const tx = useTranslations("hr");
  const [active, setActive] = useState<Set<string>>(new Set());
  const [showTimeline, setShowTimeline] = useState(false);
  const [originFor, setOriginFor] = useState<RosterRow | null>(null);

  const counts = useMemo(() => {
    const out: Record<RosterCategory, number> = { ok: 0, late: 0, absent: 0, off: 0, noshift: 0, starting: 0 };
    for (const row of rows) out[row.category]++;
    return out;
  }, [rows]);

  const options: FilterChipOption[] = CATEGORY_DEFS.filter((c) => counts[c.key] > 0).map((c) => ({
    key: c.key,
    label: tx(`cat.${c.key}`),
    count: counts[c.key],
    tone: c.tone,
  }));

  const visible = active.size === 0 ? rows : rows.filter((r) => active.has(r.category));

  function toggle(key: string) {
    setActive((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <FilterChips options={options} active={active} onToggle={toggle} />

      <div className="flex flex-col gap-2">
        {visible.length === 0 ? (
          <div className="rounded-(--radius) border border-(--line) bg-(--bg) p-10 text-center text-sm text-(--ink-soft)">
            {rows.length === 0 ? tx.raw("k243") : tx.raw("k244")}
          </div>
        ) : (
          visible.map((row) => {
            const def = CATEGORY_DEFS.find((c) => c.key === row.category)!;
            return (
              <div
                key={row.employmentId}
                className="flex flex-wrap items-center gap-3 rounded-(--radius) border border-(--line) bg-(--bg) p-3"
              >
                <Avatar name={row.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-(--ink)">{row.name}</p>
                  <p className="truncate text-[11px] text-(--ink-soft)">
                    {row.code}
                    {row.scheduledStartMinutes !== null && (
                      <>{tx.raw("k245")}{fromMinutes(row.scheduledStartMinutes)}</>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {(row.category === "ok" || row.category === "late") && row.firstScanAt && (
                    <>
                      <span className="font-mono text-sm tabular-nums text-(--ink)">{tx.raw("k246")}{formatTime(row.firstScanAt)}
                      </span>
                      {/* ยังสแกนครั้งเดียว = ยังไม่ออก ขึ้น --:-- จาง ๆ ให้รู้ว่ายังอยู่ */}
                      <span className={`font-mono text-sm tabular-nums ${row.lastScanAt ? "text-(--ink)" : "text-(--ink-soft)"}`}>{tx.raw("k247")}{row.lastScanAt ? formatTime(row.lastScanAt) : "--:--"}
                      </span>
                    </>
                  )}
                  {row.category === "late" && (
                    <>
                      <span
                        className="rounded-full px-2 py-px text-[10px] font-medium"
                        style={{ color: def.tone, backgroundColor: `color-mix(in srgb, ${def.tone} 14%, transparent)` }}
                      >{tx.raw("k248")}{row.lateMinutes}{tx.raw("k249")}</span>
                    </>
                  )}
                  {row.category === "absent" && (
                    <span
                      className="rounded-full px-2 py-px text-[10px] font-medium"
                      style={{ color: def.tone, backgroundColor: `color-mix(in srgb, ${def.tone} 14%, transparent)` }}
                    >{tx.raw("k250")}</span>
                  )}
                  {(row.category === "off" || row.category === "starting") && (
                    <span
                      className="rounded-full px-2 py-px text-[10px] font-medium"
                      style={{ color: def.tone, backgroundColor: `color-mix(in srgb, ${def.tone} 14%, transparent)` }}
                    >
                      {row.offLabel ?? tx.raw("k251")}
                    </span>
                  )}
                  {row.category === "noshift" && (
                    <Link prefetch={false}
                      href={`/hr/employees/${row.employmentId}`}
                      className="rounded-full px-2 py-px text-[10px] font-medium hover:underline"
                      style={{ color: def.tone, backgroundColor: `color-mix(in srgb, ${def.tone} 14%, transparent)` }}
                      title={tx.raw("k252")}
                    >{tx.raw("k253")}</Link>
                  )}
                </div>

                {row.sourceType &&
                  (loadOrigin ? (
                    // กดดูว่าสแกนจากไหน — พิกัด/จุดเช็คอิน (มือถือ) หรือเครื่องสแกนเครื่องไหน
                    <button
                      type="button"
                      onClick={() => setOriginFor(row)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-(--ink-soft) transition-colors hover:text-(--ink) hover:ring-2 hover:ring-(--app)/30 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--app)/40"
                      style={{ backgroundColor: "var(--bg-soft)" }}
                      title={tx("k254", { p0: labelIn(eventSourceLabel(row.sourceType), en) })}
                      aria-label={tx("k255", { p0: row.name })}
                    >
                      <Icon name={eventSourceIcon(row.sourceType)} className="h-4 w-4" />
                    </button>
                  ) : (
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-(--ink-soft)"
                      style={{ backgroundColor: "var(--bg-soft)" }}
                      title={labelIn(eventSourceLabel(row.sourceType), en)}
                    >
                      <Icon name={eventSourceIcon(row.sourceType)} className="h-4 w-4" />
                    </span>
                  ))}
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-(--line) pt-3">
        <button
          type="button"
          onClick={() => setShowTimeline((v) => !v)}
          className="text-xs font-medium text-(--app-strong,var(--ink)) hover:underline"
        >
          {showTimeline ? tx.raw("k256") : tx.raw("k257")}{tx.raw("k258")}{timelineEvents.length}{tx.raw("k259")}</button>
        {showTimeline && (
          <div className="mt-3">
            <AttendanceTimeline events={timelineEvents} />
          </div>
        )}
      </div>

      {originFor && loadOrigin && (
        <TimeEventOriginDialog
          name={originFor.name}
          events={timelineEvents.filter((ev) => ev.employment_id === originFor.employmentId)}
          loadOrigin={loadOrigin}
          onClose={() => setOriginFor(null)}
        />
      )}
    </div>
  );
}
