"use client";

import Link from "next/link";
import { Circle, Clock, MapPin, MessageSquare } from "lucide-react";
import { Progress } from "@/modules/report_task/components/ui/progress";
import { priorityMeta } from "@/modules/report_task/lib/task-meta";
import { DueBadge } from "@/modules/maintenance/components/wo-card";
import { Avatar, AvatarFallback, AvatarImage } from "@/modules/report_task/components/ui/avatar";
import { getUser } from "@/modules/report_task/lib/directory";
import type { MaintenanceBoardItem } from "@/modules/report_task/lib/maintenance-board";

/** ค้างนานเท่าไหร่ถึงเริ่มเตือน — เหลือง 3 วัน · แดง 7 วัน (ไว้ตามงานค้าง) */
export function poWaitTone(days: number): "ok" | "warn" | "late" {
  return days >= 7 ? "late" : days >= 3 ? "warn" : "ok";
}

export function poWaitLabel(days: number): string {
  return days <= 0 ? "วันนี้" : `ค้างมา ${days} วัน`;
}

/** 4 ขั้นของใบสั่งซื้อ — แถบความคืบหน้าบนการ์ด */
const PO_STEPS = ["รออนุมัติ", "รอเริ่มซื้อ", "กำลังซื้อ", "ตรวจรับของ"] as const;
const TONE_STYLE = {
  ok: { color: "var(--ink-soft)", bg: "var(--bg-soft)" },
  warn: { color: "#b45309", bg: "#fef3c7" },
  late: { color: "#b91c1c", bg: "#fee2e2" },
} as const;

/**
 * การ์ดใบสั่งซื้อ (PR/PO) ที่ยังค้างบนบอร์ดงาน — แสดงอย่างเดียว กดไปทำต่อในหน้าใบสั่งซื้อ
 * บอกขั้นปัจจุบัน + ค้างมากี่วัน + ใครต้องซื้อ/ไปรับ เพื่อให้ตามงานได้ · ไม่มีกำหนดส่ง ไม่หักคะแนน ไม่มีสติกเกอร์
 */
