"use client";

import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { PmDeleteButton } from "./pm-delete-button";
import { PmEarlyRound } from "./pm-early-round";
import { AssigneeAndCc } from "./multi-picker";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { todayBangkok } from "@/modules/maintenance/lib/no-past-date";
import {
  AlertCircle,
  AlertTriangle,
  CalendarCheck,
  CalendarSync,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Hash,
  Home as HomeIcon,
  Layers,
  Lock,
  Pencil,
  Plus,
  Repeat,
  User,
  Wrench,
} from "lucide-react";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Modal } from "./dialog";
import { NO_CATEGORY } from "./work-order-board";
import {
  monthGrid,
  occurrencesInMonth,
  type PmHistoryRound,
  type PmOccurrence,
  monthOfIso,
  parseIso,
  pmStatusOf,
  shiftMonth,
  thaiMonthLabel,
  THAI_DOW,
  type PmStatusKey,
  type YearMonth,
} from "@/modules/maintenance/lib/pm-calendar";
import { useTranslations } from "next-intl";
import { labelIn } from "@/modules/maintenance/lib/label-en";
import { errorText } from "@/lib/error-text";
import { enDateText } from "@/lib/en-date-text";

/** สถานะ PM — สี/ไอคอน/คำอธิบาย (ตรรกะการตัดสินอยู่ที่ lib/pm-calendar.ts) */
export const PM_STATUS: Record<
  PmStatusKey,
  { label: string; hint: string; color: string; Icon: typeof AlertCircle }
> = {
  overdue: {
    label: "เกินกำหนด",
    hint: "เลยกำหนดแล้วและยังไม่มีใบงาน — ต้องรีบจัดการ",
    color: "#D32F2F",
    Icon: AlertCircle,
  },
  dueSoon: {
    label: "ใกล้ถึงกำหนด",
    hint: "ครบกำหนดภายใน 7 วัน",
    color: "#E65100",
    Icon: AlertTriangle,
  },
  hasWorkOrder: {
    label: "เปิดใบงานแล้ว",
    hint: "มีใบงานรอดำเนินการอยู่แล้ว",
    color: "#1565C0",
    Icon: ClipboardCheck,
  },
  awaitingSchedule: {
    label: "รอนัดวัน",
    hint: "ทำครั้งล่าสุดเสร็จแล้ว รอนัดวันครั้งถัดไป",
    color: "#6A1B9A",
    Icon: CalendarSync,
  },
  onTrack: {
    label: "ตามกำหนด",
    hint: "ยังไม่ถึงกำหนด เกิน 7 วันขึ้นไป",
    color: "#2E7D32",
    Icon: CheckCircle2,
  },
};

export interface PmRow {
  id: string;
  title: string;
  description: string | null;
  propertyId: string;
  propertyName: string;
  /** ชื่อหมวดที่บ้านหลังนี้ถูกจัดไว้ · null = ยังไม่จัดหมวด */
  categoryName: string | null;
  assetId: string | null;
  assetName: string | null;
  frequencyLabel: string;
  /** รหัสความถี่ (weekly, monthly, …) — ไล่รอบที่จะถึงบนปฏิทิน */
  frequency: string;
  /** วันตั้งต้นของแผน YYYY-MM-DD */
  anchorInput: string | null;
  /** ใบงานของแต่ละรอบ (ย้อนหลัง 13 เดือน + ที่ยังเปิดอยู่) — วางลงวันของรอบบนปฏิทิน */
  history: PmHistoryRound[];
  mode: "continuous" | "yearlyRounds" | "limitedCount";
  roundsDone: number;
  totalRounds: number | null;
  roundsPerYear: number | null;
  /** ล็อกวันเอง (MM-DD ซ้ำทุกปี) — ว่าง = ใช้ความถี่ */
  fixedDates: string[];
  awaitingSchedule: boolean;
  daysUntilDue: number;
  nextDueLabel: string;
  /** YYYY-MM-DD — เป็นทั้งค่าใน input[type=date] และช่องวันบนปฏิทิน */
  nextDueInput: string;
  createdAtLabel: string;
  createdByName: string | null;
  assignedTo: string | null;
  assignedToName: string | null;
  /** แผนแบบกลุ่ม */
  groupMemberIds: string[];
  completionRule: string | null;
  checklist: { text: string; ownerId: string | null }[];
  requiresExpense: boolean;
  hasPendingWorkOrder: boolean;
  /** ใบงานที่ค้างอยู่ของ PM นี้ (ล่าสุด) — ตัวที่บล็อกไม่ให้ออกรอบใหม่ */
  pendingWorkOrderId: string | null;
  /** รอบที่เปิดใบแล้วและยังไม่ปิด เรียงตามวัน — nextDueLabel คือรอบถัดจากนี้ ไม่ใช่วันครบกำหนดของใบที่เปิดอยู่ */
  openRoundLabels: string[];
  /** YYYY-MM-DD ของใบที่เปิดอยู่ใบแรก — มีค่านี้ ช่องวันที่ในฟอร์มแก้คือวันครบกำหนดของใบนั้น */
  firstOpenRoundInput: string | null;
  /** คนสร้างแผนหรือผู้ดูแล — แก้วันแล้วใบที่เปิดอยู่เลื่อนตาม */
  canMoveRounds: boolean;
  /** มีใบรอบที่คนนี้มองไม่เห็น — แก้วันไม่ได้ (ดู pm-hidden-rounds.ts) */
  roundsHidden?: boolean;
  /** รอบในอนาคตที่คนตั้ง PM เลือกทำก่อนได้ — ว่าง = ไม่มีปุ่ม (ไม่ใช่คนตั้ง / ไม่ใช่แผนนับรอบ) */
  earlyRounds?: { value: string; label: string; dueLabel: string }[];
  /** แผนเดินแบบนับรอบ — ใบขึ้นเองในวันของรอบ ไม่ต้องกด "สร้างใบงาน" ตอนใกล้ถึง */
  roundMode?: boolean;
}

