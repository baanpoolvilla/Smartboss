import "server-only";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { checklistOnCardIds } from "@/modules/report_task/lib/db/wo-checklist-on-card";
import { isExpenseBacklog } from "@/modules/maintenance/lib/expense-deadline";
import { listWorkOrderStubs, listWorkOrderTags } from "@/modules/maintenance/data/work-orders";
import { buildBoardRows } from "@/modules/maintenance/data/work-order-board-rows";
import { ENTITY_LABELS, activityActors, listActivity } from "@/modules/maintenance/data/activity";
import { loadMonthReceipts } from "@/modules/maintenance/data/expense-receipts";
import { dashboardStats, noExpenseWorkOrderCount, recentWorkOrders } from "@/modules/maintenance/data/dashboard";
import { listExpensesForMonth } from "@/modules/maintenance/data/expenses";
import { type DonutCategory } from "@/modules/maintenance/components/expense-donut";
import { maintenanceScoreWatch } from "@/modules/maintenance/data/score-watch";
import { countPileups } from "@/modules/maintenance/data/pm-rounds";
import { listDirectory } from "@/modules/report_task/lib/db/employee-directory";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import type { Sticker } from "@/modules/report_task/types";
import { listLineLogs } from "@/modules/maintenance/data/notify";
import { getEquipmentReturn } from "@/modules/maintenance/data/equipment-returns";
import { listPurchaseOrders } from "@/modules/maintenance/data/purchase-orders";
import { listEquipmentReturns, returnStatusMeta, RETURN_PROBLEM } from "@/modules/maintenance/data/equipment-returns";
import { workOrderCodeMap } from "@/modules/maintenance/data/work-orders";
import { type BoardPo, type BoardReturn } from "@/modules/maintenance/components/po-board";
import { propertyDependentCounts } from "@/modules/maintenance/data/properties";
import { propertyExpenseSummary } from "@/modules/maintenance/data/expenses";
import { categoryNameById } from "@/modules/maintenance/data/categories";
import { workOrderStatusCounts } from "@/modules/maintenance/data/properties";
import { listCategoriesWithCount } from "@/modules/maintenance/data/categories";
import { listCategories } from "@/modules/maintenance/data/categories";
import { listPileups } from "@/modules/maintenance/data/pm-rounds";
import { getContractor, listContractorHistory, contractorOptions } from "@/modules/maintenance/data/contractors";
import { listContractors } from "@/modules/maintenance/data/contractors";
import { facetsOf, UNSET } from "@/modules/maintenance/lib/contacts";
import { type ContactRow } from "@/modules/maintenance/components/contact-list";
import { workOrderScoreChips } from "@/modules/maintenance/data/work-order-score-chips";
import { listWorkOrderComments, workOrderOwnerId } from "@/modules/maintenance/data/work-orders";
import { workOrderAccess, canSeeWorkOrder } from "@/modules/maintenance/data/work-order-access";
import { needsReview } from "@/modules/maintenance/lib/work-order-review";
import { pmReviewCtx } from "@/modules/maintenance/data/work-order-review";
import { workOrderMentionPeople } from "@/modules/maintenance/data/wo-mentions";
import { listExpenses } from "@/modules/maintenance/data/expenses";
import { listPurchaseOrdersForWorkOrder } from "@/modules/maintenance/data/purchase-orders";
import { getPmScheduleIdForAsset } from "@/modules/maintenance/data/pm";
import { getActiveUploadLink, listExternalPhotos } from "@/modules/maintenance/data/external-upload";
import { priorityLabel } from "@/modules/maintenance/lib/priority";
import { type ChecklistView } from "@/modules/maintenance/components/work-order-team";
import { canTickItem, checklistAllowsClose, itemsOf, readChecklist, remainingCount } from "@/modules/maintenance/lib/work-order-checklist";
import { roleLabel } from "@/modules/maintenance/lib/role-label";
import { type DueRequestView } from "@/modules/maintenance/components/work-order-due-request";
import { buildScoreQueue } from "@/lib/score-request-views";
import { listDueRequests } from "@/modules/maintenance/data/work-order-due-requests";
import { expenseLinks, isExpenseBoss, closerSettleFor, listExpenseDueRequests, requestsOfExpenses } from "@/modules/maintenance/data/expense-tracking";
import { groupExpenseBatches, realExpenseTotal } from "@/modules/maintenance/lib/expense-batches";
import { expenseDueAt, mayRecordWoExpense, trackingActive } from "@/modules/maintenance/lib/expense-deadline";
import { type ExpenseRequestView } from "@/modules/maintenance/components/expense-deadline-box";
import { canDecideDueRequest } from "@/modules/maintenance/lib/due-request-access";
import { isDueBoss } from "@/modules/maintenance/data/due-boss";
import { earliestPendingDue, isWorkOrderMember, memberDueAt, waitingOnMembers } from "@/modules/maintenance/lib/work-order-members";
import { isSuperAdmin } from "@smartboss/auth";
import { getPurchaseOrder, listPoComments } from "@/modules/maintenance/data/purchase-orders";
import { poItemsFromJson, poStatusMeta } from "@/modules/maintenance/lib/po";
import { ceoTitle } from "@/lib/ceo-title";
import { poDueRequestOf } from "@/modules/report_task/lib/po-board";
import { orgMentionPeople } from "@/modules/maintenance/data/wo-mentions";
import { notFound } from "next/navigation";
import { getAsset, lastMaintenanceDates } from "@/modules/maintenance/data/assets";
import { getProperty } from "@/modules/maintenance/data/properties";
import { listPmForAsset } from "@/modules/maintenance/data/pm";
import { todayBangkok } from "@/modules/maintenance/lib/no-past-date";
import { readChecklistTemplate } from "@/modules/maintenance/lib/work-order-checklist";
import { canViewAll } from "@smartboss/auth";
import { loadPerformanceSettings } from "@/lib/performance";
import { listPmSchedules } from "@/modules/maintenance/data/pm";
import { propertyCategoryMap } from "@/modules/maintenance/data/properties";
import { listAssets } from "@/modules/maintenance/data/assets";
import { fmtThaiDate, fmtThaiDateTime, toDateInput } from "@/modules/maintenance/lib/format";
import { canEditDueDate } from "@/modules/maintenance/lib/due-request-access";
import { pmIdsWithHiddenOpenRounds } from "@/modules/maintenance/data/pm-hidden-rounds";
import { freqLabel, pmMode } from "@/modules/maintenance/lib/pm-schedule";
import { type PmRow } from "@/modules/maintenance/components/pm-calendar";
import { isoOf, type PmHistoryRound } from "@/modules/maintenance/lib/pm-calendar";
import { earlyRoundOptions, loadRoundOrg } from "@/modules/maintenance/data/pm-rounds";
import { pmUsesRounds, roundDueAt, ymd } from "@/modules/maintenance/lib/pm-rounds";
import { SUPER_ADMIN_ROLE } from "@smartboss/auth";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { getLineConfig, usersWithPermission } from "@/modules/maintenance/data/notify";
import { userNameMap } from "@/modules/maintenance/data/users";
import { loadCloserSettle, loadExpenseTracking, pendingExpenseWorkOrders } from "@/modules/maintenance/data/expense-tracking";
import { todayIso } from "@/modules/hr/lib/date";
import { loadPmReviewEnabled, loadWoReviewEnabled } from "@/modules/maintenance/data/work-order-review";
import { DEFAULT_PO_STAGE_DAYS } from "@/modules/report_task/lib/po-board";
import { redirect } from "next/navigation";

import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { getExpense } from "@/modules/maintenance/data/expenses";
import { expenseHasSource, loadExpenseSimpleForm } from "@/modules/maintenance/data/expense-tracking";
import { pmPlansSkipExpense } from "@/modules/maintenance/data/pm";
import { listProperties } from "@/modules/maintenance/data/properties";
import { listOrgUsers } from "@/modules/maintenance/data/users";
import { getWorkOrder } from "@/modules/maintenance/data/work-orders";
import { loadSettings as loadRequestSettings } from "@/modules/requests/lib/data";
import { listWorkOrders, workOrderIdsWithExpenses } from "@/modules/maintenance/data/work-orders";
import { sessionMayRecordWoExpense } from "@/modules/maintenance/data/expense-tracking";
import { listActivePmSchedules } from "@/modules/maintenance/data/pm";
import type { ReceiptData } from "@/modules/maintenance/lib/receipt-read";

/**
 * ข้อมูลของหน้าโมดูลแจ้งซ่อม — หน้าเว็บเรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)
 * ทุกฟังก์ชันตรวจสิทธิ์เอง และคืน redirect/notFound ให้หน้าเว็บจัดการ
 */
type Params = Record<string, string | undefined>;