export function PoBoardCard({ item }: { item: MaintenanceBoardItem }) {
  const po = item.po;
  if (!po) return null;
  const person = item.responsibleId ? getUser(item.responsibleId) : undefined;
  const receiver = po.receiverId && po.receiverId !== item.responsibleId ? getUser(po.receiverId) : undefined;
  const tone = TONE_STYLE[poWaitTone(po.waitingDays)];
  const stageNo = { pending: 1, approved: 2, ordered: 3, inspect: 4 }[po.status];
  const prio = priorityMeta[item.priority as keyof typeof priorityMeta] ?? priorityMeta.medium;
  // ขอเลื่อนกำหนดส่ง — หน้าตาเดียวกับการ์ดใบงาน (wo-card): คนอนุมัติเห็นแถบแดงบนสุด · คนอื่นเห็นป้ายแดง "ขอเลื่อน d/m · รออนุมัติ"
  const dueTo = item.pendingDueTo ? `${Number(item.pendingDueTo.slice(8, 10))}/${Number(item.pendingDueTo.slice(5, 7))}` : null;
  // หน้าตาเดียวกับการ์ดงาน (ผู้ใช้ 13/12/2569 "ทำให้เหมือนของ task เลย") — ไม่มีบรรทัด "สั่งซื้อ · เลขใบ" (บอกในหน้ารายละเอียด)
  // ชื่อ → รายละเอียด (บ้าน · รายการ · ยอด · ค้างกี่วัน) → ด่วน → แถวล่าง: วันส่ง · ขอเลื่อน · ขั้น | รูปคน
  const red = !!item.pendingDueWaitsMe;
  return (
    <Link
      href={`${item.href}?from=tasks`}
      data-testid="po-board-card"
      aria-label={`PR/PO ${item.code} ${item.title}`}
      className={`group block shrink-0 overflow-hidden rounded-xl border p-3 shadow-[0_4px_14px_rgba(16,24,40,0.13),0_1px_3px_rgba(16,24,40,0.10)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-10px_rgba(16,24,40,0.22)] sm:rounded-2xl sm:px-4 sm:py-3 ${
        red ? "border-[#f3a4a4] bg-[#fdecec]" : "border-[var(--line)] bg-white"
      }`}
    >
      {red && (
        <div
          className="-mx-3 -mt-3 mb-2 flex items-center gap-1 bg-[#fde3e3] px-3 py-1 text-[11px] font-bold leading-4 text-[#b91c1c] sm:-mx-4 sm:-mt-3 sm:mb-2.5 sm:px-4"
          title="มีคนขอเลื่อนกำหนดส่ง · เปิดใบแล้วกด อนุมัติ / ไม่อนุมัติ"
          data-testid="po-due-wait"
        >
          <span className="truncate">⏰ {dueTo ? `ขอเลื่อนกำหนดส่งเป็น ${dueTo}` : "ขอเลื่อนกำหนดส่ง"} · รอคุณอนุมัติ</span>
        </div>
      )}
      <div className="flex items-start gap-2">
        {/* วงกลมหน้าชื่อแบบการ์ดงาน — ดูอย่างเดียว (ทำต่อในหน้าใบสั่งซื้อ) */}
        <span aria-hidden="true" data-testid="po-card-circle" className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full text-[var(--line)]">
          <Circle className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="m-0 line-clamp-2 text-[14px] font-semibold leading-snug text-[var(--ink)]">{item.title}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--ink-soft)]">
            {item.place && (
              <span className="inline-flex items-center gap-0.5 font-medium text-[#0f766e]">
                <MapPin className="h-3 w-3" />
                {item.place}
              </span>
            )}
            <span>{po.itemCount} รายการ{po.total > 0 ? ` · ฿${po.total.toLocaleString("th-TH")}` : ""}</span>
            <span data-testid="po-wait" className="inline-flex items-center gap-0.5 font-semibold" style={{ color: tone.color === "var(--ink-soft)" ? undefined : tone.color }}>
              <Clock className="h-3 w-3" />
              {poWaitLabel(po.waitingDays)}
            </span>
          </div>
        </div>
      </div>
      {/* แถบความคืบหน้าแบบเช็กลิสต์ของงาน — ขั้นที่ถึงแล้วจาก 4 ขั้น (แทนป้ายชื่อขั้น · ผู้ใช้ 13/12/2569) */}
      <div className="mt-1.5 flex items-center gap-2 sm:mt-2" data-testid="po-stage-bar" title={`ขั้น${item.statusLabel} (${stageNo}/4: ${PO_STEPS.join(" → ")})`}>
        <Progress value={(stageNo / 4) * 100} className="flex-1" />
        <span className="shrink-0 text-[11px] font-medium tabular-nums text-[var(--ink)]">
          {stageNo}/4
        </span>
      </div>
      {/* ความสำคัญซ้าย · ความคิดเห็นขวา — แถวเดียวกับการ์ดงาน */}
      <div className="-mb-1 mt-1.5 flex items-center justify-end gap-2 sm:-mb-1.5">
        <span
          className="mr-auto shrink-0 whitespace-nowrap text-[10px] font-semibold leading-none"
          style={{ color: `color-mix(in srgb, ${prio.accentColor} var(--pill-ink-mix, 62%), var(--mix-ink, black))` }}
          title={`ความสำคัญ: ${prio.label}`}
        >
          {prio.label}
        </span>
        {(item.commentCount ?? 0) > 0 && (
          <span className="flex items-center gap-0.5 text-[10px] font-medium text-[var(--chart-gray)]" title="ความคิดเห็น">
            <MessageSquare className="h-2.5 w-2.5" /> {item.commentCount}
          </span>
        )}
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--line)]/60 pt-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
          {item.dueDate && (
            <span data-testid="po-due" className="inline-flex">
              <DueBadge due={new Date(item.dueDate)} open />
            </span>
          )}
          {po.dueRequested && !red && (
            <span data-testid="po-due-requested" className="inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-md bg-(--danger) px-1.5 text-[10px] font-bold text-white" title="มีคำขอเลื่อนกำหนดส่งรออนุมัติ">
              <Clock className="h-2.5 w-2.5" /> {dueTo ? `ขอเลื่อน ${dueTo}` : "ขอเลื่อน"} · รออนุมัติ
            </span>
          )}
          {!po.dueRequested && po.dueExtended && (
            <span className="inline-flex h-5 items-center whitespace-nowrap rounded-md border border-[var(--line)] px-1.5 text-[10px] font-medium text-[var(--ink-soft)]">เลื่อนแล้ว</span>
          )}
        </div>
        <span className="flex shrink-0 items-center gap-1">
          {receiver && (
            <Avatar className="h-5 w-5 opacity-70" title={`ผู้รับของ: ${receiver.name}`}>
              <AvatarImage src={receiver.avatarUrl ?? undefined} alt={receiver.name} />
              <AvatarFallback className="text-[8px] bg-[var(--bg-soft)]">{receiver.avatar}</AvatarFallback>
            </Avatar>
          )}
          {person && (
            <Avatar className="h-6 w-6" title={person.name}>
              <AvatarImage src={person.avatarUrl ?? undefined} alt={person.name} />
              <AvatarFallback className="text-[9px] bg-[var(--bg-soft)]">{person.avatar}</AvatarFallback>
            </Avatar>
          )}
        </span>
      </div>
    </Link>
  );
}