/** รอบที่ใบงานปิดแล้ว (บนปฏิทิน) — เขียวเดียวกับ "ตามกำหนด" แต่มี ✓ และวันที่ผ่านไปแล้วจางลง */
const DONE_COLOR = "#2E7D32";
const OCC_LABEL = { done: "ทำแล้ว", open: "เปิดใบงานแล้ว", planned: "รอบที่จะถึง" } as const;
/** จำนวนวันจาก a ถึง b (YYYY-MM-DD) */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** ลิงก์สร้างใบงานจาก PM — คัดลอกรูปแบบ description ของเดิมทั้งหมด */
function workOrderHref(s: PmRow, selfId: string | null): string {
  const description =
    `PM: ${s.title}\nกำหนด: ${s.nextDueLabel}\nความถี่: ${s.frequencyLabel}` +
    (s.description ? `\nรายละเอียด: ${s.description}` : "");
  const q = new URLSearchParams({
    title: s.title,
    propertyId: s.propertyId,
    description,
    pmScheduleId: s.id,
  });
  if (s.assetId) q.set("assetId", s.assetId);
  if (s.assignedTo) q.set("technicianId", s.assignedTo);
  else if (selfId) q.set("technicianId", selfId);
  return `/maintenance/work-orders/new?${q.toString()}`;
}

function Chip({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-(--ink-soft)">
      {icon}
      {label}
    </span>
  );
}

/** "03-03" → "3 มี.ค." */
/** ตัวย่อเดือนมาตรฐาน (ม.ค. … ธ.ค.) — เดิมตัด 3 ตัวแรกของชื่อเต็ม ได้ "ธัน." "มีน." ไม่ตรงกับที่คนเขียนกัน */
const TH_MON_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

const EN_MON_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "03-03" → "3 มี.ค." */
function mdLabel(md: string, en = false): string {
  const p = parseIso(`2024-${md}`);
  return `${p.day} ${en ? EN_MON_SHORT[p.month] : TH_MON_SHORT[p.month]}`;
}

/** วันที่แบบสั้นสำหรับหัวรายการ เช่น "21 ส.ค. 2569" */
function shortThaiDate(iso: string, en = false): string {
  const p = parseIso(iso);
  return en ? `${p.day} ${EN_MON_SHORT[p.month]} ${p.year}` : `${p.day} ${TH_MON_SHORT[p.month]} ${p.year + 543}`;
}

