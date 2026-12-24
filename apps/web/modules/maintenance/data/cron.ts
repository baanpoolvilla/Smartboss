import { forEachOrg } from "@/lib/cron-orgs";
import { memberDueAt, pendingMemberIds, workOrderDockRefId, workOrderIdOfDockRef } from "@/modules/maintenance/lib/work-order-members";
import { roundOrderTeam } from "@/modules/maintenance/lib/pm-team";
import "server-only";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";

import { nextWorkOrderCodes } from "@/lib/document-code";
import { closePendingScoreRequests } from "@/lib/score-request-store";
import { fmtThaiDate } from "@/modules/maintenance/lib/format";
import { notifyUser, notifyUsers, propertyCaretaker } from "@/modules/maintenance/data/notify";
import { logActivities, logActivity } from "@/modules/maintenance/data/activity";
import { generateRoundWorkOrders, loadRoundOrgs } from "@/modules/maintenance/data/pm-rounds";
import { ROUND_REMIND_DAYS, shouldRemindRound,
  overdueGraceDays,
  pmUsesRounds,
  roundBeforeStart,
  roundDockRefId,
  roundDockWorkOrderId,
  todayBkkDate,
  ymd,
} from "@/modules/maintenance/lib/pm-rounds";
import {
  loadPerformanceSettingsMap,
  recordPerformanceEvents,
  type PerformanceEventInput,
  type PerformanceSettings,
} from "@/lib/performance";
import { expenseDaysLabel, expenseDaysLeft, expenseDueAt, isExpenseBacklog, trackingActive, type ExpenseTracking } from "@/modules/maintenance/lib/expense-deadline";
import { closeStaleExpenseRequests, EXPENSE_STUCK_DAYS, queryPendingExpenseOrders, stuckExpenseSources, workingRecorders } from "@/modules/maintenance/data/expense-tracking";
import {
  addDays,
  isBacklog,
  pmDockRevokeReason,
  workOrderDockRevokeReason,
} from "@/modules/maintenance/lib/dock-validity";
import { ceoText } from "@/lib/ceo-title-shared";
import { DEFAULT_PO_STAGE_DAYS, PO_OPEN_STATUSES, bangkokDayOf, poDueAt, poLapseAt, poResponsibleId, poStageHasDue } from "@/modules/report_task/lib/po-board";
import { ceoTitle } from "@/lib/ceo-title";

/**
 * สร้างใบงานอัตโนมัติจาก PM ที่ถึงกำหนด (แทน DB trigger เดิมของ ChangYai)
 * ทำงานข้ามทุกบริษัท (platform job) — เรียกจาก cron route
 */
export async function generateWorkOrdersForDuePms(): Promise<{
  due: number;
  created: number;
}> {
  const today = new Date();
  today.setHours(23, 59, 59, 999);

  const duePms = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.pmSchedule.findMany({
      where: {
        isActive: true,
        awaitingSchedule: false,
        nextDueDate: { lte: today },
      },
      // ผู้ดูแลบ้าน — ผู้รับผิดชอบสำรองเมื่อแผนไม่ได้ตั้งไว้และไม่รู้ว่าใครสร้าง (ดู assignedTo ข้างล่าง)
      include: { property: { select: { caretakerId: true } } },
    })
  );

  await closeStaleAutoWorkOrders();

  // PM แบบนับรอบ (บริษัทที่เปิดใช้) เปิดใบเองที่ data/pm-rounds.ts — ข้างล่างนี้คือแบบเดิมล้วน
  const roundOrgs = await loadRoundOrgs();
  let created = (await generateRoundWorkOrders(roundOrgs)).created;
  const byOrg = new Map<string, typeof duePms>();
  for (const pm of duePms) byOrg.set(pm.orgId, [...(byOrg.get(pm.orgId) ?? []), pm]);
  // แผนที่มีใบค้างอยู่แล้ว ถามทีเดียวทั้งชุด (ในทรานแซกชันข้างล่างยังตรวจซ้ำรายแผนอีกชั้น)
  const hasOpen = await pmIdsWithOpenOrders(duePms);
  const canOpen = (pm: (typeof duePms)[number]) => {
    if (pmUsesRounds(roundOrgs.get(pm.orgId), pm)) return false;
    /**
     * ข้ามถ้ามีใบงานที่ยังไม่ปิดผูก PM นี้อยู่แล้ว (กันสร้างซ้ำ)
     *
     * ⚠ ต้องดู `pmScheduleIds` (ใบงานรวมหลาย PM ที่เปิดจากปฏิทิน) ด้วย ไม่ใช่
     * แค่ `pmScheduleId` — ใบงานรวมเก็บ id ไว้ในอาร์เรย์เท่านั้น ส่วน
     * pmScheduleId เป็น null ⇒ เช็คแบบเดิมมองไม่เห็น แล้ว cron จะเปิดใบงาน
     * อัตโนมัติซ้อนขึ้นมาอีกใบทั้งที่คนกำลังทำรอบนั้นอยู่ ("ปิดแล้วเปิดมาใหม่")
     * ใบซ้อนนั้นไม่มีใครปิดเพราะไม่ใช่ใบที่คนทำงานถืออยู่ แล้วมันจะค้างเป็น
     * open ตลอด ⇒ รอบถัดไป ๆ cron เห็นว่า "มีใบค้างอยู่" แล้วข้ามตลอดไป
     * (อาการ "PM ไม่นับรอบต่อไป") — หน้า /maintenance/pm เช็คทั้งสองช่องอยู่
     * แล้ว (ตัวแปร `pending`) ตรงนี้คือที่เดียวที่ยังเช็คไม่ครบ
     */
    return !hasOpen.has(pm.id);
  };

  /** เปิดใบของหลายแผนในบริษัทเดียวกันด้วยทรานแซกชันเดียว (10,000 บริษัท: ทีละแผนเกิน 5 นาที) */
  const openBatch = async (orgId: string, pms: typeof duePms, logs: Parameters<typeof logActivities>[1]) => {
    // ใบงานที่ระบบสร้างเองก็ต้องมีเลขที่เหมือนใบที่คนสร้าง ไม่งั้นช่างอ้างถึงไม่ได้
    const made = await prisma.$transaction(async (tx) => {
      // กันสองรอบของ cron ที่วิ่งทับกัน (หรือคนเปิดใบเองพร้อมกัน) เห็น "ยังไม่มีใบ" พร้อมกัน
      // แล้วสร้างซ้อนสองใบ — ล็อกต่อ PM (เรียงลำดับเดียวกันเสมอ กันล็อกไขว้) แล้วเช็คซ้ำในทรานแซกชันเดียวกัน
      const ids = pms.map((pm) => pm.id).sort();
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pm-auto-wo:' || id)) FROM unnest(${ids}::text[]) AS id`;
      const again = await tx.workOrder.findMany({
        where: {
          orgId,
          status: { in: ["open", "in_progress"] },
          OR: [{ pmScheduleId: { in: ids } }, { pmScheduleIds: { hasSome: ids } }],
        },
        select: { pmScheduleId: true, pmScheduleIds: true },
      });
      const taken = new Set(again.flatMap((w) => [w.pmScheduleId, ...w.pmScheduleIds]));
      const todo = pms.filter((pm) => !taken.has(pm.id));
      if (todo.length === 0) return [];
      const codes = await nextWorkOrderCodes(tx, orgId, todo.length);
      return tx.workOrder.createManyAndReturn({
        select: { id: true, code: true, title: true, pmScheduleId: true },
        data: todo.map((pm, n) => ({
          orgId,
          code: codes[n]!,
          propertyId: pm.propertyId,
          assetId: pm.assetId,
          // ผู้รับผิดชอบ: ตามแผน PM → คนสร้างแผน ("ออโต้มันต้องตามคนสร้างสิ") → ผู้ดูแลบ้านหลังนั้น
          // เดิมใช้แค่ของแผน PM — แผนที่ไม่ได้ตั้ง (ส่วนใหญ่ย้ายมาจากระบบเก่า ไม่มีข้อมูลคนสร้างด้วย) ได้ใบงาน
          // ไม่มีเจ้าของ ไม่มีใครเห็นบนบอร์ดงาน ไม่มีใครได้แจ้งเตือน และหักคะแนนตอนเลยกำหนดไม่ได้
          assignedTo: pm.assignedTo ?? pm.createdBy ?? pm.property?.caretakerId ?? null,
          // แผนแบบกลุ่ม: ใบรอบได้ทีม วิธีปิดงาน และเช็กลิสต์จากแผน · แผนเดี่ยวได้ใบเดี่ยวเหมือนเดิม
          ...roundOrderTeam(pm, pm.assignedTo ?? pm.createdBy ?? pm.property?.caretakerId ?? null),
          title: pm.title,
          description: `PM: ${pm.title}\nครบกำหนด ${fmtThaiDate(pm.nextDueDate)}`,
          status: "open",
          priority: "medium",
          pmScheduleId: pm.id,
          ccUserIds: pm.ccUserIds,
          // สืบทอดจากแผน PM — งานที่จ้างเหมารายปีไว้แล้วไม่มีค่าใช้จ่ายแยกต่อครั้ง
          // ถ้าไม่สืบทอด ระบบจะทวงให้บันทึกค่าใช้จ่ายทุกใบจนคนกรอก 0 ไปเรื่อย ๆ
          requiresExpense: pm.requiresExpense,
          autoCreated: true,
        })),
      });
    });
    created += made.length;
    for (const wo of made) {
      logs.push({
        userId: null,
        actorLabel: "ระบบ (PM ครบกำหนด)",
        entity: "work_order",
        entityId: wo.id,
        entityCode: wo.code,
        action: "create",
        summary: `เปิดใบงานอัตโนมัติจาก PM ${wo.code} "${wo.title}"`,
        detail: { pmScheduleId: wo.pmScheduleId },
      });
    }
  };
  // หลายบริษัทพร้อมกันได้ (เวลาส่วนใหญ่รอฐานข้อมูล) · บริษัทเดียวกันทำทีละแผน เลขใบงานจะได้ไม่ชนกัน
  await forEachOrg("pm-work-orders", [...byOrg.keys()], async (orgId) => {
    const logs: Parameters<typeof logActivities>[1] = [];
    try {
      const pms = byOrg.get(orgId)!.filter(canOpen);
      for (let i = 0; i < pms.length; i += 50) {
        const chunk = pms.slice(i, i + 50);
        try {
          await openBatch(orgId, chunk, logs);
        } catch (error) {
          if (chunk.length === 1) throw error;
          // มีแผนหนึ่งเปิดไม่ได้ ทั้งชุดถูกยกเลิก — ทำทีละแผน แผนที่ดียังได้ใบเหมือนเดิม
          for (const pm of chunk) await openBatch(orgId, [pm], logs);
        }
      }
    } finally {
      await logActivities(orgId, logs); // พังกลางทาง ใบที่สร้างไปแล้วยังมีประวัติ
    }
  }, { concurrency: 4 });

  return { due: duePms.length, created };
}

