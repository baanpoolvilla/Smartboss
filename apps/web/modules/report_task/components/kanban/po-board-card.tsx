"use client";

import Link from "next/link";
import { CalendarDays, ClipboardCheck, Clock, MapPin, PackageCheck, ShoppingCart } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/modules/report_task/components/ui/avatar";
import { getUser } from "@/modules/report_task/lib/directory";
import { formatShortDate } from "@/modules/report_task/lib/format";
import type { MaintenanceBoardItem } from "@/modules/report_task/lib/maintenance-board";

/** ค้างนานเท่าไหร่ถึงเริ่มเตือน — เหลือง 3 วัน · แดง 7 วัน (ไว้ตามงานค้าง) */
export function poWaitTone(days: number): "ok" | "warn" | "late" {
  return days >= 7 ? "late" : days >= 3 ? "warn" : "ok";
}

export function poWaitLabel(days: number): string {
  return days <= 0 ? "วันนี้" : `ค้างมา ${days} วัน`;
}

const STAGE_COLOR = { pending: "#EA580C", approved: "#2563EB", ordered: "#4F46E5", inspect: "#0D9488" } as const;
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
  const stageColor = STAGE_COLOR[po.status];
  const Icon = po.status === "inspect" ? ClipboardCheck : po.status === "ordered" ? PackageCheck : ShoppingCart;
  // ขอเลื่อนกำหนดส่ง — หน้าตาเดียวกับการ์ดใบงาน (wo-card): คนอนุมัติเห็นแถบแดงบนสุด · คนอื่นเห็นป้ายแดง "ขอเลื่อน d/m · รออนุมัติ"
  const dueTo = item.pendingDueTo ? `${Number(item.pendingDueTo.slice(8, 10))}/${Number(item.pendingDueTo.slice(5, 7))}` : null;
  return (
    <Link
      href={`${item.href}?from=tasks`}
      data-testid="po-board-card"
      className="block shrink-0 overflow-hidden rounded-xl border border-[var(--line)] bg-white shadow-sm transition-colors hover:bg-[var(--bg-soft)]"
      style={{ boxShadow: `inset 3px 0 0 ${stageColor}` }}
    >
      {item.pendingDueWaitsMe && (
        <div
          className="flex items-center gap-1 bg-[#fde3e3] px-3 py-1 text-[11px] font-bold leading-4 text-[#b91c1c]"
          title="มีคนขอเลื่อนกำหนดส่ง · เปิดใบแล้วกด อนุมัติ / ไม่อนุมัติ"
          data-testid="po-due-wait"
        >
          <span className="truncate">⏰ {dueTo ? `ขอเลื่อนกำหนดส่งเป็น ${dueTo}` : "ขอเลื่อนกำหนดส่ง"} · รอคุณอนุมัติ</span>
        </div>
      )}
      <div className="flex items-center gap-1.5 px-3 pt-2 text-[10.5px] font-semibold" style={{ color: stageColor }}>
        <Icon className="h-3 w-3 shrink-0" />
        <span>สั่งซื้อ · {item.code}</span>
        {po.emergency && <span className="rounded bg-[#fee2e2] px-1 text-[10px] text-[#b91c1c]">ด่วน</span>}
      </div>
      <p className="m-0 px-3 pt-0.5 text-[13.5px] font-semibold leading-snug text-[var(--ink)]">{item.title}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 pt-1 text-[11px] text-[var(--ink-soft)]">
        {item.place && (
          <span className="inline-flex items-center gap-0.5">
            <MapPin className="h-3 w-3" />
            {item.place}
          </span>
        )}
        <span>{po.itemCount} รายการ{po.total > 0 ? ` · ฿${po.total.toLocaleString("th-TH")}` : ""}</span>
        {po.workOrderCode && <span>{po.workOrderCode}</span>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-[var(--line)] px-3 py-2">
        <span className="inline-flex h-6 items-center whitespace-nowrap rounded-md px-1.5 text-[10px] font-medium" style={{ background: `${stageColor}1a`, color: stageColor }}>
          {item.statusLabel}
        </span>
        {item.dueDate && (
          <span
            data-testid="po-due"
            className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 text-[10px] font-semibold"
            style={item.overdue ? { borderColor: "#fecaca", background: "#fee2e2", color: "#b91c1c" } : { borderColor: "var(--line)", color: "var(--ink-soft)" }}
          >
            <CalendarDays className="h-3 w-3" />
            {item.overdue ? "เลย " : "ส่ง "}
            {formatShortDate(item.dueDate)}
          </span>
        )}
        {po.dueRequested && !item.pendingDueWaitsMe && (
          <span data-testid="po-due-requested" className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md bg-(--danger) px-1.5 text-[10px] font-bold text-white" title="มีคำขอเลื่อนกำหนดส่งรออนุมัติ">
            <Clock className="h-2.5 w-2.5" /> {dueTo ? `ขอเลื่อน ${dueTo}` : "ขอเลื่อน"} · รออนุมัติ
          </span>
        )}
        {!po.dueRequested && po.dueExtended && (
          <span className="inline-flex h-6 items-center whitespace-nowrap rounded-md border border-[var(--line)] px-1.5 text-[10px] font-medium text-[var(--ink-soft)]">
            เลื่อนแล้ว
          </span>
        )}
        <span
          data-testid="po-wait"
          className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[10px] font-semibold"
          style={{ background: tone.bg, color: tone.color }}
        >
          <Clock className="h-3 w-3" />
          {poWaitLabel(po.waitingDays)}
        </span>
        <span className="ml-auto flex items-center gap-1">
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