export function PmCalendar({
  schedules,
  canManage,
  selfIdForAssign,
  todayIso,
  scheduleNextAction,
  deleteAction,
  updateAction,
  frequencyOptions,
  userOptions,
  earlyRoundAction,
  lockDatesAction,
  windowDays = 14,
}: {
  schedules: PmRow[];
  canManage: boolean;
  /** ผู้ดูแลบ้านมอบงานให้ตัวเองอัตโนมัติ (เหมือนของเดิม) */
  selfIdForAssign: string | null;
  /**
   * วันนี้ในรูป YYYY-MM-DD คิดมาจากฝั่ง server
   *
   * ไม่ใช้ new Date() ในคอมโพเนนต์ เพราะจะได้คนละค่ากับตอน server render
   * (hydration mismatch) และจะไม่ตรงกับ daysUntilDue ที่คิดจากฝั่ง server อยู่แล้ว
   */
  todayIso: string;
  scheduleNextAction: (formData: FormData) => void | Promise<void>;
  deleteAction: (formData: FormData) => void | Promise<void>;
  updateAction: (formData: FormData) => void | Promise<void>;
  frequencyOptions: { value: string; label: string }[];
  /** ผู้ที่มอบหมายงาน PM ให้ได้ — ใช้ในกล่องแก้ไข */
  userOptions: { id: string; label: string }[];
  /** ทำรอบล่วงหน้า (คนตั้ง PM) */
  earlyRoundAction?: (formData: FormData) => Promise<{ error?: string; id?: string }>;
  /** ล็อกวันของแผนจากปฏิทิน (ผู้ที่แก้แผนได้) */
  lockDatesAction?: (formData: FormData) => Promise<{ error?: string }>;
  /** เวลาทำของใบรอบ (วัน) */
  windowDays?: number;
}) {
  const tx = useTranslations("maint");
  const en = tx.raw("lang") === "en";
  const [ym, setYm] = useState<YearMonth>(() => monthOfIso(todayIso));
  const [pick, setPick] = useState<
    { kind: "day"; iso: string } | { kind: "overdue" } | { kind: "awaiting" }
  >({ kind: "day", iso: todayIso });
  const [group, setGroup] = useState<string | null>(null);
  const [propertyId, setPropertyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<PmRow | null>(null);
  const [scheduling, setScheduling] = useState<PmRow | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  // โหมดล็อกวัน: กดวันบนปฏิทินเพื่อเลือก/เอาออก (เก็บเป็น MM-DD ซ้ำทุกปี) แล้วกดบันทึก
  const [locking, setLocking] = useState<{ id: string; title: string; dates: string[] } | null>(null);
  const [lockError, setLockError] = useState<string | null>(null);
  const [lockPending, startLock] = useTransition();
  const toggleLockDay = (iso: string) => {
    const md = iso.slice(5);
    setLocking((cur) => (cur ? { ...cur, dates: cur.dates.includes(md) ? cur.dates.filter((d) => d !== md) : [...cur.dates, md].sort() } : cur));
  };
  const saveLock = (dates: string[]) => {
    if (!locking || !lockDatesAction) return;
    const fd = new FormData();
    fd.set("id", locking.id);
    fd.set("dates", JSON.stringify(dates));
    startLock(async () => {
      const r = await lockDatesAction(fd);
      if (r?.error) setLockError(r.error);
      else {
        setLocking(null);
        setLockError(null);
      }
    });
  };

  const { groups, propertiesInGroup } = useMemo(() => {
    const map = new Map<string, { id: string; name: string }[]>();
    const seen = new Set<string>();
    for (const s of schedules) {
      if (seen.has(s.propertyId)) continue;
      seen.add(s.propertyId);
      const g = s.categoryName ?? NO_CATEGORY;
      const arr = map.get(g) ?? [];
      arr.push({ id: s.propertyId, name: s.propertyName });
      map.set(g, arr);
    }
    for (const arr of map.values())
      arr.sort((a, b) => a.name.localeCompare(b.name));
    // "ยังไม่จัดหมวด" ไปท้ายสุดเสมอ — มันไม่ใช่หมวดจริง
    const keys = Array.from(map.keys()).sort((a, b) => {
      if (a === NO_CATEGORY) return 1;
      if (b === NO_CATEGORY) return -1;
      return a.localeCompare(b, "th");
    });
    return {
      groups: keys,
      propertiesInGroup: group ? (map.get(group) ?? []) : [],
    };
  }, [schedules, group]);

  const visible = useMemo(() => {
    if (propertyId) return schedules.filter((s) => s.propertyId === propertyId);
    if (!group) return schedules;
    return schedules.filter((s) => (s.categoryName ?? NO_CATEGORY) === group);
  }, [schedules, group, propertyId]);

  // ทุกรอบของเดือนที่เปิดดู: ใบที่ทำแล้ว/เปิดอยู่ตามวันของรอบ + รอบที่จะถึงตามความถี่ (lib/pm-calendar.ts)
  const occByDate = useMemo(() => occurrencesInMonth(visible, ym), [visible, ym]);
  // วันที่เลือกอาจอยู่คนละเดือนกับที่เปิดดู (เลือกแล้วเลื่อนเดือน) — คิดรอบของเดือนนั้นแยก
  const pickIso = pick.kind === "day" ? pick.iso : null;
  const occOfPick = useMemo(() => {
    if (!pickIso) return [];
    const pm = monthOfIso(pickIso);
    const map = pm.year === ym.year && pm.month === ym.month ? occByDate : occurrencesInMonth(visible, pm);
    return map.get(pickIso) ?? [];
  }, [pickIso, ym, occByDate, visible]);
  const occColor = (o: PmOccurrence<PmRow>, iso: string) => {
    if (o.kind === "done") return DONE_COLOR;
    if (o.kind === "open") return PM_STATUS.hasWorkOrder.color;
    if (iso < todayIso) return PM_STATUS.overdue.color;
    return daysBetween(todayIso, iso) <= 7 ? PM_STATUS.dueSoon.color : PM_STATUS.onTrack.color;
  };

  /**
   * เกินกำหนด/รอนัดวัน ต้องดึงออกมาจากทุกเดือน ไม่ใช่เฉพาะเดือนที่เปิดดูอยู่
   *
   * ปฏิทินซ่อนอดีตโดยธรรมชาติ — งานที่เลยกำหนดตั้งแต่เดือนก่อนจะไม่มีวันโผล่
   * ขึ้นมาเองถ้าไม่ปักไว้ข้างบน ส่วน "รอนัดวัน" ยังไม่มีวันให้วางบนปฏิทินเลย
   */
  const overdue = useMemo(
    () =>
      visible
        .filter((s) => pmStatusOf(s) === "overdue")
        .sort((a, b) => a.daysUntilDue - b.daysUntilDue),
    [visible]
  );
  const awaiting = useMemo(
    () => visible.filter((s) => s.awaitingSchedule),
    [visible]
  );

  const cells = useMemo(() => monthGrid(ym), [ym]);

  const panel: { title: string; rows: PmRow[]; empty: string } =
    pick.kind === "overdue"
      ? {
          title: tx("m381", { p0: String(overdue.length) }),
          rows: overdue,
          empty: tx.raw("m382"),
        }
      : pick.kind === "awaiting"
        ? {
            title: tx("m383", { p0: String(awaiting.length) }),
            rows: awaiting,
            empty: tx.raw("m384"),
          }
        : {
            title: `${shortThaiDate(pick.iso, en)}${
              pick.iso === todayIso ? tx.raw("m385") : ""
            }`,
            rows: [...new Map(occOfPick.map((o) => [o.row.id, o.row])).values()],
            empty: tx.raw("m386"),
          };

  const chipStyle = (active: boolean) =>
    active
      ? { color: "#0F766E", borderColor: "#0D9488", backgroundColor: "#CCFBF1" }
      : { color: "var(--ink-soft)", borderColor: "var(--line)" };

  const selectedIso = pick.kind === "day" ? pick.iso : null;

  return (
    <div className="mx-auto">
      {/* ─── แถบเดือน ─── */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={tx.raw("m387")}
            onClick={() => setYm(shiftMonth(ym, -1))}
            className="rounded-full p-2 text-(--app-strong) hover:bg-(--bg-soft)"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <h2 className="min-w-[9.5rem] text-center text-base font-bold text-(--ink)">
            {thaiMonthLabel(ym, en)}
          </h2>
          <button
            type="button"
            aria-label={tx.raw("m388")}
            onClick={() => setYm(shiftMonth(ym, 1))}
            className="rounded-full p-2 text-(--app-strong) hover:bg-(--bg-soft)"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setYm(monthOfIso(todayIso));
            setPick({ kind: "day", iso: todayIso });
          }}
        >{tx.raw("m389")}</Button>

        <span className="text-xs text-(--ink-soft)">
          {visible.length}{tx.raw("m390")}</span>

        {canManage && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={() => setBatchOpen(true)}
          >
            <Layers className="h-4 w-4" />{tx.raw("m391")}</Button>
        )}
      </div>

      {/* ─── ตัวกรองบ้าน ─── */}
      {groups.length > 0 && (
        <Card className="mb-3 p-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setGroup(null);
                setPropertyId(null);
              }}
              className="rounded-full border px-3 py-1 text-xs"
              style={chipStyle(group === null && propertyId === null)}
            >{tx.raw("m392")}</button>
            {groups.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setGroup(group === g ? null : g);
                  setPropertyId(null);
                }}
                className="rounded-full border px-3 py-1 text-xs"
                style={chipStyle(group === g)}
              >
                {g}
              </button>
            ))}
          </div>
          {propertiesInGroup.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2 border-t border-(--line) pt-2">
              <button
                type="button"
                onClick={() => setPropertyId(null)}
                className="rounded-full border px-3 py-1 text-xs"
                style={chipStyle(propertyId === null)}
              >{tx.raw("m393")}</button>
              {propertiesInGroup.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    setPropertyId(propertyId === p.id ? null : p.id)
                  }
                  className="rounded-full border px-3 py-1 text-xs"
                  style={chipStyle(propertyId === p.id)}
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* ─── สองกลุ่มที่ปฏิทินแสดงไม่ได้ ต้องปักไว้ให้เห็นทุกเดือน ─── */}
      {(overdue.length > 0 || awaiting.length > 0) && (
        <div className="mb-3 flex flex-wrap gap-2">
          {overdue.length > 0 && (
            <AlertStrip
              meta={PM_STATUS.overdue}
              count={overdue.length}
              active={pick.kind === "overdue"}
              onClick={() =>
                setPick(
                  pick.kind === "overdue"
                    ? { kind: "day", iso: todayIso }
                    : { kind: "overdue" }
                )
              }
            />
          )}
          {awaiting.length > 0 && (
            <AlertStrip
              meta={PM_STATUS.awaitingSchedule}
              count={awaiting.length}
              active={pick.kind === "awaiting"}
              onClick={() =>
                setPick(
                  pick.kind === "awaiting"
                    ? { kind: "day", iso: todayIso }
                    : { kind: "awaiting" }
                )
              }
            />
          )}
        </div>
      )}

      {locking && (
        <Card className="mb-3 flex flex-col gap-2 p-3" style={{ borderColor: "#1D4ED8", backgroundColor: "#E8EFFD" }}>
          <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: "#1D4ED8" }}>
            <Lock className="h-4 w-4" aria-hidden="true" />{tx.raw("m394")}{locking.title}”
          </div>
          <p className="text-xs text-(--ink-soft)">{tx.raw("m395")}</p>
          <div className="flex flex-wrap gap-1.5">
            {locking.dates.length === 0 ? (
              <span className="text-xs text-(--ink-soft)">{tx.raw("m396")}</span>
            ) : (
              locking.dates.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleLockDay(`2024-${d}`)}
                  className="rounded-full border px-2.5 py-0.5 text-xs font-semibold"
                  style={{ color: "#1D4ED8", borderColor: "#1D4ED8", backgroundColor: "#fff" }}
                  aria-label={tx("m397", { p0: String(mdLabel(d, en)) })}
                >
                  {mdLabel(d, en)} ✕
                </button>
              ))
            )}
          </div>
          {lockError && <p className="text-xs" style={{ color: "#B91C1C" }}>{errorText(lockError)}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={lockPending || locking.dates.length === 0} onClick={() => saveLock(locking.dates)}>
              {lockPending ? tx.raw("saving") : tx("m398", { p0: String(locking.dates.length) })}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={lockPending} onClick={() => { setLocking(null); setLockError(null); }}>{tx.raw("m19")}</Button>
            {schedules.find((r) => r.id === locking.id)?.fixedDates.length ? (
              <Button type="button" size="sm" variant="outline" disabled={lockPending} onClick={() => saveLock([])}>{tx.raw("m399")}</Button>
            ) : null}
          </div>
        </Card>
      )}

      {/* ─── ตารางเดือน ─── */}
      <Card className="overflow-hidden p-0">
        <div className="grid grid-cols-7 border-b border-(--line) bg-(--bg-soft)">
          {THAI_DOW.map((d) => (
            <span
              key={d}
              className="py-2 text-center text-[11px] font-medium text-(--ink-soft)"
            >
              {d}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((cell, i) => {
            // วันของเดือนก่อน/ถัดไป — ช่องว่าง ไม่มีเลขวัน ไม่มีรายการ (ผู้ใช้ 24/11/2569 "แยกเป็นเดือน ๆ ไปเลย จะได้ไม่งง")
            if (!cell.inMonth) {
              return (
                <div
                  key={cell.iso}
                  aria-hidden="true"
                  className={`min-h-[62px] bg-(--bg-soft) sm:min-h-[94px] ${i % 7 !== 0 ? "border-l border-(--line)" : ""} ${i >= 7 ? "border-t border-(--line)" : ""}`}
                />
              );
            }
            const occs = occByDate.get(cell.iso) ?? [];
            const isToday = cell.iso === todayIso;
            const isPicked = cell.iso === selectedIso;
            const locked = !!locking && locking.dates.includes(cell.iso.slice(5));
            // วันที่ผ่านไปแล้ว — ยังแสดงรอบของวันนั้น แต่จางลง
            // ใบที่ยังเปิดค้างไม่จาง — ยังเป็นงานที่ต้องทำ
            const isPast = cell.iso < todayIso;
            const fadeOf = (o: PmOccurrence<PmRow>) => (isPast && o.kind !== "open" ? 0.5 : 1);
            return (
              <button
                key={cell.iso}
                type="button"
                onClick={() => (locking ? toggleLockDay(cell.iso) : setPick({ kind: "day", iso: cell.iso }))}
                aria-pressed={locking ? locking.dates.includes(cell.iso.slice(5)) : isPicked}
                aria-label={tx("m400", { p0: String(shortThaiDate(cell.iso, en)), p1: String(occs.length) })}
                className={`flex min-h-[62px] flex-col gap-1 p-1.5 text-left transition-colors sm:min-h-[94px] ${
                  i % 7 !== 0 ? "border-l border-(--line)" : ""
                } ${i >= 7 ? "border-t border-(--line)" : ""} ${
                  isPicked ? "" : "hover:bg-(--bg-soft)"
                }`}
                style={{
                  backgroundColor: locked ? "#E8EFFD" : isPicked && !locking ? "var(--app-pale)" : undefined,
                  boxShadow: locked ? "inset 0 0 0 2px #1D4ED8" : isPicked && !locking ? "inset 0 0 0 2px var(--app)" : undefined,
                }}
              >
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] tabular-nums"
                  style={
                    isToday
                      ? { backgroundColor: "var(--app)", color: "#fff", fontWeight: 700 }
                      : { color: "var(--ink-soft)" }
                  }
                >
                  {cell.day}
                </span>
                {locked && (
                  <span className="flex items-center gap-0.5 text-[10px] font-semibold leading-none" style={{ color: "#1D4ED8" }}>
                    <Lock className="h-3 w-3" aria-hidden="true" /> <span className="hidden sm:inline">{tx.raw("m401")}</span>
                  </span>
                )}

                {/* มือถือ: จุดสีพอ — ชิปตัวหนังสือในช่องกว้าง 50px อ่านไม่ออกอยู่ดี */}
                {occs.length > 0 && (
                  <span className="flex flex-wrap gap-0.5 sm:hidden">
                    {occs.slice(0, 4).map((o) => (
                      <span
                        key={`${o.row.id}-${o.kind}-${o.workOrderId ?? ""}`}
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: occColor(o, cell.iso), opacity: fadeOf(o) }}
                      />
                    ))}
                    {occs.length > 4 && (
                      <span className="text-[9px] leading-none text-(--ink-soft)">
                        +{occs.length - 4}
                      </span>
                    )}
                  </span>
                )}

                <span className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                  {occs.slice(0, 2).map((o) => {
                    const color = occColor(o, cell.iso);
                    return (
                      <span
                        key={`${o.row.id}-${o.kind}-${o.workOrderId ?? ""}`}
                        className="truncate rounded px-1 py-0.5 text-[10px] leading-tight"
                        style={{ backgroundColor: `${color}1a`, color, opacity: fadeOf(o) }}
                        title={`${o.row.title} · ${o.row.propertyName} · ${labelIn(en, OCC_LABEL[o.kind])}`}
                      >
                        {o.kind === "done" ? "✓ " : ""}
                        {o.row.propertyName || o.row.title}
                      </span>
                    );
                  })}
                  {occs.length > 2 && (
                    <span className="px-1 text-[10px] text-(--ink-soft)">
                      +{occs.length - 2}{tx.raw("m130")}</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      {/* ─── คำอธิบายสี ─── */}
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-1.5 text-[11px] text-(--ink-soft)" title={tx.raw("m402")}>
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: DONE_COLOR }} />{tx.raw("m403")}</span>
        {(Object.keys(PM_STATUS) as PmStatusKey[]).map((k) => (
          <span
            key={k}
            title={labelIn(en, PM_STATUS[k].hint)}
            className="inline-flex items-center gap-1.5 text-[11px] text-(--ink-soft)"
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: PM_STATUS[k].color }}
            />
            {labelIn(en, PM_STATUS[k].label)}
          </span>
        ))}
      </div>

      {/* ─── รายการของวัน/กลุ่มที่เลือก ─── */}
      <div className="mb-2 mt-5 flex items-center gap-2">
        <h3 className="text-base font-bold text-(--ink)">{panel.title}</h3>
        {panel.rows.length > 0 && (
          <span
            className="rounded-full px-2.5 py-1 text-[11px] font-bold"
            style={{ backgroundColor: "#CCFBF1", color: "#0F766E" }}
          >
            {panel.rows.length}{tx.raw("m130")}</span>
        )}
      </div>

      {panel.rows.length === 0 ? (
        <Card className="p-8 text-center text-sm text-(--ink-soft)">
          {panel.empty}
        </Card>
      ) : (
        // มือถือ: เว้นท้ายรายการให้การ์ดสุดท้ายเลื่อนพ้นปุ่ม "เพิ่ม PM" ที่ลอยอยู่ (ปุ่มลบเคยโดนบัง)
        <div className="flex flex-col gap-2 pb-20 lg:pb-0">
          {panel.rows.map((s) => {
            // วันที่เลือก: รอบของวันนั้นเป็นแบบไหน (ทำแล้ว / เปิดใบงานแล้ว / รอบที่จะถึง)
            const occ = occOfPick.find((o) => o.row.id === s.id);
            return (
            <div key={s.id} className="flex flex-col gap-1">
            {occ && (
              <span className="self-start rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ color: occColor(occ, pick.kind === "day" ? pick.iso : todayIso), backgroundColor: `${occColor(occ, pick.kind === "day" ? pick.iso : todayIso)}1a` }}>{tx.raw("m404")}{occ.kind === "done" ? "✓ " : ""}{labelIn(en, OCC_LABEL[occ.kind])}
                {occ.workOrderId && (
                  <a href={`/maintenance/work-orders/${occ.workOrderId}`} className="ml-1.5 underline">{tx.raw("m405")}</a>
                )}
              </span>
            )}
            <PmDetailCard
              s={s}
              canManage={canManage}
              selfIdForAssign={selfIdForAssign}
              deleteAction={deleteAction}
              onEdit={() => setEditing(s)}
              onSchedule={() => setScheduling(s)}
              onLock={lockDatesAction && s.mode !== "limitedCount" ? () => { setLockError(null); setLocking({ id: s.id, title: s.title, dates: [...s.fixedDates] }); } : undefined}
              earlyRoundAction={earlyRoundAction}
              windowDays={windowDays}
            />
            </div>
            );
          })}
        </div>
      )}

      {/* ─── นัดวันครั้งถัดไป ─── */}
      {scheduling && (
        <Modal
          title={tx("m406", { p0: String(scheduling.roundsDone + 1) })}
          onClose={() => setScheduling(null)}
          actions={
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setScheduling(null)}
              >{tx.raw("m19")}</Button>
              <Button type="submit" form="pm-schedule-next" size="sm">{tx.raw("m300")}</Button>
            </>
          }
        >
          <form id="pm-schedule-next" action={scheduleNextAction}>
            <input type="hidden" name="id" value={scheduling.id} />
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-(--ink)">{tx.raw("m407")}</span>
              <FormDateField name="date" required minDate={todayBangkok()} aboveModal label={tx.raw("m407")} />
            </div>
          </form>
        </Modal>
      )}

      {/* ─── แก้ไข PM ─── */}
      {editing && (
        <Modal
          title={tx.raw("m408")}
          onClose={() => setEditing(null)}
          actions={
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setEditing(null)}
              >{tx.raw("m19")}</Button>
              <Button type="submit" form="pm-edit" size="sm">{tx.raw("m300")}</Button>
            </>
          }
        >
          <form id="pm-edit" action={updateAction} className="flex flex-col gap-3">
            <input type="hidden" name="id" value={editing.id} />
            {/* วันที่เห็นตอนเปิดฟอร์ม — เซิร์ฟเวอร์เปลี่ยนวันกำหนดเฉพาะเมื่อผู้ใช้แก้ช่องนี้จริง (ดู updatePmAction) */}
            <input type="hidden" name="originalNextDueDate" value={editing.firstOpenRoundInput ?? editing.nextDueInput} />
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-(--ink)">{tx.raw("m409")}</span>
              <input
                name="title"
                defaultValue={editing.title}
                required
                className="h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-(--ink)">{tx.raw("m410")}</span>
              <select
                name="frequency"
                defaultValue={
                  frequencyOptions.find((f) => f.label === editing.frequencyLabel)
                    ?.value ?? "monthly"
                }
                className="h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)"
              >
                {frequencyOptions.map((f) => (
                  <option key={f.value} value={f.value}>
                    {labelIn(en, f.label)}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-(--ink)">
                {editing.firstOpenRoundInput ? tx.raw("m411") : tx.raw("m412")}
              </span>
              <FormDateField
                aboveModal
                label={tx.raw("m413")}
                name="nextDueDate"
                defaultValue={editing.firstOpenRoundInput ?? editing.nextDueInput}
                disabled={!!editing.firstOpenRoundInput && !editing.canMoveRounds}
                // PM ที่เลยกำหนดอยู่แล้วต้องบันทึกวันเดิมได้ (แก้แค่ผู้รับผิดชอบ) — ห้ามแค่เลือกวันในอดีตใหม่
                minDate={(editing.firstOpenRoundInput ?? editing.nextDueInput) < todayBangkok() ? (editing.firstOpenRoundInput ?? editing.nextDueInput) : todayBangkok()}
              />
              {editing.openRoundLabels.length > 0 && (
                <span className="text-xs text-(--ink-soft)" data-testid="pm-open-rounds-hint">{editing.canMoveRounds ? tx("m414", { p0: String(editing.openRoundLabels.join(", ")) }) : editing.roundsHidden ? tx("m415", { p0: String(editing.openRoundLabels.join(", ")) }) : tx("m416", { p0: String(editing.openRoundLabels.join(", ")) })}</span>
              )}
            </div>
            <div className="flex flex-col gap-1" data-testid="pm-team">
              <AssigneeAndCc
                users={userOptions}
                defaultAssignee={editing.assignedTo ?? ""}
                defaultMembers={editing.groupMemberIds}
                defaultRule={editing.completionRule ?? "all"}
                defaultChecklist={editing.checklist}
                withMemberDue={false}
                withChecklist
              />
              <span className="text-[11px] text-(--ink-soft)">{tx.raw("m417")}</span>
            </div>
            <label className="flex items-start gap-2.5 rounded-(--radius) border border-(--line) p-2.5">
              <input
                type="checkbox"
                name="noExpense"
                value="1"
                defaultChecked={!editing.requiresExpense}
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <span className="block text-sm font-medium text-(--ink)">{tx.raw("m418")}</span>
                <span className="block text-xs text-(--ink-soft)">{tx.raw("m419")}</span>
              </span>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-(--ink)">{tx.raw("m5")}</span>
              <textarea
                name="description"
                rows={2}
                defaultValue={editing.description ?? ""}
                className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink)"
              />
            </label>
          </form>
        </Modal>
      )}

      {/* ─── รวมใบงานหลายบ้าน ─── */}
      {batchOpen && (
        <BatchWorkOrderDialog
          candidates={visible.filter((s) => !s.hasPendingWorkOrder)}
          selfIdForAssign={selfIdForAssign}
          onClose={() => setBatchOpen(false)}
        />
      )}
    </div>
  );
}