/** id ของแผน PM (ในชุดที่ส่งมา) ที่มีใบงานยังไม่ปิดผูกอยู่ — ดูทั้ง pmScheduleId และ pmScheduleIds */
async function pmIdsWithOpenOrders(pms: { id: string; orgId: string }[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < pms.length; i += 5000) {
    const chunk = pms.slice(i, i + 5000);
    const ids = chunk.map((p) => p.id);
    const orders = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
      prisma.workOrder.findMany({
        where: {
          orgId: { in: [...new Set(chunk.map((p) => p.orgId))] },
          status: { in: ["open", "in_progress"] },
          OR: [{ pmScheduleId: { in: ids } }, { pmScheduleIds: { hasSome: ids } }],
        },
        select: { pmScheduleId: true, pmScheduleIds: true },
      })
    );
    for (const w of orders) for (const id of [w.pmScheduleId, ...w.pmScheduleIds]) if (id) found.add(id);
  }
  return found;
}

/**
 * เก็บกวาดใบงานอัตโนมัติที่ค้าง open ทั้งที่รอบของมันจบไปแล้ว — ของเก่าก่อนมี
 * closeAutoWorkOrdersOfPm (data/pm.ts) ที่ยังโผล่ในรายการใบงานซ้ำ ๆ
 *
 *   PM เดียวมีใบเปิดซ้อนหลายใบ                   → เก็บใบเดียว ที่เหลือยกเลิก
 *   PM ถูกลบ/ปิดใช้งาน                          → ยกเลิก
 *   PM ถูกปิดรอบ (lastCompletedDate) หลังเปิดใบนี้ → ปิดเป็นเสร็จ (รอบนั้นทำแล้ว)
 */
async function closeStaleAutoWorkOrders(): Promise<void> {
  const open = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.workOrder.findMany({
      // ใบรอบ (PM แบบนับรอบ) ซ้อนกันได้โดยตั้งใจ และปิดรอบหนึ่งไม่ได้แปลว่ารอบอื่นเสร็จ — ไม่แตะ
      where: { autoCreated: true, status: { in: ["open", "in_progress"] }, pmScheduleId: { not: null }, pmRoundDate: null },
      select: { id: true, orgId: true, pmScheduleId: true, createdAt: true },
    })
  );
  if (open.length === 0) return;

  // ใบซ้อน: PM เดียวมีใบเปิดค้างหลายใบ (cron วิ่งทับกัน / คนเปิดใบเองทับใบอัตโนมัติ)
  // เก็บไว้ใบเดียว — ใบที่คนเปิดเองก่อน ไม่มีก็ใบอัตโนมัติที่เก่าสุด ที่เหลือยกเลิก
  const pmIds = [...new Set(open.map((w) => w.pmScheduleId!))];
  const manual = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.workOrder.findMany({
      where: {
        autoCreated: false,
        status: { in: ["open", "in_progress"] },
        OR: [{ pmScheduleId: { in: pmIds } }, { pmScheduleIds: { hasSome: pmIds } }],
      },
      select: { pmScheduleId: true, pmScheduleIds: true },
    })
  );
  const hasManual = new Set(manual.flatMap((w) => [...(w.pmScheduleId ? [w.pmScheduleId] : []), ...w.pmScheduleIds]));
  const keptAuto = new Set<string>();
  const duplicates: typeof open = [];
  for (const wo of [...open].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    if (hasManual.has(wo.pmScheduleId!) || keptAuto.has(wo.pmScheduleId!)) duplicates.push(wo);
    else keptAuto.add(wo.pmScheduleId!);
  }
  for (const wo of duplicates) {
    await prisma.workOrder.updateMany({
      where: { orgId: wo.orgId, id: wo.id, status: { in: ["open", "in_progress"] } },
      data: { status: "cancelled", completionNotes: "ยกเลิกอัตโนมัติ — ใบซ้อน PM รอบเดียวกันมีใบงานอื่นเปิดอยู่แล้ว" },
    });
  }
  const dupIds = new Set(duplicates.map((w) => w.id));

  const pms = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.pmSchedule.findMany({
      where: { id: { in: pmIds } },
      select: { id: true, isActive: true, lastCompletedDate: true },
    })
  );
  const pmById = new Map(pms.map((p) => [p.id, p]));

  for (const wo of open) {
    if (dupIds.has(wo.id)) continue;
    const pm = pmById.get(wo.pmScheduleId!);
    // lastCompletedDate เก็บเป็นวันล้วน — เทียบระดับวัน (ปิดรอบวันเดียวกับที่เปิดใบก็นับ)
    const doneAfter =
      pm?.lastCompletedDate &&
      pm.lastCompletedDate.toISOString().slice(0, 10) >= wo.createdAt.toISOString().slice(0, 10);
    if (pm && pm.isActive && !doneAfter) continue;
    await prisma.workOrder.updateMany({
      where: { orgId: wo.orgId, id: wo.id },
      data: doneAfter
        ? {
            status: "completed",
            completedAt: new Date(),
            completionNotes: "ปิดอัตโนมัติ — รอบนี้ถูกปิดที่หน้าแผน PM แล้ว",
            requiresExpense: false,
          }
        : { status: "cancelled", completionNotes: "ยกเลิกอัตโนมัติ — แผน PM ถูกลบหรือปิดใช้งาน" },
    });
  }
}

/** true = วันนี้ควรแจ้งเตือน PM นี้ตามระยะห่างจากกำหนด — ไม่ใช่ "ถึงเกณฑ์แล้วเงียบ
 * ไปเลย", เกณฑ์นี้กันสแปม (เดิมแจ้งซ้ำทุกวันไม่มีเงื่อนไขเลย ยิงทุก PM ที่ยัง
 * ไม่ถึง/เลยกำหนดทุกครั้งที่ cron รัน — พอ cron หยุดทำงานไปพักหนึ่งแล้วกลับมา
 * รันอีกที เลยเทกองแจ้งเตือนที่ค้างไว้ทั้งหมดออกมาพร้อมกันทีเดียว
 * "เหมือนไม่มีแจ้ง...แล้วแจ้งทีเป็นชุดใหญ่ๆ") และกันเงียบหาย (ไม่แจ้งเฉพาะวันที่
 * เพิ่งครบกำหนดแล้วปล่อยเลยไปเรื่อยๆ) — ยืนยันจากเจ้าของระบบ: เตือนล่วงหน้า
 * 7/3/1 วัน + วันที่ถึงกำหนด แล้วพอเลยกำหนดไปแล้ว เตือนซ้ำ (เดิมทุก 3 วัน — ผู้ใช้ 2/11/2569 ให้เตือนทุกวัน ดูข้างล่าง)
 *
 * ขึ้นกับ cron งานนี้ถูกเรียกทุกวันจริง — ถ้าขาดไปวันใดวันหนึ่งพอดีกับวันที่
 * ตรงเกณฑ์ ก็จะข้ามรอบนั้นไปเงียบๆ (ไม่มีการจำ "เคยแจ้งไปแล้วหรือยัง" แยกต่างหาก
 * ในฐานข้อมูล) แต่ยังดีกว่าเดิมมาก เพราะไม่มีทางเทกองสแปมอีกต่อไป
 */
function shouldNotifyPmToday(daysUntilDue: number): boolean {
  if (daysUntilDue >= 0) return [7, 3, 1, 0].includes(daysUntilDue);
  // เลยกำหนดแล้วเตือนทุกวันจนกว่าจะปิดงาน (ผู้ใช้ 2/11/2569 "ถ้าเลยเตือนทุกวันเลย") — เดิมทุก 3 วัน
  return true;
}

/**
 * แจ้งเตือน PM ที่ใกล้ครบกำหนด/เกินกำหนด (ภายใน 7 วัน) — เฉพาะวันที่ตรงเกณฑ์
 * ของ shouldNotifyPmToday เท่านั้น ไม่ใช่ทุกวันที่ยังไม่ถึง/เลยกำหนด
 * ส่งให้ช่างที่รับผิดชอบ + ผู้ดูแลบ้าน (port จาก notifyPmDueSoon)
 */
export async function notifyDuePmSchedules(): Promise<{ notified: number }> {
  const soon = new Date();
  soon.setHours(23, 59, 59, 999);
  soon.setDate(soon.getDate() + 7);

  const pms = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.pmSchedule.findMany({
      where: { isActive: true, awaitingSchedule: false, nextDueDate: { lte: soon } },
    })
  );

  const roundOrgs = await loadRoundOrgs();
  let notified = 0;
  for (const pm of pms) {
    // PM แบบนับรอบ: วันครบกำหนดของแผนคือรอบที่ยังไม่เปิด — เตือนจากใบรอบข้างล่างแทน
    if (pmUsesRounds(roundOrgs.get(pm.orgId), pm)) continue;
    const [property, asset] = await Promise.all([
      prisma.property.findUnique({
        where: { id: pm.propertyId },
        select: { name: true },
      }),
      pm.assetId
        ? prisma.asset.findUnique({
            where: { id: pm.assetId },
            select: { name: true },
          })
        : Promise.resolve(null),
    ]);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(pm.nextDueDate);
    due.setHours(0, 0, 0, 0);
    const days = Math.round((due.getTime() - today.getTime()) / 86_400_000);

    if (!shouldNotifyPmToday(days)) continue;

    const statusText =
      days < 0
        ? `⚠️ เกินกำหนด ${-days} วัน`
        : days === 0
          ? "⏰ ถึงกำหนดวันนี้"
          : `⏰ อีก ${days} วัน`;
    const head = days <= 0 ? "🔴" : "🟡";

    const line =
      `${head} แจ้งเตือน PM\n` +
      `📋 ${pm.title}\n` +
      `🏠 บ้าน: ${property?.name ?? "-"}\n` +
      `🔧 อุปกรณ์: ${asset?.name ?? "-"}\n` +
      (pm.description ? `📝 รายละเอียด: ${pm.description}\n` : "") +
      `📅 กำหนด: ${fmtThaiDate(pm.nextDueDate)}\n` +
      statusText;

    // เฉพาะคนที่จะโดนหักคะแนน (ผู้ใช้ 2/11/2569) — ผู้รับผิดชอบ ไม่มีค่อยเป็นผู้ดูแลบ้าน (กติกาเดียวกับ dockOverdueMaintenance)
    // เดิมแจ้ง CC + ผู้ดูแลบ้านด้วยทุกครั้ง
    const targets = pm.assignedTo ? [pm.assignedTo] : (await propertyCaretaker(pm.orgId, pm.propertyId)).slice(0, 1);
    await notifyUsers(pm.orgId, targets, {
      title: `${head} PM ${statusText}: ${pm.title}`,
      body: `บ้าน: ${property?.name ?? "-"} • กำหนด ${fmtThaiDate(pm.nextDueDate)}`,
      type: "pm",
      referenceId: pm.id,
      line,
    });
    notified++;
  }

  notified += await notifyDueRoundWorkOrders([...roundOrgs.keys()]);
  notified += await notifyDuePrivateWorkOrders(soon);
  notified += await notifyOverdueWorkOrders(soon);
  return { notified };
}

