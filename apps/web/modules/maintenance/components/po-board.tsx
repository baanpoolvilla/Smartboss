"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useIsMobile } from "@/modules/report_task/hooks/use-is-mobile";
import { ASSIGNED_BY_ME, ASSIGNED_TO_ME, PersonFilter, UNASSIGNED } from "./person-filter";
import Link from "next/link";
import {
  ReceiptText,
  ClipboardCheck,
  Truck,
  CheckCircle2,
  Home as HomeIcon,
  UserCog,
  AlertTriangle,
  FileEdit,
  Package,
  CalendarDays,
  User,
  ClipboardList,
  PackageCheck,
} from "lucide-react";
import { Card } from "@smartboss/ui/components/card";
import { PendingBand, usePendingFor } from "@/modules/notifications/pending-for-you";
import type { NotifCategory } from "@/modules/notifications/types";
import { ceoText } from "@/lib/ceo-title-shared";
import { useCeoTitle } from "@/lib/ceo-title-client";
import { useTranslations } from "next-intl";
import { labelIn } from "@/modules/maintenance/lib/label-en";
import { enDateText } from "@/lib/en-date-text";

export interface BoardPo {
  id: string;
  /** เลขที่ให้คนอ่าน เช่น PO-2569-0001 */
  code: string;
  title: string;
  status: string;
  statusLabel: string;
  statusColor: string;
  propertyName: string;
  itemCount: number;
  totalPrice: number;
  assigneeName: string | null;
  /** คนที่ถูกมอบหมายให้รับของ (ตั้งตอนกดดำเนินการซื้อ) */
  receiverName: string | null;
  /** ผู้ได้รับมอบหมาย (ผู้ซื้อ + ผู้รับของ) เป็น id — ใช้กรองตามคน */
  assigneeIds: { id: string; name: string }[];
  /** คนที่มอบหมายงานในใบนี้: ผู้สร้าง PO (มอบผู้ซื้อ) และผู้กดดำเนินการซื้อ (มอบผู้รับของ) */
  assignerIds: string[];
  isEmergency: boolean;
  /** เลขที่ใบงานต้นทาง ถ้าเปิดมาจากใบงาน (null = เปิดลอย ๆ) */
  workOrderCode: string | null;
  /** เฟสล่าสุด: label / ผู้ทำ / วันที่ */
  phase: { label: string; who: string; when: string; color: string };
}

export interface BoardReturn {
  id: string;
  poTitle: string;
  status: string;
  statusLabel: string;
  statusColor: string;
  itemLabel: string;
  qty: number;
  problemLabel: string;
  propertyName: string;
  createdByName: string;
  createdAtLabel: string;
}

/** แจ้งเตือนหมวดเดียวกับเลขแดงที่เมนู "สั่งซื้ออุปกรณ์" (manifest.ts) */
const PO_CATEGORIES: NotifCategory[] = ["purchase_order"];

const PHASE_ICON: Record<string, typeof FileEdit> = {
  "เปิด PR": FileEdit,
  "สร้าง PO": ClipboardCheck,
  ดำเนินการซื้อ: Truck,
  รับของ: Package,
};

