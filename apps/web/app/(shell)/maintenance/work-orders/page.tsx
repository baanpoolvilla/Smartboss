import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { loadDoneWorkOrderCardsAction } from "./actions";
import { WoCreateDialog } from "@/modules/maintenance/components/wo-create-dialog";
import { WorkOrderCreateForm } from "@/modules/maintenance/components/wo-create-form";
import { CloseHowtoBanner } from "@/modules/maintenance/components/close-howto-banner";
import { EmptyState } from "@/modules/maintenance/components/ui";
import {
  WorkOrderBoard,
  WorkOrderFilteredList,
} from "@/modules/maintenance/components/work-order-board";
import { ClearFilterLink } from "@/modules/maintenance/components/work-order-detail-actions";
import { WoStickerProvider } from "@/modules/maintenance/components/wo-sticker-context";
import { defaultStickers } from "@/modules/report_task/data/stickers";

/** โหมดกรองจากแดชบอร์ด: today | urgent | no-expense */
function titleFor(
  filter: string | undefined,
  propertyName: string | null
): string {
  if (filter === "today") return "งานใหม่วันนี้";
  if (filter === "urgent") return "งานด่วน";
  if (filter === "no-expense") return "ยังไม่บันทึกค่าใช้จ่าย";
  if (propertyName) return `ใบงาน: ${propertyName}`;
  return "ใบงานทั้งหมด";
}

/** จำนวนใบรอบันทึกที่ผู้บันทึกเห็นบนบอร์ด / ทีละกี่ใบในรายการ */
const RECORDER_BOARD_LIMIT = 30;
const RECORDER_LIST_STEP = 50;
/** การ์ดเสร็จแล้วที่ส่งมาพร้อมหน้า เท่ากับที่คอลัมน์แสดงก่อนกดเพิ่มเติม */
const DONE_PRELOAD = 10;

