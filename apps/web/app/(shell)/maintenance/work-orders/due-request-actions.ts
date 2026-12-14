"use server";

import { revalidatePath } from "next/cache";
import { Prisma, prisma } from "@smartboss/database";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { getWorkOrder, updateWorkOrder, addWorkOrderComment, workOrderOwnerId } from "@/modules/maintenance/data/work-orders";
import { workOrderAccess, canSeeWorkOrder } from "@/modules/maintenance/data/work-order-access";
import { deleteActionNotifications, notifyActorName, notifyUser, notifyUsers, resolveActionNotifications } from "@/modules/maintenance/data/notify";
import { createDueRequest, decideDueRequest, getDueRequest, listDueRequests, pendingDueRequest } from "@/modules/maintenance/data/work-order-due-requests";
import { logActivity } from "@/modules/maintenance/data/activity";
import { fmtThaiDate } from "@/modules/maintenance/lib/format";
import { canDecideDueRequest, canEditDueDate, mustRequestDueChange } from "@/modules/maintenance/lib/due-request-access";
import { dueBossIds, isDueBoss } from "@/modules/maintenance/data/due-boss";
import { isWorkOrderMember, memberDueAt, workOrderMemberIds } from "@/modules/maintenance/lib/work-order-members";
import { isPastDay } from "@/modules/maintenance/lib/no-past-date";

import { ceoTitle } from "@/lib/ceo-title";
import { postWorkOrderDueRequestCards } from "@/modules/chat/data/approval-cards";
/**
 * ขอเลื่อนกำหนดส่งใบงาน — แบบเดียวกับงานบนบอร์ดงาน (ผู้ใช้ขอ 17/10/2569)
 *   ขอได้:     ผู้รับผิดชอบใบงาน · ใบงานยังไม่เสร็จ/ไม่ยกเลิก · มีกำหนดส่ง · ขอได้แค่ "เลื่อนออกไป"
 *   อนุมัติได้: CEO (สิทธิ์ดูข้อมูลทั้งบริษัท) หรือคนเปิดใบงาน — ที่ไม่ใช่คนขอเอง
 *   อนุมัติ = แก้กำหนดส่งของใบงานทันที + บันทึกในความคิดเห็น (log) + แจ้งคนขอ
 */

/** YYYY-MM-DD → สิ้นวันเวลาไทย — เหมือน parseDueDate ใน actions.ts (cron เทียบ < ตรง ๆ) */
function endOfDayBkk(v: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T23:59:59.999+07:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}
const ymdBkk = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);

/** หัวข้อแจ้งเตือนคำขอ (ใช้หาแถวที่ต้องเคลียร์เมื่อคำขอจบ) — ต้องตรงกับ title ใน requestDueDateAction */
const PENDING_TITLE = "ขอเลื่อนกำหนดส่งใบงาน รออนุมัติ";

type Session = Awaited<ReturnType<typeof requireOrg>>;

/** ใบกลุ่ม: " (ทั้งกลุ่ม N คน)" / " (ให้ ก, ข)" / "" (คนเดียว) — ข้อความเดียวกับงานบนบอร์ดงาน */
async function whoText(ids: string[], memberCount: number): Promise<string> {
  if (ids.length <= 1) return "";
  if (ids.length === memberCount) return ` (ทั้งกลุ่ม ${ids.length} คน)`;
  const names = await Promise.all(ids.map(async (id) => (await notifyActorName(id)) ?? "?"));
  return ` (ให้ ${names.join(", ")})`;
}
type Wo = NonNullable<Awaited<ReturnType<typeof getWorkOrder>>>;

function log(s: Session, wo: Wo, summary: string, detail?: Record<string, unknown>) {
  return logActivity(s.orgId, {
    userId: s.userId,
    entity: "work_order",
    entityId: wo.id,
    entityCode: wo.code,
    action: "update",
    summary: `${summary} ${wo.code ?? ""} "${wo.title}"`.replace(/\s+/g, " ").trim(),
    detail,
  });
}

function refresh(id: string) {
  revalidatePath(`/maintenance/work-orders/${id}`);
  revalidatePath("/maintenance/work-orders");
}