function PoCard({ po }: { po: BoardPo }) {
  const tx = useTranslations("maint");
  const en = tx.raw("lang") === "en";
  const PhaseIcon = PHASE_ICON[po.phase.label] ?? FileEdit;
  // มีแจ้งเตือนที่ยังไม่อ่านของใบนี้ = พื้นแดงอ่อน + ป้ายบอกเรื่อง (ผู้ใช้ขอ 18/10/2569 "พื้นการ์ดเป็นสีแดง")
  const pending = usePendingFor(po.id, PO_CATEGORIES);
  return (
    <Link href={`/maintenance/purchase-orders/${po.id}`} className="block">
      <Card className={`p-3 transition-colors hover:bg-(--bg-soft)${pending.length > 0 ? " border-[#f3a4a4] bg-[#fdecec]" : ""}`}>
        <PendingBand notifs={pending} className="-mx-3 -mt-3 mb-2 rounded-t-[inherit]" />
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[11px] tracking-tight text-(--ink-soft)">
              {po.code}
            </p>
            <p className="line-clamp-2 text-sm font-bold text-(--ink)">{po.title}</p>
          </div>
          {po.isEmergency && (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-0.5 text-[10px]"
              style={{ color: "#B91C1C", backgroundColor: "#FEF2F2", border: "1px solid #FECACA" }}
            >
              <AlertTriangle className="h-2.5 w-2.5" />{tx.raw("m520")}</span>
          )}
          <span
            className="shrink-0 rounded-full px-2 py-0.5 text-[11px]"
            style={{
              color: po.statusColor,
              backgroundColor: `${po.statusColor}1a`,
              border: `1px solid ${po.statusColor}4d`,
            }}
          >
            {labelIn(en, po.statusLabel)}
          </span>
        </div>

        {po.propertyName && (
          <p className="mt-1 inline-flex items-center gap-1 text-xs text-(--ink-soft)">
            <HomeIcon className="h-3 w-3" /> {po.propertyName}
          </p>
        )}
        {po.workOrderCode && (
          <p
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium"
            style={{ color: "#0F766E" }}
          >
            <ClipboardList className="h-3 w-3" /> {po.workOrderCode}
          </p>
        )}
        {po.itemCount > 0 && (
          <p className="mt-1 text-xs text-(--ink-soft)">
            {po.itemCount}{tx.raw("m608")}{po.totalPrice.toFixed(0)}
          </p>
        )}
        {po.assigneeName && (
          <p className="mt-1 inline-flex items-center gap-1 text-xs" style={{ color: "#1D4ED8" }}>
            <UserCog className="h-3 w-3" />{tx.raw("m609")}{po.assigneeName}
          </p>
        )}
        {po.receiverName && (
          <p
            className="mt-1 inline-flex items-center gap-1 text-xs"
            style={{ color: "#0F766E" }}
          >
            <PackageCheck className="h-3 w-3" />{tx.raw("m610")}{po.receiverName}
          </p>
        )}

        <p className="mt-1.5 flex items-center gap-1 truncate text-xs text-(--ink-soft)">
          <PhaseIcon className="h-3 w-3 shrink-0" style={{ color: po.phase.color }} />
          <span style={{ color: po.phase.color, fontWeight: 600 }}>
            {labelIn(en, po.phase.label)} ·
          </span>
          <span className="text-(--ink)">{labelIn(en, po.phase.who)}</span>
          <span>· {enDateText(po.phase.when, en)}</span>
        </p>
      </Card>
    </Link>
  );
}

function ReturnCard({ r }: { r: BoardReturn }) {
  const tx = useTranslations("maint");
  const en = tx.raw("lang") === "en";
  return (
    <Link href={`/maintenance/purchase-orders/returns/${r.id}`} className="block">
      <Card className="p-3 transition-colors hover:bg-(--bg-soft)">
        <div className="flex items-start gap-2">
          <p className="line-clamp-2 flex-1 text-sm font-bold text-(--ink)">
            {r.poTitle}
          </p>
          <span
            className="shrink-0 rounded-full px-2 py-0.5 text-[11px]"
            style={{
              color: r.statusColor,
              backgroundColor: `${r.statusColor}1a`,
              border: `1px solid ${r.statusColor}4d`,
            }}
          >
            {labelIn(en, r.statusLabel)}
          </span>
        </div>
        <p className="mt-1 text-xs text-(--ink-soft)">
          {labelIn(en, r.itemLabel)} ×{r.qty} • {labelIn(en, r.problemLabel)}
        </p>
        {r.propertyName && (
          <p className="mt-1 inline-flex items-center gap-1 text-xs text-(--ink-soft)">
            <HomeIcon className="h-3 w-3" /> {r.propertyName}
          </p>
        )}
        <p className="mt-1.5 flex items-center gap-3 text-xs text-(--ink-soft)">
          <span className="inline-flex items-center gap-1">
            <User className="h-3 w-3" /> {r.createdByName}
          </span>
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="h-3 w-3" /> {enDateText(r.createdAtLabel, en)}
          </span>
        </p>
      </Card>
    </Link>
  );
}

const COLUMNS = [
  { key: "pending", title: "PR", subtitle: "รอ CEO อนุมัติ", color: "#EA580C", Icon: ReceiptText },
  { key: "approved", title: "PO ที่ได้รับ", subtitle: "CEO อนุมัติแล้ว", color: "#2563EB", Icon: ClipboardCheck },
  { key: "ordered", title: "กำลังดำเนินการ", subtitle: "กำลังซื้อของ", color: "#4F46E5", Icon: Truck },
  { key: "done", title: "เสร็จสิ้น", subtitle: "รับของแล้ว / ยกเลิก", color: "#6B7280", Icon: CheckCircle2 },
] as const;

