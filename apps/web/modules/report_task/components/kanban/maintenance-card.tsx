"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/modules/report_task/components/ui/avatar";
import { getUser, isOwner } from "@/modules/report_task/lib/directory";
import { useStickerStore } from "@/modules/report_task/store/sticker-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useMaintenanceBoardStore } from "@/modules/report_task/store/maintenance-board-store";
import { useNotificationStore } from "@/modules/report_task/store/notification-store";
import { WO_TYPES, WO_TYPE_TAG_BG, woTypesOf, type MaintenanceBoardItem } from "@/modules/report_task/lib/maintenance-board";
import { WoCard } from "@/modules/maintenance/components/wo-card";
import { PoBoardCard } from "./po-board-card";
import { STICKER_OVERLAY_CLASS, STICKER_SLOT, useCardStickers } from "./card-stickers";
import { useBoardTx } from "@/lib/area-tx/board";

/** ความสำคัญบนบอร์ดงาน (critical/high/medium/low) → ชุดสีของใบงาน */
const WO_PRIORITY_BACK: Record<string, string> = { critical: "urgent" };

/** สีประจำประเภท — ใบงานซ่อม = เขียวอมฟ้า (สีโมดูลแจ้งซ่อม) */
export const MAINTENANCE_KIND = {
  wo: { icon: "🔧", label: "ใบงานซ่อม", color: "#0d9488", bg: "#e6f6f4" },
  po: { icon: "🛒", label: "สั่งซื้อ (PR/PO)", color: "#4F46E5", bg: "#eef2ff" },
} as const;

/**
 * การ์ดใบงานซ่อมบนบอร์ดงาน — หน้าตาเดียวกับการ์ดงาน มีป้ายประเภท + แถบสีซ้าย บอกว่าไม่ใช่งานปกติ
 * กดการ์ดแล้วไปหน้านั้นในแจ้งซ่อม ?from=tasks = ปุ่มย้อนกลับพากลับบอร์ด (คอมเมนต์/สถานะ/ปิดงานทำที่นั่นที่เดียว)
 *
 * ทำบนบอร์ดได้อย่างเดียวคือ **ติดสติกเกอร์** (หัวหน้าเท่านั้น เหมือนการ์ดงาน) — คะแนนเข้าผู้รับผิดชอบใบงาน
 * ("แค่ให้มาแสดงและหักคะแนนใส่สติกเกอร์ได้ จะทำอะไรให้กดไปในแจ้งซ่อมเหมือนเดิม") ดู lib/db/work-order-reactions.ts
 */
/** ใบสั่งซื้อค้าง = การ์ด PO · นอกนั้นการ์ดใบงานเดิมทุกอย่าง */
export function MaintenanceCard({ item }: { item: MaintenanceBoardItem }) {
  return item.kind === "po" ? <PoBoardCardWithStickers item={item} /> : <WoBoardCard item={item} />;
}

/** สติกเกอร์บนการ์ดบนบอร์ดงาน — ใบงาน: คะแนนเข้าผู้รับผิดชอบ · PR/PO: เข้าผู้รับผิดชอบใบในขั้นนั้น (13/12/2569) */
function useBoardStickers(item: MaintenanceBoardItem, recipientId: string | null | undefined) {
  const tx = useBoardTx();
  const stickers = useStickerStore((s) => s.stickers);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const react = useMaintenanceBoardStore((s) => s.react);
  const unreact = useMaintenanceBoardStore((s) => s.unreact);
  const recipient = recipientId ? getUser(recipientId) : undefined;
  const isPo = item.kind === "po";
  return useCardStickers({
    reactions: item.reactions ?? [],
    canSticker: isOwner(viewingAsUserId),
    stickers,
    viewerId: viewingAsUserId,
    recipientName: recipient?.name ?? null,
    noRecipientText: isPo ? tx.raw("k64") : tx.raw("k65"),
    title: `${item.code} ${item.title}`,
    itemLabel: isPo ? "PR/PO" : "ใบงาน",
    onReact: (stickerId) => react(item.id, stickerId, item.kind),
    onUnreact: (id) => unreact(id),
    // แจ้งผู้รับผิดชอบที่โดนหัก/ได้คะแนน — แบบเดียวกับสติกเกอร์บนงาน (task-store addReaction)
    onGiven: (sticker) => {
      if (!recipientId || recipientId === viewingAsUserId) return;
      const actorName = getUser(viewingAsUserId)?.name ?? "มีคน";
      const pts = sticker.points;
      useNotificationStore.getState().notify({
        userId: recipientId,
        byUserId: viewingAsUserId,
        message: `${actorName} ติดสติกเกอร์ "${sticker.emoji} ${sticker.label}" ให้${isPo ? " PR/PO" : "ใบงาน"} ${item.code} "${item.title}"${
          pts !== 0 ? ` (${pts > 0 ? `+${pts}` : pts} คะแนน)` : ""
        }`,
        link: item.href,
      });
    },
  });
}