/**
 * ใบแจ้งซ่อมทั่วไป — เตือนผู้รับผิดชอบก่อนครบกำหนด 7/3/1 วัน + วันครบกำหนด (3/11/2569) และเลยแล้วทุกวัน (2/11/2569)
 * เดิมไม่มีเตือนเลย มีแค่แจ้งตอนโดนหักคะแนน · ไม่แจ้ง CEO/คนอื่น (เรื่องของผู้รับผิดชอบ)
 * ใบรอบ PM และใบส่วนตัวมีตัวเตือนของตัวเองข้างบนแล้ว — ไม่นับซ้ำ
 */
async function notifyOverdueWorkOrders(soon: Date): Promise<number> {
  const wos = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.workOrder.findMany({
      where: {
        status: { in: ["open", "in_progress"] },
        // ก่อนครบกำหนดด้วย (ผู้ใช้ 3/11/2569 "เตือนด้วย") — เกณฑ์วันเดียวกับ PM: 7/3/1 วันก่อน + วันครบกำหนด + เลยแล้วทุกวัน
        OR: [{ dueDate: { lte: soon } }, { groupMemberIds: { isEmpty: false } }],
        isPrivate: false,
        pmRoundDate: null,
        assignedTo: { not: null },
      },
      select: { id: true, orgId: true, code: true, title: true, dueDate: true, assignedTo: true, groupMemberIds: true, completedMemberIds: true, memberDueDates: true, status: true, property: { select: { name: true } } },
    })
  );
  const today = ymd(todayBkkDate());
  let notified = 0;
  // ใบกลุ่มเตือนตามกำหนดส่งของแต่ละคน · ใบเดี่ยวได้ชุดเดียวเหมือนเดิม
  const batches = wos.flatMap((wo) => {
    const byDay = new Map<string, { wo: typeof wo; due: Date; users: string[] }>();
    for (const userId of pendingMemberIds(wo)) {
      const due = memberDueAt(wo, userId);
      if (!due || due > soon) continue;
      const entry = byDay.get(due.toISOString()) ?? { wo, due, users: [] };
      entry.users.push(userId);
      byDay.set(due.toISOString(), entry);
    }
    return [...byDay.values()];
  });
  for (const { wo, due, users } of batches) {
    const dueDay = new Date(due.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
    const days = Math.round((Date.parse(dueDay) - Date.parse(today)) / 86_400_000);
    if (!shouldNotifyPmToday(days)) continue;
    const head = days < 0 ? "🔴 ใบงานเลยกำหนด " + -days + " วัน" : days === 0 ? "🔴 ใบงานครบกำหนดวันนี้" : `🟡 ใบงานครบกำหนดอีก ${days} วัน`;
    const notTaken = wo.status === "open" ? " · ยังไม่ได้กดรับงาน" : "";
    await notifyUsers(wo.orgId, users, {
      title: `${head}: ${wo.title}${notTaken}`,
      body: `${wo.code} · บ้าน ${wo.property?.name ?? "-"} · กำหนด ${fmtThaiDate(due)}${days >= 0 ? " · ทำไม่ทันกด \"ขอเลื่อนกำหนดส่ง\"" : ""}`,
      type: "work_order",
      referenceId: wo.id,
      line: `${head}${notTaken}
📝 ${wo.title} (${wo.code})
🏠 บ้าน: ${wo.property?.name ?? "-"}
📅 กำหนด ${fmtThaiDate(due)}`,
    });
    notified++;
  }
  return notified;
}

/**
 * ใบแจ้งซ่อมส่วนตัว (กันลืม) — เตือนเฉพาะคนเปิดใบคนเดียว (ผู้ใช้ 2/11/2569 "แจ้งเตือนแค่ตัวเองพอ")
 * เกณฑ์วันเดียวกับ PM: 7/3/1 วันก่อน + วันครบกำหนด + เลยแล้วทุกวัน · ไม่มีกำหนดส่ง = ไม่เตือน
 */
async function notifyDuePrivateWorkOrders(soon: Date): Promise<number> {
  const wos = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.workOrder.findMany({
      // ใบส่วนตัวแบบกลุ่ม: แต่ละคนมีวันของตัวเองได้ — ดึงมาทุกใบที่ยังเปิด แล้วคิดรายคน
      where: { isPrivate: true, status: { in: ["open", "in_progress"] }, dueDate: { not: null }, createdBy: { not: null }, OR: [{ dueDate: { lte: soon } }, { groupMemberIds: { isEmpty: false } }] },
      select: { id: true, orgId: true, code: true, title: true, dueDate: true, createdBy: true, assignedTo: true, groupMemberIds: true, memberDueDates: true, completedMemberIds: true, completionRule: true },
    })
  );
  const today = ymd(todayBkkDate());
  let notified = 0;
  for (const wo of wos) {
    // ใบส่วนตัวคนเดียว = คนเปิดคนเดียว (เหมือนเดิม) · แบบกลุ่ม (10/11/2569) = คนในใบที่ยังไม่เสร็จ ตามวันของแต่ละคน
    const isGroup = wo.groupMemberIds.length > 0;
    const people = isGroup ? pendingMemberIds(wo) : [wo.createdBy!];
    for (const uid of people) {
      const due = isGroup ? memberDueAt(wo, uid) : wo.dueDate;
      if (!due) continue;
      const dueDay = new Date(due.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
      const days = Math.round((Date.parse(dueDay) - Date.parse(today)) / 86_400_000);
      if (!shouldNotifyPmToday(days)) continue;
      const statusText = days < 0 ? `เกินกำหนด ${-days} วัน` : days === 0 ? "ถึงกำหนดวันนี้" : `อีก ${days} วัน`;
      await notifyUser(wo.orgId, uid, {
        title: `🔒 ${days <= 0 ? "🔴" : "🟡"} ใบส่วนตัว ${statusText}: ${wo.title}`,
        body: `${wo.code} · กำหนด ${fmtThaiDate(due)}`,
        type: "work_order",
        referenceId: wo.id,
        line: `🔒 เตือนใบส่วนตัว (${statusText})
📝 ${wo.title}
📅 กำหนด ${fmtThaiDate(due)}`,
      });
      notified++;
    }
  }
  return notified;
}

/** เตือนใบรอบ PM ตามกำหนดส่งของใบ (เลื่อนแล้วก็ตามวันใหม่) — เกณฑ์วันเดียวกับ PM แบบเดิม */
async function notifyDueRoundWorkOrders(orgIds: string[]): Promise<number> {
  if (orgIds.length === 0) return 0;
  const horizon = new Date(Date.now() + (Math.max(...ROUND_REMIND_DAYS) + 1) * DAY_MS);
  const wos = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.workOrder.findMany({
      where: {
        orgId: { in: orgIds },
        status: { in: ["open", "in_progress"] },
        pmRoundDate: { not: null },
        dueDate: { lte: horizon },
        // ⚠ { not: "waived" } อย่างเดียวตัดแถว null ทิ้งด้วย (SQL <> กับ null) — ใบปกติจะไม่ถูกเตือนเลย
        OR: [{ overdueScore: null }, { overdueScore: { not: "waived" } }],
      },
      select: {
        id: true, orgId: true, code: true, status: true, title: true, dueDate: true, pmRoundDate: true, assignedTo: true, ccUserIds: true, createdAt: true,
        groupMemberIds: true, completedMemberIds: true, memberDueDates: true,
        propertyId: true, property: { select: { name: true } },
      },
    })
  );
  const today = ymd(todayBkkDate());
  let notified = 0;
  // แผนแบบกลุ่ม: เตือนคนที่ยังไม่เสร็จ ตามกำหนดส่งของแต่ละคน · ใบเดี่ยวชุดเดียวเหมือนเดิม
  const sets: { wo: (typeof wos)[number]; due: Date; users: string[] | null }[] = [];
  for (const wo of wos) {
    if (wo.groupMemberIds.length === 0) {
      sets.push({ wo, due: wo.dueDate!, users: null });
      continue;
    }
    const byDay = new Map<number, string[]>();
    for (const userId of pendingMemberIds(wo)) {
      const due = memberDueAt(wo, userId) ?? wo.dueDate!;
      byDay.set(due.getTime(), [...(byDay.get(due.getTime()) ?? []), userId]);
    }
    for (const [t, users] of byDay) sets.push({ wo, due: new Date(t), users });
  }
  for (const { wo, due, users } of sets) {
    const dueDay = new Date(due.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
    const days = Math.round((Date.parse(dueDay) - Date.parse(today)) / 86_400_000);
    if (!shouldRemindRound(days, ymd(todayBkkDate(wo.createdAt)) === today)) continue;
    const statusText = days < 0 ? `⚠️ เกินกำหนด ${-days} วัน` : days === 0 ? "⏰ ถึงกำหนดวันนี้" : `⏰ อีก ${days} วัน`;
    const head = days <= 0 ? "🔴" : "🟡";
    const house = wo.property?.name ?? "-";
    // ยังไม่กด "รับงาน" (สถานะยังเปิด) — ย้ำในแจ้งเตือนว่ายังไม่มีใครรับเรื่อง
    const notTaken = wo.status === "open" ? " · ยังไม่ได้กดรับงาน" : "";
    // เฉพาะคนที่จะโดนหัก — ผู้รับผิดชอบ ไม่มีค่อยเป็นผู้ดูแลบ้าน (ไม่แจ้ง CC/ผู้ดูแลบ้านซ้อน)
    const responsible = users ?? (wo.assignedTo ? [wo.assignedTo] : (await propertyCaretaker(wo.orgId, wo.propertyId)).slice(0, 1));
    await notifyUsers(wo.orgId, responsible, {
      title: `${head} PM ${statusText}: ${wo.title}${notTaken}`,
      body: `${wo.code} • บ้าน: ${house} • กำหนด ${fmtThaiDate(due)} • ทำไม่ทันกด "ขอเลื่อนกำหนดส่ง"`,
      type: "work_order",
      referenceId: wo.id,
      line:
        `${head} แจ้งเตือน PM
📋 ${wo.title} (${wo.code})
🏠 บ้าน: ${house}
📅 กำหนด: ${fmtThaiDate(due)}
${statusText}${notTaken}
` +
        `ทำไม่ทันให้กด "ขอเลื่อนกำหนดส่ง" ในใบงาน พร้อมเหตุผล`,
    });
    notified++;
  }
  return notified;
}

/**
 * เตือนใบงานที่ปิดแล้วแต่ยังไม่บันทึกค่าใช้จ่าย
 * (port จาก checkAndNotifyMissingExpenses — เดิมรันทุกวัน 17:00)
 */
