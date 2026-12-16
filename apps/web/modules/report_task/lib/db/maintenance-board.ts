import { workOrderScoreChips } from "@/modules/maintenance/data/work-order-score-chips";
import { earliestPendingDue } from "@/modules/maintenance/lib/work-order-members";
import "server-only";
import { prisma, type Prisma } from "@smartboss/database";
import { hasPermission, isSuperAdmin, type OrgSession } from "@smartboss/auth";

import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { canSeeWorkOrder, ownPmPlanIds, workOrderAccess, workOrderVisibilityWhere, type WorkOrderAccess } from "@/modules/maintenance/data/work-order-access";
import type { MaintenanceBoardItem, MaintenanceColumn, WoType, WorkOrderReaction } from "@/modules/report_task/lib/maintenance-board";
import { loadExpenseTracking, pendingExpenseWorkOrders, recordedExpenseWorkOrders, workingRecorders } from "@/modules/maintenance/data/expense-tracking";
import { expenseDueAt, trackingActive } from "@/modules/maintenance/lib/expense-deadline";
import { listPurchaseOrderReactions, listWorkOrderReactions } from "./work-order-reactions";
import { checklistOnCardIds } from "./wo-checklist-on-card";
import { DEFAULT_PO_STAGE_DAYS, PO_OPEN_STATUSES, poToBoardItem } from "@/modules/report_task/lib/po-board";
import { poItemsFromJson } from "@/modules/maintenance/lib/po";
import { readChecklist } from "@/modules/maintenance/lib/work-order-checklist";
import type { TaskPriority } from "@/modules/report_task/types";

/**
 * ใบงานซ่อม สำหรับหน้างาน (ดู lib/maintenance-board.ts) — แสดงอย่างเดียว · สั่งซื้ออุปกรณ์ไม่มาที่นี่แล้ว
 *
 * บนบอร์ดงานทุกคน **รวม CEO** เห็นเฉพาะใบที่ "เกี่ยวกับตัวเอง" — ดูทั้งหมดให้ไปที่โมดูลแจ้งซ่อม
 * ("ถ้ามีอะไรเกี่ยวกับเค้าค่อยมาแสดงในนี้ ง่ายดี") ⇒ ไม่ใช้สิทธิ์ "เห็นข้อมูลทั้งบริษัท" (core.data.view_all) ของ
 * โมดูลแจ้งซ่อมที่นี่ · บริษัทมีคนถือ CEO หลายคน เคยเห็นทุกใบเต็มบอร์ดทั้งที่ไม่เกี่ยว
 * ยกเว้น **ผู้ดูแลระบบสูงสุด** ที่เห็นทุกใบที่ยังไม่ปิด ("ผู้ดูแลสูงสุดคือคนดูระบบ มันต้องเห็นได้หมดอยู่แล้ว")
 * และ **CEO** (บทบาท CEO) เห็นทุกใบด้วย — ผู้ใช้ขอ 19/10/2569 "จะได้รู้งานของแต่ละคน ว่าได้ task เท่าไหร่ แจ้งซ่อมใบงานเท่าไหร่"
 *   20/10/2569: ไม่ต้องมีสิทธิ์ "เห็นทั้งบริษัท" ในแจ้งซ่อมแล้ว (เดิมต้องมี CEO เลยเห็นแค่ใบของตัวเอง) · กรองต่อได้ด้วย
 *   "งานของฉัน" (ได้รับมอบหมาย) / "ที่ฉันมอบหมาย" (เปิดใบเอง) — matchesMaintenanceFilters
 * (แท็บภาระงานนับใบงานจากชุดนี้) · เห็นอย่างเดียว ไม่มีแจ้งเตือนเพิ่ม — แจ้งเตือนยังไปเฉพาะคนที่เกี่ยว (มอบหมาย/CC/@กล่าวถึง)
 * ADMIN (IT) ที่มีสิทธิ์เห็นทั้งบริษัทในแจ้งซ่อม ยังเห็นเฉพาะของตัวเองบนบอร์ดเหมือนเดิม
 *   ใบงาน: รับผิดชอบ/เปิดเอง/CC/ผู้ดูแลบ้านหลังนั้น (เกณฑ์เดียวกับแจ้งซ่อมสำหรับคนที่ไม่เห็นทั้งบริษัท)
 * ใบที่ซ่อมเสร็จแล้วแสดง 7 วันล่าสุด · ใบที่ยกเลิกไม่แสดง
 *
 * ผู้บันทึกค่าใช้จ่าย: ใบที่ปิดแล้วรอบันทึกทุกใบขึ้นเป็นงานของตัวเอง กำหนด = กำหนดบันทึก เรียงบนสุด ไม่จำกัด 7 วัน
 * (ผู้ใช้ 3/11/2569 "สร้างให้เป็นงานของเค้า มี due date")
 */