/** แถบเตือนเหนือปฏิทิน — กดเพื่อสลับให้รายการด้านล่างแสดงกลุ่มนี้ */
function AlertStrip({
  meta,
  count,
  active,
  onClick,
}: {
  meta: (typeof PM_STATUS)[PmStatusKey];
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  const tx = useTranslations("maint");
  const en = tx.raw("lang") === "en";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={labelIn(en, meta.hint)}
      className="inline-flex items-center gap-2 rounded-(--radius) border px-3 py-2 text-sm transition-colors"
      style={{
        borderColor: meta.color,
        borderWidth: active ? 2 : 1,
        backgroundColor: `${meta.color}14`,
        color: meta.color,
      }}
    >
      <meta.Icon className="h-4 w-4" />
      <span className="font-bold">{labelIn(en, meta.label)}</span>
      <span className="tabular-nums">{count}{tx.raw("m130")}</span>
    </button>
  );
}

function PmDetailCard({
  s,
  canManage,
  selfIdForAssign,
  deleteAction,
  onEdit,
  onSchedule,
  onLock,
  earlyRoundAction,
  windowDays,
}: {
  s: PmRow;
  canManage: boolean;
  selfIdForAssign: string | null;
  deleteAction: (formData: FormData) => void | Promise<void>;
  onEdit: () => void;
  onSchedule: () => void;
  onLock?: () => void;
  earlyRoundAction?: (formData: FormData) => Promise<{ error?: string; id?: string }>;
  windowDays: number;
}) {
  const tx = useTranslations("maint");
  const en = tx.raw("lang") === "en";
  const status = pmStatusOf(s);
  const meta = PM_STATUS[status];
  const statusText = s.awaitingSchedule
    ? tx.raw("m420")
    : s.daysUntilDue < 0
      ? tx("m421", { p0: String(-s.daysUntilDue) })
      : s.daysUntilDue === 0
        ? tx.raw("m422")
        : tx("m423", { p0: String(s.daysUntilDue) });

  const body = (
    <>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-(--ink)">{s.title}</p>
          <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-(--ink-soft)">
            <HomeIcon className="h-3.5 w-3.5" /> {s.propertyName}
          </p>
        </div>
        <span
          className="shrink-0 rounded-lg px-2 py-1 text-xs font-bold"
          style={{ color: meta.color, backgroundColor: `${meta.color}1a` }}
        >
          {statusText}
        </span>
        {canManage && (
          <button
            type="button"
            title={tx.raw("m408")}
            onClick={(e) => {
              e.preventDefault();
              onEdit();
            }}
            className="shrink-0 text-(--ink-soft) hover:text-(--ink)"
          >
            <Pencil className="h-4 w-4" />
          </button>
        )}
      </div>

      {s.description && (
        <p className="mt-1 text-xs text-(--ink-soft)">{s.description}</p>
      )}

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {s.mode === "limitedCount" ? (
          <Chip
            icon={<Hash className="h-3.5 w-3.5" />}
            label={tx("m424", { p0: String(s.roundsDone), p1: String(s.totalRounds) })}
          />
        ) : (
          <Chip
            icon={<Repeat className="h-3.5 w-3.5" />}
            label={labelIn(en, s.frequencyLabel)}
          />
        )}
        {!s.awaitingSchedule && (
          <Chip
            icon={<CalendarCheck className="h-3.5 w-3.5" />}
            label={s.openRoundLabels.length > 0 ? tx("m425", { p0: enDateText(String(s.openRoundLabels[0]), en), p1: enDateText(String(s.nextDueLabel), en) }) : enDateText(s.nextDueLabel, en)}
          />
        )}
        <Chip
          icon={<Clock className="h-3.5 w-3.5" />}
          label={tx("m426", { p0: enDateText(String(s.createdAtLabel), en) })}
        />
        {s.assignedToName && (
          <Chip icon={<User className="h-3.5 w-3.5" />} label={s.groupMemberIds.length > 0 ? `${s.assignedToName} +${s.groupMemberIds.length}` : s.assignedToName} />
        )}
        {s.assetName && (
          <Chip icon={<Wrench className="h-3.5 w-3.5" />} label={s.assetName} />
        )}
      </div>
    </>
  );

  return (
    <Card className="p-3">
      {s.assetId ? (
        <Link href={`/maintenance/assets/${s.assetId}`} className="block">
          {body}
        </Link>
      ) : (
        body
      )}

      {canManage && s.awaitingSchedule && (
        <Button
          type="button"
          variant="outline"
          className="mt-2 w-full"
          onClick={onSchedule}
        >
          <CalendarCheck className="h-4 w-4" />{tx.raw("m427")}{s.roundsDone + 1}
        </Button>
      )}
      {canManage &&
        !s.awaitingSchedule &&
        (status === "overdue" || (status === "dueSoon" && !s.roundMode)) && (
          <div className="mt-2">
            <Link href={workOrderHref(s, selfIdForAssign)}>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                style={{ color: meta.color, borderColor: meta.color }}
              >
                <Plus className="h-4 w-4" />{tx.raw("m428")}</Button>
            </Link>
          </div>
        )}
      {canManage && status === "hasWorkOrder" && (
        /* กดเข้าไปหาใบที่ค้างได้เลย — ตราบใดที่ใบนี้ยังไม่ถูกปิด/ยกเลิก PM จะ
           ไม่ออกรอบใหม่ให้ (ดู generateWorkOrdersForDuePms) ป้ายเฉย ๆ บอกแค่
           ว่า "มีอยู่" แล้วปล่อยให้ไปไล่หาเองในบอร์ดใบงานทั้งบริษัท */
        s.pendingWorkOrderId ? (
          <Link
            href={`/maintenance/work-orders/${s.pendingWorkOrderId}`}
            className="mt-2 block rounded-(--radius) px-3 py-2 text-center text-xs underline-offset-2 hover:underline"
            style={{ backgroundColor: "#1565C014", color: "#1565C0" }}
          >{tx.raw("m429")}</Link>
        ) : (
          <p
            className="mt-2 rounded-(--radius) px-3 py-2 text-center text-xs"
            style={{ backgroundColor: "#1565C014", color: "#1565C0" }}
          >{tx.raw("m430")}</p>
        )
      )}

      {s.fixedDates.length > 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-xs" style={{ color: "#1D4ED8" }}>
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{tx.raw("m431")}{s.fixedDates.map((d) => mdLabel(d, tx.raw("lang") === "en")).join(" · ")}{tx.raw("m432")}</span>
        </p>
      )}
      {canManage && onLock && (
        <Button type="button" variant="outline" className="mt-2 w-full" onClick={onLock}>
          <Lock className="h-4 w-4" /> {s.fixedDates.length > 0 ? tx.raw("m433") : tx.raw("m434")}
        </Button>
      )}

      {earlyRoundAction && (s.earlyRounds?.length ?? 0) > 0 && (
        <PmEarlyRound pmId={s.id} title={s.title} options={s.earlyRounds!} windowDays={windowDays} action={earlyRoundAction} />
      )}

      {canManage && (
        <div className="mt-2 text-right">
          <PmDeleteButton id={s.id} title={s.title} openRounds={s.openRoundLabels.length || (s.hasPendingWorkOrder ? 1 : 0)} action={deleteAction} />
        </div>
      )}
    </Card>
  );
}