export async function notifyExpenseDeadlines(): Promise<{ expenseDeadlineNotified: number; expenseRequestsClosed: number; expenseStuckNotified: number }> {
  const rows = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.performanceSetting.findMany({
      where: { expenseTrackFrom: { not: null } },
      select: { orgId: true, expenseTrackFrom: true, expenseTrackDays: true, expenseRecorderIds: true },
    }),
  );
  const now = Date.now();
  let notified = 0;
  let closed = 0;
  let stuck = 0;
  for (const row of rows) {
    const tracking: ExpenseTracking = { from: row.expenseTrackFrom, days: row.expenseTrackDays, recorderIds: row.expenseRecorderIds };
    if (!trackingActive(tracking)) continue;
    const pending = await queryPendingExpenseOrders(row.orgId);
    // คำขอเลื่อนของใบที่ไม่รอบันทึกแล้ว (PR/PO หรือใบเบิกลงยอดให้ ใบถูกเปิดกลับ) — ไม่ให้ค้างที่ CEO ทั้งที่ไม่มีอะไรให้อนุมัติ
    closed += await closeStaleExpenseRequests(row.orgId, pending.map((o) => o.id));
    stuck += await notifyStuckExpenseSources(row.orgId);
    if (tracking.recorderIds.length === 0) continue;
    const orders = pending
      .map((wo) => ({ wo, left: expenseDaysLeft(expenseDueAt(wo, tracking)) }))
      .sort((a, b) => a.left - b.left);
    const late = orders.filter((o) => o.left < 0).length;
    const near = orders.filter((o) => o.left >= 0 && o.left <= EXPENSE_NEAR_DAYS).length;
    // งานใหม่ใน 24 ชม. (ปิดงาน หรือต้นทางเพิ่งจบ) รวมในสรุปวันละครั้ง ไม่เด้งทีละใบ · วันแรกที่เปิดใช้ ของค้างทั้งหมดนับเป็นงานใหม่
    const firstDay = !!row.expenseTrackFrom && now - row.expenseTrackFrom.getTime() < DAY_MS + 7 * 3600_000;
    const fresh = orders.filter((o) => firstDay || (o.wo.clockFrom ?? o.wo.completedAt ?? new Date(0)).getTime() >= now - DAY_MS).length;
    if (late + near + fresh === 0) continue;
    const head = [fresh > 0 ? `ใหม่ ${fresh} ใบ` : null, near > 0 ? `ใกล้ครบ ${near} ใบ` : null, late > 0 ? `เลยกำหนด ${late} ใบ` : null].filter(Boolean).join(" · ");
    const list = orders.slice(0, 5).map((o) => `${o.wo.code} ${o.wo.title} (${expenseDaysLabel(o.left)})`).join("\n");
    for (const userId of await workingRecorders(row.orgId, tracking.recorderIds)) {
      // สรุปวันนี้แทนของเมื่อวาน กระดิ่งไม่กองวันละแถว
      await prisma.notification.deleteMany({ where: { orgId: row.orgId, userId, type: "expense", referenceId: EXPENSE_TASKS_REF } });
      await notifyUser(row.orgId, userId, {
        title: `💰 รอบันทึกค่าใช้จ่าย ${orders.length} ใบ · ${head}`,
        body: list,
        type: "expense",
        referenceId: EXPENSE_TASKS_REF,
        line: `💰 รอบันทึกค่าใช้จ่าย ${orders.length} ใบ\n${head}\n${list}`,
      });
      notified++;
    }
  }
  return { expenseDeadlineNotified: notified, expenseRequestsClosed: closed, expenseStuckNotified: stuck };
}

/**
 * ทวงคนที่ถือ PR/PO หรือใบเบิกค้าง สรุปคนละแถวต่อวัน แทนของเมื่อวาน
 * ไม่ทวงทีละใบ และไม่ไป CEO ถ้ามีคนอื่นจัดการได้ · ไม่มีจริง ๆ ถึง CEO สัปดาห์ละครั้ง
 */
async function notifyStuckExpenseSources(orgId: string): Promise<number> {
  const sources = await stuckExpenseSources(orgId);
  let sent = 0;
  for (const [kind, ref, label] of [["po", "stuck-po", "PR/PO"], ["request", "stuck-request", "ใบเบิก"]] as const) {
    const mine = sources.filter((s) => s.kind === kind);
    const everyone = [...new Set(mine.flatMap((s) => s.holders))];
    // เคลียร์หมดแล้ว แถวทวงเดิมต้องหายด้วย
    await prisma.notification.deleteMany({ where: { orgId, type: "expense", referenceId: ref, userId: { notIn: everyone } } });
    for (const userId of everyone) {
      const own = mine.filter((s) => s.holders.includes(userId));
      if (own.every((s) => s.ceoFallback) && !own.some((s) => s.days % 7 === 0)) continue;
      const list = own.sort((a, b) => b.days - a.days).slice(0, 5).map((s) => `${s.text} ${s.days} วัน`).join("\n");
      const title = `⏳ ใบงานรอ ${label} ค้างเกิน ${EXPENSE_STUCK_DAYS} วัน ${own.length} ใบ`;
      await prisma.notification.deleteMany({ where: { orgId, userId, type: "expense", referenceId: ref } });
      await notifyUser(orgId, userId, { title, body: list, type: "expense", referenceId: ref, line: `${title}\n${list}` });
      sent++;
    }
  }
  return sent;
}

export async function notifyMissingExpenses(): Promise<{ reminded: number }> {
  const rows = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.expense.findMany({
      where: { workOrderId: { not: null } },
      select: { workOrderId: true },
    })
  );
  const withExpense = rows
    .map((r) => r.workOrderId)
    .filter((x): x is string => !!x);

  const orders = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.workOrder.findMany({
      where: {
        status: "completed",
        // รอคนเปิดใบตรวจอยู่ — ยังไม่ถึงขั้นค่าใช้จ่าย (ตรวจงาน 10/11/2569)
        reviewState: { not: "pending" },
        // ใบงานที่ตั้งไว้ว่าไม่มีค่าใช้จ่ายต้องไม่ถูกทวง — ไม่งั้นทวงไปก็ไม่มีอะไรให้กรอก
        // แล้วคนจะบันทึก 0 บาทเพื่อให้เตือนหาย ซึ่งทำให้รายงานค่าใช้จ่ายเชื่อไม่ได้
        requiresExpense: true,
        ...(withExpense.length > 0 ? { id: { notIn: withExpense } } : {}),
      },
    })
  );

  // บริษัทที่เปิดกำหนดบันทึกแล้ว งานนี้เป็นของผู้บันทึก (notifyExpenseDeadlines) — ไม่ทวงช่างซ้ำ
  const tracked = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.performanceSetting.findMany({ where: { expenseTrackFrom: { not: null } }, select: { orgId: true, expenseTrackFrom: true, expenseTrackDays: true, expenseRecorderIds: true } }),
  );
  const skipOrgs = new Set(
    tracked
      .filter((t) => t.expenseRecorderIds.length > 0 && trackingActive({ from: t.expenseTrackFrom, days: t.expenseTrackDays, recorderIds: t.expenseRecorderIds }))
      .map((t) => t.orgId),
  );

  // รวมเป็นสรุปรายคนที่รับผิดชอบ (ผู้รับมอบหมาย ไม่งั้นตกเป็นของผู้สร้างงาน)
  // แทนการยิงหาผู้จัดการทั้งบริษัท — เพื่อไม่ให้คนที่ไม่เกี่ยวข้องกับใบงานนั้นเห็น
  // แจ้งเตือนของบ้าน/งานที่ตัวเองไม่ได้รับผิดชอบ ใบงานที่ไม่มีทั้งสองอย่างข้ามไป
  // เพราะไม่มีใครให้เตือน
  const byResponsible = new Map<string, { orgId: string; orders: typeof orders }>();
  for (const o of orders) {
    if (skipOrgs.has(o.orgId)) continue;
    const responsible = o.assignedTo ?? o.createdBy;
    if (!responsible) continue;
    if (!byResponsible.has(responsible)) byResponsible.set(responsible, { orgId: o.orgId, orders: [] });
    byResponsible.get(responsible)!.orders.push(o);
  }

  let reminded = 0;
  for (const [userId, { orgId, orders: list }] of byResponsible) {
    const titles = list
      .slice(0, 10)
      .map((o) => `- ${o.title}`)
      .join("\n");
    await notifyUser(orgId, userId, {
      title: `🧾 มีใบงาน ${list.length} ใบยังไม่บันทึกค่าใช้จ่าย`,
      body: titles,
      type: "expense",
      line:
        `🧾 เตือนบันทึกค่าใช้จ่าย\n` +
        `มีใบงานเสร็จแล้ว ${list.length} ใบที่ยังไม่บันทึกค่าใช้จ่าย\n${titles}`,
    });
    reminded += list.length;
  }

  return { reminded };
}

/**
 * หักคะแนนงานที่ปล่อยค้าง — ใบงานเลยกำหนด และ PM ที่ไม่ได้ทำตามรอบ
 *
 * นี่คือส่วนที่ทำให้ผู้บริหารเห็นว่าใคร "ปล่อยปละละเลย" — ใบงานที่มอบหมายแล้ว
 * เลยกำหนดโดยยังไม่ปิด และรอบบำรุงรักษาที่ค้างเกินกำหนดนาน จะกลายเป็นคะแนนติดลบ
 * ของผู้รับผิดชอบในหน้าสรุปรายคน (ดู lib/performance.ts)
 *
 * ใบงานที่ไม่มีผู้รับผิดชอบจะตกไปที่ผู้ดูแลบ้านของทรัพย์สินนั้นแทน — งานที่ไม่มี
 * ใครรับผิดชอบคือปัญหาของคนที่ดูแลบ้านหลังนั้นอยู่ดี
 *
 * ปลอดภัยเมื่อรันซ้ำ: recordPerformanceEvents กันหักซ้ำด้วยต้นเรื่องเดียวกัน
 *
 * occurredAt ใช้ "วันที่ตรวจพบ" ไม่ใช่ "วันที่ครบกำหนด" โดยตั้งใจ — ถ้าใช้วันครบกำหนด
 * งานที่ปล่อยค้างไว้นานจะหลุดออกนอกช่วงรายงานทันทีที่เกิน 30 วัน กลายเป็นว่ายิ่งปล่อย
 * นานยิ่งไม่โดนหัก ซึ่งกลับหัวกลับหางกับสิ่งที่ควรเป็น วันครบกำหนดเดิมเก็บไว้ใน note
 */