const DONE_DAYS = 7;
const LIMIT = 300;

const WO_PRIORITY: Record<string, TaskPriority> = { low: "low", medium: "medium", high: "high", urgent: "critical" };

/** วันนี้ตามเวลาไทย YYYY-MM-DD — "เลยกำหนด" นับเป็นวัน แบบเดียวกับงาน */
function bangkokDay(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
}

export async function listMaintenanceBoardItems(session: OrgSession): Promise<MaintenanceBoardItem[]> {
  const orgId = session.orgId;
  const since = new Date(Date.now() - DONE_DAYS * 86_400_000);
  const today = bangkokDay(new Date());
  const items: MaintenanceBoardItem[] = [];
  const reactionsByWo = new Map<string, WorkOrderReaction[]>();
  const checklistOnCard = await checklistOnCardIds(orgId);
  for (const r of await listWorkOrderReactions(orgId)) {
    reactionsByWo.set(r.workOrderId, [...(reactionsByWo.get(r.workOrderId) ?? []), r]);
  }

  if (hasPermission(session, MAINT_PERMS.workorderView)) {
    const full = await workOrderAccess(session);
    // ผู้ดูแลระบบสูงสุดเห็นทุกใบ · คนอื่นใช้เกณฑ์ "เกี่ยวกับตัวเอง" แม้จะมีสิทธิ์เห็นทั้งบริษัทในแจ้งซ่อม
    // CEO เห็นทุกใบแม้ไม่มีสิทธิ์เห็นทั้งบริษัทในแจ้งซ่อม (20/10/2569 — เดิมต้องมีด้วย เลยเห็นแค่ใบของตัวเอง)
    const access: WorkOrderAccess = isSuperAdmin(session) || session.roles.includes("CEO")
      ? { ...full, seeAll: true }
      : full.seeAll
        ? {
            seeAll: false,
            userId: session.userId,
            caretakerPropertyIds: (
              await prisma.property.findMany({ where: { orgId, caretakerId: session.userId }, select: { id: true } })
            ).map((r) => r.id),
            // คนสร้างแผน PM เห็นใบอัตโนมัติของแผนตัวเอง (อนุมัติขอเลื่อนแทนคนเปิดใบ)
            ownPlanIds: await ownPmPlanIds(orgId, session.userId),
          }
        : full;
    const select = {
      id: true,
      code: true,
      title: true,
      status: true,
      priority: true,
      dueDate: true,
      createdAt: true,
      completedAt: true,
      expenseDueDate: true,
      assignedTo: true,
      groupMemberIds: true,
      completedMemberIds: true,
      memberDueDates: true,
      createdBy: true,
      ccUserIds: true,
      pmScheduleId: true,
      pmScheduleIds: true,
      autoCreated: true,
      isPrivate: true,
      photoUrls: true,
      afterPhotoUrls: true,
      reviewState: true,
      checklist: true,
      _count: {
        select: {
          purchaseOrders: { where: { status: { not: "cancelled" } } },
          comments: { where: { OR: [{ kind: null }, { kind: { not: "log" } }] } },
          dueRequests: { where: { status: "pending" } },
        },
      },
      overdueScore: true,
      pmRoundDate: true,
      propertyId: true,
      additionalPropertyIds: true,
      dueRequests: {
        where: { status: "pending" },
        select: { createdAt: true, newDate: true, requestedBy: true, kind: true },
        orderBy: { createdAt: "desc" },
      },
      property: { select: { name: true } },
    } satisfies Prisma.WorkOrderSelect;
    // ใบรอบันทึกแยกดึงต่างหาก — เก่าแค่ไหนก็ต้องขึ้น ไม่อยู่ใต้เงื่อนไข 7 วันและเพดาน LIMIT
    const pendingIds = access.expensePendingIds ?? [];
    const pendingSet = new Set(pendingIds);
    const vis = workOrderVisibilityWhere({ ...access, expensePendingIds: undefined, expenseRecordedIds: undefined });
    // ผู้บันทึก: ใบที่เพิ่งบันทึกไป (7 วัน) ขึ้นคอลัมน์เสร็จพร้อมยอด ให้รู้ว่าเสร็จแล้วและกลับมาแก้ได้
    const recordedMap = new Map(
      access.expenseRecordedIds
        ? (await recordedExpenseWorkOrders(orgId)).filter((r) => r.at >= since && !pendingSet.has(r.id)).map((r) => [r.id, r.total] as const)
        : [],
    );
    const specialIds = [...pendingIds, ...recordedMap.keys()];
    const rows = await prisma.workOrder.findMany({
      where: {
        orgId,
        ...(specialIds.length > 0 ? { id: { notIn: specialIds } } : {}),
        AND: [
          vis ?? {},
          // รอตรวจ: ค้างนานแค่ไหนก็ต้องขึ้นจนกว่าจะตรวจ (เหมือนงานรอตรวจสอบ) — ไม่อยู่ใต้เงื่อนไข 7 วัน
          { OR: [{ status: { in: ["open", "in_progress"] } }, { status: "completed", completedAt: { gte: since } }, { status: "completed", reviewState: "pending" }] },
        ],
      },
      select,
      orderBy: { createdAt: "desc" },
      take: LIMIT,
    });
    const pendingRows = specialIds.length > 0 ? await prisma.workOrder.findMany({ where: { orgId, id: { in: specialIds } }, select }) : [];
    // ใบ PM อัตโนมัติไม่มีคนเปิด คนสร้างแผนจึงไม่ "เกี่ยวข้อง" ตามเกณฑ์บอร์ด — แต่เป็นคนอนุมัติคำขอเลื่อน
    // ขึ้นการ์ดให้เฉพาะตอนมีคำขอรอเขาอนุมัติ และเปิดใบได้จริง (ไม่งั้นบอร์ดคนสร้างแผนให้คนอื่นจะรก)
    const shownIds = new Set([...rows, ...pendingRows].map((w) => w.id));
    const myPlanIds = access.seeAll
      ? []
      : (await prisma.pmSchedule.findMany({ where: { orgId, createdBy: session.userId }, select: { id: true } })).map((p) => p.id);
    const awaitingMe = myPlanIds.length > 0
      ? (
          await prisma.workOrder.findMany({
            where: {
              orgId,
              autoCreated: true,
              createdBy: null,
              pmScheduleId: { in: myPlanIds },
              OR: [
                { status: { in: ["open", "in_progress"] }, dueRequests: { some: { status: "pending", kind: null, requestedBy: { not: session.userId } } } },
                // ใบ PM ส่งงานแล้ว รอคนสร้างแผนตรวจ (ผู้ใช้ 6/12/2569 "ใบ PM ส่งตรวจ") — ขึ้นคอลัมน์รอตรวจสอบของเขา
                { status: "completed", reviewState: "pending" },
              ],
            },
            select,
          })
        ).filter((w) => !shownIds.has(w.id) && canSeeWorkOrder(full, w))
      : [];
    const awaitingMeIds = new Set(awaitingMe.map((w) => w.id));
    // Boss/ผู้ดูแลสูงสุด (เห็นทุกใบ ไม่ใช่ผู้บันทึก): ใบรอบันทึกติดข้อมูลไว้ กรองชื่อผู้บันทึกแล้วขึ้นเป็นงานของเขา
    // ใบที่ปิดเกิน 7 วันไม่อยู่ในชุดปกติ — ดึงเพิ่ม ซ่อนไว้จนกว่าจะกรองชื่อผู้บันทึก (ผู้ใช้ 27/11/2569)
    const otherTracking = access.seeAll && !access.expensePendingIds ? await loadExpenseTracking(orgId) : null;
    const otherRecorders = otherTracking && trackingActive(otherTracking) ? await workingRecorders(orgId, otherTracking.recorderIds) : [];
    const otherPending = otherRecorders.length > 0 ? await pendingExpenseWorkOrders(orgId) : [];
    const otherPendingById = new Map(otherPending.map((o) => [o.id, o] as const));
    const shownNow = new Set([...rows, ...pendingRows, ...awaitingMe].map((w) => w.id));
    const extraIds = otherPending.map((o) => o.id).filter((id) => !shownNow.has(id));
    const extraRows = extraIds.length > 0 ? await prisma.workOrder.findMany({ where: { orgId, id: { in: extraIds } }, select }) : [];
    const extraSet = new Set(extraIds);
    const tracking = pendingIds.length > 0 ? await loadExpenseTracking(orgId) : null;
    const clockFrom = new Map(tracking ? (await pendingExpenseWorkOrders(orgId)).map((o) => [o.id, o.clockFrom] as const) : []);
    // ใบ PM อัตโนมัติไม่มีคนเปิด เจ้าของคำขอคือคนสร้างแผน (เหมือน workOrderOwnerId)
    const planIds = [...new Set([...pendingRows, ...rows, ...awaitingMe].filter((w) => (w.dueRequests.length > 0 || (w.status === "completed" && w.reviewState === "pending")) && !w.createdBy && w.autoCreated && w.pmScheduleId).map((w) => w.pmScheduleId!))];
    const planOwner = new Map(
      planIds.length > 0
        ? (await prisma.pmSchedule.findMany({ where: { orgId, id: { in: planIds } }, select: { id: true, createdBy: true } })).map((p) => [p.id, p.createdBy] as const)
        : [],
    );
    const scoreChips = await workOrderScoreChips(orgId, [...pendingRows, ...rows, ...awaitingMe, ...extraRows]);
    for (const w of [...pendingRows, ...rows, ...awaitingMe, ...extraRows]) {
      const dueOwner = w.createdBy ?? (w.autoCreated && w.pmScheduleId ? (planOwner.get(w.pmScheduleId) ?? null) : null);
      const expensePending = pendingSet.has(w.id);
      const expenseRecordedTotal = recordedMap.get(w.id);
      const done = w.status === "completed" && !expensePending;
      const isPm = !!w.pmScheduleId || (w.pmScheduleIds ?? []).length > 0;
      const woTypes: WoType[] = [
        ...(!isPm && !w.autoCreated ? (["normal"] as const) : []),
        ...(isPm || w.autoCreated ? (["pm"] as const) : []),
        ...(w.autoCreated ? (["auto"] as const) : []),
        ...((w._count?.purchaseOrders ?? 0) > 0 ? (["po"] as const) : []),
      ];
      // ซ่อมเสร็จแต่ผู้เปิดยังไม่ตรวจ → คอลัมน์ "รอตรวจสอบ" เดียวกับงาน (เดิมไปกองอยู่ "เสร็จสิ้น" ดูเหมือนไม่ได้ดึงมา — ผู้ใช้ 23/11/2569)
      const awaitingReviewCol = w.status === "completed" && w.reviewState === "pending";
      const column: MaintenanceColumn = awaitingReviewCol ? "review" : done ? "done" : w.status === "in_progress" ? "in_progress" : "todo";
      const expenseDue = expensePending && tracking ? expenseDueAt({ ...w, clockFrom: clockFrom.get(w.id) }, tracking) : null;
      const otherP = otherTracking ? otherPendingById.get(w.id) : undefined;
      const otherDue = otherP && otherTracking ? expenseDueAt({ ...w, clockFrom: otherP.clockFrom }, otherTracking) : null;
      items.push({
        kind: "wo",
        id: w.id,
        code: w.code,
        title: w.title,
        column,
        statusLabel: expensePending ? "รอบันทึกค่าใช้จ่าย" : done && w.reviewState === "pending" ? "รอตรวจสอบ" : done ? "ซ่อมเสร็จแล้ว" : w.status === "in_progress" ? "กำลังซ่อม" : "รอดำเนินการ",
        priority: WO_PRIORITY[w.priority] ?? "medium",
        dueDate: (expenseDue ?? earliestPendingDue(w))?.toISOString() ?? null,
        createdAt: w.createdAt.toISOString(),
        overdue: expenseDue ? bangkokDay(expenseDue) < today : !done && !!earliestPendingDue(w) && bangkokDay(earliestPendingDue(w)!) < today,
        responsibleId: expensePending || expenseRecordedTotal !== undefined ? session.userId : (w.assignedTo ?? w.createdBy),
        assigneeId: w.assignedTo,
        assigneeMore: w.groupMemberIds.length,
        groupMemberIds: w.groupMemberIds,
        createdById: w.createdBy,
        involvedIds: [...new Set([w.assignedTo, ...w.groupMemberIds, w.createdBy, ...w.ccUserIds, ...(awaitingMeIds.has(w.id) ? [session.userId] : [])].filter((x): x is string => !!x))],
        place: w.property?.name ?? null,
        href: `/maintenance/work-orders/${w.id}`,
        reactions: reactionsByWo.get(w.id) ?? [],
        woTypes,
        commentCount: w._count?.comments ?? 0,
        ...(() => {
          const list = readChecklist(w.checklist);
          return list.length > 0 ? { checklist: { done: list.filter((c) => c.done).length, total: list.length, ...(checklistOnCard.has(w.id) ? { items: list.map((c) => ({ text: c.text, done: c.done })) } : {}) } } : {};
        })(),
        photoCount: w.photoUrls.length + w.afterPhotoUrls.length,
        pendingDue: w._count?.dueRequests ?? 0,
        pendingDueAt: w.dueRequests[0]?.createdAt.toISOString() ?? null,
        pendingDueTo: w.dueRequests.length === 1 ? bangkokDay(w.dueRequests[0]!.newDate) : null,
        // ขอเลื่อนกำหนดส่ง (ไม่นับขอเลื่อนบันทึกค่าใช้จ่ายที่ CEO ตัดสิน) · คนขอเองอนุมัติของตัวเองไม่ได้
        score: scoreChips.get(w.id),
        pendingDueWaitsMe: dueOwner === session.userId && w.dueRequests.some((r) => r.kind === null && r.requestedBy !== session.userId),
        isPrivate: w.isPrivate,
        status: w.status,
        autoCreated: w.autoCreated,
        expensePending,
        expenseRecordedTotal,
        // ตรวจงาน — แบบเดียวกับบอร์ดแจ้งซ่อม (data/work-order-board-rows.ts): ป้ายรอตรวจ + แถบแดงเฉพาะคนเปิดใบ
        awaitingReview: w.status === "completed" && w.reviewState === "pending",
        reviewWaitsMe: w.status === "completed" && w.reviewState === "pending" && dueOwner === session.userId,
        ...(otherDue ? { expenseTask: { recorderIds: otherRecorders, dueDate: otherDue.toISOString(), overdue: bangkokDay(otherDue) < today } } : {}),
        ...(extraSet.has(w.id) ? { expenseTaskOnly: true } : {}),
      });
    }
  }

  // ใบสั่งซื้อที่ยังค้าง (รออนุมัติ / PO ที่ได้รับ / กำลังดำเนินการ) — การ์ดของคนที่ต้องตาม · ต้องมีสิทธิ์ดูใบสั่งซื้อ
  // CEO/ผู้ดูแลสูงสุดเห็นทุกใบ (ไว้ตามงานค้าง) · คนอื่นเห็นเฉพาะใบที่เกี่ยวกับตัวเอง — เกณฑ์เดียวกับใบงาน
  if (hasPermission(session, MAINT_PERMS.poView)) {
    const seeAllPo = isSuperAdmin(session) || session.roles.includes("CEO");
    const me = session.userId;
    const orders = await prisma.purchaseOrder.findMany({
      where: {
        orgId,
        // + รับของแล้วรอตรวจรับ (สวิตช์ตรวจรับของ) — การ์ดคอลัมน์รอตรวจของคนเปิด PR
        AND: [{ OR: [{ status: { in: [...PO_OPEN_STATUSES] } }, { status: "received", inspectStatus: "pending" }] }],
        ...(seeAllPo
          ? {}
          : { OR: [{ createdBy: me }, { poCreatedBy: me }, { poAssignedTo: me }, { receiverAssignedTo: me }, { orderedBy: me }] }),
      },
      select: {
        id: true, code: true, title: true, status: true, createdAt: true, poCreatedAt: true, orderedAt: true,
        createdBy: true, poCreatedBy: true, poAssignedTo: true, receiverAssignedTo: true, orderedBy: true,
        isEmergencyPurchase: true, totalPrice: true, items: true, propertyId: true, workOrderId: true,
        stageDueOn: true, dueRequest: true, receivedAt: true, inspectStatus: true,
        _count: { select: { comments: { where: { OR: [{ kind: null }, { kind: { not: "log" } }] } } } },
      },
      orderBy: { createdAt: "asc" },
      take: LIMIT,
    });
    if (orders.length > 0) {
      const ps = await prisma.performanceSetting.findUnique({
        where: { orgId },
        select: { poDaysPending: true, poDaysApproved: true, poDaysOrdered: true },
      });
      const days = {
        pending: ps?.poDaysPending ?? DEFAULT_PO_STAGE_DAYS.pending,
        approved: ps?.poDaysApproved ?? DEFAULT_PO_STAGE_DAYS.approved,
        ordered: ps?.poDaysOrdered ?? DEFAULT_PO_STAGE_DAYS.ordered,
      };
      const propIds = [...new Set(orders.map((o) => o.propertyId).filter((x): x is string => !!x))];
      const woIds = [...new Set(orders.map((o) => o.workOrderId).filter((x): x is string => !!x))];
      const [props, wos] = await Promise.all([
        propIds.length > 0 ? prisma.property.findMany({ where: { orgId, id: { in: propIds } }, select: { id: true, name: true } }) : [],
        woIds.length > 0 ? prisma.workOrder.findMany({ where: { orgId, id: { in: woIds } }, select: { id: true, code: true } }) : [],
      ]);
      const propName = new Map(props.map((p) => [p.id, p.name] as const));
      const woCode = new Map(wos.map((w) => [w.id, w.code] as const));
      const now = new Date();
      // สติกเกอร์บนการ์ด PR/PO (13/12/2569) — workOrderId ของรายการ = id ใบสั่งซื้อ
      const reactionsByPo = new Map<string, WorkOrderReaction[]>();
      for (const r of await listPurchaseOrderReactions(orgId)) reactionsByPo.set(r.workOrderId, [...(reactionsByPo.get(r.workOrderId) ?? []), r]);
      for (const o of orders) {
        const item = poToBoardItem(o, {
          now,
          placeName: o.propertyId ? (propName.get(o.propertyId) ?? null) : null,
          workOrderCode: o.workOrderId ? (woCode.get(o.workOrderId) ?? null) : null,
          itemCount: poItemsFromJson(o.items).length,
          days,
          viewer: { userId: session.userId, approver: hasPermission(session, MAINT_PERMS.poApprove) },
        });
        if (item) items.push({ ...item, commentCount: o._count?.comments ?? 0, reactions: reactionsByPo.get(o.id) ?? [] });
      }
    }
  }

  return items;
}