const TAB_LABEL = ["PR", "PO ที่ได้รับ", "ดำเนินการ", "เสร็จสิ้น"];

/**
 * รายการคืนของอยู่ในขั้นตอนไหน
 *
 * เดิมคืนของเป็นคอลัมน์ที่ 5 แยกออกมาต่างหาก ซึ่งอ่านแล้วเหมือนเป็นงานคนละสาย
 * ทั้งที่จริงมันคือสิ่งที่เกิดขึ้น "ระหว่างทาง" ของการสั่งซื้อใบหนึ่ง ⇒ ยุบเข้า
 * ขั้นตอนที่ตรงกับสถานะของมันแทน: ที่ยังไม่จบอยู่ "กำลังดำเนินการ" ที่จบแล้ว
 * ไปรวมกับ "เสร็จสิ้น" (ถ้าไม่ย้ายตัวที่จบแล้วไปด้วย มันจะหายไปจากกระดานเลย)
 */
function returnsOf(returns: BoardReturn[], columnKey: string): BoardReturn[] {
  if (columnKey === "ordered")
    return returns.filter((r) => r.status === "pending" || r.status === "processing");
  if (columnKey === "done")
    return returns.filter((r) => r.status === "resolved" || r.status === "cancelled");
  return [];
}

const noopSubscribe = () => () => {};

