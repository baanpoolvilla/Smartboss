import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { loadDoneWorkOrderCardsAction } from "./actions";
import { WoCreateDialog } from "@/modules/maintenance/components/wo-create-dialog";
import { IssueReportForm } from "@/modules/maintenance/components/issue-report-form";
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
import { getAreaTx } from "@/lib/area-tx/server";
import type { AreaTx } from "@/lib/area-tx/core";

/** โหมดกรองจากแดชบอร์ด: today | urgent | no-expense */
function titleFor(tx: AreaTx, 
  filter: string | undefined,
  propertyName: string | null
): string {
  if (filter === "today") return tx.raw("k271");
  if (filter === "urgent") return tx.raw("k272");
  if (filter === "no-expense") return tx.raw("k273");
  if (propertyName) return tx("k274", { p0: String(propertyName) });
  return tx.raw("k275");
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
  const tx = await getAreaTx("office-page");
  const session = await requireOrg();

  const { propertyId, filter, show } = await searchParams;
  const isFilterMode = filter === "today" || filter === "urgent" || filter === "no-expense";

  // ผู้บันทึกเห็นเฉพาะใบที่ต้องทำก่อน (ผู้ใช้ 3/11/2569 "เอาที่เราจำเป็นต้องเห็น") — ใบเสี่ยงโดนหักขึ้นก่อน
  // ใบค้างเก่าที่ไม่โดนหักไปท้าย · ที่เหลือบอกจำนวนแล้วกดดูต่อ · คนอื่นเห็นเหมือนเดิม
  const recorderLimit = filter === "no-expense" ? Math.max(Number(show) || 0, RECORDER_LIST_STEP) : RECORDER_BOARD_LIMIT;  const _data = await readData("maintenance.woList", { propertyId, filter, show });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { showHowto, directory, customStickers, seeAll, expenseFirst, formUsers, properties, propCats, doneStubRows, doneFirstIds, hiddenPendingCount, creatorNames, builtRows, tagSuggestions } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const orgId = session.orgId;

  const canCreate = hasPermission(session, MAINT_PERMS.workorderManage);
  // สร้างใบงานเองไม่ได้ แต่แจ้งของเสียได้ — ฟอร์มสั้น
  const canReport = !canCreate && hasPermission(session, MAINT_PERMS.workorderReport);
  const stickerConfig = {
    canSticker: directory.some((u) => u.id === session.userId && u.isOwner),
    stickers: customStickers.data ?? defaultStickers,
    viewerId: session.userId,
  };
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
      title={titleFor(tx, filter, activeProp)}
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
          <WoCreateDialog label={tx.raw("k276")}>
            <WorkOrderCreateForm
              inDialog
              properties={properties}
              users={formUsers}
              tagSuggestions={tagSuggestions}
              currentUserId={session.userId}
              canOpenPr={hasPermission(session, MAINT_PERMS.poCreate)}
            />
          </WoCreateDialog>
        ) : canReport ? (
          <WoCreateDialog label={tx.raw("k277")} title={tx.raw("k277")}>
            <IssueReportForm properties={properties.map((x) => ({ id: x.id, name: x.name }))} />
          </WoCreateDialog>
        ) : null
      }
    >
      <WoStickerProvider value={stickerConfig}>
      {!hasRows ? (
        <div className="mx-auto h-full overflow-y-auto p-4 sm:p-5">
          <EmptyState>
            {isFilterMode
              ? tx.raw("k278")
              : tx("k281", { p0: String(canCreate ? tx.raw("k279") : canReport ? tx.raw("k280") : "") })}
          </EmptyState>
        </div>
      ) : isFilterMode ? (
        /* โหมดกรอง = รายการเดียวเรียงตามเวลา (ไม่ใช่ Kanban) เหมือนของเดิม */
        <WorkOrderFilteredList
          orders={rows}
          propertyNames={propNames}
          creatorNames={creatorNames}
          moreCount={hiddenPendingCount}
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
          canPickPeople={seeAll}
          expenseFirst={expenseFirst}
          expenseMore={hiddenPendingCount}
        />
        </div>
        </div>
      )}
      </WoStickerProvider>
    </AppScaffold>
  );
}