export async function dockOverdueMaintenance(): Promise<{
  workOrders: number;
  pmSchedules: number;
  recorded: number;
  revoked: number;
}> {
  const now = new Date();
  const events: PerformanceEventInput[] = [];

  // เกณฑ์ผ่อนผัน PM ตั้งค่าได้รายบริษัท — งานนี้วิ่งข้ามบริษัท จึงดึงด้วยเกณฑ์
  // ที่ผ่อนผันน้อยที่สุดก่อน แล้วกรองตามเกณฑ์ของแต่ละบริษัททีหลัง
  const orgs = await prisma.organization.findMany({
    where: { isActive: true },
    select: { id: true },
  });
  const settingsByOrg = await loadPerformanceSettingsMap(orgs.map((o) => o.id));
  const activeSettings = [...settingsByOrg.values()].filter((s) => s.enabled);
  if (activeSettings.length === 0) {
    return { workOrders: 0, pmSchedules: 0, recorded: 0, revoked: 0 };
  }

  // คืนคะแนนที่ไม่ถูกต้องแล้ว "ก่อน" หักรอบนี้ — ใบงานที่ย้ายคนรับผิดชอบจะถูกถอนจาก
  // คนเดิมแล้วหักคนปัจจุบันได้ในรอบเดียวกัน (unique key ไม่มี userId ถ้าหักก่อน
  // แถวของคนเดิมจะกันไว้)
  await cancelTwinWorkOrders();
  const revoked = await revokeInvalidMaintenanceDocks(settingsByOrg);
  const minPmGraceDays = Math.min(...activeSettings.map((s) => s.pmGraceDays));
  // ใบรอบ PM ไม่มีผ่อนผัน — มีบริษัทไหนเปิดแบบนับรอบ ดึงตั้งแต่เลยกำหนดวินาทีแรกแล้วกรองทีหลัง
  const minWorkOrderGraceDays = activeSettings.some((s) => s.pmRoundsFrom)
    ? 0
    : Math.min(...activeSettings.map((s) => s.workOrderGraceDays));

  // ── ใบงานที่เลยกำหนดเกินระยะผ่อนผันแล้วยังไม่ปิด ──
  // ผ่อนผันได้เหมือน PM (ตั้งค่าได้ที่ /admin/performance/settings) — ค่าเริ่มต้น 0
  // รักษาพฤติกรรมเดิม (หักทันทีที่เลยกำหนด) ของบริษัทที่ยังไม่เคยตั้งค่า
  const workOrderGraceDate = new Date(now);
  workOrderGraceDate.setDate(workOrderGraceDate.getDate() - minWorkOrderGraceDays);

  const overdue = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.workOrder.findMany({
      where: {
        status: { in: ["open", "in_progress"] },
        OR: [{ dueDate: { lt: workOrderGraceDate } }, { groupMemberIds: { isEmpty: false } }],
        isPrivate: false, // ใบส่วนตัวไม่หักคะแนน
      },
      select: {
        id: true,
        orgId: true,
        code: true,
        title: true,
        dueDate: true,
        assignedTo: true,
        groupMemberIds: true,
        completedMemberIds: true,
        memberDueDates: true,
        pmRoundDate: true,
        pmScheduleId: true,
        overdueScore: true,
        property: { select: { caretakerId: true, name: true } },
      },
    })
  );
  const woCodes = new Map(overdue.map((w) => [w.id, w.code]));

  for (const wo of overdue) {
    const woSt = settingsByOrg.get(wo.orgId);
    if (!woSt || !woSt.enabled) continue;


    // กรองอีกชั้นด้วยระยะผ่อนผันของบริษัทนั้นจริง ๆ (ข้างบนดึงมาด้วยระยะสั้นสุดก่อน)
    // CEO ยกเว้นคะแนนใบนี้แล้ว (หน้า PM ค้างหลายรอบ) · ใบรอบที่ครบกำหนดก่อนเปิดใช้แบบนับรอบ ไม่หักย้อนหลัง
    if (wo.overdueScore === "waived") continue;
    if (roundBeforeStart(wo, woSt.pmRoundsFrom)) continue;
    // ใบกลุ่ม: แต่ละคนตัดสินตามกำหนดส่งของตัวเอง หักคนที่ยังไม่เสร็จ แถวละคน (เหมือนงานกลุ่ม)
    if (wo.groupMemberIds.length > 0) {
      // ใบรอบ PM แบบกลุ่ม: หัวข้อ "ไม่ทำบำรุงรักษาตามรอบ" แยกคน (แผน:รอบ:ใบ:คน)
      const roundRef = wo.pmRoundDate && wo.pmScheduleId ? roundDockRefId(wo.pmScheduleId, wo.pmRoundDate, wo.id) : null;
      for (const userId of pendingMemberIds(wo)) {
        const due = memberDueAt(wo, userId);
        if (!due) continue;
        const memberLapse = addDays(due, overdueGraceDays(wo, woSt.workOrderGraceDays));
        if (memberLapse >= now) continue;
        if (woSt.scoringStartDate && memberLapse < woSt.scoringStartDate) continue;
        if (isBacklog(memberLapse, now)) continue;
        events.push({
          orgId: wo.orgId,
          userId,
          source: "maintenance",
          category: roundRef ? "pm_missed" : "workorder_overdue",
          occurredAt: memberLapse,
          refType: roundRef ? "pm_schedule" : "work_order",
          refId: roundRef ? `${roundRef}:${userId}` : workOrderDockRefId(wo, userId),
          note: `${wo.title}${wo.property?.name ? ` · ${wo.property.name}` : ""} · ${roundRef ? `รอบ ${fmtThaiDate(wo.pmRoundDate!)} · ` : ""}ครบกำหนด ${fmtThaiDate(due)}`,
        });
      }
      continue;
    }
    if (wo.dueDate === null) continue;
    const lapse = addDays(wo.dueDate, overdueGraceDays(wo, woSt.workOrderGraceDays));
    if (lapse >= now) continue;
    // เลยกำหนดไปตั้งแต่ก่อนวันเริ่มนับคะแนน = งานค้างเก่า ไม่ใช่การปล่อยปละในช่วงที่นับ —
    // เดิม occurredAt = วันที่ตรวจพบ (หลังวันเริ่มนับเสมอ) งานค้างเก่าเลยโดนหักทั้งกอง
    if (woSt.scoringStartDate && lapse < woSt.scoringStartDate) continue;
    if (isBacklog(lapse, now)) continue; // ค้างมาก่อนระบบเห็น — ดู BACKLOG_DAYS

    const responsible = wo.assignedTo ?? wo.property?.caretakerId;
    if (!responsible) continue; // ไม่มีใครรับผิดชอบเลย — หักใครไม่ได้
    // ใบรอบ PM หักในหัวข้อ "ไม่ทำบำรุงรักษาตามรอบ" (คะแนนตั้งแยกจากใบงานทั่วไป · ขอแก้คะแนนไปหาคนสร้างแผน PM)
    // refId = แผน:รอบ:ใบงาน — ส่วนแรกคือแผน (lib/score-requests.ts ใช้หาคนอนุมัติ) ส่วนท้ายชี้ใบงานที่ค้าง
    const round = wo.pmRoundDate && wo.pmScheduleId ? roundDockRefId(wo.pmScheduleId, wo.pmRoundDate, wo.id) : null;
    events.push({
      orgId: wo.orgId,
      userId: responsible,
      source: "maintenance",
      category: round ? "pm_missed" : "workorder_overdue",
      // ลงเวลาที่หมดกำหนด (23:59:59 ของวันครบกำหนด) ไม่ใช่เวลาที่งานรัน — ใบที่ครบกำหนดวันตัดรอบต้องนับในรอบนั้น
      // ไม่งั้นงานรันหลังเที่ยงคืนแล้วคะแนนไปตกรอบถัดไป (ผู้ใช้ 4/11/2569)
      occurredAt: lapse,
      refType: round ? "pm_schedule" : "work_order",
      refId: round ?? workOrderDockRefId(wo, responsible),
      note: `${wo.title}${wo.property?.name ? ` · ${wo.property.name}` : ""} · ${round ? `รอบ ${fmtThaiDate(wo.pmRoundDate!)} · ` : ""}ครบกำหนด ${fmtThaiDate(wo.dueDate)}`,
    });
  }

  // ── PM ที่เลยกำหนดเกินระยะผ่อนผัน ──
  // เผื่อเวลาก่อนถือว่าปล่อยปละละเลย เพราะ generateWorkOrdersForDuePms เพิ่งสร้าง
  // ใบงานให้ตอนถึงกำหนด ควรให้เวลาทำก่อน (ตั้งค่าได้ที่ /admin/performance/settings)
  const graceDate = new Date(now);
  graceDate.setDate(graceDate.getDate() - minPmGraceDays);

  const latePms = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.pmSchedule.findMany({
      // awaitingSchedule = ครบจำนวนรอบแล้ว รอนัดวันใหม่ — ปฏิทิน/แดชบอร์ด/ตัวสร้างใบงาน
      // ไม่นับว่าค้าง มีแต่ตรงนี้ที่เคยหัก "ไม่ทำตามรอบ" ทั้งที่ไม่มีรอบให้ทำ
      where: { isActive: true, awaitingSchedule: false, nextDueDate: { lt: graceDate } },
      select: {
        id: true,
        orgId: true,
        title: true,
        nextDueDate: true,
        totalRounds: true,
        assignedTo: true,
        property: { select: { caretakerId: true, name: true } },
      },
    })
  );
  // PM แบบนับรอบ: ใบรอบมีกำหนดส่งเสมอ หักผ่าน "ใบงานเกินกำหนด" ข้างบนแล้ว · nextDueDate ของแผนคือรอบที่ยังไม่เปิด
  const roundOrgs = await loadRoundOrgs();

  // PM ที่มีใบงานเปิดอยู่และใบนั้นมีวันครบกำหนดของตัวเอง — วันของใบงานคือกำหนดจริง
  // (ผู้จัดการนัดไว้แล้ว) ถ้าเลยก็โดน "ใบงานเกินกำหนด" อยู่แล้ว ไม่หัก "ไม่ทำตามรอบ" ซ้อน
  const pmIdsWithDatedWo = new Set<string>();
  if (latePms.length > 0) {
    const ids = latePms.map((p) => p.id);
    // ทีละชุด — แผน PM ของทั้งระบบในคำสั่งเดียวเกินเพดานตัวแปรของฐานข้อมูล
    const dated = await crossOrg("cron:platform-job-resolves-org-per-row", async () => {
      const rows = [];
      for (let i = 0; i < ids.length; i += 5000) {
        const chunk = ids.slice(i, i + 5000);
        rows.push(
          ...(await prisma.workOrder.findMany({
            where: {
              status: { in: ["open", "in_progress"] },
              dueDate: { not: null },
              OR: [{ pmScheduleId: { in: chunk } }, { pmScheduleIds: { hasSome: chunk } }],
            },
            select: { pmScheduleId: true, pmScheduleIds: true },
          })),
        );
      }
      return rows;
    });
    for (const w of dated) {
      if (w.pmScheduleId) pmIdsWithDatedWo.add(w.pmScheduleId);
      for (const id of w.pmScheduleIds) pmIdsWithDatedWo.add(id);
    }
  }

  for (const pm of latePms) {
    const st = settingsByOrg.get(pm.orgId);
    if (!st || !st.enabled) continue;
    if (pmIdsWithDatedWo.has(pm.id)) continue;
    if (pmUsesRounds(roundOrgs.get(pm.orgId), pm)) continue;

    // กรองอีกชั้นด้วยระยะผ่อนผันของบริษัทนั้นจริง ๆ
    const lapse = addDays(pm.nextDueDate, st.pmGraceDays);
    if (lapse >= now) continue;
    if (st.scoringStartDate && lapse < st.scoringStartDate) continue;
    if (isBacklog(lapse, now)) continue;

    const responsible = pm.assignedTo ?? pm.property?.caretakerId;
    if (!responsible) continue;
    events.push({
      orgId: pm.orgId,
      userId: responsible,
      source: "maintenance",
      category: "pm_missed",
      occurredAt: now,
      refType: "pm_schedule",
      // รอบเป็นตัวแยก — PM ตัวเดิมค้างคนละรอบต้องหักแยกกัน
      refId: `${pm.id}:${pm.nextDueDate.toISOString().slice(0, 10)}`,
      note: `${pm.title}${pm.property?.name ? ` · ${pm.property.name}` : ""} · ครบกำหนด ${fmtThaiDate(pm.nextDueDate)}`,
    });
  }

  // ── ใบที่ปิดแล้วเลยกำหนดบันทึกค่าใช้จ่าย — หักผู้บันทึกทุกคน คนละแถว (refId มี userId เพราะ unique key ไม่มี) ──
  // ใบค้างเก่า (ปิดก่อนวันเริ่มใช้) ไม่หัก · อนุมัติเลื่อนแล้วนับจากวันใหม่ · บันทึกแล้วหลุดจากรายการเอง
  const trackingRows = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.performanceSetting.findMany({
      where: { expenseTrackFrom: { not: null } },
      select: { orgId: true, expenseTrackFrom: true, expenseTrackDays: true, expenseRecorderIds: true },
    }),
  );
  for (const row of trackingRows) {
    const st = settingsByOrg.get(row.orgId);
    const tracking: ExpenseTracking = { from: row.expenseTrackFrom, days: row.expenseTrackDays, recorderIds: row.expenseRecorderIds };
    if (!st?.enabled || !trackingActive(tracking, now) || tracking.recorderIds.length === 0) continue;
    const orders = await queryPendingExpenseOrders(row.orgId);
    const active = await workingRecorders(row.orgId, tracking.recorderIds);
    for (const wo of orders) {
      if (isExpenseBacklog(wo, tracking)) continue;
      const lapse = expenseDueAt(wo, tracking);
      if (lapse >= now) continue;
      if (st.scoringStartDate && lapse < st.scoringStartDate) continue;
      if (isBacklog(lapse, now)) continue;
      woCodes.set(wo.id, wo.code);
      for (const userId of active) {
        events.push({
          orgId: row.orgId,
          userId,
          source: "maintenance",
          category: "expense_overdue",
          // คะแนนใช้ค่าเดียวกับ "ใบงานเกินกำหนด" ไม่มีช่องตั้งแยก (ผู้ใช้ 3/11/2569 "ตั้งค่าอันเดียวกับแจ้งซ่อม")
          points: st.rulePoints.workorder_overdue,
          occurredAt: now,
          refType: "work_order_expense",
          refId: `${wo.id}:${userId}`,
          note: `${wo.code} ${wo.title} · ครบกำหนดบันทึก ${fmtThaiDate(lapse)}`,
        });
      }
    }
    // PR/PO หรือใบเบิกที่ปล่อยค้างจนเลยกำหนด ใบงานไม่ขึ้นงานผู้บันทึก — คนที่ถือต้องจบให้ได้ (ผู้ใช้ 3/11/2569 "ไม่อยากให้ค้าง")
    // หักครั้งเดียวต่อใบต่อคน · ไม่หัก CEO · ขอแก้ไขคะแนนได้เหมือนกัน
    for (const src of await stuckExpenseSources(row.orgId, now)) {
      if (!src.dockable) continue;
      const lapse = new Date(src.since.getTime() + tracking.days * DAY_MS);
      if (lapse >= now || isBacklog(lapse, now) || (st.scoringStartDate && lapse < st.scoringStartDate)) continue;
      for (const userId of src.holders) {
        events.push({
          orgId: row.orgId,
          userId,
          source: "maintenance",
          category: "expense_overdue",
          points: st.rulePoints.workorder_overdue,
          occurredAt: now,
          refType: "work_order_expense",
          refId: `${src.workOrderId}:${userId}`,
          note: `${src.text} ค้างเกิน ${tracking.days} วัน ทำให้บันทึกค่าใช้จ่ายไม่ได้`,
        });
      }
    }
  }

  // ── งาน PR/PO ที่ค้างเลยกำหนดของขั้นนั้น — หักคนรับผิดชอบเหมือนงานปกติ (ผู้ใช้ 4/12/2569 "หักเหมือนกันเลย") ──
  // เริ่มหักตั้งแต่ po_dock_from (ไม่ตั้ง = ไม่หัก) · เข้าขั้นก่อนวันนั้นไม่หักย้อนหลัง · หักครั้งเดียวต่อใบต่อขั้นต่อคน
  const poRows = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.performanceSetting.findMany({
      where: { poDockFrom: { not: null } },
      select: { orgId: true, poDockFrom: true, poDaysPending: true, poDaysApproved: true, poDaysOrdered: true },
    }),
  );
  for (const row of poRows) {
    const st = settingsByOrg.get(row.orgId);
    if (!st?.enabled || !row.poDockFrom) continue;
    const days = {
      pending: row.poDaysPending ?? DEFAULT_PO_STAGE_DAYS.pending,
      approved: row.poDaysApproved ?? DEFAULT_PO_STAGE_DAYS.approved,
      ordered: row.poDaysOrdered ?? DEFAULT_PO_STAGE_DAYS.ordered,
    };
    const from = new Date(`${row.poDockFrom.toISOString().slice(0, 10)}T00:00:00+07:00`);
    const open = await prisma.purchaseOrder.findMany({
      where: { orgId: row.orgId, status: { in: [...PO_OPEN_STATUSES] } },
      select: {
        id: true, code: true, title: true, status: true, createdAt: true, poCreatedAt: true, orderedAt: true,
        createdBy: true, poCreatedBy: true, poAssignedTo: true, receiverAssignedTo: true, orderedBy: true,
        isEmergencyPurchase: true, totalPrice: true, items: true, propertyId: true, workOrderId: true,
        stageDueOn: true,
      },
    });
    const due = open
      .map((o) => ({ o, lapse: poLapseAt(o, days), userId: poResponsibleId(o) }))
      .filter((x) => poStageHasDue(x.o.status) && x.userId && x.lapse < now && x.lapse >= from && !isBacklog(x.lapse, now) && !(st.scoringStartDate && x.lapse < st.scoringStartDate));
    if (due.length === 0) continue;
    const active = new Set(
      (await prisma.user.findMany({ where: { orgId: row.orgId, isActive: true, id: { in: [...new Set(due.map((x) => x.userId!))] } }, select: { id: true } })).map((u) => u.id),
    );
    for (const { o, lapse, userId } of due) {
      if (!active.has(userId!)) continue;
      woCodes.set(o.id, o.code);
      events.push({
        orgId: row.orgId,
        userId: userId!,
        source: "maintenance",
        category: "po_overdue",
        // คะแนนใช้ค่าเดียวกับ "ใบงานเกินกำหนด" ไม่มีช่องตั้งแยก
        points: st.rulePoints.workorder_overdue,
        occurredAt: now,
        refType: "purchase_order",
        refId: `${o.id}:${o.status}:${userId}`,
        note: `${o.code} ${o.title} · ${PO_STAGE_TEXT[o.status] ?? o.status} ครบกำหนด ${fmtThaiDate(new Date(lapse.getTime() - 86_400_000))}`,
      });
    }
  }

  // แจ้งเฉพาะที่ "เพิ่งหักรอบนี้" — cron รันทุกนาทีและส่งเหตุการณ์เดิมซ้ำทุกรอบ (unique กันหักซ้ำ)
  // ต้องเทียบกับแถวที่มีอยู่ก่อนบันทึก ไม่งั้นแจ้งซ้ำทุกนาที · ที่หักไปก่อนมีแจ้งเตือนก็ไม่แจ้งย้อนหลัง
  const fresh = await newMaintenanceDocks(events);
  const recorded = await recordPerformanceEvents(events);
  if (recorded > 0) await notifyMaintenanceDocks(fresh, settingsByOrg, woCodes);
  return { workOrders: overdue.length, pmSchedules: latePms.length, recorded, revoked };
}