export function PoBoard({
  orders: allOrders,
  returns: allReturns,
  initialTab,
  currentUserId,
  canPickPeople = true,
}: {
  orders: BoardPo[];
  returns: BoardReturn[];
  initialTab?: string;
  /** ผู้ใช้ที่ล็อกอิน — ตัวเลือก "งานที่ฉันได้รับมอบหมาย / ฉันมอบหมาย" */
  currentUserId?: string;
  /** true = ผู้ดูแล/เห็นทั้งบริษัท — เลือกดูรายคนได้ · false = พนักงานทั่วไป มีแค่ "ของฉัน" */
  canPickPeople?: boolean;
}) {
  const tx = useTranslations("maint");
  const en = tx.raw("lang") === "en";
  const ceo = useCeoTitle();
  // ?tab=returns มาจากตอนเพิ่ง "แจ้งคืน" เสร็จ (ดู actions.ts) — คืนของที่เพิ่ง
  // แจ้งยังไม่จบเรื่อง จึงอยู่แท็บ "ดำเนินการ" ไม่ใช่แท็บที่ 5 ที่ไม่มีแล้ว
  const [tab, setTab] = useState(initialTab === "returns" ? 2 : 0);
  // กรองตามผู้ได้รับมอบหมาย (ผู้ซื้อ หรือ ผู้รับของ) — null = ทุกคน · UNASSIGNED = ยังไม่มอบหมาย
  const [person, setPerson] = useState<string | null>(null);
  const isMobile = useIsMobile();
  // ตัวกรองอยู่บนแถบหัวแทนชื่อหน้า (ผู้ใช้ 4/11/2569 "จะได้ไม่รก")
  const toolbarSlot = useSyncExternalStore(
    noopSubscribe,
    () => document.getElementById("po-board-toolbar"),
    () => null,
  );
  const people = useMemo(() => {
    const byId = new Map<string, string>();
    for (const o of allOrders) for (const p of o.assigneeIds) byId.set(p.id, p.name);
    return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "th"));
  }, [allOrders]);
  const orders =
    person === null
      ? allOrders
      : allOrders.filter((o) => {
          if (person === UNASSIGNED) return o.assigneeIds.length === 0;
          if (person === ASSIGNED_TO_ME) return !!currentUserId && o.assigneeIds.some((p) => p.id === currentUserId);
          if (person === ASSIGNED_BY_ME)
            return (
              !!currentUserId &&
              o.assignerIds.includes(currentUserId) &&
              o.assigneeIds.some((p) => p.id !== currentUserId)
            );
          return o.assigneeIds.some((p) => p.id === person);
        });
  // คืนของไม่มีผู้ได้รับมอบหมาย — ตอนกรองตามคนจึงไม่แสดง (ไม่งั้นกรองแล้วยังเห็นของทุกคนปนอยู่)
  const returns = person === null ? allReturns : [];

  const buckets: Record<string, BoardPo[]> = {
    pending: orders.filter((o) => o.status === "pending"),
    approved: orders.filter((o) => o.status === "approved"),
    ordered: orders.filter((o) => o.status === "ordered"),
    done: orders.filter((o) => o.status === "received" || o.status === "cancelled"),
  };
  const counts = COLUMNS.map(
    (c) => buckets[c.key]!.length + returnsOf(returns, c.key).length
  );
  const tabColors = ["#EA580C", "#2563EB", "#4F46E5", "#6B7280"];

  return (
    <div>
      {toolbarSlot &&
        ((canPickPeople && people.length > 0) || !!currentUserId) &&
        createPortal(
          <PersonFilter
            label={tx.raw("m71")}
            value={person}
            onChange={setPerson}
            people={people}
            showUnassigned={allOrders.some((o) => o.assigneeIds.length === 0)}
            showMine={!!currentUserId}
            showPeople={canPickPeople}
            compact={isMobile}
          />,
          toolbarSlot,
        )}
      {/* ─── มือถือ: 4 แท็บ ─── */}
      <div className="xl:hidden">
        <div className="mb-3 flex gap-1 overflow-x-auto border-b border-(--line)">
          {TAB_LABEL.map((label, i) => (
            <button
              key={label}
              type="button"
              onClick={() => setTab(i)}
              className="flex shrink-0 items-center gap-1 border-b-2 px-3 py-2 text-xs"
              style={{
                borderColor: tab === i ? tabColors[i] : "transparent",
                color: tab === i ? tabColors[i] : "var(--ink-soft)",
                fontWeight: tab === i ? 700 : 400,
              }}
            >
              {labelIn(en, label)}
              {counts[i]! > 0 && (
                <span
                  className="rounded-full px-1.5 text-[10px] font-bold text-white"
                  style={{ backgroundColor: tabColors[i] }}
                >
                  {counts[i]}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3">
          {(() => {
            const key = COLUMNS[tab]!.key;
            const pos = buckets[key]!;
            const rets = returnsOf(returns, key);
            if (pos.length === 0 && rets.length === 0) {
              return (
                <p className="py-10 text-center text-sm text-(--ink-soft)">{tx.raw("m611")}</p>
              );
            }
            return (
              <>
                {pos.map((po) => <PoCard key={po.id} po={po} />)}
                {rets.map((r) => <ReturnCard key={r.id} r={r} />)}
              </>
            );
          })()}
        </div>
      </div>

      {/* ─── จอกว้าง: Kanban 4 คอลัมน์ (คืนของปนอยู่ในขั้นตอนของมัน) ─── */}
      <div className="hidden gap-4 xl:grid xl:grid-cols-4">
        {COLUMNS.map((c) => (
          <div key={c.key} className="flex min-w-0 flex-col">
            <div
              className="mb-2 flex items-center gap-2 rounded-(--radius) px-3 py-2"
              style={{ backgroundColor: `${c.color}14`, border: `1px solid ${c.color}33` }}
            >
              <c.Icon className="h-4 w-4 shrink-0" style={{ color: c.color }} />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold" style={{ color: c.color }}>
                  {labelIn(en, c.title)}
                </p>
                <p className="truncate text-[11px]" style={{ color: `${c.color}b3` }}>
                  {labelIn(en, ceoText(c.subtitle, ceo))}
                </p>
              </div>
              <span
                className="ml-auto rounded-full px-2 py-0.5 text-xs font-bold"
                style={{ color: c.color, backgroundColor: `${c.color}26` }}
              >
                {buckets[c.key]!.length + returnsOf(returns, c.key).length}
              </span>
            </div>
            <div className="flex flex-col gap-2">
              {buckets[c.key]!.length === 0 && returnsOf(returns, c.key).length === 0 ? (
                <p className="px-2 py-4 text-center text-xs text-(--ink-soft)">{tx.raw("m611")}</p>
              ) : (
                <>
                  {buckets[c.key]!.map((po) => <PoCard key={po.id} po={po} />)}
                  {returnsOf(returns, c.key).map((r) => (
                    <ReturnCard key={r.id} r={r} />
                  ))}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