function PoBoardCardWithStickers({ item }: { item: MaintenanceBoardItem }) {
  const { chips, button, dialog } = useBoardStickers(item, item.responsibleId);
  return (
    <>
      <div className="relative">
        <PoBoardCard item={item} stickers={chips} footerSlot={button ? STICKER_SLOT : undefined} />
        {/* นอก <Link> — กดสติกเกอร์แล้วไม่ทะลุไปเปิดหน้าใบ */}
        {button && <div className={STICKER_OVERLAY_CLASS}>{button}</div>}
      </div>
      {dialog}
    </>
  );
}

function WoBoardCard({ item }: { item: MaintenanceBoardItem }) {
  const tx = useBoardTx();
  const person = item.responsibleId ? getUser(item.responsibleId) : undefined;
  // คะแนนสติกเกอร์เข้าผู้รับผิดชอบจริงเท่านั้น (รูปบนการ์ดอาจเป็นคนเปิดใบ ถ้ายังไม่มอบหมาย)
  const done = item.column === "done";
  const { chips, button, dialog } = useBoardStickers(item, item.assigneeId);

  // การ์ดแบบการ์ดงาน ตัวเดียวกับบอร์ดแจ้งซ่อม — maintenance/components/wo-card.tsx (look="task")
  const status = item.status ?? (done ? "completed" : item.column === "in_progress" ? "in_progress" : "open");
  return (
    <>
      <div className="relative">
      <WoCard
        id={item.id}
        href={`${item.href}?from=tasks`}
        code={item.code}
        title={item.title}
        place={item.place}
        tags={WO_TYPES.filter((t) => t.tag && woTypesOf(item).includes(t.id)).map((t) => ({ label: t.tag!, bg: WO_TYPE_TAG_BG[t.id] }))
          .concat(item.isPrivate ? [{ label: tx.raw("k67"), bg: "#1b2537" }] : [])}
        priority={WO_PRIORITY_BACK[item.priority] ?? item.priority}
        autoCreated={!!item.autoCreated}
        status={status}
        doneLabel={done ? tx.label(item.statusLabel) : undefined}
        dueDate={item.dueDate}
        expenseDeadline={item.expensePending ? item.dueDate : undefined}
        expenseRecorded={item.expenseRecordedTotal}
        commentCount={item.commentCount ?? 0}
        photoCount={item.photoCount ?? 0}
        pendingDue={item.pendingDue ?? 0}
        pendingDueTo={item.pendingDueTo}
        pendingDueWaitsMe={item.pendingDueWaitsMe}
        awaitingReview={item.awaitingReview}
        reviewWaitsMe={item.reviewWaitsMe}
        score={item.score}
        look="task"
        checklist={item.checklist}
        isPrivate={item.isPrivate}
        // ปุ่มสติกเกอร์วางทับนอกลิงก์ (ด้านล่าง) — เว้นที่ไว้ข้างรูปคน
        footerSlot={button ? STICKER_SLOT : undefined}
        // สติกเกอร์อยู่แถวเดียวกับป้ายความสำคัญ — แบบเดียวกับการ์ดงาน
        stickers={chips}
        avatar={
          person ? (
            <span className="flex items-center gap-1">
            <Avatar className="h-6 w-6 shrink-0" title={person.name}>
              <AvatarImage src={person.avatarUrl ?? undefined} alt={person.name} />
              <AvatarFallback className="text-[9px] bg-[var(--bg-soft)]">{person.avatar}</AvatarFallback>
            </Avatar>
            {person.id === item.assigneeId && (item.assigneeMore ?? 0) > 0 && <span className="text-[11px] font-semibold text-[var(--ink-soft)]" data-testid="card-more">+{item.assigneeMore}</span>}
            </span>
          ) : undefined
        }
      />
      {/* นอก <Link> — เดิมวางในลิงก์ของการ์ด กดสติกเกอร์แล้วการกดทะลุไปเปิดหน้าใบงาน */}
      {button && <div className={STICKER_OVERLAY_CLASS}>{button}</div>}
      </div>
      {/* นอก <Link> — ปุ่มในหน้าต่างยืนยันต้องไม่ไปกดลิงก์การ์ดต่อ */}
      {dialog}
    </>
  );
}