/** ป้ายคะแนนในแจ้งเตือน — "−3" / "+3" */
function fmtPoints(n: number): string {
  return n < 0 ? `−${Math.abs(n)}` : `+${n}`;
}

/** เหตุการณ์ที่ยังไม่เคยบันทึก (คีย์เดียวกับ performance_event_dedupe) */
async function newMaintenanceDocks(events: PerformanceEventInput[]): Promise<PerformanceEventInput[]> {
  if (events.length === 0) return [];
  // ถามทีละชุด — refId ของทั้งระบบในคำสั่งเดียวเกินเพดานตัวแปรของฐานข้อมูลเมื่อมีใบค้างหลายหมื่นใบ
  const refIds = [...new Set(events.map((e) => e.refId!).filter(Boolean))];
  const existing = await crossOrg("cron:platform-job-resolves-org-per-row", async () => {
    const rows = [];
    for (let i = 0; i < refIds.length; i += 5000) {
      rows.push(
        ...(await prisma.performanceEvent.findMany({
          where: {
            source: "maintenance",
            category: { in: ["workorder_overdue", "pm_missed", "expense_overdue", "po_overdue"] },
            refId: { in: refIds.slice(i, i + 5000) },
          },
          select: { orgId: true, category: true, refType: true, refId: true },
        })),
      );
    }
    return rows;
  });
  const key = (e: { orgId: string; category: string; refType?: string | null; refId?: string | null }) =>
    `${e.orgId}|${e.category}|${e.refType ?? ""}|${e.refId ?? ""}`;
  const seen = new Set(existing.map(key));
  return events.filter((e) => !seen.has(key(e)));
}

/**
 * แจ้งคนที่โดนหัก (ผู้รับผิดชอบใบงาน/PM) ทันทีที่ระบบหัก — เดิมหักเงียบ ๆ ไม่มีใครรู้จนไปเปิดหน้าคะแนนเอง
 * ("ต้องแจ้งด้วยสิ ตามการได้รับมอบหมายของคนนั้นๆ") · กดแล้วเปิดใบงาน/หน้า PM
 */