/** จำนวนใบรอบันทึกที่ผู้บันทึกเห็นบนบอร์ด / ทีละกี่ใบในรายการ */
const RECORDER_BOARD_LIMIT = 30;
const RECORDER_LIST_STEP = 50;
/** การ์ดเสร็จแล้วที่ส่งมาพร้อมหน้า เท่ากับที่คอลัมน์แสดงก่อนกดเพิ่มเติม */
const DONE_PRELOAD = 10;
const parseDay = (v: string | undefined, endOfDay = false) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00+07:00`);
  if (endOfDay) d.setUTCDate(d.getUTCDate() + 1);
  return d;
};const RECENT_STEP = 5;

const RECENT_MAX = 100;

/** ใครเปิดหน้านี้ได้ — Super admin กับ CEO (ตรงกับ onlyForRoles ของเมนูใน manifest.ts) */
const ACTIVITY_LOG_ROLES = ["SUPER_ADMIN", "CEO"];
/** สีของแต่ละความเร่งด่วนบนหน้านี้ — label มาจาก lib/priority.ts ให้ตรงกับบอร์ด */
const PRIORITY_COLOR: Record<string, string> = {
  urgent: "#DC2626",
  high: "#EA580C",
  medium: "#2563EB",
  low: "#6B7280",
};

/** Date → YYYY-MM-DD ตามเวลาไทย (กำหนดส่งเก็บเป็นสิ้นวันเวลาไทย) */
const ymdBkk = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);

/** ประวัติรอบบนปฏิทิน PM ย้อนหลังราว 13 เดือน */
function historyStart(): Date {
  return new Date(Date.now() - 400 * 86_400_000);
}

function daysUntil(due: Date): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(due);
  d.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - today.getTime()) / 86_400_000);
}
async function workOrderNew(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.workorderManage)) return { redirect: "/maintenance/work-orders" as const };
  const pmIds = [params.pmScheduleId, ...(params.pmScheduleIds?.split(",") ?? [])].filter((x): x is string => !!x);
  // เปิดใบจากแผน PM: ทีม วิธีปิดงาน และเช็กลิสต์ตามแผน (แก้ในฟอร์มได้)
  const plan = params.pmScheduleId
    ? await prisma.pmSchedule.findFirst({
        where: { orgId: session.orgId, id: params.pmScheduleId },
        select: { assignedTo: true, groupMemberIds: true, completionRule: true, checklist: true },
      })
    : null;
  const [properties, users, defaultNoExpense, tagSuggestions] = await Promise.all([
    listProperties(session.orgId),
    listOrgUsers(session.orgId, [plan?.assignedTo, ...(plan?.groupMemberIds ?? [])]),
    pmPlansSkipExpense(session.orgId, pmIds),
    listWorkOrderTags(session.orgId),
  ]);
  // เห็นช่อง "เปิด PR ต่อเลย" เฉพาะคนที่เปิด PR ได้จริง — ติ๊กแล้วไปต่อหน้า PR
  // ซึ่ง guard ด้วยสิทธิ์เดียวกัน คนที่เปิดไม่ได้ติ๊กไปก็เจอแค่หน้าเด้งกลับ
  const canOpenPr = hasPermission(session, MAINT_PERMS.poCreate);
  return { redirect: undefined, properties, users, defaultNoExpense, plan, canOpenPr, currentUserId: session.userId, tagSuggestions };
}

async function expenseEdit(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  if (!hasPermission(session, MAINT_PERMS.expenseManage)) return { notFound: false as const, redirect: "/maintenance/expenses" };
  const e = await getExpense(session.orgId, id);
  if (!e) return { notFound: true as const, redirect: undefined };
  const wo = e.workOrderId ? await getWorkOrder(session.orgId, e.workOrderId) : null;
  if (expenseHasSource(e)) return { notFound: false as const, redirect: wo ? `/maintenance/work-orders/${wo.id}` : "/maintenance/expenses" };
  // บ้านของใบงาน — ชื่อ · หมวด · ที่อยู่ (บรรทัดบ้านใต้ช่องใบงาน)
  const homeIds = wo ? [wo.propertyId, ...wo.additionalPropertyIds] : [];
  const homes = homeIds.length
    ? await prisma.property.findMany({ where: { orgId: session.orgId, id: { in: homeIds } }, select: { id: true, name: true, address: true, category: { select: { displayName: true } } } })
    : [];
  const house = homes.find((h) => h.id === wo?.propertyId) ?? null;
  const houseLines = homeIds.map((hid) => {
    const h = homes.find((x) => x.id === hid);
    return h ? [h.name, h.category?.displayName, h.address].filter(Boolean).join(" · ") : "-";
  });
  const simpleForm = await loadExpenseSimpleForm(session.orgId);
  const returnTo = wo ? `/maintenance/work-orders/${wo.id}` : "/maintenance/expenses";
  const reqSettings = await loadRequestSettings(session.orgId);
  return { notFound: false as const, redirect: undefined, e, wo, house, houseLines, simpleForm, returnTo, reqSettings };
}

async function settingsPage(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.admin)) return { redirect: "/" };

  const lineCfg = await getLineConfig(session.orgId);
  const canSeeUsers = hasPermission(session, ADMIN_PERMS.userView);
  const tracking = await loadExpenseTracking(session.orgId);
  const expenseHolders = await usersWithPermission(session.orgId, MAINT_PERMS.expenseManage);
  // ชื่อของทั้งคนที่มีสิทธิ์และคนที่เคยติ๊กไว้ (ปิดบัญชี/ถอนสิทธิ์แล้วก็ยังขึ้นชื่อให้เอาออกได้)
  const holderNames = await userNameMap(session.orgId, [...expenseHolders, ...tracking.recorderIds]);
  // รายชื่อให้เลือก: แยกแผนก · ไม่รวมผู้ดูแลระบบสูงสุด (ไม่ใช่คนทำงานจริง)
  const holderRows = await prisma.user.findMany({
    where: { orgId: session.orgId, id: { in: expenseHolders } },
    select: { id: true, name: true, department: { select: { name: true } }, roles: { select: { role: { select: { code: true } } } } },
    orderBy: { name: "asc" },
  });
  const recorderOptions = holderRows
    .filter((u) => !u.roles.some((r) => r.role.code === SUPER_ADMIN_ROLE))
    .map((u) => ({ id: u.id, name: u.name, dept: u.department?.name ?? "ไม่ระบุแผนก" }));
  const todayBkk = todayIso();
  const pendingCount = (await pendingExpenseWorkOrders(session.orgId)).length;
  const reviewOn = await loadWoReviewEnabled(session.orgId);
  const pmReviewOn = await loadPmReviewEnabled(session.orgId);
  const settleOn = await loadCloserSettle(session.orgId);
  const simpleFormOn = await loadExpenseSimpleForm(session.orgId);
  const poSet = await prisma.performanceSetting.findUnique({
    where: { orgId: session.orgId },
    select: { poDockFrom: true, poDaysPending: true, poDaysApproved: true, poDaysOrdered: true, poInspectEnabled: true },
  });
  const poDays = {
    pending: poSet?.poDaysPending ?? DEFAULT_PO_STAGE_DAYS.pending,
    approved: poSet?.poDaysApproved ?? DEFAULT_PO_STAGE_DAYS.approved,
    ordered: poSet?.poDaysOrdered ?? DEFAULT_PO_STAGE_DAYS.ordered,
  };
  return { lineCfg, canSeeUsers, tracking, expenseHolders, holderNames, recorderOptions, todayBkk, pendingCount, reviewOn, pmReviewOn, settleOn, simpleFormOn, poSet, poDays };
}

async function pmList(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.pmView)) return { redirect: "/" };
  const orgId = session.orgId;
  const canManage = hasPermission(session, MAINT_PERMS.pmManage);
  const propertyId = params.propertyId;

  const [schedules, properties, assets, propCats] = await Promise.all([
    listPmSchedules(orgId, { propertyId }),
    listProperties(orgId),
    listAssets(orgId),
    propertyCategoryMap(orgId),
  ]);

  const propNames: Record<string, string> = Object.fromEntries(
    properties.map((p) => [p.id, p.name])
  );
  const assetNames: Record<string, string> = Object.fromEntries(
    assets.map((a) => [a.id, a.name])
  );
  const names = await userNameMap(orgId, [
    ...schedules.map((s) => s.assignedTo),
    ...schedules.map((s) => s.createdBy),
  ]);

  // PM ที่มีใบงานค้างอยู่ (open/in_progress) — ใช้แยกสถานะ "เปิดใบงานแล้ว"
  // เก็บ id ของใบงานไว้ด้วย ไม่ใช่แค่ว่า "มี" — ใบที่ค้างคือสิ่งที่บล็อกไม่ให้
  // PM ออกรอบใหม่ คนอ่านการ์ดจึงต้องกดไปหามันเจอ ไม่ใช่ไปไล่หาเองในบอร์ดใบงาน
  const pendingWos = await prisma.workOrder.findMany({
    where: { orgId, status: { in: ["open", "in_progress"] } },
    select: { id: true, pmScheduleId: true, pmScheduleIds: true, pmRoundDate: true },
    orderBy: { createdAt: "desc" },
  });
  const pending = new Map<string, string>();
  for (const w of pendingWos) {
    if (w.pmScheduleId) pending.set(w.pmScheduleId, w.id);
    for (const id of w.pmScheduleIds) pending.set(id, w.id);
  }

  // ประวัติรอบบนปฏิทิน (ผู้ใช้ 24/11/2569): ใบ PM ย้อนหลัง 13 เดือน + ใบที่ยังเปิดอยู่ทุกใบ → วางลงวันของรอบ
  // (pmRoundDate · ใบแบบเดิมที่ไม่มีวันรอบใช้วันกำหนดส่ง) — เดิมปฏิทินวางแค่ nextDueDate รอบที่เปิดใบแล้วเลยหาย
  const scheduleIds = schedules.map((s) => s.id);
  const historyFrom = historyStart();
  const historyWos = scheduleIds.length
    ? await prisma.workOrder.findMany({
        where: {
          orgId,
          status: { not: "cancelled" },
          AND: [
            { OR: [{ pmScheduleId: { in: scheduleIds } }, { pmScheduleIds: { hasSome: scheduleIds } }] },
            { OR: [{ status: { in: ["open", "in_progress"] } }, { pmRoundDate: { gte: historyFrom } }, { dueDate: { gte: historyFrom } }] },
          ],
        },
        select: { id: true, status: true, pmScheduleId: true, pmScheduleIds: true, pmRoundDate: true, dueDate: true, createdAt: true },
      })
    : [];
  const historyBy = new Map<string, PmHistoryRound[]>();
  for (const w of historyWos) {
    const when = w.pmRoundDate ?? w.dueDate ?? w.createdAt;
    // pmRoundDate = @db.Date (เที่ยงคืน UTC) ตัดตรง ๆ · วันกำหนด/วันสร้างเป็นเวลาจริง → วันตามเวลาไทย
    const iso = w.pmRoundDate ? w.pmRoundDate.toISOString().slice(0, 10) : new Date(when.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
    const round: PmHistoryRound = { iso, kind: w.status === "completed" ? "done" : "open", workOrderId: w.id };
    for (const id of new Set([w.pmScheduleId, ...w.pmScheduleIds].filter((x): x is string => !!x))) {
      const list = historyBy.get(id);
      if (list) list.push(round);
      else historyBy.set(id, [round]);
    }
  }

  // แผนที่มีใบรอบซึ่งคนนี้มองไม่เห็น — แก้วันไม่ได้ (updatePmAction) ล็อกช่องพร้อมบอกเหตุผลก่อนกดบันทึก
  const hiddenRoundPms = await pmIdsWithHiddenOpenRounds(session, schedules.map((s) => s.id));

  // ทำรอบล่วงหน้า — เฉพาะแผนที่คนนี้ตั้งเอง และเดินแบบนับรอบ (ผู้ใช้ 10/11/2569 "ต้องเป็นคนตั้ง PM")
  const roundOrg = await loadRoundOrg(orgId);
  const earlyBy = new Map<string, { value: string; label: string; dueLabel: string }[]>();
  for (const s of schedules) {
    if (s.createdBy !== session.userId || !s.isActive || s.awaitingSchedule || !pmUsesRounds(roundOrg, s)) continue;
    const opts = await earlyRoundOptions(orgId, s);
    earlyBy.set(
      s.id,
      opts.map((d) => ({ value: ymd(d), label: fmtThaiDate(d), dueLabel: fmtThaiDate(roundDueAt(d, roundOrg!.pmLeadDays)) })),
    );
  }

  const rows: PmRow[] = schedules.map((s) => ({
    id: s.id,
    title: s.title,
    description: s.description,
    propertyId: s.propertyId,
    propertyName: propNames[s.propertyId] ?? "",
    categoryName: propCats[s.propertyId] ?? null,
    assetId: s.assetId,
    assetName: s.assetId ? (assetNames[s.assetId] ?? null) : null,
    frequencyLabel: freqLabel(s.frequency),
    frequency: s.frequency,
    anchorInput: s.anchorDate ? toDateInput(s.anchorDate) : null,
    history: historyBy.get(s.id) ?? [],
    mode: pmMode(s),
    roundsDone: s.roundsDone,
    totalRounds: s.totalRounds,
    roundsPerYear: s.roundsPerYear,
    fixedDates: s.fixedDates,
    awaitingSchedule: s.awaitingSchedule,
    daysUntilDue: daysUntil(s.nextDueDate),
    nextDueLabel: fmtThaiDate(s.nextDueDate),
    nextDueInput: toDateInput(s.nextDueDate),
    createdAtLabel: fmtThaiDateTime(s.createdAt),
    createdByName: s.createdBy ? (names[s.createdBy] ?? null) : null,
    assignedTo: s.assignedTo,
    assignedToName: s.assignedTo ? (names[s.assignedTo] ?? null) : null,
    groupMemberIds: s.groupMemberIds,
    completionRule: s.completionRule,
    checklist: readChecklistTemplate(s.checklist),
    requiresExpense: s.requiresExpense,
    hasPendingWorkOrder: pending.has(s.id),
    pendingWorkOrderId: pending.get(s.id) ?? null,
    firstOpenRoundInput: (() => {
      const first = pendingWos
        .filter((w) => w.pmRoundDate && w.pmScheduleId === s.id)
        .sort((a, b) => a.pmRoundDate!.getTime() - b.pmRoundDate!.getTime())[0];
      return first ? toDateInput(first.pmRoundDate!) : null;
    })(),
    canMoveRounds: canEditDueDate({ userId: session.userId, viewAll: canViewAll(session) || hasPermission(session, MAINT_PERMS.pmMoveRounds) }, { createdBy: s.createdBy }) && !hiddenRoundPms.has(s.id),
    roundsHidden: hiddenRoundPms.has(s.id),
    earlyRounds: earlyBy.get(s.id) ?? [],
    roundMode: pmUsesRounds(roundOrg, s),
    openRoundLabels: pendingWos
      .filter((w) => w.pmRoundDate && (w.pmScheduleId === s.id || w.pmScheduleIds.includes(s.id)))
      .sort((a, b) => a.pmRoundDate!.getTime() - b.pmRoundDate!.getTime())
      .map((w) => fmtThaiDate(w.pmRoundDate)),
  }));

  // รายชื่อสำหรับกล่องแก้ไข PM (เปลี่ยนผู้รับผิดชอบ)
  const orgUsers = await listOrgUsers(orgId, rows.flatMap((r) => [r.assignedTo, ...r.groupMemberIds]));

  /**
   * "วันนี้" คิดจากฝั่ง server เพื่อให้ปฏิทินไฮไลต์วันเดียวกับที่ daysUntilDue ใช้คิด
   * ถ้าปล่อยให้ client เรียก new Date() เอง จะได้คนละวันตอน hydrate และช่อง
   * "วันนี้" อาจไม่ตรงกับป้าย "ครบกำหนดวันนี้" บนการ์ด
   */
  const nowLocal = new Date();
  const todayIso = isoOf(
    nowLocal.getFullYear(),
    nowLocal.getMonth(),
    nowLocal.getDate()
  );

  // ผู้ดูแลบ้าน (จัดการ PM ได้แต่แก้ข้อมูลบ้านไม่ได้) มอบงานให้ตัวเองอัตโนมัติ
  const isCaretaker =
    canManage && !hasPermission(session, MAINT_PERMS.propertyManage);

  const perf = await loadPerformanceSettings(session.orgId);
  return { canManage, rows, orgUsers, todayIso, isCaretaker, perf };
}

async function expenseNew(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.expenseView)) return { redirect: "/" };
  if (!hasPermission(session, MAINT_PERMS.expenseManage)) return { blocked: "manage" as const };
  const workOrderId = params.workOrderId;

  // ใบงานที่ต้องลงบิล + บริษัทเปิด "เฉพาะผู้บันทึกและ Boss" (ผู้ใช้ 26/11/2569) — บอกตั้งแต่เปิดฟอร์ม ไม่ต้องกรอกแล้วค่อยโดนปฏิเสธ
  if (workOrderId) {
    const lockedFor = await getWorkOrder(session.orgId, workOrderId);
    if (lockedFor && !(await sessionMayRecordWoExpense(session, lockedFor))) {
      const tracking = await loadExpenseTracking(session.orgId);
      const recorderNames = Object.values(await userNameMap(session.orgId, tracking.recorderIds)).join(", ");
      return { blocked: "recorder" as const, recorderNames };
    }
  }

  const [orders, pms, properties, withExpense, categories, simpleForm] = await Promise.all([
    listWorkOrders(session.orgId),
    listActivePmSchedules(session.orgId),
    listProperties(session.orgId),
    workOrderIdsWithExpenses(session.orgId),
    prisma.propertyCategory.findMany({ where: { orgId: session.orgId }, select: { id: true, displayName: true } }),
    loadExpenseSimpleForm(session.orgId),
  ]);
  const houseName = new Map(properties.map((p) => [p.id, p.name]));
  // บรรทัดบ้านใต้ช่องใบงาน (ผู้ใช้ 30/11/2569 "ดึงชื่อบ้านมาแสดง") — ชื่อบ้าน · หมวด · ที่อยู่
  const categoryName = new Map(categories.map((c) => [c.id, c.displayName]));
  const houseLine = (id: string) => {
    const h = properties.find((p) => p.id === id);
    return h ? [h.name, h.categoryId ? categoryName.get(h.categoryId) : null, h.address].filter(Boolean).join(" · ") : "-";
  };
  /*
   * ช่องเลือกเดิมโชว์แค่ชื่องาน — ชื่อซ้ำกันทุกบ้าน ("เติมเกลือ", "ล้างแอร์ประจำปี") เลือกผิดใบ/ผิดบ้านง่าย
   * (เจอจริง: ฿180 ของ WO-0078 ไปผูก WO-0077) ⇒ ใส่เลขใบงาน + ชื่อบ้าน และเอาใบที่ปิดแล้วแต่ยังไม่บันทึก
   * ค่าใช้จ่าย (ที่ต้องกรอกจริง ๆ) ขึ้นก่อน ใบยกเลิกไม่ต้องมี
   */
  const needsExpense = (o: (typeof orders)[number]) =>
    o.status === "completed" && o.reviewState !== "pending" && o.requiresExpense && !withExpense.has(o.id);
  const woOptions = orders
    .filter((o) => o.status !== "cancelled" || o.id === workOrderId)
    .sort((a, b) => Number(needsExpense(b)) - Number(needsExpense(a)))
    .map((o) => ({
      id: o.id,
      title: `${o.code} · ${houseName.get(o.propertyId) ?? "-"} · ${o.title}${needsExpense(o) ? " (ยังไม่บันทึก)" : ""}`,
      propertyCount: 1 + o.additionalPropertyIds.length,
      houseLines: [o.propertyId, ...o.additionalPropertyIds].map(houseLine),
      houses: o.additionalPropertyIds.length > 0 ? [o.propertyId, ...o.additionalPropertyIds].map((id) => ({ id, name: houseName.get(id) ?? "-" })) : undefined,
    }));

  // ที่ช่างกรอกตอนปิดงาน — เติมให้ผู้บันทึกตรวจ (completeWorkOrderAction)
  const lockedWo = workOrderId ? orders.find((o) => o.id === workOrderId) : undefined;
  // จำนวนรายการตอนเปิดฟอร์ม — กันบันทึกชนกัน (ดู saveExpense)
  const expectedExpenses = workOrderId ? await prisma.expense.count({ where: { orgId: session.orgId, workOrderId } }) : undefined;
  const draft = (lockedWo?.expenseDraft ?? null) as { name?: string; price?: string; noReceipt?: boolean; receiptUrl?: string | null; ai?: ReceiptData | null } | null;
  const ai = draft?.ai ?? null;
  const prefill = draft
    ? {
        amount: String(draft.price ?? "").replace(/[\s,฿]/g, "") || (ai?.amount != null ? String(ai.amount) : ""),
        description: draft.name ?? ai?.summary ?? "",
        paidBy: "company",
        receiptUrl: draft.receiptUrl ?? null,
        receiptNo: ai?.receiptNo ?? "",
        payee: ai?.payee ?? "",
        payer: ai?.payer ?? "",
        paidAt: ai?.paidAt ?? "",
        paymentMethod: ai?.paymentMethod ?? (draft.noReceipt ? "cash" : ""),
        noReceipt: !!draft.noReceipt,
      }
    : undefined;
  const pmSchedules = pms.map((p) => ({ id: p.id, title: `${houseName.get(p.propertyId) ?? "-"} · ${p.title}` }));
  // VAT % + อัตราหัก ณ ที่จ่าย จากตั้งค่าเบิกจ่าย & OT — ช่องภาษีของค่าแรง/ค่าบริการ
  const st = await loadRequestSettings(session.orgId);
  const tax = { vatPercent: st.vatPercent, whtRates: st.whtRates.filter((r) => r > 0) };
  return { pmSchedules, woOptions, expectedExpenses, prefill, tax, simpleForm };
}

async function assetDetail(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  if (!hasPermission(session, MAINT_PERMS.assetView)) return { redirect: "/" };
  const orgId = session.orgId;

  const asset = await getAsset(orgId, id);
  if (!asset) return { notFound: true as const };

  const canManage = hasPermission(session, MAINT_PERMS.assetManage);
  const canManagePm = hasPermission(session, MAINT_PERMS.pmManage);
  const perf = await loadPerformanceSettings(session.orgId);
  const [property, lastMap, schedules, users] = await Promise.all([
    getProperty(orgId, asset.propertyId),
    lastMaintenanceDates(orgId, [id]),
    listPmForAsset(orgId, id),
    canManagePm
      ? listPmForAsset(orgId, id).then((list) => listOrgUsers(orgId, list.flatMap((s) => [s.assignedTo, ...s.groupMemberIds])))
      : Promise.resolve([]),
  ]);
  const today = todayBangkok();
  // ใบงานที่เปิดค้างของแต่ละแผน (เหมือนหน้าปฏิทิน PM) — รอบของแผนเดินต่อเมื่อปิดใบนี้ ไม่ใช่ตอนสร้างใบ
  // เดิมหน้านี้ไม่บอก ⇒ สร้างใบแล้วยังขึ้น "เกินกำหนด" กับปุ่มสร้างใบงานเหมือนยังไม่มีใคร ("ทำไมสร้างใบงานไปแล้ว…")
  const pmIds = schedules.map((s) => s.id);
  const pendingWos = pmIds.length
    ? await prisma.workOrder.findMany({
        where: {
          orgId,
          status: { in: ["open", "in_progress"] },
          OR: [{ pmScheduleId: { in: pmIds } }, { pmScheduleIds: { hasSome: pmIds } }],
        },
        select: { id: true, code: true, status: true, pmScheduleId: true, pmScheduleIds: true, pmRoundDate: true, dueDate: true },
        orderBy: { createdAt: "desc" },
      })
    : [];
  const pending = new Map<string, (typeof pendingWos)[number]>();
  for (const w of [...pendingWos].reverse()) {
    if (w.pmScheduleId) pending.set(w.pmScheduleId, w);
    for (const pid of w.pmScheduleIds) pending.set(pid, w);
  }
  // ใบที่เปิดค้างทั้งหมดของแต่ละแผน เรียงตามวันครบกำหนด — แผนรอบสั้นมีได้หลายใบพร้อมกัน
  // nextDueDate คือรอบถัดไปที่ยังไม่เปิดใบ ถ้าโชว์เป็น "ครบกำหนด" จะดูเหมือนวันที่เลือกเด้งไปไกล (ผู้ใช้ 4/11/2569)
  // แผนที่มีใบรอบซึ่งคนนี้มองไม่เห็น — แก้วันไม่ได้ (updatePmAction) ล็อกช่องพร้อมบอกเหตุผล
  const hiddenRoundPms = canManagePm ? await pmIdsWithHiddenOpenRounds(session, pmIds) : new Set<string>();
  const warrantyExpired =
    asset.warrantyExpiry != null && asset.warrantyExpiry < new Date();
  return { asset, canManage, canManagePm, perf, property, lastMap, schedules, users, today, pendingWos, pending, hiddenRoundPms, warrantyExpired };
}

async function poDetail(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  const ceo = await ceoTitle(session.orgId);
  if (!hasPermission(session, MAINT_PERMS.poView)) return { redirect: "/" };
  const orgId = session.orgId;

  const po = await getPurchaseOrder(orgId, id);
  if (!po) return { notFound: true as const };

  // ใบงานต้นทาง — ดึงเฉพาะคนที่มีสิทธิ์ดูใบงาน คนที่ดูได้แค่ PR/PO ไม่ควรเห็น
  // หัวข้องานของใบงานที่ตัวเองเข้าไม่ถึงอยู่ดี
  const canSeeWo = hasPermission(session, MAINT_PERMS.workorderView);
  const [property, comments, users, sourceWo, allProperties] = await Promise.all([
    po.propertyId ? getProperty(orgId, po.propertyId) : Promise.resolve(null),
    listPoComments(orgId, id),
    listOrgUsers(orgId, [po.poAssignedTo, po.receiverAssignedTo]),
    po.workOrderId && canSeeWo
      ? getWorkOrder(orgId, po.workOrderId)
      : Promise.resolve(null),
    listProperties(orgId),
  ]);
  // ประวัติอนุมัติ/ไม่อนุมัติคำขอเลื่อน 3 ครั้งล่าสุด (เหมือนใบงาน) — จาก Log การใช้งาน ไม่ต้องมีตารางใหม่
  const dueHistory = ["approved", "ordered"].includes(po.status)
    ? (
        await prisma.maintenanceActivity.findMany({
          where: { orgId, entity: "purchase_order", entityId: id, detail: { path: ["dueKind"], equals: "decided" } },
          orderBy: { createdAt: "desc" },
          take: 3,
          select: { userId: true, detail: true },
        })
      ).map((a) => {
        const d = (a.detail ?? {}) as { status?: string; requestedBy?: string; from?: string | null; to?: string; note?: string | null };
        return { status: d.status === "approved" ? ("approved" as const) : ("rejected" as const), by: String(d.requestedBy ?? ""), from: d.from ?? null, to: String(d.to ?? ""), note: d.note ?? null, decidedBy: a.userId };
      })
    : [];
  const names = await userNameMap(orgId, [
    ...dueHistory.flatMap((h) => [h.by, h.decidedBy]),
    po.createdBy,
    po.poAssignedTo,
    po.receiverAssignedTo,
    po.orderedBy,
    po.receivedBy,
    po.inspectedBy,
    poDueRequestOf(po.dueRequest)?.by ?? null,
    ...comments.map((c) => c.userId),
  ]);

  const isCeo = hasPermission(session, MAINT_PERMS.poApprove);
  // ดำเนินการ/รับของ/คืนของ/ลบความเห็นของคนอื่น — CEO + ผู้ดูแลโมดูล (IT) · อนุมัติ/ปฏิเสธยังเป็นของ CEO
  // คนเดียว (isCeo) — เดิมใช้ isCeo ทั้งหมด ⇒ ADMIN ต้องมีสิทธิ์อนุมัติถึงจะจัดการได้ เลยได้แจ้งเตือน PR ทุกใบ
  const canManagePo = isCeo || hasPermission(session, MAINT_PERMS.admin);
  // คนที่ @ ได้ในคอมเมนต์ใบสั่งซื้อ (ทุกคนในบริษัท) — กล่องพิมพ์เลือกคน + ชื่อในข้อความขึ้นสีเด่น
  const mentionPeople = await orgMentionPeople(session.orgId);
  const isAdmin = isSuperAdmin(session);
  // ต้องรวมผู้รับของที่ถูกมอบหมายด้วย ไม่งั้นเขาจะไม่เห็นปุ่ม "รับของ"
  // (ฝั่ง action เช็คซ้ำด้วยเกณฑ์เดียวกัน — ดู assertCanProcess)
  const isAssignedUser =
    po.poAssignedTo === session.userId ||
    po.createdBy === session.userId ||
    po.receiverAssignedTo === session.userId;

  const canRemoveImages = canManagePo || isAssignedUser || hasPermission(session, MAINT_PERMS.poApprove);
  const canEditOrdered = ["ordered", "received"].includes(po.status) && (canManagePo || isAssignedUser);
  const canEditMeta = po.status !== "cancelled" && (canManagePo || isAssignedUser);
  // ก่อนสั่งซื้อ (รออนุมัติ/อนุมัติแล้ว) คนเปิดใบ คนซื้อ คนรับของ และคนจัดการ PR/PO แก้รายการได้ (action เช็คซ้ำ)
  const canEditItems = ["pending", "approved"].includes(po.status) && (canManagePo || isAssignedUser);

  const poSet = await prisma.performanceSetting.findUnique({
    where: { orgId },
    select: { poDaysPending: true, poDaysApproved: true, poDaysOrdered: true },
  });
  const poDays = {
    pending: poSet?.poDaysPending ?? DEFAULT_PO_STAGE_DAYS.pending,
    approved: poSet?.poDaysApproved ?? DEFAULT_PO_STAGE_DAYS.approved,
    ordered: poSet?.poDaysOrdered ?? DEFAULT_PO_STAGE_DAYS.ordered,
  };
  const meta = poStatusMeta(po.status, ceo);
  const items = poItemsFromJson(po.items);
  const total = Number(po.totalPrice);
  const receiptUrls =
    po.receiptImageUrls.length > 0
      ? po.receiptImageUrls
      : po.receiptImageUrl
        ? [po.receiptImageUrl]
        : [];
  return { po, property, comments, users, sourceWo, allProperties, dueHistory, names, isCeo, canManagePo, mentionPeople, isAdmin, isAssignedUser, canRemoveImages, canEditOrdered, canEditMeta, canEditItems, poDays, meta, items, total, receiptUrls };
}

async function woDetail(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  const pmMissedPoints = Math.abs((await loadPerformanceSettings(session.orgId)).rulePoints.pm_missed);
  if (!hasPermission(session, MAINT_PERMS.workorderView)) return { redirect: "/" };
  const orgId = session.orgId;

  const wo = await getWorkOrder(orgId, id);
  if (!wo) return { notFound: true as const };

  // row-level: เห็นเฉพาะใบที่ตัวเองเกี่ยวข้อง (คนเปิด/ผู้รับมอบหมาย/CC/
  // ผู้ดูแลบ้านหลังนั้น) — กติกาเดียวกับที่หน้ารายการใช้กรอง ไม่งั้นจะเกิด
  // "ไม่เห็นในลิสต์ แต่เปิดลิงก์ตรงเข้ามาดูได้"
  const access = await workOrderAccess(session);
  if (!canSeeWorkOrder(access, wo)) return { redirect: "/maintenance/work-orders" };

  const canManage = hasPermission(session, MAINT_PERMS.workorderManage);
  const isOwnJob =
    isWorkOrderMember(wo, session.userId) || wo.createdBy === session.userId;

  const canEditPhotos = (canManage || isOwnJob) && wo.status !== "cancelled";
  const waitingOnGroup = waitingOnMembers(wo, session.userId);
  const groupAll = wo.groupMemberIds.length > 0 && (wo.completionRule ?? "all") === "all";
  // ใบกลุ่ม: สมาชิกเห็นและขอเลื่อนวันของตัวเอง · คนอื่นเห็นวันใกล้สุดของคนที่ยังไม่เสร็จ
  const viewerDue = isWorkOrderMember(wo, session.userId) ? (memberDueAt(wo, session.userId) ?? earliestPendingDue(wo)) : earliestPendingDue(wo);
  const canChangeStatus =
    canManage ||
    (hasPermission(session, MAINT_PERMS.workorderComplete) && isOwnJob);
  const canExpense = hasPermission(session, MAINT_PERMS.expenseManage);
  const canSeePo = hasPermission(session, MAINT_PERMS.poView);
  // ผู้รับผิดชอบใบงานที่ไม่มีสิทธิ์ดู PR/PO ยังเห็น "PR ของใบงานตัวเองถึงไหนแล้ว" (ชื่อ + สถานะ ไม่มีราคา ไม่มีลิงก์)
  // ผู้ใช้ 2/11/2569 — เดิมไม่เห็นอะไรเลย ต้องรอแจ้งเตือนอย่างเดียว
  const seeOwnPoStatus = !canSeePo && isWorkOrderMember(wo, session.userId);
  const canCreatePo = hasPermission(session, MAINT_PERMS.poCreate);
  // ใบงานที่ยกเลิกไปแล้ว / ใบส่วนตัว (กันลืม ไม่นับเป็นงานบริษัท — ค่าใช้จ่ายจาก PR จะไปนับ) ไม่เปิดใบสั่งซื้อ
  const canOpenPoHere = canCreatePo && wo.status !== "cancelled" && !wo.isPrivate;
  // คนที่ @ ได้ในคอมเมนต์ — ใช้ทั้งกล่องพิมพ์ (เลือกคน) และตอนแสดง (ชื่อขึ้นสีเด่น)
  const mentionPeople = await workOrderMentionPeople(orgId, wo);
  const isSuperAdmin = hasPermission(session, MAINT_PERMS.admin);
  const isTechnicianOnly = !canManage;

  const [properties, asset, comments, expenses, externalPhotos, linkedPos, dueRequests] =
    await Promise.all([
      listProperties(orgId),
      wo.assetId ? getAsset(orgId, wo.assetId) : Promise.resolve(null),
      listWorkOrderComments(orgId, id),
      listExpenses(orgId, { workOrderId: id }),
      listExternalPhotos(orgId, id),
      canSeePo || seeOwnPoStatus
        ? listPurchaseOrdersForWorkOrder(orgId, id)
        : Promise.resolve([]),
      listDueRequests(orgId, id),
    ]);

  // เรื่องคืนของที่ยังไม่จบของ PR ใบงานนี้ — บอกไว้ใต้ PR ให้รู้ว่าของยังไม่ครบ/รอเปลี่ยน
  const openReturns = new Map<string, string>(
    linkedPos.length === 0
      ? []
      : (
          await prisma.equipmentReturn.findMany({
            where: { orgId, purchaseOrderId: { in: linkedPos.map((p) => p.id) }, status: { in: ["pending", "processing"] } },
            select: { purchaseOrderId: true, status: true },
            orderBy: { createdAt: "asc" },
          })
        ).map((r) => [r.purchaseOrderId, r.status])
  );

  const propNames: Record<string, string> = Object.fromEntries(
    properties.map((p) => [p.id, p.name])
  );
  const names = await userNameMap(orgId, [
    wo.assignedTo,
    ...wo.groupMemberIds,
    wo.createdBy,
    wo.reviewedBy,
    ...wo.ccUserIds,
    ...comments.map((c) => c.userId),
    ...dueRequests.flatMap((r) => [r.requestedBy, r.decidedBy]),
    ...readChecklist(wo.checklist).flatMap((c) => [c.ownerId, c.doneBy]),
  ]);

  const uploadLink = canManage ? await getActiveUploadLink(orgId, id) : null;

  const hasExpense = expenses.length > 0;
  // แก้บ้าน (เลือกผิดตอนเปิดใบ) — เงื่อนไขเดียวกับ updateWorkOrderPropertiesAction
  const canEditProperties =
    (canManage || wo.createdBy === session.userId) &&
    !wo.autoCreated &&
    !wo.pmScheduleId &&
    wo.pmScheduleIds.length === 0 &&
    !hasExpense;
  const pmForExpense =
    wo.status === "completed" && !hasExpense && wo.assetId
      ? await getPmScheduleIdForAsset(orgId, wo.assetId)
      : null;

  const pr = {
    label: priorityLabel(wo.priority),
    color: PRIORITY_COLOR[wo.priority] ?? "#2563EB",
  };
  const overdue =
    wo.dueDate != null && wo.dueDate < new Date() && wo.status !== "completed";
  const isOpenOrRunning = wo.status !== "completed" && wo.status !== "cancelled";
  // การเปลี่ยนกำหนดส่งครั้งล่าสุด (แก้ตรง ๆ / อนุมัติคำขอเลื่อน) — โชว์ใต้วันที่ ไม่ต้องเลื่อนไปหาในความคิดเห็น
  // ("แก้แล้วไม่เห็นมีบอกเลยใครแก้" 19/10/2569) · อ่านจากแถว log ที่ due-request-actions.ts เขียนไว้
  const lastDueChange = [...comments]
    .reverse()
    .find((c) => c.kind === "log" && /^(แก้กำหนดส่ง|อนุมัติเลื่อนกำหนดส่ง) /.test(c.content ?? ""));
  const viewAll = canViewAll(session);
  // คนเปิดใบ — ใบ PM อัตโนมัติ = คนสร้างแผน PM (อนุมัติ/แก้กำหนดส่งได้แทน CEO)
  const ownerId = await workOrderOwnerId(orgId, wo);
  // เลื่อน/อนุมัติกำหนดส่ง: คนเปิดใบ หรือ Boss ตามกติกาของงาน — สิทธิ์ดูทั้งบริษัทอย่างเดียวไม่พอ
  const dueBoss = await isDueBoss(session);

  // แก้ผู้รับผิดชอบ + เช็กลิสต์ (team-actions.ts) — คนแก้ทีม = คนแก้กำหนดส่งได้
  const isOpenNow = wo.status === "open" || wo.status === "in_progress";
  // ใบที่โดนหักคะแนนแล้ว: ลบต้องใส่เหตุผล คนที่โดนหักได้รู้ (ผู้ใช้ 6/11/2569)
  const scoreChip = (await workOrderScoreChips(orgId, [wo])).get(wo.id);
  const deleteDocked = scoreChip?.kind === "docked" ? scoreChip.points : 0;
  // ป้าย "เลยกำหนด" + ผลการหักคะแนน ตำแหน่งเดียวกับหน้างาน (ใต้กำหนดส่ง) — นับเป็นวันตามเวลาไทย ครบกำหนดวันนี้ยังไม่ถือว่าเลย
  const viewerDueDay = viewerDue ? ymdBkk(viewerDue) : null;
  const pastDue = isOpenOrRunning && viewerDueDay != null && viewerDueDay < ymdBkk(new Date());
  // ใบส่วนตัว: คนเปิดใบแก้ทีมเองได้ (เพิ่ม/เอาคนออก · คนเปิดอยู่ในใบเสมอ) — ผู้ใช้ 10/11/2569
  const canEditTeam = isOpenNow && (wo.isPrivate ? wo.createdBy === session.userId : canEditDueDate({ userId: session.userId, viewAll }, { createdBy: ownerId }));
  const teamUsers = canEditTeam
    ? (await listOrgUsers(orgId, [wo.assignedTo, ...wo.groupMemberIds, ...wo.ccUserIds]))
        // เลือกได้ทั้งองค์กร — เดิมผู้ดูแลบ้านเห็นแค่ช่าง/ผู้ดูแลบ้าน (ผู้ใช้ 6/11/2569)
        .map((u) => ({ id: u.id, label: u.name, sub: roleLabel(u.roleCodes) }))
    : [];
  const checkItems = readChecklist(wo.checklist);
  const isGroupWo = wo.groupMemberIds.length > 0;
  const sharedWo = isGroupWo && (wo.completionRule ?? "all") === "shared";
  const myItems = itemsOf(checkItems, session.userId, wo);
  const checklistReady = checklistAllowsClose(wo, checkItems);
  const checklistViews: ChecklistView[] = checkItems.map((c) => ({
    id: c.id,
    text: c.text,
    done: c.done,
    ownerName: isGroupWo && !sharedWo && c.ownerId ? (names[c.ownerId] ?? "-") : null,
    doneByName: c.done && c.doneBy && (isGroupWo || c.doneBy !== c.ownerId) ? (names[c.doneBy] ?? "-") : null,
    mine: c.ownerId === session.userId && isGroupWo && !sharedWo,
    canTick: canTickItem(c, session.userId, wo, viewAll),
    // เช็กลิสต์กำหนดโดยคนเปิดใบ (หรือ CEO/ผู้ดูแล) — ผู้รับงานติ๊กได้อย่างเดียว (IS-0009 ผู้ใช้ 8/11/2569)
    canRemove: canEditTeam,
  }));
  const checklistHint =
    checkItems.length === 0
      ? "ไม่บังคับ · ใส่ขั้นตอนที่ต้องทำ ติ๊กครบแล้วถึงปิดงานได้"
      : checklistReady
        ? "ติ๊กครบแล้ว ปิดงานได้"
        : !isGroupWo
          ? `เหลือ ${remainingCount(checkItems)} ข้อ · ติ๊กครบถึงปิดงานได้`
          : sharedWo
            ? `ช่วยกันทำ: ใครในกลุ่มติ๊กข้อไหนก็ได้ · เหลือ ${remainingCount(checkItems)} ข้อ`
            : myItems.length > 0
              ? `ข้อของคุณเหลือ ${myItems.filter((c) => !c.done).length} ข้อ · ติ๊กครบ = ส่วนของคุณเสร็จ`
              : (wo.completionRule ?? "all") === "any"
                ? "ใครติ๊กข้อของตัวเองครบก่อน ปิดงานได้"
                : "แต่ละคนติ๊กข้อของตัวเองให้ครบ";
  const dueRequestViews: DueRequestView[] = dueRequests.map((r) => ({
    id: r.id,
    requestedBy: r.requestedBy,
    requestedByName: names[r.requestedBy] ?? "-",
    previousDate: r.previousDate ? ymdBkk(r.previousDate) : null,
    newDate: ymdBkk(r.newDate),
    reason: r.reason,
    status: r.status as DueRequestView["status"],
    decidedByName: r.decidedBy ? (names[r.decidedBy] ?? "-") : null,
    decisionNote: r.decisionNote,
    createdAt: r.createdAt.toISOString(),
    canDecide: r.status === "pending" && isOpenOrRunning && canDecideDueRequest({ userId: session.userId, viewAll: dueBoss }, { createdBy: ownerId }, r.requestedBy),
    forUserIds: r.forUserIds ?? [],
  }));
  // รอบันทึกค่าใช้จ่าย + เปิดใช้กำหนดบันทึกแล้ว — กล่องบอกเหลือกี่วัน ปุ่มบันทึก ขอเลื่อน/อนุมัติ
  const tracking = await loadExpenseTracking(orgId);
  // ปุ่มลง/แก้ค่าใช้จ่ายของใบนี้ — บริษัทเปิด "เฉพาะผู้บันทึกและ Boss" แล้ว คนอื่นไม่เห็นปุ่ม (ผู้ใช้ 26/11/2569)
  const canRecordExpense = canExpense && mayRecordWoExpense({ userId: session.userId, isBoss: isExpenseBoss(session) }, wo, tracking);
  const expenseOn = trackingActive(tracking);
  // กล่องตรวจ: ผ่านแล้วเกิดอะไรต่อ ตามที่ผู้ปิดงานเลือก (lib/closer-settle.ts)
  const closeInfo = wo.reviewClose as { quickNone?: boolean; settle?: { qty: number; price: number }[] | null } | null;
  const closeTotal = (closeInfo?.settle ?? []).reduce((n, l) => n + Math.round(l.qty * l.price * 100), 0) / 100;
  const reviewPassText = !wo.requiresExpense || closeInfo?.quickNone
    ? "จบงาน ไม่มีค่าใช้จ่าย"
    : closeTotal > 0
      ? `ลงค่าใช้จ่าย ฿${closeTotal.toLocaleString()} แล้วจบงาน`
      : "ส่งต่อไปบันทึกค่าใช้จ่าย";
  const pmReview = await pmReviewCtx(orgId, wo);
  const settleReview = needsReview(wo, await loadWoReviewEnabled(orgId), pmReview);
  const settleInfo = isOpenOrRunning ? await closerSettleFor(orgId, wo) : null;
  const noExpenseYet = expenseOn && wo.status === "completed" && wo.reviewState !== "pending" && wo.requiresExpense && !wo.isPrivate && !hasExpense;
  const expenseLink = noExpenseYet ? (await expenseLinks(orgId, [id])).get(id) : undefined;
  // ยังมี PR/PO หรือใบเบิกไม่จบ: ต้นทางจะลงยอดให้เอง ถ้าลงที่นี่ด้วยยอดจะเบิ้ล
  const expenseHeld = !!expenseLink?.hold;
  const expenseWaiting = noExpenseYet && !expenseHeld;
  const expenseDue = expenseWaiting ? expenseDueAt({ ...wo, clockFrom: expenseLink?.clockFrom }, tracking) : null;
  const expenseRequests = expenseWaiting ? await listExpenseDueRequests(orgId, id) : [];
  const expenseNames = expenseRequests.length ? await userNameMap(orgId, expenseRequests.flatMap((r) => [r.requestedBy, r.decidedBy])) : {};
  const expenseRequestViews: ExpenseRequestView[] = expenseRequests.map((r) => ({
    id: r.id,
    requestedBy: r.requestedBy,
    requestedByName: expenseNames[r.requestedBy] ?? "-",
    newDate: ymdBkk(r.newDate),
    reason: r.reason,
    status: r.status as ExpenseRequestView["status"],
    decidedByName: r.decidedBy ? (expenseNames[r.decidedBy] ?? "-") : null,
    decisionNote: r.decisionNote,
  }));
  const canSeeExpense = hasPermission(session, MAINT_PERMS.expenseView) || canExpense;
  const expenseTotal = realExpenseTotal(expenses);
  const closerDraft = wo.expenseDraft as { name?: string; price?: string } | null;
  const expenseBatches = groupExpenseBatches(expenses);
  const expenseRequestLinks = hasExpense && canSeeExpense ? await requestsOfExpenses(orgId, expenses.map((e) => e.id)) : new Map<string, { id: string; code: string }>();
  const expenseRecorderNames = hasExpense && canSeeExpense ? await userNameMap(orgId, expenses.map((e) => e.createdBy)) : {};
  // ช่างนอกส่งข้อความเปล่าได้ (ไม่มีรูป) แถวแบบนั้น storagePath เป็นค่าว่าง
  const externalUrls = externalPhotos
    .map((p) => p.storagePath)
    .filter((u) => u !== "");
  const externalNotes = externalPhotos.filter((p) => p.note);

  const scoreQueue = await buildScoreQueue(session, (r) => r.target.kind === "work_order" && r.target.id === wo.id);
  // ติ๊กเช็กลิสต์ขึ้นการ์ดบนบอร์ดงานได้หรือไม่ (คิดจากข้อมูลของบริษัท)
  const checklistOnCard = isWorkOrderMember(wo, session.userId) || wo.createdBy === session.userId || canEditTeam ? (await checklistOnCardIds(session.orgId)).has(id) : undefined;
  // แท็กแนะนำ — เฉพาะคนที่แก้ใบได้ (เงื่อนไขเดียวกับ updateWorkOrderInfoAction)
  const tagSuggestions = (canManage || wo.createdBy === session.userId) && wo.status !== "cancelled" ? await listWorkOrderTags(orgId) : [];
  return { pmMissedPoints, wo, canManage, canEditPhotos, waitingOnGroup, groupAll, viewerDue, canChangeStatus, canSeePo, seeOwnPoStatus, canOpenPoHere, mentionPeople, isSuperAdmin, isTechnicianOnly, properties, asset, comments, linkedPos, openReturns, propNames, names, uploadLink, hasExpense, canEditProperties, pmForExpense, pr, overdue, isOpenOrRunning, lastDueChange, ownerId, dueBoss, isOpenNow, scoreChip, deleteDocked, pastDue, canEditTeam, teamUsers, checkItems, isGroupWo, sharedWo, myItems, checklistReady, checklistViews, checklistHint, dueRequestViews, tracking, canRecordExpense, expenseOn, reviewPassText, pmReview, settleReview, settleInfo, expenseHeld, expenseDue, expenseRequestViews, canSeeExpense, expenseTotal, closerDraft, expenseBatches, expenseRequestLinks, expenseRecorderNames, externalUrls, externalNotes, scoreQueue, checklistOnCard, tagSuggestions };
}

async function assetsList(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.assetView)) return { redirect: "/" };
  const orgId = session.orgId;

  const [assets, properties] = await Promise.all([
    listAssets(orgId),
    listProperties(orgId),
  ]);
  const propNames = Object.fromEntries(properties.map((p) => [p.id, p.name]));
  const lastMaint = await lastMaintenanceDates(
    orgId,
    assets.map((a) => a.id)
  );
  return { assets, propNames, lastMaint };
}

async function contractorsList(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.contractorView)) return { redirect: "/" };
  const canManage = hasPermission(session, MAINT_PERMS.contractorManage);
  // เพิ่ม Contact ได้ แม้แก้/ลบไม่ได้ (สิทธิ์ contractor.create — ผู้ดูแลบ้าน)
  const canAdd = canManage || hasPermission(session, MAINT_PERMS.contractorCreate);

  const all = await listContractors(session.orgId);

  // Decimal ของ Prisma ส่งข้าม server→client ไม่ได้ ต้องแปลงเป็น number ที่นี่
  const rows: ContactRow[] = all.map((c) => ({
    id: c.id,
    name: c.name,
    phone: c.phone,
    email: c.email,
    specialty: c.specialty,
    companyName: c.companyName,
    zone: c.zone,
    category: c.category,
    rating: c.rating,
    price: c.price != null ? Number(c.price) : null,
    isActive: c.isActive,
  }));

  // ตัวเลือกในฟอร์ม = ค่าที่บริษัทนี้ใช้อยู่จริง ไม่ใช่รายการตายตัวในโค้ด
  const catOptions = facetsOf(rows, (c) => c.category)
    .filter((f) => f.value !== UNSET)
    .map((f) => f.value);
  const zoneOptions = facetsOf(rows, (c) => c.zone)
    .filter((f) => f.value !== UNSET)
    .map((f) => f.value);
  return { canAdd, rows, catOptions, zoneOptions };
}

async function contractorDetail(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  if (!hasPermission(session, MAINT_PERMS.contractorView)) return { redirect: "/" };
  const orgId = session.orgId;

  const contractor = await getContractor(orgId, id);
  if (!contractor) return { notFound: true as const };
  const canManage = hasPermission(session, MAINT_PERMS.contractorManage);
  const [history, options] = await Promise.all([
    listContractorHistory(orgId, id),
    // ตัวเลือกหมวด/โซนของบริษัทนี้ ดึงเฉพาะตอนที่แก้ไขได้จริง
    canManage
      ? contractorOptions(orgId)
      : Promise.resolve({ categories: [], zones: [] }),
  ]);
  return { contractor, canManage, history, options };
}

async function equipmentOverview(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.pmView)) return { redirect: "/" };
  const orgId = session.orgId;

  const [schedules, properties, assets] = await Promise.all([
    listPmSchedules(orgId),
    listProperties(orgId),
    listAssets(orgId),
  ]);
  const propNames: Record<string, string> = Object.fromEntries(
    properties.map((p) => [p.id, p.name])
  );
  const assetNames: Record<string, string> = Object.fromEntries(
    assets.map((a) => [a.id, a.name])
  );
  return { schedules, propNames, assetNames };
}

async function pmNew(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.pmManage)) return { redirect: "/maintenance/pm" };

  const [properties, assets, users, perf] = await Promise.all([
    listProperties(session.orgId),
    listAssets(session.orgId),
    listOrgUsers(session.orgId),
    loadPerformanceSettings(session.orgId),
  ]);
  const propNames: Record<string, string> = Object.fromEntries(
    properties.map((p) => [p.id, p.name])
  );
  return { properties, assets, users, perf, propNames };
}

async function pmRounds(session: OrgSession, params: Params) {
  if (!canViewAll(session)) return { redirect: "/maintenance" };
  const pileups = await listPileups(session.orgId);
  const names = await userNameMap(session.orgId, pileups.flatMap((p) => p.rounds.map((r) => r.assignedTo)));
  const now = Date.now();
  return { pileups, names, now };
}

async function propertyNew(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.propertyManage)) {
    return { redirect: "/maintenance/properties" };
  }
  const [caretakers, categories] = await Promise.all([
    listOrgUsers(session.orgId),
    listCategories(session.orgId),
  ]);
  return { caretakers, categories };
}

async function propertiesList(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.propertyView)) return { redirect: "/" };
  const canManage = hasPermission(session, MAINT_PERMS.propertyManage);
  const orgId = session.orgId;

  const [allProperties, categories] = await Promise.all([
    listProperties(orgId),
    listCategoriesWithCount(orgId),
  ]);
  // บ้านที่เลิกใช้ไม่ปนในรายชื่อ — อยู่ในกล่องพับท้ายหน้า เปิดเข้าไปกด "ใช้บ้านนี้ต่อ" ได้
  const properties = allProperties.filter((p) => !p.archivedAt);
  const archivedProperties = allProperties.filter((p) => p.archivedAt);
  const counts = await workOrderStatusCounts(
    orgId,
    properties.map((p) => p.id)
  );
  const caretakerNames = await userNameMap(
    orgId,
    properties.map((p) => p.caretakerId)
  );

  /*
   * จัดกลุ่มตามหมวดที่ "ถูกเลือกไว้" ไม่ใช่เดาจากชื่อบ้านเหมือนเดิม
   *
   * ไล่จาก categories ก่อนเสมอ ⇒ หมวดที่ยังไม่มีบ้านก็ยังโผล่บนหน้าจอ
   * (ของเดิมสร้างกลุ่มจากบ้านที่มีอยู่ ⇒ หมวดเปล่าไม่มีทางแสดง)
   * และลำดับหมวดตรงกับที่ตั้งไว้ในกล่องจัดการหมวด ไม่ใช่เรียงตามตัวอักษร
   */
  const byCategory = new Map<string, typeof properties>(
    categories.map((c) => [c.id, [] as typeof properties])
  );
  const uncategorised: typeof properties = [];
  for (const p of properties) {
    const list = p.categoryId ? byCategory.get(p.categoryId) : undefined;
    if (list) list.push(p);
    else uncategorised.push(p);
  }

  const pickerOptions = categories.map((c) => ({
    id: c.id,
    displayName: c.displayName,
  }));

  const sections: { key: string; title: string; rows: typeof properties }[] = [
    ...categories.map((c) => ({
      key: c.id,
      title: c.displayName,
      rows: byCategory.get(c.id)!,
    })),
    // กองท้ายสุดเสมอ และแสดงก็ต่อเมื่อมีบ้านตกค้างจริง
    ...(uncategorised.length > 0
      ? [{ key: "__none__", title: "ยังไม่จัดหมวด", rows: uncategorised }]
      : []),
  ];
  return { canManage, categories, properties, archivedProperties, counts, caretakerNames, pickerOptions, sections };
}

async function propertyEdit(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  if (!hasPermission(session, MAINT_PERMS.propertyManage)) {
    return { redirect: "/maintenance/properties" };
  }
  const [property, caretakers, categories] = await Promise.all([
    getProperty(session.orgId, id),
    getProperty(session.orgId, id).then((p) => listOrgUsers(session.orgId, [p?.caretakerId])),
    listCategories(session.orgId),
  ]);
  if (!property) return { notFound: true as const };
  return { property, caretakers, categories };
}

async function propertyDetail(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  if (!hasPermission(session, MAINT_PERMS.propertyView)) return { redirect: "/" };
  const orgId = session.orgId;

  const property = await getProperty(orgId, id);
  if (!property) return { notFound: true as const };

  const canManageProp = hasPermission(session, MAINT_PERMS.propertyManage);
  const canManageAsset = hasPermission(session, MAINT_PERMS.assetManage);
  const canArchiveProp = canManageProp || hasPermission(session, MAINT_PERMS.propertyArchive);
  const depCounts = canManageProp ? await propertyDependentCounts(orgId, id) : { workOrders: 0, pm: 0, assets: 0 };

  const assets = await listAssets(orgId, id);
  // ค่าใช้จ่ายของบ้านนี้ — เห็นเฉพาะคนที่ดูค่าใช้จ่ายได้ (สิทธิ์เดียวกับเมนูค่าใช้จ่าย)
  const canSeeExpense = hasPermission(session, MAINT_PERMS.expenseView);
  const expenseSum = canSeeExpense ? await propertyExpenseSummary(orgId, id) : null;
  const [caretakerNames, lastMaint, categoryNames] = await Promise.all([
    userNameMap(orgId, [property.caretakerId]),
    lastMaintenanceDates(orgId, assets.map((a) => a.id)),
    property.categoryId
      ? categoryNameById(orgId)
      : Promise.resolve({} as Record<string, string>),
  ]);
  return { property, canManageProp, canManageAsset, canArchiveProp, depCounts, assets, expenseSum, caretakerNames, lastMaint, categoryNames };
}

async function poList(session: OrgSession, params: Params) {
  const ceo = await ceoTitle(session.orgId);
  if (!hasPermission(session, MAINT_PERMS.poView)) return { redirect: "/" };
  const orgId = session.orgId;
  const canCreate = hasPermission(session, MAINT_PERMS.poCreate);

  const [orders, returns, properties] = await Promise.all([
    listPurchaseOrders(orgId),
    listEquipmentReturns(orgId),
    listProperties(orgId),
  ]);

  const propNames: Record<string, string> = Object.fromEntries(
    properties.map((p) => [p.id, p.name])
  );
  const [names, woCodes] = await Promise.all([
    userNameMap(orgId, [
      ...orders.flatMap((o) => [
        o.createdBy,
        o.poAssignedTo,
        o.receiverAssignedTo,
        o.poCreatedBy,
        o.orderedBy,
        o.receivedBy,
      ]),
      ...returns.map((r) => r.createdBy),
    ]),
    workOrderCodeMap(
      orgId,
      orders.map((o) => o.workOrderId)
    ),
  ]);

  /** เฟสล่าสุดที่ผ่านมาแล้ว (ตรงกับ _CurrentPhase เดิม) */
  function phaseOf(o: (typeof orders)[number]) {
    if (o.receivedAt)
      return {
        label: "รับของ",
        who: (o.receivedBy && names[o.receivedBy]) || "ไม่ทราบ",
        when: fmtThaiDate(o.receivedAt),
        color: "#15803D",
      };
    if (o.orderedAt)
      return {
        label: "ดำเนินการซื้อ",
        who: (o.orderedBy && names[o.orderedBy]) || "ไม่ทราบ",
        when: fmtThaiDate(o.orderedAt),
        color: "#4338CA",
      };
    if (o.poCreatedAt)
      return {
        label: "สร้าง PO",
        who: (o.poCreatedBy && names[o.poCreatedBy]) || "ไม่ทราบ",
        when: fmtThaiDate(o.poCreatedAt),
        color: "#1D4ED8",
      };
    return {
      label: "เปิด PR",
      who: (o.createdBy && names[o.createdBy]) || "ไม่ทราบ",
      when: fmtThaiDate(o.createdAt),
      color: "#C2410C",
    };
  }

  const boardOrders: BoardPo[] = orders.map((o) => {
    const meta = poStatusMeta(o.status, ceo);
    return {
      id: o.id,
      code: o.code,
      title: o.title,
      status: o.status,
      statusLabel: meta.label,
      statusColor: meta.color,
      propertyName: o.propertyId ? (propNames[o.propertyId] ?? "") : "",
      itemCount: poItemsFromJson(o.items).length,
      totalPrice: Number(o.totalPrice),
      assigneeName: o.poAssignedTo ? (names[o.poAssignedTo] ?? null) : null,
      receiverName: o.receiverAssignedTo
        ? (names[o.receiverAssignedTo] ?? null)
        : null,
      assignerIds: [o.poAssignedTo ? o.poCreatedBy : null, o.receiverAssignedTo ? o.orderedBy : null].filter(
        (id): id is string => !!id
      ),
      assigneeIds: [...new Set([o.poAssignedTo, o.receiverAssignedTo].filter((id): id is string => !!id))].map(
        (id) => ({ id, name: names[id] ?? "ไม่ทราบชื่อ" })
      ),
      isEmergency: o.isEmergencyPurchase,
      workOrderCode: o.workOrderId ? (woCodes[o.workOrderId]?.code ?? null) : null,
      phase: phaseOf(o),
    };
  });

  const boardReturns: BoardReturn[] = returns.map((r) => {
    const meta = returnStatusMeta(r.status);
    return {
      id: r.id,
      poTitle: r.purchaseOrder?.title ?? "PO",
      status: r.status,
      statusLabel: meta.label,
      statusColor: meta.color,
      itemLabel: r.itemName || "ทั้งรายการ",
      qty: r.qty,
      problemLabel: RETURN_PROBLEM[r.problemType] ?? r.problemType,
      propertyName: r.propertyId ? (propNames[r.propertyId] ?? "") : "",
      createdByName: (r.createdBy && names[r.createdBy]) || "ไม่ทราบ",
      createdAtLabel: fmtThaiDate(r.createdAt),
    };
  });
  return { canCreate, boardOrders, boardReturns };
}

async function returnNew(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.poView)) return { redirect: "/" };

  // เลือกได้เฉพาะรายการที่ผ่านการอนุมัติ/ซื้อ/รับของแล้ว (เหมือนของเดิม)
  const all = await listPurchaseOrders(session.orgId);
  const pos = all
    .filter((o) => ["approved", "ordered", "received"].includes(o.status))
    .map((o) => ({
      id: o.id,
      title: o.title,
      items: poItemsFromJson(o.items).map((i) => i.name),
    }));
  return { pos };
}

async function lineLog(session: OrgSession, params: Params) {
  if (!hasPermission(session, MAINT_PERMS.admin)) return { redirect: "/" };
  const logs = await listLineLogs(session.orgId);
  const names = await userNameMap(
    session.orgId,
    logs.map((l) => l.userId)
  );
  return { logs, names };
}

async function dashboard(session: OrgSession, params: Params) {
  const recentLimit = Math.min(RECENT_MAX, Math.max(RECENT_STEP, Number.parseInt(params.recent ?? "", 10) || RECENT_STEP));
  if (!hasPermission(session, MAINT_PERMS.access)) return { redirect: "/" };
  const orgId = session.orgId;

  const now = new Date();
  // ใบงานบนแดชบอร์ดกรองด้วยกติกาเดียวกับหน้ารายการ (data/work-order-access.ts)
  const access = await workOrderAccess(session);
  const [stats, noExpense, recentPlusOne, properties, propCats, monthExpenses, scoreWatch, pileups] =
    await Promise.all([
      dashboardStats(orgId, access),
      noExpenseWorkOrderCount(orgId, access),
      // ขอเกินมา 1 ใบ ไว้รู้ว่ายังมีให้ดูเพิ่มไหม
      recentWorkOrders(orgId, access, recentLimit + 1),
      listProperties(orgId),
      propertyCategoryMap(orgId),
      listExpensesForMonth(orgId, now.getFullYear(), now.getMonth() + 1),
      // คะแนนรวมทั้งบริษัทเฉพาะคนที่ดูผลงานรายคนได้ — คนอื่นเห็นของตัวเอง
      maintenanceScoreWatch(orgId, access, hasPermission(session, ADMIN_PERMS.performanceView)),
      // PM ค้างหลายรอบ (แบบนับรอบ) — CEO เป็นคนตัดสิน คนอื่นไม่ต้องเห็นกล่องนี้
      canViewAll(session) ? countPileups(orgId) : Promise.resolve(0),
    ]);

  const recent = recentPlusOne.slice(0, recentLimit);
  const recentHasMore = recentPlusOne.length > recentLimit && recentLimit < RECENT_MAX;

  const propNames: Record<string, string> = Object.fromEntries(
    properties.map((p) => [p.id, p.name])
  );

  // ยอดต่อบ้านของเดือนนี้ (ข้ามรายการ "ไม่มีค่าใช้จ่าย")
  const byProperty = new Map<string, number>();
  for (const e of monthExpenses) {
    if (e.isNoExpense) continue;
    const pid = e.propertyId ?? "unknown";
    byProperty.set(pid, (byProperty.get(pid) ?? 0) + Number(e.amount));
  }

  // จัดกลุ่มตามหมวดที่ถูกจัดไว้ที่หน้า "บ้าน" — ไม่เดาจากชื่อบ้านอีกต่อไป
  const catMap = new Map<string, DonutCategory>();
  for (const [pid, value] of byProperty) {
    const name = propNames[pid] ?? pid;
    const label =
      pid === "unknown" ? "ไม่ระบุบ้าน" : (propCats[pid] ?? "ยังไม่จัดหมวด");
    const c = catMap.get(label) ?? {
      key: label,
      label,
      items: [],
    };
    c.items.push({
      key: pid,
      label: pid === "unknown" ? "ไม่ระบุบ้าน" : name,
      value,
    });
    catMap.set(label, c);
  }
  const categories = Array.from(catMap.values()).sort(
    (a, b) =>
      b.items.reduce((s, i) => s + i.value, 0) -
      a.items.reduce((s, i) => s + i.value, 0)
  );
  return { stats, noExpense, scoreWatch, pileups, recent, recentHasMore, propNames, categories };
}

async function expensesList(session: OrgSession, params: Params) {
  const sp = params;
  if (!hasPermission(session, MAINT_PERMS.expenseView)) return { redirect: "/" };
  const orgId = session.orgId;
  const now = new Date();
  const year = Number(sp.year) || now.getFullYear();
  const month = Number(sp.month) || now.getMonth() + 1;

  const [expenses, properties, workOrders, pms, purchaseOrders, categories] =
    await Promise.all([
      listExpensesForMonth(orgId, year, month),
      listProperties(orgId),
      listWorkOrders(orgId),
      listActivePmSchedules(orgId),
      listPurchaseOrders(orgId),
      listCategories(orgId),
    ]);
  const creatorNames = await userNameMap(
    orgId,
    expenses.map((e) => e.createdBy)
  );
  return { expenses, properties, workOrders, pms, purchaseOrders, categories, creatorNames };
}

async function expenseReceipts(session: OrgSession, params: Params) {
  const sp = params;
  if (!hasPermission(session, MAINT_PERMS.expenseView)) return { redirect: "/" };
  const now = new Date();
  const year = Number(sp.year) || now.getFullYear();
  const month = Number(sp.month) || now.getMonth() + 1;
  const house = sp.house || null;
  const data = await loadMonthReceipts(session.orgId, year, month, house);
  return { data };
}

async function expenseReport(session: OrgSession, params: Params) {
  const sp = params;
  if (!hasPermission(session, MAINT_PERMS.expenseView)) return { redirect: "/" };
  const orgId = session.orgId;
  const now = new Date();
  const year = Number(sp.year) || now.getFullYear();
  const month = Number(sp.month) || now.getMonth() + 1;

  const [expenses, properties] = await Promise.all([
    listExpensesForMonth(orgId, year, month),
    listProperties(orgId),
  ]);
  return { expenses, properties };
}

async function poNew(session: OrgSession, params: Params) {
  const workOrderId = params.workOrderId;
  if (!hasPermission(session, MAINT_PERMS.poCreate)) {
    return { redirect: "/maintenance/purchase-orders" };
  }

  const [properties, users, wo] = await Promise.all([
    listProperties(session.orgId),
    listOrgUsers(session.orgId),
    // getWorkOrder กรอง orgId ให้แล้ว — id ของบริษัทอื่นจะได้ null ไม่ใช่ข้อมูลรั่ว
    workOrderId
      ? getWorkOrder(session.orgId, workOrderId)
      : Promise.resolve(null),
  ]);

  /**
   * ใบงานที่คนคนนี้เข้าถึงได้จริง — เกณฑ์เดียวกับหน้ารายละเอียดใบงาน
   * (ช่างเห็นเฉพาะงานที่ได้รับมอบหรือสร้างเอง) ถ้าไม่ผ่านก็แค่ไม่ผูก
   * ไม่ต้องเด้งออก เพราะเปิด PR ลอย ๆ ยังเป็นสิ่งที่เขาทำได้อยู่แล้ว
   */
  const linkable =
    wo && canSeeWorkOrder(await workOrderAccess(session), wo) ? wo : null;

  const woProperty = linkable
    ? await getProperty(session.orgId, linkable.propertyId)
    : null;
  return { properties, users, linkable, woProperty };
}

async function returnDetail(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  if (!hasPermission(session, MAINT_PERMS.poView)) return { redirect: "/" };
  const orgId = session.orgId;

  const r = await getEquipmentReturn(orgId, id);
  if (!r) return { notFound: true as const };

  const names = await userNameMap(orgId, [r.createdBy, r.resolvedBy]);
  return { r, names };
}

async function activityLog(session: OrgSession, params: Params) {
  const sp = params;
  if (!isSuperAdmin(session) && !session.roles.some((r) => ACTIVITY_LOG_ROLES.includes(r))) return { redirect: "/maintenance" };
  const page = Math.max(1, Number(sp.page) || 1);
  const entity = sp.entity && sp.entity in ENTITY_LABELS ? sp.entity : undefined;

  const [{ rows, total }, actorIds] = await Promise.all([
    listActivity(
      session.orgId,
      { userId: sp.user || undefined, entity, from: parseDay(sp.from), to: parseDay(sp.to, true), q: sp.q?.trim() || undefined },
      page
    ),
    activityActors(session.orgId),
  ]);
  const names = await userNameMap(session.orgId, [...actorIds, ...rows.map((r) => r.userId)]);
  return { rows, total, actorIds, names };
}

async function woList(session: OrgSession, params: Params) {
  const propertyId = params.propertyId;
  const filter = params.filter;
  const show = params.show;
  if (!hasPermission(session, MAINT_PERMS.workorderView)) return { redirect: "/" };
  const orgId = session.orgId;
  const showHowto = (hasPermission(session, MAINT_PERMS.workorderComplete) || hasPermission(session, MAINT_PERMS.workorderManage)) && (await loadCloserSettle(orgId));
  const isFilterMode = filter === "today" || filter === "urgent" || filter === "no-expense";

  const canCreate = hasPermission(session, MAINT_PERMS.workorderManage);
  // สติกเกอร์บนการ์ด (13/12/2569) — ให้ได้เฉพาะคนที่ติ๊ก "เจ้าของ/หัวหน้า" ในรายชื่อพนักงาน เหมือนบอร์ดงาน (server ตรวจซ้ำ)
  const [directory, customStickers] = await Promise.all([listDirectory(orgId), readStore<Sticker[]>(orgId, "stickers")]);
  // ใครเห็นใบไหน — กติกากลางอยู่ที่ data/work-order-access.ts (หน้ารายละเอียด
  // ใช้ตัวเดียวกัน) ผู้ดูแลบ้านต้องรู้ก่อนว่าดูแลบ้านหลังไหนบ้าง จึงต้อง await
  // ก่อนจะ query ใบงาน
  const access = await workOrderAccess(session);
  const tracking = await loadExpenseTracking(orgId);
  // ฟอร์มสร้างใบงานในหน้าต่างซ้อน — โหลดรายชื่อมากับบอร์ดเลย กดแล้วเด้งทันที
  const [formUsers, tagSuggestions] = canCreate ? await Promise.all([listOrgUsers(orgId), listWorkOrderTags(orgId)]) : [[], []];

  const [stubs, properties, expenseSet, propCats] = await Promise.all([
    isFilterMode ? Promise.resolve([]) : listWorkOrderStubs(orgId, { propertyId, access }),
    listProperties(orgId),
    workOrderIdsWithExpenses(orgId),
    propertyCategoryMap(orgId),
  ]);
  // บอร์ด: คอลัมน์เสร็จแล้วมีได้เป็นพันใบ ส่งแค่แถวเบาไว้นับ/กรอง การ์ดโหลดตอนกดแสดงเพิ่มเติม (ผู้ใช้ 4/11/2569 "โหลดข้อมูลนานเกิน")
  const isDone = (o: { id: string; status: string; requiresExpense: boolean; reviewState: string }) =>
    o.status === "cancelled" || (o.status === "completed" && o.reviewState !== "pending" && (expenseSet.has(o.id) || !o.requiresExpense));
  const doneStubRows = stubs.filter(isDone);
  const doneFirstIds = new Set(doneStubRows.slice(0, DONE_PRELOAD).map((o) => o.id));
  const allOrders = await listWorkOrders(
    orgId,
    isFilterMode
      ? {
          propertyId,
          priority: filter === "urgent" ? "urgent" : undefined,
          statuses: filter === "urgent" ? ["open", "in_progress"] : undefined,
          createdToday: filter === "today" ? true : undefined,
          access,
        }
      : { propertyId, access, ids: stubs.filter((o) => !isDone(o) || doneFirstIds.has(o.id)).map((o) => o.id) },
  );

  // ผู้บันทึกเห็นเฉพาะใบที่ต้องทำก่อน (ผู้ใช้ 3/11/2569 "เอาที่เราจำเป็นต้องเห็น") — ใบเสี่ยงโดนหักขึ้นก่อน
  // ใบค้างเก่าที่ไม่โดนหักไปท้าย · ที่เหลือบอกจำนวนแล้วกดดูต่อ · คนอื่นเห็นเหมือนเดิม
  const recorderLimit = filter === "no-expense" ? Math.max(Number(show) || 0, RECORDER_LIST_STEP) : RECORDER_BOARD_LIMIT;
  const recorderPending = access.expensePendingIds && (!filter || filter === "no-expense") ? await pendingExpenseWorkOrders(orgId) : [];
  const visibleIds = new Set(allOrders.map((o) => o.id));
  const hiddenPending = new Set(
    recorderPending
      .filter((o) => visibleIds.has(o.id))
      .map((o) => ({ id: o.id, old: isExpenseBacklog(o, tracking), due: expenseDueAt(o, tracking).getTime() }))
      .sort((a, b) => Number(a.old) - Number(b.old) || a.due - b.due)
      .slice(recorderLimit)
      .map((o) => o.id),
  );
  const orders = allOrders.filter((o) => !hiddenPending.has(o.id));
  const creatorNames = await userNameMap(
    orgId,
    [...orders, ...doneStubRows].flatMap((o) => [o.createdBy, o.assignedTo, ...o.groupMemberIds])
  );

  const builtRows = await buildBoardRows(
    orgId,
    orders.filter(
      (o) =>
        filter !== "no-expense" ||
        // ใบที่ตั้งไว้ว่าไม่ต้องกรอกค่าใช้จ่ายไม่ใช่งานค้าง — ไม่ควรโผล่ในลิสต์
        // ทวงค่าใช้จ่ายจากแดชบอร์ด (กติกาเดียวกับตัวเตือน LINE ใน data/cron.ts)
        (o.status === "completed" && o.reviewState !== "pending" && o.requiresExpense && !expenseSet.has(o.id))
    ),
    expenseSet,
    tracking,
    session.userId,
  );
  // ส่งเฉพาะที่หน้าใช้ — ผ่าน API กลางทุกอย่างที่ส่งต้องแปลงเป็นข้อความแล้วแปลงกลับ (บอร์ดที่มีใบเป็นพันใบ)
  return {
    showHowto,
    directory: directory.filter((u) => u.id === session.userId),
    customStickers,
    seeAll: access.seeAll,
    expenseFirst: !!access.expensePendingIds,
    formUsers,
    properties,
    propCats,
    doneStubRows: doneStubRows.map(({ status: _status, reviewState: _reviewState, requiresExpense: _requiresExpense, ...o }) => o),
    doneFirstIds,
    hiddenPendingCount: hiddenPending.size,
    creatorNames,
    builtRows,
    tagSuggestions,
  };
}

export const maintenanceLoaders = {
  "maintenance.woList": woList,
  "maintenance.activityLog": activityLog,
  "maintenance.returnDetail": returnDetail,
  "maintenance.poNew": poNew,
  "maintenance.expenseReport": expenseReport,
  "maintenance.expenseReceipts": expenseReceipts,
  "maintenance.expensesList": expensesList,
  "maintenance.dashboard": dashboard,
  "maintenance.lineLog": lineLog,
  "maintenance.returnNew": returnNew,
  "maintenance.poList": poList,
  "maintenance.propertyDetail": propertyDetail,
  "maintenance.propertyEdit": propertyEdit,
  "maintenance.propertiesList": propertiesList,
  "maintenance.propertyNew": propertyNew,
  "maintenance.pmRounds": pmRounds,
  "maintenance.pmNew": pmNew,
  "maintenance.equipmentOverview": equipmentOverview,
  "maintenance.contractorDetail": contractorDetail,
  "maintenance.contractorsList": contractorsList,
  "maintenance.assetsList": assetsList,
  "maintenance.workOrder": woDetail,
  "maintenance.purchaseOrder": poDetail,
  "maintenance.asset": assetDetail,
  "maintenance.expenseNew": expenseNew,
  "maintenance.pmList": pmList,
  "maintenance.settings": settingsPage,
  "maintenance.workOrderNew": workOrderNew,
  "maintenance.expenseEdit": expenseEdit,
};