/** ใบกลุ่ม: forUserIds = ขอเลื่อนให้ใครบ้าง (ไม่ส่ง = เฉพาะตัวเอง) — แบบงานกลุ่มบนบอร์ดงาน (ผู้ใช้ 10/11/2569 "ให้เหมือนของ task") */
export async function requestDueDateAction(workOrderId: string, newDate: string, reason: string, forUserIds?: string[]): Promise<{ error?: string }> {
  const s = await requireOrg();
  const wo = await getWorkOrder(s.orgId, workOrderId);
  if (!wo || !canSeeWorkOrder(await workOrderAccess(s), wo)) return { error: "ไม่พบใบงาน" };
  if (!isWorkOrderMember(wo, s.userId)) return { error: "ขอเลื่อนได้เฉพาะผู้รับผิดชอบใบงาน" };
  // คนเปิดใบ (ใบ PM อัตโนมัติ = คนสร้างแผน) — ใช้ทั้งตรวจสิทธิ์และหาคนอนุมัติ
  const ownerId = await workOrderOwnerId(s.orgId, wo);
  if (canEditDueDate({ userId: s.userId, viewAll: await isDueBoss(s) }, { createdBy: ownerId }) && !mustRequestDueChange(s, { createdBy: ownerId }, true)) return { error: "คุณแก้กำหนดส่งเองได้เลย ไม่ต้องขอเลื่อน" };
  if (wo.status === "completed" || wo.status === "cancelled") return { error: "ใบงานนี้ปิดแล้ว" };
  // ใบกลุ่ม: ขอเลื่อนวันของตัวเอง คนอื่นในกลุ่มไม่เกี่ยว (ผู้ใช้ 5/11/2569 "กลุ่มเช็คให้รอบคอบ")
  const ownDue = memberDueAt(wo, s.userId);
  if (!ownDue) return { error: "ใบงานนี้ไม่มีกำหนดส่ง" };
  const isGroup = wo.groupMemberIds.length > 0;
  const d = endOfDayBkk(newDate);
  if (!d) return { error: "วันที่ไม่ถูกต้อง" };
  if (ymdBkk(d) <= ymdBkk(ownDue)) return { error: "วันใหม่ต้องหลังกำหนดส่งเดิม" };
  const why = reason.trim();
  if (!why) return { error: "ใส่เหตุผลที่ต้องเลื่อน" };

  // ขอใหม่แทนคำขอที่ค้างอยู่ ⇒ ลบ "รออนุมัติ" ของคำขอเก่าออกก่อน ไม่งั้นผู้อนุมัติเห็นสองอัน
  const members = workOrderMemberIds(wo);
  const forIds = isGroup && forUserIds?.length ? [...new Set(forUserIds)].filter((id) => members.includes(id)) : [];
  const forText = await whoText(forIds, members.length);
  const forOthers = forIds.length > 1 || (forIds.length === 1 && forIds[0] !== s.userId);
  const replaced = await pendingDueRequest(s.orgId, workOrderId, isGroup ? s.userId : undefined);
  const created = await createDueRequest(s.orgId, { workOrderId, requestedBy: s.userId, previousDate: ownDue, newDate: d, reason: why, ...(forOthers ? { forUserIds: forIds } : {}) }, isGroup);
  // ใบกลุ่มอาจมีคำขอของคนอื่นค้าง แจ้งเตือนแยกต่อคำขอไม่ได้ จึงปล่อยไว้จนไม่เหลือคำขอ
  if (replaced && !isGroup) await deleteActionNotifications(wo.id, "work_order", [PENDING_TITLE], replaced.createdAt);
  await addWorkOrderComment(s.orgId, workOrderId, s.userId, `ขอเลื่อนกำหนดส่ง${forText} ${fmtThaiDate(ownDue)} → ${fmtThaiDate(d)} · ${why}`, null, { kind: "log" });
  await log(s, wo, `ขอเลื่อนกำหนดส่ง${forText} ${fmtThaiDate(ownDue)} → ${fmtThaiDate(d)} ของ`, { reason: why });

  // แจ้งคนเปิดใบงาน (อนุมัติเองได้) — CEO/ผู้ดูทั้งบริษัทได้แจ้งเตือนเฉพาะเมื่อไม่มีคนอื่นอนุมัติ: คนเปิดใบคือคนขอเอง
  // ใบไม่มีคนเปิด หรือคนเปิดปิดบัญชีไปแล้ว (เดิมแจ้ง CEO ทุกใบ ผู้ใช้ขอตัด 21/10/2569 "ไม่เกี่ยวกับ CEO ทำไมยังแจ้ง")
  // CEO ยังเข้าไปอนุมัติเองได้เหมือนเดิม (canDecideDueRequest ไม่เปลี่ยน)
  // ใบ PM อัตโนมัติ: คนเปิด = คนสร้างแผน PM (workOrderOwnerId) ไม่ใช่ CEO ทุกใบ
  const opener =
    ownerId && ownerId !== s.userId
      ? await prisma.user.findFirst({ where: { orgId: s.orgId, id: ownerId, isActive: true }, select: { id: true } })
      : null;
  const approvers = new Set<string>(opener ? [opener.id] : await dueBossIds(s.orgId));
  approvers.delete(s.userId);
  // การ์ดในห้อง "คำขออนุมัติ" ของคนเดียวกับที่ได้กระดิ่ง (ผู้ใช้ 18/11/2569) — ไม่เด้งซ้ำ ไม่ throw
  await postWorkOrderDueRequestCards(s.orgId, { requestId: created.id, approverIds: [...approvers] });
  const who = (await notifyActorName(s.userId)) ?? "ผู้รับผิดชอบ";
  await notifyUsers(s.orgId, [...approvers], {
    title: `${who} · ⏰ ขอเลื่อนกำหนดส่งใบงาน รออนุมัติ`,
    body: `${wo.title}${forText} · ${fmtThaiDate(ownDue)} → ${fmtThaiDate(d)} · ${why}`,
    type: "work_order",
    referenceId: wo.id,
    line: `⏰ ขอเลื่อนกำหนดส่งใบงาน (รออนุมัติ)${forText}\n📝 ${wo.title}\n📅 ${fmtThaiDate(ownDue)} → ${fmtThaiDate(d)}\n💬 ${why}\n👤 ${who}`,
  });
  refresh(workOrderId);
  return {};
}