async function notifyMaintenanceDocks(
  fresh: PerformanceEventInput[],
  settingsByOrg: Map<string, PerformanceSettings>,
  woCodes: Map<string, string>,
): Promise<void> {
  for (const e of fresh) {
    const pts = e.points ?? settingsByOrg.get(e.orgId)?.rulePoints[e.category];
    if (!pts) continue; // บริษัทตั้งหมวดนี้เป็น 0 = ไม่ได้หักจริง
    if (e.category === "po_overdue") {
      const poId = e.refId?.split(":")[0] ?? null;
      await notifyUser(e.orgId, e.userId, {
        title: `ระบบหักคะแนน ${fmtPoints(pts)} · งาน PR/PO ${woCodes.get(poId ?? "") ?? ""} เลยกำหนด`.replace("  ", " "),
        body: e.note ?? null,
        type: "purchase_order",
        referenceId: poId,
      });
      continue;
    }
    if (e.category === "expense_overdue") {
      const woId = e.refId?.split(":")[0] ?? null;
      await notifyUser(e.orgId, e.userId, {
        title: `ระบบหักคะแนน ${fmtPoints(pts)} · บันทึกค่าใช้จ่ายเลยกำหนด ใบงาน ${woCodes.get(woId ?? "") ?? ""}`.trim(),
        body: e.note ?? null,
        type: "work_order",
        referenceId: woId,
      });
      continue;
    }
    const isWo = e.category === "workorder_overdue";
    const roundWo = !isWo ? roundDockWorkOrderId(e.refId) : null;
    await notifyUser(e.orgId, e.userId, {
      title: isWo
        ? `ระบบหักคะแนน ${fmtPoints(pts)} · ใบงาน ${woCodes.get(workOrderIdOfDockRef(e.refId ?? "")) ?? ""} เลยกำหนด`.replace("  ", " ")
        : roundWo
          ? `ระบบหักคะแนน ${fmtPoints(pts)} · ไม่ทำบำรุงรักษาตามรอบ · ใบงาน ${woCodes.get(roundWo) ?? ""}`.trim()
          : `ระบบหักคะแนน ${fmtPoints(pts)} · ไม่ทำบำรุงรักษาตามรอบ`,
      body: e.note ?? null,
      // ใบรอบ PM กดแล้วไปใบงานที่ค้าง (ทำ/ขอเลื่อนจากตรงนั้น) ไม่ใช่หน้ารายการแผน
      type: isWo || roundWo ? "work_order" : "pm",
      referenceId: isWo ? (e.refId ? workOrderIdOfDockRef(e.refId) : null) : (roundWo ?? e.refId?.split(":")[0] ?? null),
    });
  }
}

const DAY_MS = 86_400_000;
const PO_STAGE_TEXT: Record<string, string> = { pending: "รอ Boss อนุมัติ", approved: "PO ที่ได้รับ รอเริ่มซื้อ", ordered: "กำลังดำเนินการซื้อ" };
/** referenceId ของแจ้งเตือนสรุปงานรอบันทึก — ดู maintenanceHrefFor */
const EXPENSE_TASKS_REF = "pending-tasks";
/** เตือนผู้บันทึกเมื่อเหลือไม่เกินกี่วัน */
const EXPENSE_NEAR_DAYS = 3;

/** ใบงานที่สร้างห่างกันไม่เกินนี้ โดยคนเดียวกัน บ้านเดียวกัน หัวข้อเดียวกัน = กดบันทึกซ้ำ */
const TWIN_WINDOW_MS = 2 * 60_000;

/**
 * ยกเลิกใบงานแฝด — กดบันทึกสองทีตอนเน็ตช้าได้ใบงานสองใบเหมือนกันเป๊ะ (ก่อนมีตัวกันใน
 * SaveFeedback) คนทำปิดไปใบหนึ่ง อีกใบค้าง open จนเลยกำหนดแล้วโดนหัก "ใบงานเกินกำหนด"
 * ทั้งที่งานเสร็จแล้ว ("ปิดไปแล้วแต่ใบงานซ้ำ")
 *
 * ใบที่ยัง open และมีแฝด: ถ้าแฝดปิดเสร็จแล้ว → ยกเลิกใบนี้ · ถ้าแฝดยังเปิดทั้งคู่ → เก็บใบเก่าสุด
 * ยกเลิกใบที่เหลือ — ใบที่ถูกยกเลิก คะแนนที่หักไปจะถูกคืนใน revokeInvalidMaintenanceDocks
 */
async function cancelTwinWorkOrders(): Promise<void> {
  const open = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.workOrder.findMany({
      where: { status: { in: ["open", "in_progress"] }, autoCreated: false, createdBy: { not: null } },
      select: { id: true, orgId: true, propertyId: true, title: true, createdBy: true, createdAt: true },
    })
  );
  if (open.length === 0) return;
  // ถามทีละชุดของบ้าน — รวมทั้งระบบในคำสั่งเดียวเกินเพดานตัวแปรของฐานข้อมูล (32,767) เมื่อมีหลายพันบริษัท
  // บ้านหนึ่งอยู่ในชุดเดียว แถวจึงไม่ซ้ำข้ามชุด
  const propertyIds = [...new Set(open.map((w) => w.propertyId))];
  const chunks = Array.from({ length: Math.ceil(propertyIds.length / 1000) }, (_, i) => new Set(propertyIds.slice(i * 1000, (i + 1) * 1000)));
  const siblings = (
    await crossOrg("cron:platform-job-resolves-org-per-row", async () => {
      const pages = [];
      for (const chunk of chunks) {
        pages.push(
          await prisma.workOrder.findMany({
            where: {
              status: { in: ["open", "in_progress", "completed"] },
              autoCreated: false,
              propertyId: { in: [...chunk] },
              createdBy: { in: [...new Set(open.filter((w) => chunk.has(w.propertyId)).map((w) => w.createdBy!))] },
            },
            select: { id: true, orgId: true, propertyId: true, title: true, createdBy: true, createdAt: true, status: true },
          }),
        );
      }
      return pages;
    })
  ).flat();

  const key = (w: { orgId: string; propertyId: string; title: string; createdBy: string | null }) =>
    `${w.orgId}|${w.propertyId}|${w.createdBy}|${w.title.trim().toLowerCase()}`;
  const byKey = new Map<string, typeof siblings>();
  for (const s of siblings) byKey.set(key(s), [...(byKey.get(key(s)) ?? []), s]);

  for (const wo of open) {
    const twins = (byKey.get(key(wo)) ?? []).filter(
      (s) => s.id !== wo.id && Math.abs(s.createdAt.getTime() - wo.createdAt.getTime()) <= TWIN_WINDOW_MS,
    );
    const doneTwin = twins.some((s) => s.status === "completed");
    const olderOpenTwin = twins.some(
      (s) => (s.status === "open" || s.status === "in_progress") && (s.createdAt < wo.createdAt || (s.createdAt.getTime() === wo.createdAt.getTime() && s.id < wo.id)),
    );
    if (!doneTwin && !olderOpenTwin) continue;
    await prisma.workOrder.updateMany({
      where: { orgId: wo.orgId, id: wo.id, status: { in: ["open", "in_progress"] } },
      data: {
        status: "cancelled",
        completionNotes: "ยกเลิกอัตโนมัติ — ใบงานซ้ำ (บันทึกซ้ำ) มีอีกใบที่เหมือนกันอยู่แล้ว",
      },
    });
    // ใบที่ยกเลิกไปแล้วต้องไม่ถูกนับเป็นแฝดที่ "ยังเปิด" ของใบถัดไปในรอบเดียวกัน
    const self = siblings.find((s) => s.id === wo.id);
    if (self) self.status = "cancelled";
  }
}

/**
 * คืนคะแนนงานซ่อมที่หักไปแล้วแต่ไม่ถูกต้องอีกต่อไป — เดิมหักแล้วไม่เคยคืนเลย
 * (ต่างจากรายงาน/ลงเวลาที่คืนเองได้) ยกเลิก/ลบใบงาน ย้ายคน เลื่อนกำหนด ก็ยังค้าง
 * เป็นคะแนนติดลบตลอด ("ตัดคะแนนเละเทะ ทั้งที่เค้าเคลียแล้ว")
 *
 * ลบเฉพาะรายการที่ระบบหักเอง (createdBy = null) ไม่แตะที่หัวหน้ากดหักเอง
 * ทุกเงื่อนไขตรงข้ามกับเงื่อนไขการหักด้านบน — ถ้ายังเข้าเกณฑ์หัก (เช่นย้ายคนแล้ว
 * แต่งานยังค้าง) รอบหักถัดไปจะหักคนที่รับผิดชอบตอนนี้แทน ไม่มีการคืน-หักวนไปมา
 *
 *   ใบงานเกินกำหนด  ใบงานถูกลบ/ยกเลิก · กำหนดส่งถูกเลื่อนไปหลังวันที่โดนหัก ·
 *                  ปิดงานทันกำหนด · เลยกำหนดตั้งแต่ก่อนวันเริ่มนับคะแนน ·
 *                  งานยังค้างแต่ย้ายไปคนอื่นแล้ว
 *   ไม่ทำตามรอบ     แผน PM ถูกลบ/ปิดใช้งาน · รอบนั้นเลยกำหนดตั้งแต่ก่อนวันเริ่มนับ ·
 *                  PM อยู่ในสถานะรอนัดรอบใหม่ · รอบยังค้างแต่ย้ายไปคนอื่นแล้ว ·
 *                  ซ้อนกับ "ใบงานเกินกำหนด" ของใบงานที่ผูก PM เดียวกันในรอบนั้น
 */