/** เลือก PM หลายรายการ → เปิดใบงานเดียวครอบทุกบ้าน (port จาก _BatchPmDialog) */
function BatchWorkOrderDialog({
  candidates,
  selfIdForAssign,
  onClose,
}: {
  candidates: PmRow[];
  selfIdForAssign: string | null;
  onClose: () => void;
}) {
  const tx = useTranslations("maint");
  const [picked, setPicked] = useState<string[]>([]);

  const sorted = [...candidates].sort((a, b) =>
    a.propertyName.localeCompare(b.propertyName)
  );
  const selected = sorted.filter((s) => picked.includes(s.id));

  let href = "#";
  if (selected.length > 0) {
    const first = selected[0]!;
    const houseLines = selected
      .map((s) => `- ${s.propertyName} (ครบกำหนด: ${s.nextDueLabel})`)
      .join("\n");
    const description =
      `PM: ${first.title}\nรวม ${selected.length} หลัง:\n${houseLines}` +
      `\nความถี่: ${first.frequencyLabel}` +
      (first.description ? `\nรายละเอียด: ${first.description}` : "");
    const q = new URLSearchParams({
      title: first.title,
      propertyId: first.propertyId,
      description,
      pmScheduleIds: selected.map((s) => s.id).join(","),
    });
    const additional = selected.slice(1).map((s) => s.propertyId);
    if (additional.length > 0)
      q.set("additionalPropertyIds", additional.join(","));
    const techs = new Set(selected.map((s) => s.assignedTo));
    const only = techs.size === 1 ? [...techs][0] : null;
    if (only) q.set("technicianId", only);
    else if (selfIdForAssign) q.set("technicianId", selfIdForAssign);
    href = `/maintenance/work-orders/new?${q.toString()}`;
  }

  return (
    <Modal
      title={tx.raw("m435")}
      wide
      onClose={onClose}
      actions={
        <>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>{tx.raw("m19")}</Button>
          {selected.length > 0 ? (
            <Link href={href}>
              <Button type="button" size="sm">{tx.raw("m436")}{selected.length})
              </Button>
            </Link>
          ) : (
            <Button type="button" size="sm" disabled>{tx.raw("m437")}</Button>
          )}
        </>
      }
    >
      {sorted.length === 0 ? (
        <p className="text-sm text-(--ink-soft)">{tx.raw("m438")}</p>
      ) : (
        <div className="flex flex-col">
          {sorted.map((s) => (
            <label
              key={s.id}
              className="flex items-start gap-3 border-b border-(--line) py-2.5 text-sm last:border-0"
            >
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4"
                checked={picked.includes(s.id)}
                onChange={(e) =>
                  setPicked(
                    e.target.checked
                      ? [...picked, s.id]
                      : picked.filter((x) => x !== s.id)
                  )
                }
              />
              <span className="min-w-0">
                <span className="block text-(--ink)">{s.title}</span>
                <span className="block text-xs text-(--ink-soft)">
                  {s.propertyName}
                  {s.assetName ? ` · ${s.assetName}` : ""}{tx.raw("m439")}{" "}
                  {enDateText(s.nextDueLabel, tx.raw("lang") === "en")}
                </span>
              </span>
            </label>
          ))}
        </div>
      )}
    </Modal>
  );
}