export async function cancelDueRequestAction(requestId: string): Promise<{ error?: string }> {
  const s = await requireOrg();
  const r = await getDueRequest(s.orgId, requestId);
  if (!r || r.status !== "pending") return { error: "ไม่พบคำขอที่รออนุมัติ" };
  if (r.requestedBy !== s.userId) return { error: "ยกเลิกได้เฉพาะคนขอ" };
  const wo = await getWorkOrder(s.orgId, r.workOrderId);
  if (!wo) return { error: "ไม่พบใบงาน" };
  await decideDueRequest(s.orgId, requestId, { status: "cancelled", decidedBy: s.userId });
  // คนขอถอนคำขอเอง ⇒ ลบแจ้งเตือน "รออนุมัติ" ของคำขอนี้ออกจากกระดิ่งผู้อนุมัติทุกคน (ไม่ใช่แค่ทำว่าอ่านแล้ว)
  if (wo.groupMemberIds.length === 0 || !(await pendingDueRequest(s.orgId, wo.id))) {
    await deleteActionNotifications(wo.id, "work_order", [PENDING_TITLE], r.createdAt);
  }
  await addWorkOrderComment(s.orgId, wo.id, s.userId, "ยกเลิกคำขอเลื่อนกำหนดส่ง", null, { kind: "log" });
  await log(s, wo, "ยกเลิกคำขอเลื่อนกำหนดส่งของ");
  refresh(wo.id);
  return {};
}