async function revokeInvalidMaintenanceDocks(
  settingsByOrg: Map<string, PerformanceSettings>,
): Promise<number> {
  const docks = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.performanceEvent.findMany({
      where: {
        source: "maintenance",
        category: { in: ["workorder_overdue", "pm_missed"] },
        createdBy: null,
      },
      select: {
        id: true, orgId: true, userId: true, category: true, refId: true, occurredAt: true, points: true, note: true,
      },
    }),
  );
  if (docks.length === 0) return 0;

  const woIds = [
    ...docks.filter((d) => d.category === "workorder_overdue" && d.refId).map((d) => workOrderIdOfDockRef(d.refId!)),
    ...docks.map((d) => (d.category === "pm_missed" ? roundDockWorkOrderId(d.refId) : null)).filter((x): x is string => !!x),
  ];
  const pmIds = [
    ...new Set(docks.filter((d) => d.category === "pm_missed" && d.refId).map((d) => d.refId!.split(":")[0]!)),
  ];

  const [wos, pms, linkedWos] = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    Promise.all([
      prisma.workOrder.findMany({
        where: { id: { in: woIds } },
        select: {
          id: true, status: true, dueDate: true, completedAt: true, assignedTo: true, groupMemberIds: true, memberDueDates: true, removedMemberIds: true, pmRoundDate: true, pmScheduleId: true, overdueScore: true, isPrivate: true,
          property: { select: { caretakerId: true } },
        },
      }),
      prisma.pmSchedule.findMany({
        where: { id: { in: pmIds } },
        select: {
          id: true, isActive: true, awaitingSchedule: true, nextDueDate: true, assignedTo: true,
          property: { select: { caretakerId: true } },
        },
      }),
      // ทีละชุดเช่นกัน — ใบเดียวอาจผูกหลายแผนที่อยู่คนละชุด จึงตัดซ้ำด้วย id
      (async () => {
        const byId = new Map<string, { id: string; createdAt: Date; completedAt: Date | null; pmScheduleId: string | null; pmScheduleIds: string[] }>();
        for (let i = 0; i < pmIds.length; i += 5000) {
          const chunk = pmIds.slice(i, i + 5000);
          const rows = await prisma.workOrder.findMany({
            where: { OR: [{ pmScheduleId: { in: chunk } }, { pmScheduleIds: { hasSome: chunk } }] },
            select: { id: true, createdAt: true, completedAt: true, pmScheduleId: true, pmScheduleIds: true },
          });
          for (const row of rows) byId.set(row.id, row);
        }
        return [...byId.values()];
      })(),
    ]),
  );
  const woById = new Map(wos.map((w) => [w.id, w]));
  const pmById = new Map(pms.map((p) => [p.id, p]));
  const woDockedBy = new Map(
    docks.filter((d) => d.category === "workorder_overdue" && d.refId).map((d) => [workOrderIdOfDockRef(d.refId!), d.userId]),
  );

  const toRevoke: string[] = [];
  const revokedDocks: { dock: (typeof docks)[number]; reason: string }[] = [];
  for (const d of docks) {
    const st = settingsByOrg.get(d.orgId);
    if (!st || !st.enabled || !d.refId) continue;

    let reason: string | null;
    const roundWoId = d.category === "pm_missed" ? roundDockWorkOrderId(d.refId) : null;
    if (d.category === "workorder_overdue") {
      const wo = woById.get(workOrderIdOfDockRef(d.refId));
      // ใบรอบ PM หักในหัวข้อ "ไม่ทำบำรุงรักษาตามรอบ" แล้ว — "ใบงานเกินกำหนด" ของใบเดียวกัน (ถ้ามีจากก่อนเปลี่ยน) ต้องคืน
      // รูปแบบ refId ต้องตรงกับใบตอนนี้ (ใบ:คน = กลุ่ม) ไม่งั้นรอบถัดไปหักซ้ำด้วยรูปแบบใหม่ — คืนแล้วให้หักใหม่แถวเดียว
      const groupRefMismatch = !!wo && d.refId.includes(":") !== wo.groupMemberIds.length > 0 && !wo.removedMemberIds.includes(d.userId);
      reason = groupRefMismatch
        ? "เปลี่ยนสมาชิกกลุ่มของใบงาน"
        : wo?.pmRoundDate && wo.pmScheduleId
        ? "ใบรอบ PM หักในหัวข้อไม่ทำบำรุงรักษาตามรอบแทน"
        : workOrderDockRevokeReason(
            d,
            wo && { ...wo, dueDate: memberDueAt(wo, d.userId), caretakerId: wo.property?.caretakerId ?? null },
            st,
          );
    } else if (roundWoId) {
      // ใบรอบ PM — กติกาเดียวกับใบงานเกินกำหนด (ไม่มีผ่อนผัน · CEO ยกเว้น/หักไว้ · เลื่อน/ปิดทัน/ย้ายคน)
      const wo = woById.get(roundWoId);
      // รูปแบบต้องตรงกับใบตอนนี้ (…:คน = กลุ่ม) ไม่งั้นแก้ทีมแล้วหักซ้ำอีกรูปแบบ
      const groupRefMismatch = !!wo && (d.refId.split(":").length === 4) !== wo.groupMemberIds.length > 0 && !wo.removedMemberIds.includes(d.userId);
      reason = groupRefMismatch
        ? "เปลี่ยนสมาชิกกลุ่มของใบงาน"
        : workOrderDockRevokeReason(
            d,
            wo && { ...wo, dueDate: memberDueAt(wo, d.userId), caretakerId: wo.property?.caretakerId ?? null },
            st,
          );
    } else {
      const pm = pmById.get(d.refId.split(":")[0]!);
      reason = pmDockRevokeReason(
        { ...d, refId: d.refId },
        pm && { ...pm, caretakerId: pm.property?.caretakerId ?? null },
        linkedWos,
        woDockedBy,
        st,
      );
    }
    if (reason) {
      toRevoke.push(d.id);
      revokedDocks.push({ dock: d, reason });
    }
  }

  if (toRevoke.length === 0) return 0;
  // ลบและค้นทีละชุด — คืนคะแนนหลายหมื่นแถวในคำสั่งเดียวเกินเพดานตัวแปรของฐานข้อมูล
  let removed = 0;
  for (let i = 0; i < toRevoke.length; i += 5000) {
    const batch = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
      prisma.performanceEvent.deleteMany({ where: { id: { in: toRevoke.slice(i, i + 5000) }, createdBy: null } }),
    );
    removed += batch.count;
  }

  // การหักที่เคยคืนไปแล้วด้วยคำขอแก้คะแนน (<refType>_undo) — ของเดิมหายแล้ว การคืนต้องหายตาม
  // ไม่งั้นได้ +คะแนนเกิน (คืนสองรอบ) · คนนั้นได้คะแนนคืนไปแล้วตั้งแต่ตอนอนุมัติ จึงไม่ต้องแจ้ง "คืนคะแนน" ซ้ำ
  const undoRefType = (category: string) => (category === "workorder_overdue" ? "work_order_undo" : "pm_schedule_undo");
  const undone = await crossOrg("cron:platform-job-resolves-org-per-row", async () => {
    const rows = [];
    for (let i = 0; i < revokedDocks.length; i += 1000) {
      rows.push(
        ...(await prisma.performanceEvent.findMany({
          where: {
            OR: revokedDocks.slice(i, i + 1000).map(({ dock: d }) => ({
              orgId: d.orgId, source: "maintenance", category: d.category, refType: undoRefType(d.category), refId: d.refId,
            })),
          },
          select: { id: true, orgId: true, category: true, refId: true },
        })),
      );
    }
    return rows;
  });
  for (let i = 0; i < undone.length; i += 5000) {
    await crossOrg("cron:platform-job-resolves-org-per-row", () =>
      prisma.performanceEvent.deleteMany({ where: { id: { in: undone.slice(i, i + 5000).map((u) => u.id) } } }),
    );
  }
  const undoneKey = new Set(undone.map((u) => `${u.orgId}|${u.category}|${u.refId}`));
  const byOrg = new Map<string, { category: string; refId: string }[]>();
  for (const { dock: d } of revokedDocks) {
    if (!d.refId) continue;
    const list = byOrg.get(d.orgId) ?? [];
    list.push({ category: d.category, refId: d.refId });
    byOrg.set(d.orgId, list);
  }
  for (const [orgId, refs] of byOrg) {
    await closePendingScoreRequests(orgId, refs, "ระบบคืนคะแนนให้แล้ว (เลื่อนกำหนด / ยกเลิกใบงาน / ย้ายผู้รับผิดชอบ)");
  }

  // แจ้งคนที่ได้คะแนนคืนด้วย — คู่กับแจ้งตอนโดนหัก ไม่งั้นคะแนนกลับมาเองแล้วงงว่ามาจากไหน
  for (const { dock: d, reason } of revokedDocks) {
    const pts = -Number(d.points);
    if (!pts) continue;
    if (undoneKey.has(`${d.orgId}|${d.category}|${d.refId}`)) continue;
    const isWo = d.category === "workorder_overdue";
    // ต้นเรื่องถูกลบไปแล้ว — ไม่ใส่ลิงก์ ไม่งั้นกดแล้วเจอหน้าไม่พบ
    const gone = reason === "ใบงานถูกลบ" || reason === "แผน PM ถูกลบ";
    await notifyUser(d.orgId, d.userId, {
      title: `คืนคะแนน ${fmtPoints(pts)} · ${ceoText(reason, await ceoTitle(d.orgId))}`,
      body: d.note ?? null,
      type: isWo ? "work_order" : "pm",
      referenceId: gone ? null : isWo ? (d.refId ? workOrderIdOfDockRef(d.refId) : null) : (d.refId?.split(":")[0] ?? null),
    });
  }
  return removed;
}

/**
 * เตือนใบสั่งซื้อใกล้ครบกำหนด (ผู้ใช้ 7/12/2569 "ครบวงจรแบบงาน") — วันก่อนครบ/วันครบ ครั้งเดียวต่อขั้นต่อวันกำหนด
 * รันกับ task work-orders (08:00) · เฉพาะบริษัทที่เปิดหักคะแนน PR/PO · เข้าขั้นก่อนวันเริ่มหักไม่เตือน (ไม่หักอยู่แล้ว)
 * เลื่อนกำหนดแล้ว = วันใหม่ เตือนใหม่ · remindedKey กันส่งซ้ำ
 */
export async function remindPoDueSoon(now = new Date()): Promise<{ poReminded: number }> {
  let sent = 0;
  const rows = await crossOrg("cron:platform-job-resolves-org-per-row", () =>
    prisma.performanceSetting.findMany({
      where: { poDockFrom: { not: null } },
      select: { orgId: true, poDockFrom: true, poDaysPending: true, poDaysApproved: true, poDaysOrdered: true },
    }),
  );
  const today = bangkokDayOf(now);
  const tomorrow = bangkokDayOf(new Date(now.getTime() + 86_400_000));
  for (const row of rows) {
    if (!row.poDockFrom) continue;
    const days = {
      pending: row.poDaysPending ?? DEFAULT_PO_STAGE_DAYS.pending,
      approved: row.poDaysApproved ?? DEFAULT_PO_STAGE_DAYS.approved,
      ordered: row.poDaysOrdered ?? DEFAULT_PO_STAGE_DAYS.ordered,
    };
    const from = new Date(`${row.poDockFrom.toISOString().slice(0, 10)}T00:00:00+07:00`);
    const open = await prisma.purchaseOrder.findMany({
      where: { orgId: row.orgId, status: { in: [...PO_OPEN_STATUSES] } },
      select: {
        id: true, code: true, title: true, status: true, createdAt: true, poCreatedAt: true, orderedAt: true,
        createdBy: true, poCreatedBy: true, poAssignedTo: true, receiverAssignedTo: true, orderedBy: true,
        isEmergencyPurchase: true, totalPrice: true, items: true, propertyId: true, workOrderId: true,
        stageDueOn: true, remindedKey: true,
      },
    });
    for (const o of open) {
      const userId = poResponsibleId(o);
      if (!userId || !poStageHasDue(o.status)) continue;
      const dueDay = bangkokDayOf(poDueAt(o, days));
      if (dueDay !== today && dueDay !== tomorrow) continue;
      if (poLapseAt(o, days) < from) continue;
      const key = `${o.status}:${dueDay}`;
      if (o.remindedKey === key) continue;
      // จองก่อนส่ง — สองรอบซ้อนกันไม่ส่งซ้ำ
      const claimed = await prisma.purchaseOrder.updateMany({
        where: { orgId: row.orgId, id: o.id, status: o.status, OR: [{ remindedKey: null }, { remindedKey: { not: key } }] },
        data: { remindedKey: key },
      });
      if (claimed.count === 0) continue;
      const when = dueDay === today ? "วันนี้" : "พรุ่งนี้";
      const title = `⏰ ใบสั่งซื้อครบกำหนด${when}: ${o.code} ${o.title}`;
      const body = `${PO_STAGE_TEXT[o.status] ?? o.status} · ครบ ${fmtThaiDate(new Date(`${dueDay}T12:00:00+07:00`))} · ทำไม่ทันกด "ขอเลื่อนกำหนดส่ง" ในใบได้`;
      await notifyUser(row.orgId, userId, { title, body, type: "purchase_order", referenceId: o.id, line: `${title}
${body}` });
      sent++;
    }
  }
  return { poReminded: sent };
}