export default async function WorkOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ propertyId?: string; filter?: string; show?: string }>;
}) {
  const session = await requireOrg();

  const { propertyId, filter, show } = await searchParams;
  const isFilterMode = filter === "today" || filter === "urgent" || filter === "no-expense";

  // ผู้บันทึกเห็นเฉพาะใบที่ต้องทำก่อน (ผู้ใช้ 3/11/2569 "เอาที่เราจำเป็นต้องเห็น") — ใบเสี่ยงโดนหักขึ้นก่อน
  // ใบค้างเก่าที่ไม่โดนหักไปท้าย · ที่เหลือบอกจำนวนแล้วกดดูต่อ · คนอื่นเห็นเหมือนเดิม
  const recorderLimit = filter === "no-expense" ? Math.max(Number(show) || 0, RECORDER_LIST_STEP) : RECORDER_BOARD_LIMIT;  const _data = await readData("maintenance.woList", { propertyId, filter, show });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { showHowto, directory, customStickers, access, formUsers, properties, expenseSet, propCats, doneStubRows, doneFirstIds, hiddenPending, creatorNames, builtRows, tagSuggestions } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const orgId = session.orgId;

  const canCreate = hasPermission(session, MAINT_PERMS.workorderManage);
  const stickerConfig = {
    canSticker: directory.some((u) => u.id === session.userId && u.isOwner),
    stickers: customStickers.data ?? defaultStickers,
    viewerId: session.userId,
  };
  // บอร์ด: คอลัมน์เสร็จแล้วมีได้เป็นพันใบ ส่งแค่แถวเบาไว้นับ/กรอง การ์ดโหลดตอนกดแสดงเพิ่มเติม (ผู้ใช้ 4/11/2569 "โหลดข้อมูลนานเกิน")
  const isDone = (o: { id: string; status: string; requiresExpense: boolean; reviewState: string }) =>
    o.status === "cancelled" || (o.status === "completed" && o.reviewState !== "pending" && (expenseSet.has(o.id) || !o.requiresExpense));

  const propNames: Record<string, string> = Object.fromEntries(
    properties.map((p) => [p.id, p.name])
  );

  const rows = builtRows.filter((o) => !doneFirstIds.has(o.id));
  const doneFirst = builtRows.filter((o) => doneFirstIds.has(o.id));
  const doneStubs = doneStubRows.map((o) => ({
    id: o.id,
    code: o.code,
    title: o.title,
    ...(o.tags?.length ? { tags: o.tags } : {}),
    propertyId: o.propertyId,
    additionalPropertyIds: o.additionalPropertyIds,
    assignedTo: o.assignedTo,
    groupMemberIds: o.groupMemberIds,
    createdBy: o.createdBy,
    createdAtIso: o.createdAt.toISOString(),
    completedAtIso: o.completedAt?.toISOString() ?? null,
    isPm: !!o.pmScheduleId || o.pmScheduleIds.length > 0,
  }));
  const hasRows = rows.length + doneStubs.length > 0;
  const activeProp = propertyId ? (propNames[propertyId] ?? null) : null;

  return (
    <AppScaffold
      title={titleFor(filter, activeProp)}
      // บอร์ด: ไม่มีชื่อหน้ากลางแถบ ตัวกรองผู้รับผิดชอบขึ้นไปอยู่ซ้ายของแถบหัว แบบบอร์ดงาน (ผู้ใช้ 2/11/2569)
      // โหมดกรอง (งานวันนี้/งานด่วน/ยังไม่บันทึกค่าใช้จ่าย) ยังมีชื่อหน้าบอกว่ากรองอะไรอยู่
      hideTitle={!isFilterMode && hasRows}
      leading={!isFilterMode && hasRows ? <div id="wo-board-toolbar" className="flex min-w-0 flex-1 items-center" /> : undefined}
      fill
      actions={
        isFilterMode ? <ClearFilterLink href="/maintenance/work-orders" /> : null
      }
      fab={
        canCreate ? (
          <WoCreateDialog label="สร้างใบงาน">
            <WorkOrderCreateForm
              inDialog
              properties={properties}
              users={formUsers}
              tagSuggestions={tagSuggestions}
              currentUserId={session.userId}
              canOpenPr={hasPermission(session, MAINT_PERMS.poCreate)}
            />
          </WoCreateDialog>
        ) : null
      }
    >
      <WoStickerProvider value={stickerConfig}>
      {!hasRows ? (
        <div className="mx-auto h-full overflow-y-auto p-4 sm:p-5">
          <EmptyState>
            {isFilterMode
              ? "ไม่พบใบงาน"
              : `ไม่มีใบงาน ${canCreate ? "— สร้างใบงานแรกได้เลย" : ""}`}
          </EmptyState>
        </div>
      ) : isFilterMode ? (
        /* โหมดกรอง = รายการเดียวเรียงตามเวลา (ไม่ใช่ Kanban) เหมือนของเดิม */
        <WorkOrderFilteredList
          orders={rows}
          propertyNames={propNames}
          creatorNames={creatorNames}
          moreCount={hiddenPending.size}
          moreHref={`/maintenance/work-orders?${new URLSearchParams({ ...(propertyId ? { propertyId } : {}), filter: "no-expense", show: String(recorderLimit + RECORDER_LIST_STEP) })}`}
        />
      ) : (
        <div className="flex h-full min-h-0 flex-col">
        {showHowto && <CloseHowtoBanner userId={session.userId} />}
        <div className="min-h-0 flex-1">
        <WorkOrderBoard
          orders={rows}
          doneStubs={doneStubs}
          doneFirst={doneFirst}
          loadDoneCards={loadDoneWorkOrderCardsAction}
          propertyNames={propNames}
          propertyCategories={propCats}
          creatorNames={creatorNames}
          currentUserId={session.userId}
          // พนักงานทั่วไปเห็นเฉพาะใบงานของตัวเองอยู่แล้ว (work-order-access.ts) — ตัวกรองจึงมีแค่ "ของฉัน"
          canPickPeople={access.seeAll}
          expenseFirst={!!access.expensePendingIds}
          expenseMore={hiddenPending.size}
        />
        </div>
        </div>
      )}
      </WoStickerProvider>
    </AppScaffold>
  );
}