/** ใบกลุ่ม: applyTo = คนที่จะเลื่อนจริง (ไม่ส่ง = ตามที่ขอ · คำขอเก่า = คนขอคนเดียว) */
export async function decideDueRequestAction(requestId: string, approve: boolean, note: string, applyTo?: string[]): Promise<{ error?: string }> {
  const s = await requireOrg();
  const r = await getDueRequest(s.orgId, requestId);
  if (!r || r.status !== "pending") return { error: "คำขอนี้ถูกตัดสินไปแล้ว" };
  const wo = await getWorkOrder(s.orgId, r.workOrderId);
  if (!wo || !canSeeWorkOrder(await workOrderAccess(s), wo)) return { error: "ไม่พบใบงาน" };
  if (!canDecideDueRequest({ userId: s.userId, viewAll: await isDueBoss(s) }, { createdBy: await workOrderOwnerId(s.orgId, wo) }, r.requestedBy)) return { error: "ไม่มีสิทธิ์อนุมัติคำขอนี้" };
  const memo = note.trim() || null;
  // ไม่อนุมัติต้องบอกเหตุผล (ผู้ใช้ 2/11/2569) — อนุมัติไม่บังคับ
  if (!approve && !memo) return { error: "ใส่เหตุผลที่ไม่อนุมัติ" };

  const ok = await decideDueRequest(s.orgId, requestId, { status: approve ? "approved" : "rejected", decidedBy: s.userId, decisionNote: memo });
  if (!ok) return { error: "คำขอนี้ถูกตัดสินไปแล้ว" };
  // คนหนึ่งอนุมัติ/ไม่อนุมัติแล้ว ⇒ "รออนุมัติ" ที่ผู้อนุมัติคนอื่นจะไม่ขึ้นแล้ว (ผู้ใช้ขอ 18/10/2569)
  const isGroup = wo.groupMemberIds.length > 0;
  if (!isGroup || !(await pendingDueRequest(s.orgId, wo.id))) await resolveActionNotifications(wo.id, "work_order", [PENDING_TITLE]);
  // ใบกลุ่ม: เลื่อนเฉพาะคนที่ขอให้ (ทั้งกลุ่ม/บางคน/ตัวเอง) — คนที่ไม่อยู่ในคำขอยังใช้วันเดิม ไม่รอดหักไปด้วย
  // ใครมีวันที่ช้ากว่าวันที่ขออยู่แล้ว ไม่ดึงเข้ามา (เลื่อนออกอย่างเดียว เหมือนงานบนบอร์ดงาน)
  const requesterDue = memberDueAt(wo, r.requestedBy);
  const members = workOrderMemberIds(wo);
  const targets = isGroup
    ? (applyTo?.length ? applyTo : r.forUserIds?.length ? r.forUserIds : [r.requestedBy]).filter((id) => members.includes(id))
    : [];
  const moved: string[] = [];
  if (approve && isGroup) {
    const ownDues = { ...((wo.memberDueDates ?? {}) as Record<string, string>) };
    const day = ymdBkk(r.newDate);
    for (const id of targets) {
      const cur = memberDueAt(wo, id);
      if (cur && ymdBkk(cur) >= day) continue;
      ownDues[id] = day;
      moved.push(id);
    }
    if (moved.length > 0) await prisma.workOrder.update({ where: { id: wo.id }, data: { memberDueDates: ownDues } });
  } else if (approve) {
    await updateWorkOrder(s.orgId, wo.id, { dueDate: r.newDate });
  }

  const text = approve
    ? `อนุมัติเลื่อนกำหนดส่ง${isGroup ? (await whoText(moved, members.length)) || ` ของ ${(await notifyActorName(moved[0] ?? r.requestedBy)) ?? ""}` : ""} ${fmtThaiDate(requesterDue)} → ${fmtThaiDate(r.newDate)}${memo ? ` · ${memo}` : ""}`
    : `ไม่อนุมัติเลื่อนกำหนดส่ง (ขอ ${fmtThaiDate(r.newDate)})${memo ? ` · ${memo}` : ""}`;
  await addWorkOrderComment(s.orgId, wo.id, s.userId, text, null, { kind: "log" });
  await log(s, wo, `${text} ของ`);

  const who = (await notifyActorName(s.userId)) ?? "ผู้อนุมัติ";
  await notifyUser(s.orgId, r.requestedBy, {
    title: approve ? `${who} · ✅ อนุมัติเลื่อนกำหนดส่งใบงาน` : `${who} · ❌ ไม่อนุมัติเลื่อนกำหนดส่งใบงาน`,
    body: `${wo.title} · ${approve ? `กำหนดส่งใหม่ ${fmtThaiDate(r.newDate)}` : `ยังเป็น ${fmtThaiDate(requesterDue)}`}${memo ? ` · ${memo}` : ""}`,
    type: "work_order",
    referenceId: wo.id,
    line: `${approve ? "✅ อนุมัติ" : "❌ ไม่อนุมัติ"}เลื่อนกำหนดส่งใบงาน\n📝 ${wo.title}\n📅 ${approve ? `กำหนดส่งใหม่ ${fmtThaiDate(r.newDate)}` : `ยังเป็น ${fmtThaiDate(requesterDue)}`}${memo ? `\n💬 ${memo}` : ""}`,
  });
  // คนอื่นในกลุ่มที่ถูกเลื่อนไปด้วย (ไม่ใช่คนขอ) — แจ้งว่าวันส่งของตัวเองเปลี่ยน
  const others = moved.filter((id) => id !== r.requestedBy && id !== s.userId);
  if (approve && others.length > 0) {
    await notifyUsers(s.orgId, others, {
      title: `${who} · 📅 ปรับกำหนดส่งของคุณในใบงาน`,
      body: `${wo.title} · กำหนดส่งใหม่ ${fmtThaiDate(r.newDate)}`,
      type: "work_order",
      referenceId: wo.id,
      line: `📅 ปรับกำหนดส่งของคุณในใบงาน\n📝 ${wo.title}\n📅 กำหนดส่งใหม่ ${fmtThaiDate(r.newDate)}\n👤 ${who}`,
    });
  }
  refresh(wo.id);
  return {};
}

/**
 * แก้กำหนดส่งตรง ๆ — CEO / คนเปิดใบงาน (ผู้ใช้ขอ 19/10/2569) ไม่ต้องขออนุมัติ
 *   เลื่อนออกหรือเลื่อนเข้าได้ แต่ไม่ก่อนวันนี้ (เวลาไทย) · ใบงานต้องยังไม่ปิด
 *   มีคำขอเลื่อนค้างอยู่ ⇒ ปิดคำขอนั้นไปด้วย (กำหนดส่งถูกตั้งใหม่แล้ว)
 *   บันทึกในความคิดเห็น (log) + แจ้งผู้รับผิดชอบ
 */
/**
 * ใบกลุ่ม (ผู้ใช้ 10/11/2569 "ให้เหมือนของ task"): targets ไม่ส่ง/ครบทุกคน = ทั้งกลุ่ม ทุกคนได้วันนี้ (ล้างวันรายคน)
 * · ส่งบางคน = ตั้งวันของคนนั้น ๆ คนอื่นคงเดิม · ใบเดี่ยวเหมือนเดิมทุกอย่าง
 */
export async function editDueDateAction(workOrderId: string, newDate: string, reason: string, targets?: string[]): Promise<{ error?: string }> {
  const ceo = await ceoTitle();
  const s = await requireOrg();
  const wo = await getWorkOrder(s.orgId, workOrderId);
  if (!wo || !canSeeWorkOrder(await workOrderAccess(s), wo)) return { error: "ไม่พบใบงาน" };
  // สิทธิ์ชั่วคราวใช้กับใบ PM เท่านั้น ปุ่มในใบงานไม่ได้เปิดให้ ใช้ผ่านการแก้วันที่ในแผน
  const movesPm = !!wo.pmScheduleId && hasPermission(s, MAINT_PERMS.pmMoveRounds);
  const editOwnerId = await workOrderOwnerId(s.orgId, wo);
  if (!canEditDueDate({ userId: s.userId, viewAll: (await isDueBoss(s)) || movesPm }, { createdBy: editOwnerId })) return { error: `แก้กำหนดส่งได้เฉพาะ ${ceo} หรือคนเปิดใบงาน` };
  if (!movesPm && mustRequestDueChange(s, { createdBy: editOwnerId }, isWorkOrderMember(wo, s.userId))) return { error: "ใบงานนี้คนอื่นเปิดให้คุณ — กด \"ขอเลื่อนกำหนดส่ง\" ไปหาคนเปิดใบแทน" };
  if (wo.status === "completed" || wo.status === "cancelled") return { error: "ใบงานนี้ปิดแล้ว" };
  const d = endOfDayBkk(newDate);
  if (!d) return { error: "วันที่ไม่ถูกต้อง" };
  if (isPastDay(newDate)) return { error: "กำหนดส่งต้องไม่ก่อนวันนี้" };
  const isGroup = wo.groupMemberIds.length > 0;
  const members = workOrderMemberIds(wo);
  const picked = isGroup && targets?.length ? [...new Set(targets)].filter((id) => members.includes(id)) : [];
  const someOnly = picked.length > 0 && picked.length < members.length;
  const ownDues = (wo.memberDueDates ?? {}) as Record<string, string>;
  const hasOwnDues = Object.keys(ownDues).length > 0;
  if (!someOnly && wo.dueDate && ymdBkk(d) === ymdBkk(wo.dueDate) && !(isGroup && hasOwnDues)) return {};
  const why = reason.trim();

  let range: string;
  if (someOnly) {
    // เลือกคน: ตั้งวันของคนนั้น ๆ — กำหนดส่งของใบไม่เปลี่ยน
    const day = ymdBkk(d);
    const one = picked.length === 1 ? ` ของ ${(await notifyActorName(picked[0]!)) ?? ""} ${fmtThaiDate(memberDueAt(wo, picked[0]!))}` : await whoText(picked, members.length);
    await prisma.workOrder.update({ where: { id: wo.id }, data: { memberDueDates: { ...ownDues, ...Object.fromEntries(picked.map((id) => [id, day])) } } });
    range = `${one.trim()} → ${fmtThaiDate(d)}`;
  } else {
    await updateWorkOrder(s.orgId, wo.id, { dueDate: d });
    // ทั้งกลุ่ม: คนที่ตั้งวันของตัวเองไว้ก็ได้วันใหม่ด้วย (เดิมไม่เลื่อนตาม)
    if (isGroup && hasOwnDues) await prisma.workOrder.update({ where: { id: wo.id }, data: { memberDueDates: Prisma.DbNull } });
    range = `${isGroup ? `(ทั้งกลุ่ม ${members.length} คน) ` : ""}${wo.dueDate ? fmtThaiDate(wo.dueDate) : "-"} → ${fmtThaiDate(d)}`;
  }
  const pending = (await listDueRequests(s.orgId, wo.id)).filter((r) => r.status === "pending" && (!someOnly || picked.includes(r.requestedBy)));
  for (const r of pending) {
    await decideDueRequest(s.orgId, r.id, { status: "cancelled", decidedBy: s.userId, decisionNote: "แก้กำหนดส่งโดยตรงแล้ว" });
  }
  if (pending.length > 0) await resolveActionNotifications(wo.id, "work_order", [PENDING_TITLE]);

  const text = `แก้กำหนดส่ง ${range}${why ? ` · ${why}` : ""}`;
  await addWorkOrderComment(s.orgId, wo.id, s.userId, text, null, { kind: "log" });
  await log(s, wo, `แก้กำหนดส่ง ${range} ของ`, why ? { reason: why } : undefined);

  // แจ้งผู้รับผิดชอบ + CC (ไม่รวมคนเปิดใบงาน และคนที่แก้เอง) — ผู้ใช้ขอ 19/10/2569
  const recipients = [...new Set(someOnly ? picked : [...workOrderMemberIds(wo), ...wo.ccUserIds])].filter(
    (u): u is string => !!u && u !== s.userId && u !== wo.createdBy
  );
  if (recipients.length > 0) {
    const who = (await notifyActorName(s.userId)) ?? "ผู้เปิดใบงาน";
    await notifyUsers(s.orgId, recipients, {
      title: `${who} · 📅 แก้กำหนดส่งใบงาน`,
      body: `${wo.title} · ${range}${why ? ` · ${why}` : ""}`,
      type: "work_order",
      referenceId: wo.id,
      line: `📅 แก้กำหนดส่งใบงาน\n📝 ${wo.title}\n📅 ${range}${why ? `\n💬 ${why}` : ""}\n👤 ${who}`,
    });
  }
  refresh(wo.id);
  return {};
}
