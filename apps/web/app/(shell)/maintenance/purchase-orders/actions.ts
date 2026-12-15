"use server";

import { z } from "zod";
import { prisma, Prisma } from "@smartboss/database";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOrg, hasPermission, isSuperAdmin, canViewAll } from "@smartboss/auth";
import { poDueAccess } from "@/modules/maintenance/lib/due-request-access";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import {
  createPurchaseOrder,
  getPurchaseOrder,
  updatePurchaseOrder,
  transitionPurchaseOrder,
  deletePurchaseOrder,
  addPoComment,
  deletePoComment,
  updatePoComment,
} from "@/modules/maintenance/data/purchase-orders";
import {
  createEquipmentReturn,
  getEquipmentReturn,
  updateEquipmentReturnStatus,
  deleteEquipmentReturn,
  returnStatusMeta,
  RETURN_PROBLEM,
} from "@/modules/maintenance/data/equipment-returns";
import { createExpense, listPoOrderExpenses, setExpenseAmount, deleteExpense } from "@/modules/maintenance/data/expenses";
import { logActivity, type ActivityKind } from "@/modules/maintenance/data/activity";

/** บันทึกการใช้งาน (เมนู Log การใช้งาน) ของ PR/PO นี้ — ไม่ throw */
function poLog(
  s: { orgId: string; userId: string },
  po: { id: string; code: string; title: string },
  action: ActivityKind,
  summary: string,
  detail?: Record<string, unknown>,
  entity: "purchase_order" | "return" = "purchase_order"
) {
  return logActivity(s.orgId, {
    userId: s.userId,
    entity,
    entityId: po.id,
    entityCode: po.code,
    action,
    summary: `${summary} ${po.code} "${po.title}"`,
    detail,
  });
}
import { getWorkOrder } from "@/modules/maintenance/data/work-orders";
import {
  workOrderAccess,
  canSeeWorkOrder,
} from "@/modules/maintenance/data/work-order-access";
import {
  notifyUser,
  notifyUsers,
  notifyActorName,
  usersWithPermission,
  deleteNotificationsByReference,
  resolveActionNotifications,
} from "@/modules/maintenance/data/notify";
import { putFile, putFiles, deleteFiles } from "@/modules/maintenance/lib/storage";
import {
  poItemsFromJson,
  poItemsToJson,
  poItemsTotal,
  type PoItem,
} from "@/modules/maintenance/lib/po";

import { ceoTitle } from "@/lib/ceo-title";
import { mentionedIn, orgMentionPeople } from "@/modules/maintenance/data/wo-mentions";
import { PO_MENTION_MARK } from "@/modules/notifications/prefs";
import { tidyThaiMarks } from "@/modules/shared-text/tidy-thai";
function readItems(formData: FormData, withPricing: boolean): PoItem[] {
  const names = formData.getAll("itemName").map(String);
  const qtys = formData.getAll("itemQty").map(String);
  const prices = formData.getAll("itemPrice").map(String);
  const items: PoItem[] = [];
  for (let i = 0; i < names.length; i++) {
    const name = (names[i] ?? "").trim();
    if (!name) continue;
    // PR ปกติยังไม่รู้ราคา → เก็บ qty/price = 0 (ผู้รับ PO กรอกตอนไปซื้อ)
    items.push({
      name,
      qty: withPricing ? Math.max(1, Number(qtys[i] ?? "1") || 1) : 0,
      unitPrice: withPricing ? Math.max(0, Number(prices[i] ?? "0") || 0) : 0,
    });
  }
  return items;
}

/**
 * แก้รายการอุปกรณ์ของ PR ที่ยังรออนุมัติ (ผู้ใช้ 25/11/2569 "ยังไม่อนุมัติ อยากให้แก้รายการอุปกรณ์ได้
 * แต่ถ้าอนุมัติแล้วไม่สามารถแก้ได้") — คนเปิด PR หรือคนที่จัดการ PR/PO ได้ (อนุมัติ/ผู้ดูแลโมดูล)
 * บันทึกเฉพาะตอนสถานะยังเป็น pending (transitionPurchaseOrder) ⇒ อนุมัติตัดหน้าไปแล้ว = แก้ไม่ลง
 * PR ฉุกเฉินมีจำนวน/ราคา ⇒ ยอดรวมคำนวณใหม่ · เก็บเก่า→ใหม่ไว้ใน Log การใช้งาน ไม่แจ้งใคร
 */
export async function updatePoItemsAction(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const s = await requireOrg();
  const id = String(formData.get("id") ?? "");
  if (!id) return { ok: false, error: "ไม่พบ PR" };
  const po = await getPurchaseOrder(s.orgId, id);
  if (!po) return { ok: false, error: "ไม่พบ PR" };
  const canManage = hasPermission(s, MAINT_PERMS.poApprove) || hasPermission(s, MAINT_PERMS.admin);
  if (po.createdBy !== s.userId && !canManage) return { ok: false, error: "ไม่มีสิทธิ์แก้รายการ" };
  if (po.status !== "pending") return { ok: false, error: "PR นี้อนุมัติแล้ว แก้รายการไม่ได้" };
  const items = readItems(formData, po.isEmergencyPurchase).map((it) => ({ ...it, name: tidyThaiMarks(it.name).slice(0, 200) }));
  if (items.length === 0) return { ok: false, error: "ต้องมีอุปกรณ์อย่างน้อย 1 รายการ" };
  const oldItems = poItemsFromJson(po.items);
  const changed = await transitionPurchaseOrder(s.orgId, id, ["pending"], {
    items: poItemsToJson(items),
    ...(po.isEmergencyPurchase ? { totalPrice: poItemsTotal(items) } : {}),
  });
  if (!changed) return { ok: false, error: "PR นี้อนุมัติแล้ว แก้รายการไม่ได้" };
  await poLog(s, po, "update", "แก้รายการอุปกรณ์", { before: oldItems, after: items });
  revalidatePath(`/maintenance/purchase-orders/${id}`);
  revalidatePath("/maintenance/purchase-orders");
  return { ok: true };
}

const createSchema = z.object({
  title: z.string().trim().min(1, "กรอกหัวข้อ").max(200),
  description: z.string().trim().max(1000).optional(),
  propertyId: z.string().optional(),
  notes: z.string().trim().max(1000).optional(),
});

/** เปิด PR (รอ CEO อนุมัติ) หรือ "เปิด PO เลย" สำหรับ role สูง */
export async function createPoAction(formData: FormData) {
  const s = await requireOrg();
  if (!hasPermission(s, MAINT_PERMS.poCreate)) {
    throw new Error("ไม่มีสิทธิ์สร้างใบขอซื้อ");
  }
  const parsed = createSchema.safeParse({
    title: formData.get("title"),
    description: (formData.get("description") as string) || undefined,
    propertyId: (formData.get("propertyId") as string) || undefined,
    notes: (formData.get("notes") as string) || undefined,
  });
  if (!parsed.success) return;
  const d = parsed.data;

  /**
   * ใบงานต้นทาง — ต้องอ่านจากฐานข้อมูลก่อน ห้ามเชื่อค่าที่ส่งมาจากฟอร์ม
   *
   * getWorkOrder กรองด้วย orgId อยู่แล้ว ⇒ ยิง id ของบริษัทอื่นเข้ามาจะได้ null
   * แล้วกลายเป็น PR/PO ที่ไม่ผูกกับใบงาน ไม่ใช่ PR/PO ที่ผูกข้ามบริษัท
   *
   * ⚠ ต้องเช็ค row-level ซ้ำที่นี่ด้วย ไม่ใช่เช็คแค่ตอน render หน้าเปิดฟอร์ม —
   * ฟอร์มถูกยิงตรงได้ ช่างที่เห็นเฉพาะงานตัวเองจึงไม่ควรผูก PR เข้าใบงานคนอื่น
   * (เกณฑ์เดียวกับหน้ารายละเอียดใบงาน)
   */
  const woId = String(formData.get("workOrderId") ?? "");
  const wo = woId ? await getWorkOrder(s.orgId, woId) : null;
  // ใบส่วนตัว (กันลืม) ไม่ผูก PR — ค่าใช้จ่ายของ PR จะไปนับเข้าใบที่ไม่นับสถิติ
  const linkedWo =
    wo && !wo.isPrivate && canSeeWorkOrder(await workOrderAccess(s), wo) ? wo : null;

  const isEmergency = formData.get("isEmergency") === "1";
  const wantsPo = formData.get("openAsPo") === "1";
  const canOpenPo = hasPermission(s, MAINT_PERMS.poApprove);
  const openPo = wantsPo && canOpenPo && !isEmergency;

  const items = readItems(formData, isEmergency);
  const emergencyReason =
    String(formData.get("emergencyReason") ?? "").trim() || null;
  const prImageUrls = await putFiles(
    `${s.orgId}/maintenance/purchase-orders`,
    formData.getAll("prImages").filter((f): f is File => f instanceof File)
  );
  const now = new Date();

  const poAssignedTo = openPo
    ? await orgUserId(s.orgId, String(formData.get("poAssignedTo") ?? "") || null)
    : null;

  const { purchaseOrder: created, duplicate } = await createPurchaseOrder(s.orgId, {
    title: d.title,
    description: d.description ?? null,
    // เปิดจากใบงาน = ใช้บ้านของใบงานนั้นเสมอ ไม่ให้เลือกใหม่ให้ขัดกัน
    propertyId: linkedWo ? linkedWo.propertyId : d.propertyId || null,
    workOrderId: linkedWo?.id ?? null,
    items,
    totalPrice: isEmergency ? poItemsTotal(items) : 0,
    notes: d.notes ?? null,
    isEmergencyPurchase: isEmergency,
    emergencyReason: isEmergency ? emergencyReason : null,
    createdBy: s.userId,
    prImageUrls,
    status: openPo ? "approved" : "pending",
    poAssignedTo,
    poCreatedBy: openPo ? s.userId : null,
    poCreatedAt: openPo ? now : null,
  });
  if (duplicate && prImageUrls.length > 0) await deleteFiles(prImageUrls).catch(() => 0);
  if (!duplicate) {
    await poLog(
      s,
      created,
      "create",
      openPo ? "เปิด PO (ข้ามอนุมัติ)" : isEmergency ? "เปิด PR ฉุกเฉิน (ซื้อแล้ว)" : "เปิด PR",
      { items, workOrderId: linkedWo?.id ?? null, poAssignedTo }
    );
  }

  // กดซ้ำ = ใบเดิม แจ้งไปแล้วตอนเปิดครั้งแรก
  if (!duplicate) {
    if (openPo) {
      // เปิด PO เลย = ข้ามขั้นอนุมัติ ⇒ ไม่มี approveNormalAction มาแจ้งคนไปซื้อแทน
      // ต้องแจ้งตรงนี้ — เดิมเงียบ คนที่ถูกมอบไม่รู้ว่ามีงาน
      if (poAssignedTo && poAssignedTo !== s.userId) {
        await notifyUser(s.orgId, poAssignedTo, {
          title: `📦 ได้รับมอบ PO: ${d.title}`,
          body: "กรุณาดำเนินการสั่งซื้อและกรอกราคาตอนรับของ",
          type: "purchase_order",
          referenceId: created.id,
          line: `📦 คุณได้รับมอบ PO: ${d.title}\nเข้าดำเนินการในระบบ Smartboss`,
        });
      }
    } else {
      // PR ใหม่รออนุมัติ — แจ้งคนที่อนุมัติได้ ไม่งั้น PR ค้างจนกว่าจะมีคนเปิดบอร์ดเจอเอง
      const approvers = (await usersWithPermission(s.orgId, MAINT_PERMS.poApprove)).filter(
        (id) => id !== s.userId
      );
      const who = await notifyActorName(s.userId);
      const kind = isEmergency ? "PR ฉุกเฉิน (ซื้อแล้ว)" : "PR ใหม่";
      await notifyUsers(s.orgId, approvers, {
        title: `${who ? `${who} · ` : ""}🧾 ${kind} รออนุมัติ: ${d.title}`,
        body: isEmergency ? `ยอด ฿${poItemsTotal(items).toLocaleString()}` : undefined,
        type: "purchase_order",
        referenceId: created.id,
        line: `🧾 ${kind} รออนุมัติ\n📝 ${d.title}${who ? `\n👤 ${who}` : ""}\nเข้าอนุมัติในระบบ Smartboss`,
      });
    }
  }

  revalidatePath("/maintenance/purchase-orders");
  if (linkedWo) {
    // กลับไปที่ใบงานที่กดมา ไม่ใช่บอร์ด PR/PO — คนกดยังทำงานใบนั้นค้างอยู่
    revalidatePath(`/maintenance/work-orders/${linkedWo.id}`);
    redirect(`/maintenance/work-orders/${linkedWo.id}${formData.get("from") === "tasks" ? "?from=tasks" : ""}`);
  }
  redirect("/maintenance/purchase-orders");
}

/**
 * คืน userId ก็ต่อเมื่อเป็นคนในบริษัทนี้จริง ไม่งั้นคืน null
 *
 * ค่ามาจาก <select> ในฟอร์ม ซึ่งแก้ค่าใน DevTools ได้ — ถ้าไม่ตรวจ จะผูก
 * "ผู้รับของ" เป็น id ของคนในบริษัทอื่นได้ แล้วชื่อคนนอกจะไปโผล่บนใบสั่งซื้อเรา
 */
async function orgUserId(
  orgId: string,
  userId: string | null | undefined
): Promise<string | null> {
  if (!userId) return null;
  const found = await prisma.user.findFirst({
    where: { orgId, id: userId, isActive: true },
    select: { id: true },
  });
  return found ? found.id : null;
}

/**
 * แจ้งคนที่เกี่ยวกับใบนี้ (คนเปิด PR / คนไปซื้อ / คนรับของ — ผู้เรียกเลือกเอง) · คนกดอนุมัติไม่ได้รับสถานะหลังอนุมัติ
 * ตัดคนที่เพิ่งกดเองออก ไม่ต้องแจ้งตัวเอง
 */
async function notifyPoParties(
  orgId: string,
  po: { id: string; title: string },
  targets: (string | null | undefined)[],
  actorId: string,
  msg: { emoji: string; text: string; body?: string }
) {
  const ids = targets.filter((x): x is string => !!x && x !== actorId);
  await notifyUsers(orgId, ids, {
    title: `${msg.emoji} ${msg.text}: ${po.title}`,
    body: msg.body,
    type: "purchase_order",
    referenceId: po.id,
    line: `${msg.emoji} ${msg.text}\n📝 ${po.title}${msg.body ? `\n${msg.body}` : ""}`,
  });
}

/**
 * แจ้งผู้รับผิดชอบใบงานที่ PR/PO นี้ผูกอยู่ (ผู้ใช้ 2/11/2569) — คนอื่นเปิด PR ให้ใบงานของช่าง ช่างไม่เคยรู้ว่า
 * อนุมัติ/ของมาถึงหรือยัง ต้องเข้าไปเปิดดูเอง · ข้ามถ้าเขาได้แจ้งเตือนของจังหวะนี้แล้ว (alreadyTold) หรือเป็นคนกดเอง
 * กดแล้วไปหน้าใบงาน (ที่ทำงานต่อ) ไม่ใช่หน้า PR
 */
async function notifyWorkOrderOwner(
  orgId: string,
  po: { title: string; workOrderId: string | null },
  alreadyTold: (string | null | undefined)[],
  actorId: string,
  msg: { emoji: string; text: string; body?: string },
) {
  if (!po.workOrderId) return;
  const wo = await prisma.workOrder.findFirst({
    where: { orgId, id: po.workOrderId, status: { in: ["open", "in_progress", "completed"] } },
    select: { id: true, code: true, title: true, assignedTo: true, groupMemberIds: true },
  });
  if (!wo) return;
  for (const memberId of [...(wo.assignedTo ? [wo.assignedTo] : []), ...wo.groupMemberIds]) {
    if (memberId === actorId || alreadyTold.includes(memberId)) continue;
    await notifyUser(orgId, memberId, {
    title: `${msg.emoji} ${msg.text} · ใบงาน ${wo.code}`,
    body: [`${wo.title} · ${po.title}`, msg.body].filter(Boolean).join("\n"),
    type: "work_order",
    referenceId: wo.id,
    line: `${msg.emoji} ${msg.text}\n🔧 ใบงาน ${wo.code} ${wo.title}\n📦 ${po.title}${msg.body ? `\n${msg.body}` : ""}`,
  });
  }
}

async function ceoOnly() {
  const ceo = await ceoTitle();
  const s = await requireOrg();
  if (!hasPermission(s, MAINT_PERMS.poApprove)) {
    throw new Error(`เฉพาะ ${ceo} เท่านั้นที่อนุมัติได้`);
  }
  return s;
}

/**
 * ลงค่าใช้จ่ายของใบสั่งซื้อ
 *
 * ถ้า PO ใบนี้เปิดมาจากใบงาน ค่าใช้จ่ายต้องผูกกับใบงานนั้นด้วย — ไม่งั้นเงินที่จ่าย
 * ไปกับงานหนึ่งจะไม่โผล่ในต้นทุนของงานนั้น และใบงานจะค้างอยู่คอลัมน์
 * "ยังไม่บันทึกค่าใช้จ่าย" ทั้งที่จ่ายไปแล้วผ่าน PO
 */
async function poExpense(
  orgId: string,
  po: {
    id: string;
    propertyId: string | null;
    title: string;
    workOrderId: string | null;
  },
  amount: number,
  userId: string | null,
  suffix = ""
) {
  if (amount <= 0) return;
  await createExpense(orgId, {
    propertyId: po.propertyId,
    purchaseOrderId: po.id,
    workOrderId: po.workOrderId,
    amount,
    description: `สั่งซื้ออุปกรณ์${suffix ? " " + suffix : ""}: ${po.title}`,
    category: "material",
    costType: "work_order",
    paidBy: "company",
    createdBy: userId,
  });
  if (po.workOrderId) {
    revalidatePath(`/maintenance/work-orders/${po.workOrderId}`);
    revalidatePath("/maintenance/work-orders");
  }
}

/** CEO อนุมัติ PR ปกติ → approved + มอบ PO ให้คนไปซื้อ */
export async function approveNormalAction(formData: FormData) {
  const s = await ceoOnly();
  const id = String(formData.get("id") ?? "");
  const assignee = String(formData.get("assignee") ?? "") || null;
  if (!id) return;
  const po = await getPurchaseOrder(s.orgId, id);
  const changed = await transitionPurchaseOrder(s.orgId, id, ["pending"], {
    status: "approved",
    poAssignedTo: assignee,
    poCreatedBy: s.userId,
    poCreatedAt: new Date(),
  });
  if (changed && po) await poLog(s, po, "status", "อนุมัติ", { assignee });
  if (changed && assignee && po) {
    await notifyUser(s.orgId, assignee, {
      title: `📦 ได้รับมอบ PO: ${po.title}`,
      body: "กรุณาดำเนินการสั่งซื้อและกรอกราคาตอนรับของ",
      type: "purchase_order",
      referenceId: id,
      line: `📦 คุณได้รับมอบ PO: ${po.title}\nเข้าดำเนินการในระบบ Smartboss`,
    });
  }
  // คนเปิด PR ต้องรู้ว่าอนุมัติแล้ว (คนไปซื้อได้ข้อความของตัวเองข้างบนแล้ว)
  if (changed && po && po.createdBy !== assignee) {
    const assigneeName = assignee ? await notifyActorName(assignee) : null;
    await notifyPoParties(s.orgId, po, [po.createdBy], s.userId, {
      emoji: "✅",
      text: "PR อนุมัติแล้ว",
      body: assigneeName ? `มอบให้ ${assigneeName} ไปสั่งซื้อ` : undefined,
    });
  }
  if (changed && po) {
    const assigneeName = assignee ? await notifyActorName(assignee) : null;
    await notifyWorkOrderOwner(s.orgId, po, [po.createdBy, assignee], s.userId, {
      emoji: "✅",
      text: "PR สำหรับใบงานของคุณอนุมัติแล้ว",
      body: assigneeName ? `${assigneeName} เป็นคนไปสั่งซื้อ` : undefined,
    });
  }
  // จัดการแล้ว ⇒ แจ้งเตือน "รอคุณทำ" ของเรื่องนี้ไม่ต้องค้างที่ใคร (notify.ts resolveActionNotifications)
  if (changed) await resolveActionNotifications(id, "purchase_order", ["รออนุมัติ"]);
  revalidatePath(`/maintenance/purchase-orders/${id}`);
  redirect("/maintenance/purchase-orders");
}

/** CEO อนุมัติ PR ฉุกเฉิน (ซื้อไปแล้ว) → received ทันที + ลงค่าใช้จ่าย */
export async function approveEmergencyAction(formData: FormData) {
  const s = await ceoOnly();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const po = await getPurchaseOrder(s.orgId, id);
  if (!po) return;
  const changed = await transitionPurchaseOrder(s.orgId, id, ["pending"], {
    status: "received",
    receivedBy: s.userId,
    receivedAt: new Date(),
  });
  if (changed) {
    await poLog(s, po, "status", `อนุมัติ PR ฉุกเฉิน ยอด ฿${Number(po.totalPrice).toLocaleString()}`);
    await poExpense(s.orgId, po, Number(po.totalPrice), s.userId, "(ฉุกเฉิน)");
    await notifyPoParties(s.orgId, po, [po.createdBy], s.userId, {
      emoji: "✅",
      text: "PR ฉุกเฉินอนุมัติแล้ว",
    });
    await notifyWorkOrderOwner(s.orgId, po, [po.createdBy], s.userId, {
      emoji: "✅",
      text: "PR ฉุกเฉินสำหรับใบงานของคุณอนุมัติแล้ว",
    });
  }
  // จัดการแล้ว ⇒ แจ้งเตือน "รอคุณทำ" ของเรื่องนี้ไม่ต้องค้างที่ใคร (notify.ts resolveActionNotifications)
  if (changed) await resolveActionNotifications(id, "purchase_order", ["รออนุมัติ"]);
  revalidatePath(`/maintenance/purchase-orders/${id}`);
  redirect("/maintenance/purchase-orders");
}

export async function rejectAction(formData: FormData) {
  const s = await ceoOnly();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const po = await getPurchaseOrder(s.orgId, id);
  // ปฏิเสธได้เฉพาะที่ยังไม่ได้ซื้อ — ใบที่สั่งซื้อ/รับของไปแล้วมีค่าใช้จ่ายผูกอยู่
  const changed = await transitionPurchaseOrder(s.orgId, id, ["pending", "approved"], {
    status: "cancelled",
  });
  // ยกเลิก = แจ้งคนเปิด PR + คนที่ถูกมอบให้ไปซื้อ (ถ้าอนุมัติไปแล้ว) — เดิมเงียบ
  // คนซื้ออาจออกไปซื้อของที่ถูกยกเลิกไปแล้ว
  if (changed && po) {
    await poLog(s, po, "status", po.status === "pending" ? "ไม่อนุมัติ" : "ยกเลิก", { from: po.status });
    await notifyPoParties(s.orgId, po, [po.createdBy, po.poAssignedTo], s.userId, {
      emoji: "❌",
      text: po.status === "pending" ? "PR ไม่ได้รับอนุมัติ" : "PO ถูกยกเลิก",
      body: po.poAssignedTo ? "ไม่ต้องดำเนินการสั่งซื้อรายการนี้แล้ว" : undefined,
    });
    await notifyWorkOrderOwner(s.orgId, po, [po.createdBy, po.poAssignedTo], s.userId, {
      emoji: "❌",
      text: po.status === "pending" ? "PR สำหรับใบงานของคุณไม่ได้รับอนุมัติ" : "PO สำหรับใบงานของคุณถูกยกเลิก",
    });
  }
  // จัดการแล้ว ⇒ แจ้งเตือน "รอคุณทำ" ของเรื่องนี้ไม่ต้องค้างที่ใคร (notify.ts resolveActionNotifications)
  if (changed) await resolveActionNotifications(id, "purchase_order", ["รออนุมัติ", "ได้รับมอบ PO"]);
  revalidatePath(`/maintenance/purchase-orders/${id}`);
  redirect("/maintenance/purchase-orders");
}

/**
 * ยกเลิก PO ที่สั่งซื้อแล้วแต่ของไม่มา — เดิมสถานะนี้จบได้ทางเดียวคือรับของ ใบค้างตลอดไป และใบงานที่ผูกอยู่ไม่ขึ้นงานผู้บันทึก
 * ต้องบอกเหตุผล · ลงยอดแล้วยกเลิกไม่ได้ · ถ้าจ่ายเงินไปแล้ว ผู้บันทึกจะลงยอดจริงจากใบงาน
 */
export async function cancelOrderedAction(formData: FormData) {
  const s = await requireOrg();
  if (!hasPermission(s, MAINT_PERMS.poApprove) && !hasPermission(s, MAINT_PERMS.admin)) throw new Error("ไม่มีสิทธิ์ยกเลิกใบสั่งซื้อ");
  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300);
  if (!id || !reason) throw new Error("ใส่เหตุผลที่ยกเลิก");
  if ((await prisma.expense.count({ where: { orgId: s.orgId, purchaseOrderId: id } })) > 0) throw new Error("ใบนี้ลงค่าใช้จ่ายแล้ว ยกเลิกไม่ได้");
  const po = await getPurchaseOrder(s.orgId, id);
  const changed = await transitionPurchaseOrder(s.orgId, id, ["ordered"], { status: "cancelled" });
  if (changed && po) {
    await poLog(s, po, "status", `ยกเลิก: ${reason}`, { from: po.status });
    await notifyPoParties(s.orgId, po, [po.createdBy, po.poAssignedTo, po.receiverAssignedTo], s.userId, {
      emoji: "❌",
      text: "PO ถูกยกเลิก",
      body: reason,
    });
    await notifyWorkOrderOwner(s.orgId, po, [po.createdBy, po.poAssignedTo, po.receiverAssignedTo], s.userId, {
      emoji: "❌",
      text: "PO สำหรับใบงานของคุณถูกยกเลิก",
    });
    await resolveActionNotifications(id, "purchase_order", ["ได้รับมอบ PO", "รับของ"]);
  }
  revalidatePath(`/maintenance/purchase-orders/${id}`);
  redirect("/maintenance/purchase-orders");
}

/**
 * ใครแตะใบนี้ได้บ้าง — CEO · คนเปิด PR · คนที่ถูกมอบให้ไปซื้อ · **คนที่ถูกมอบให้ไปรับของ**
 *
 * ⚠ ขาด receiverAssignedTo ไม่ได้ ไม่งั้นคนที่เราเพิ่งมอบหมายให้ไปรับของ
 * จะกดปุ่ม "รับของ" ไม่ได้ — ฟีเจอร์มอบหมายผู้รับจะกลายเป็นแค่ป้ายที่ไม่มีผล
 */
async function assertCanProcess(
  po: {
    poAssignedTo: string | null;
    createdBy: string | null;
    receiverAssignedTo: string | null;
  },
  s: { userId: string }
) {
  const session = await requireOrg();
  const assigned =
    po.poAssignedTo === s.userId ||
    po.createdBy === s.userId ||
    po.receiverAssignedTo === s.userId;
  // ดำเนินการ (สั่ง/รับของ) ไม่ใช่การอนุมัติ — ผู้ดูแลโมดูล (IT) ทำได้ด้วย
  if (!hasPermission(session, MAINT_PERMS.poApprove) && !hasPermission(session, MAINT_PERMS.admin) && !assigned) {
    throw new Error("ไม่มีสิทธิ์ดำเนินการกับรายการนี้");
  }
}

/** ยืนยันดำเนินการซื้อ: กรอกจำนวน+ราคา + แนบรูป → ordered + ลงค่าใช้จ่าย */
export async function confirmOrderAction(formData: FormData) {
  const s = await requireOrg();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const po = await getPurchaseOrder(s.orgId, id);
  if (!po) return;
  await assertCanProcess(po, s);

  const qtys = formData.getAll("itemQty").map((x) => Number(String(x)) || 0);
  const prices = formData.getAll("itemPrice").map((x) => Number(String(x)) || 0);
  const oldItems = poItemsFromJson(po.items);
  const items: PoItem[] = oldItems.map((it, i) => ({
    name: it.name,
    qty: qtys[i] ?? it.qty,
    unitPrice: prices[i] ?? it.unitPrice,
  }));
  const total = poItemsTotal(items);

  const urls = await putFiles(
    "maintenance/purchase-orders",
    formData.getAll("receiptImages").filter((f): f is File => f instanceof File)
  );

  /*
   * ผู้รับของ — คนซื้อกับคนรับของมักคนละคน (สั่งของออนไลน์แล้วให้คนเฝ้าออฟฟิศเซ็นรับ)
   * ไม่ระบุ = ปล่อยว่าง ใครที่มีสิทธิ์อยู่แล้วก็กดรับได้เหมือนเดิม
   */
  const receiver = await orgUserId(
    s.orgId,
    String(formData.get("receiverAssignedTo") ?? "") || null
  );

  const changed = await transitionPurchaseOrder(s.orgId, id, ["approved"], {
    status: "ordered",
    items: poItemsToJson(items),
    totalPrice: total,
    ...(urls.length > 0
      ? { receiptImageUrl: urls[0], receiptImageUrls: [...po.receiptImageUrls, ...urls] }
      : {}),
    receiverAssignedTo: receiver,
    orderedBy: s.userId,
    orderedAt: new Date(),
  });
  // กดซ้ำ/ใบนี้ผ่านขั้นนี้ไปแล้ว — ไม่ลงค่าใช้จ่ายซ้ำ ไม่แจ้งซ้ำ รูปที่เพิ่งอัปโหลดทิ้งไป
  if (!changed) {
    if (urls.length > 0) await deleteFiles(urls).catch(() => 0);
    redirect("/maintenance/purchase-orders");
  }
  await poExpense(s.orgId, po, total, s.userId);
  await poLog(s, po, "status", `สั่งซื้อแล้ว ยอด ฿${total.toLocaleString()}`, { items, receiver, receipts: urls.length });

  // แจ้งคนรับของ เว้นแต่เขาคือคนกดสั่งซื้อเอง (จะได้ไม่เตือนตัวเอง)
  if (receiver && receiver !== s.userId) {
    await notifyUser(s.orgId, receiver, {
      title: `📦 คุณเป็นผู้รับของ: ${po.title}`,
      body: "เมื่อของมาถึงแล้ว กดยืนยันรับของในระบบ",
      type: "purchase_order",
      referenceId: id,
      line: `📦 คุณถูกมอบหมายให้รับของ: ${po.title}
กดยืนยันรับของในระบบ Smartboss เมื่อของมาถึง`,
    });
  }
  // คนเปิด PR — รู้ว่าสั่งซื้อแล้ว (กำลังดำเนินการ) · ไม่แจ้งคนกดอนุมัติ (poCreatedBy = CEO ที่อนุมัติ)
  // อนุมัติแล้วถือว่าจบส่วนของเขา สถานะหลังจากนั้นไม่ต้องเด้งหา (ผู้ใช้ขอ 21/10/2569 "ไม่เกี่ยวกับ CEO ทำไมยังแจ้ง")
  await notifyPoParties(
    s.orgId,
    po,
    [po.createdBy].filter((x) => x !== receiver),
    s.userId,
    { emoji: "🚚", text: "สั่งซื้อแล้ว รอรับของ", body: `ยอด ฿${total.toLocaleString()}` }
  );
  await notifyWorkOrderOwner(s.orgId, po, [po.createdBy, receiver], s.userId, {
    emoji: "🚚",
    text: "ของสำหรับใบงานของคุณสั่งซื้อแล้ว รอรับของ",
  });

  // จัดการแล้ว ⇒ แจ้งเตือน "รอคุณทำ" ของเรื่องนี้ไม่ต้องค้างที่ใคร (notify.ts resolveActionNotifications)
  if (changed) await resolveActionNotifications(id, "purchase_order", ["ได้รับมอบ PO"]);
  revalidatePath(`/maintenance/purchase-orders/${id}`);
  redirect("/maintenance/purchase-orders");
}

/** รับของ: แนบรูปใบเสร็จ → received */
export async function receiveAction(formData: FormData) {
  const s = await requireOrg();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const po = await getPurchaseOrder(s.orgId, id);
  if (!po) return;
  await assertCanProcess(po, s);

  const urls = await putFiles(
    "maintenance/purchase-orders",
    formData.getAll("receiptImages").filter((f): f is File => f instanceof File)
  );
  const all = [...po.receiptImageUrls, ...urls];

  const changed = await transitionPurchaseOrder(s.orgId, id, ["ordered"], {
    status: "received",
    ...(all.length > 0 ? { receiptImageUrl: all[0], receiptImageUrls: all } : {}),
    receivedBy: s.userId,
    receivedAt: new Date(),
  });
  if (!changed && urls.length > 0) await deleteFiles(urls).catch(() => 0);
  if (changed) await startInspection(s, po);
  if (changed) {
    await poLog(s, po, "status", `รับของ${urls.length > 0 ? ` (ใบเสร็จ ${urls.length} รูป)` : ""}`);
    await notifyPoParties(s.orgId, po, [po.createdBy, po.poAssignedTo], s.userId, {
      emoji: "📥",
      text: "รับของแล้ว",
    });
    await notifyWorkOrderOwner(s.orgId, po, [po.createdBy, po.poAssignedTo], s.userId, {
      emoji: "📥",
      text: "ของสำหรับใบงานของคุณมาถึงแล้ว ทำงานต่อได้",
    });
  }
  // จัดการแล้ว ⇒ แจ้งเตือน "รอคุณทำ" ของเรื่องนี้ไม่ต้องค้างที่ใคร (notify.ts resolveActionNotifications)
  if (changed) await resolveActionNotifications(id, "purchase_order", ["คุณเป็นผู้รับของ", "ได้รับมอบ PO"]);
  revalidatePath(`/maintenance/purchase-orders/${id}`);
  redirect("/maintenance/purchase-orders");
}

/** ซื้อเอง: กรอกราคา + รูป → received + ลงค่าใช้จ่าย (ของเดิมยังรองรับอยู่) */
export async function selfReceiveAction(formData: FormData) {
  const s = await requireOrg();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const po = await getPurchaseOrder(s.orgId, id);
  if (!po) return;
  await assertCanProcess(po, s);

  const qtys = formData.getAll("itemQty").map((x) => Number(String(x)) || 0);
  const prices = formData.getAll("itemPrice").map((x) => Number(String(x)) || 0);
  const items: PoItem[] = poItemsFromJson(po.items).map((it, i) => ({
    name: it.name,
    qty: qtys[i] ?? it.qty,
    unitPrice: prices[i] ?? it.unitPrice,
  }));
  const total = poItemsTotal(items);
  const urls = await putFiles(
    "maintenance/purchase-orders",
    formData.getAll("receiptImages").filter((f): f is File => f instanceof File)
  );
  const all = [...po.receiptImageUrls, ...urls];

  const changed = await transitionPurchaseOrder(s.orgId, id, ["approved", "ordered"], {
    status: "received",
    items: poItemsToJson(items),
    totalPrice: total,
    ...(all.length > 0 ? { receiptImageUrl: all[0], receiptImageUrls: all } : {}),
    receivedBy: s.userId,
    receivedAt: new Date(),
  });
  if (changed) {
    await poExpense(s.orgId, po, total, s.userId, "(ซื้อเอง)");
    await startInspection(s, po);
    await poLog(s, po, "status", `ซื้อเองและรับของ ยอด ฿${total.toLocaleString()}`, { items });
    await notifyPoParties(s.orgId, po, [po.createdBy, po.poAssignedTo], s.userId, {
      emoji: "📥",
      text: "ซื้อและรับของแล้ว",
      body: `ยอด ฿${total.toLocaleString()}`,
    });
    await notifyWorkOrderOwner(s.orgId, po, [po.createdBy, po.poAssignedTo], s.userId, {
      emoji: "📥",
      text: "ของสำหรับใบงานของคุณมาถึงแล้ว ทำงานต่อได้",
    });
  } else if (urls.length > 0) await deleteFiles(urls).catch(() => 0);
  // จัดการแล้ว ⇒ แจ้งเตือน "รอคุณทำ" ของเรื่องนี้ไม่ต้องค้างที่ใคร (notify.ts resolveActionNotifications)
  if (changed) await resolveActionNotifications(id, "purchase_order", ["คุณเป็นผู้รับของ", "ได้รับมอบ PO"]);
  revalidatePath(`/maintenance/purchase-orders/${id}`);
  redirect("/maintenance/purchase-orders");
}

export async function addPoCommentAction(poId: string, formData: FormData) {
  const s = await requireOrg();
  if (!hasPermission(s, MAINT_PERMS.poView)) return;
  const content = tidyThaiMarks(String(formData.get("content") ?? "").trim());
  // กล่องความคิดเห็นส่งได้หลายรูป ("images") — "image" = ฟอร์มรุ่นเก่าที่ยังเปิดค้างอยู่ (รูปเดียว)
  const files = [...formData.getAll("images"), ...formData.getAll("image")]
    .filter((f): f is File => f instanceof File && f.size > 0)
    .slice(0, 10);
  const imageUrls = await Promise.all(files.map((f) => putFile(`${s.orgId}/maintenance/purchase-orders`, f)));
  if (!content && imageUrls.length === 0) return;
  await addPoComment(
    s.orgId,
    poId,
    s.userId,
    content || "📷",
    imageUrls
  );
  const commented = await getPurchaseOrder(s.orgId, poId);
  // คนที่ถูก @ ได้แจ้งเตือน "แท็กคุณในใบสั่งซื้อ" (ผู้ใช้ 24/11/2569 — เดิมคอมเมนต์ใบสั่งซื้อแท็กไม่ได้เลย)
  if (commented && content) {
    const mentioned = mentionedIn(content, await orgMentionPeople(s.orgId)).filter((uid) => uid !== s.userId);
    if (mentioned.length > 0) {
      const actor = (await notifyActorName(s.userId)) ?? "มีคน";
      const label = commented.code ? `${commented.code} ${commented.title ?? ""}`.trim() : (commented.title ?? "ใบสั่งซื้อ");
      await notifyUsers(s.orgId, mentioned, {
        title: `📣 ${actor} ${PO_MENTION_MARK}: ${label}`,
        body: content,
        type: "purchase_order",
        referenceId: poId,
        line: `📣 ${actor} ${PO_MENTION_MARK}\n📝 ${label}\n${content}`,
      });
    }
  }
  if (commented) {
    await poLog(
      s,
      commented,
      "comment",
      `แสดงความคิดเห็น${content ? ` "${content.length > 60 ? `${content.slice(0, 60)}…` : content}"` : ""}${imageUrls.length > 0 ? ` (รูป ${imageUrls.length} รูป)` : ""} ใน`,
      { content, images: imageUrls.length }
    );
  }
  revalidatePath(`/maintenance/purchase-orders/${poId}`);
}

/** แก้ข้อความความเห็นของตัวเองใน PO — ว่าง = ไม่แก้ (ลบใช้ปุ่มลบ) · มีบันทึกในประวัติ PO */
export async function editPoCommentAction(poId: string, formData: FormData) {
  const s = await requireOrg();
  if (!hasPermission(s, MAINT_PERMS.poView)) return;
  const commentId = String(formData.get("commentId") ?? "");
  const content = tidyThaiMarks(String(formData.get("content") ?? "").trim());
  if (!commentId || !content) return;
  if (await updatePoComment(s.orgId, commentId, s.userId, content)) {
    const po = await getPurchaseOrder(s.orgId, poId);
    if (po) await poLog(s, po, "comment", `แก้ความเห็นเป็น "${content.length > 60 ? `${content.slice(0, 60)}…` : content}" ใน`, { commentId, content });
  }
  revalidatePath(`/maintenance/purchase-orders/${poId}`);
}

/**
 * ลบคอมเมนต์ PO พร้อมเก็บกวาดรูปใน storage
 *
 * ลบแถวก่อนแล้วค่อยลบไฟล์ — ถ้าลบไฟล์ก่อนแล้วลบแถวล้ม จะเหลือคอมเมนต์ที่มี
 * รูปเสียค้างอยู่ ซึ่งแย่กว่าไฟล์กำพร้าที่แค่เปลืองพื้นที่
 */
export async function deletePoCommentAction(poId: string, formData: FormData) {
  const s = await requireOrg();
  if (!hasPermission(s, MAINT_PERMS.poView)) return;
  const commentId = String(formData.get("commentId") ?? "");
  if (!commentId) return;

  const images = await deletePoComment(
    s.orgId,
    commentId,
    s.userId,
    hasPermission(s, MAINT_PERMS.poApprove) || hasPermission(s, MAINT_PERMS.admin)
  );
  if (images.length > 0) await deleteFiles(images);
  const commented = await getPurchaseOrder(s.orgId, poId);
  if (commented) await poLog(s, commented, "delete", `ลบความคิดเห็น${images.length > 0 ? ` (พร้อมรูป ${images.length} รูป)` : ""} ใน`, { commentId });

  revalidatePath(`/maintenance/purchase-orders/${poId}`);
}

export async function deletePoAction(formData: FormData) {
  const s = await requireOrg();
  if (!isSuperAdmin(s)) throw new Error("เฉพาะผู้ดูแลระบบสูงสุดเท่านั้น");
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const doomed = await getPurchaseOrder(s.orgId, id);
  await deletePurchaseOrder(s.orgId, id);
  if (doomed) await poLog(s, doomed, "delete", "ลบใบสั่งซื้อ", { status: doomed.status, total: Number(doomed.totalPrice) });
  // เก็บกวาดแจ้งเตือนของ PO นี้ด้วย เดียวกับที่ deleteWorkOrderAction ทำ (ดู
  // deleteNotificationsByReference's doc)
  await deleteNotificationsByReference(id, "purchase_order");
  revalidatePath("/maintenance/purchase-orders");
  redirect("/maintenance/purchase-orders");
}

// ═══════════════ คืนของ / ของมีปัญหา ═══════════════

/**
 * ผู้ซื้อของใบนี้ — คนที่ถูกมอบให้ไปซื้อ (ที่การ์ดขึ้นว่า "ผู้ซื้อ") + คนกดสั่งซื้อ
 * ใบ "ซื้อเอง" ไม่มีสองช่องนี้ คนที่ซื้อจริงถูกบันทึกเป็นคนรับของ (selfReceiveAction) — ใช้แทน
 * ไม่งั้นแจ้งคืนของใบซื้อเองไม่ถึงคนซื้อเลย
 */
function poBuyers(po: { poAssignedTo: string | null; orderedBy: string | null; receivedBy: string | null }) {
  return po.poAssignedTo || po.orderedBy ? [po.poAssignedTo, po.orderedBy] : [po.receivedBy];
}

export async function createReturnAction(formData: FormData) {
  const s = await requireOrg();
  if (!hasPermission(s, MAINT_PERMS.poView)) {
    throw new Error("ไม่มีสิทธิ์แจ้งคืนของ");
  }
  const purchaseOrderId = String(formData.get("purchaseOrderId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!purchaseOrderId || !reason) return;

  const po = await getPurchaseOrder(s.orgId, purchaseOrderId);
  if (!po) return;

  const imageUrls = await putFiles(
    `${s.orgId}/maintenance/returns`,
    formData.getAll("images").filter((f): f is File => f instanceof File)
  );

  const itemName = String(formData.get("itemName") ?? "") || null;
  await createEquipmentReturn(s.orgId, {
    purchaseOrderId,
    propertyId: po.propertyId,
    itemName,
    qty: Math.max(1, Number(formData.get("qty") ?? "1") || 1),
    problemType: String(formData.get("problemType") ?? "other"),
    reason,
    imageUrls,
    createdBy: s.userId,
  });
  await poLog(s, po, "create", `แจ้งคืนของ${itemName ? ` "${itemName}"` : ""} ของ`, { reason, images: imageUrls.length }, "return");

  // คืนของ = คนที่ซื้อของชิ้นนี้มาต้องรู้ เขาเป็นคนติดต่อร้าน/เคลมกับร้าน
  // (poAssignedTo = คนที่ถูกมอบไปซื้อ, orderedBy = คนกดสั่งซื้อจริง) + คนเปิด PR
  await notifyPoParties(s.orgId, po, [...poBuyers(po), po.createdBy], s.userId, {
    emoji: "↩️",
    text: "แจ้งคืนของ / ของมีปัญหา",
    body: `${itemName ? `${itemName} · ` : ""}${reason}`,
  });
  await notifyWorkOrderOwner(s.orgId, po, [...poBuyers(po), po.createdBy], s.userId, {
    emoji: "↩️",
    text: "ของสำหรับใบงานของคุณมีปัญหา ส่งคืนแล้ว",
    body: `${itemName ? `${itemName} · ` : ""}${RETURN_PROBLEM[String(formData.get("problemType") ?? "other")] ?? RETURN_PROBLEM.other} · ${reason}`,
  });

  revalidatePath("/maintenance/purchase-orders");
  redirect("/maintenance/purchase-orders?tab=returns");
}

/** ผู้จัดการขึ้นไป หรือผู้แจ้งเอง จัดการสถานะได้ */
async function assertCanManageReturn(orgId: string, id: string) {
  const s = await requireOrg();
  const r = await getEquipmentReturn(orgId, id);
  if (!r) throw new Error("ไม่พบรายการ");
  const isManagerUp = hasPermission(s, MAINT_PERMS.contractorManage);
  if (!isManagerUp && r.createdBy !== s.userId) {
    throw new Error("ไม่มีสิทธิ์จัดการรายการนี้");
  }
  return s;
}

export async function setReturnStatusAction(formData: FormData) {
  const session = await requireOrg();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!id || !status) return;
  const s = await assertCanManageReturn(session.orgId, id);
  const note = String(formData.get("resolutionNote") ?? "").trim() || null;
  const before = await getEquipmentReturn(s.orgId, id);
  await updateEquipmentReturnStatus(s.orgId, id, status, {
    resolvedBy: s.userId,
    resolutionNote: note,
  });
  // สถานะเรื่องคืนของเปลี่ยนจริง → แจ้งผู้แจ้งคืน + คนที่ซื้อของมา
  if (before && before.status !== status) {
    const po = await getPurchaseOrder(s.orgId, before.purchaseOrderId);
    if (po) {
      await poLog(
        s,
        po,
        "status",
        `เรื่องคืนของ${before.itemName ? ` "${before.itemName}"` : ""}: ${returnStatusMeta(before.status).label} → ${returnStatusMeta(status).label} ของ`,
        { returnId: id, note },
        "return"
      );
      await notifyPoParties(s.orgId, po, [before.createdBy, ...poBuyers(po)], s.userId, {
        emoji: status === "cancelled" ? "❌" : status === "resolved" ? "✅" : "↩️",
        text: `เรื่องคืนของ: ${returnStatusMeta(status).label}`,
        body: [before.itemName, note].filter(Boolean).join(" · ") || undefined,
      });
      await notifyWorkOrderOwner(s.orgId, po, [before.createdBy, ...poBuyers(po)], s.userId, {
        emoji: status === "cancelled" ? "❌" : status === "resolved" ? "✅" : "🔄",
        text:
          status === "resolved"
            ? "เรื่องคืนของสำหรับใบงานของคุณจบแล้ว ทำงานต่อได้"
            : status === "cancelled"
              ? "เรื่องคืนของสำหรับใบงานของคุณถูกยกเลิก"
              : `เรื่องคืนของสำหรับใบงานของคุณ: ${returnStatusMeta(status).label}`,
        body: [before.itemName, note].filter(Boolean).join(" · ") || undefined,
      });
    }
  }
  revalidatePath(`/maintenance/purchase-orders/returns/${id}`);
  revalidatePath("/maintenance/purchase-orders");
}

export async function deleteReturnAction(formData: FormData) {
  const s = await requireOrg();
  if (!hasPermission(s, MAINT_PERMS.contractorManage)) {
    throw new Error("ไม่มีสิทธิ์ลบรายการนี้");
  }
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const before = await getEquipmentReturn(s.orgId, id);
  await deleteEquipmentReturn(s.orgId, id);
  // ลบเรื่องคืนของ = ผู้ซื้อ (อาจกำลังติดต่อร้าน/เคลมอยู่) กับคนแจ้งคืนต้องรู้ — เดิมลบเงียบ
  if (before) {
    const po = await getPurchaseOrder(s.orgId, before.purchaseOrderId);
    if (po) {
      await poLog(s, po, "delete", `ลบเรื่องคืนของ${before.itemName ? ` "${before.itemName}"` : ""} ของ`, { returnId: id, reason: before.reason }, "return");
      await notifyPoParties(s.orgId, po, [before.createdBy, ...poBuyers(po)], s.userId, {
        emoji: "🗑️",
        text: "ลบเรื่องคืนของแล้ว",
        body: [before.itemName, before.reason].filter(Boolean).join(" · ") || undefined,
      });
    }
  }
  revalidatePath("/maintenance/purchase-orders");
  redirect("/maintenance/purchase-orders?tab=returns");
}

// ─── ใบสั่งซื้อครบวงจรแบบงาน (ผู้ใช้ 7/12/2569): ขอเลื่อนกำหนดส่ง · ตรวจรับของ ────────────────
// คำขอเลื่อน: คนที่ต้องทำขั้นนี้ขอ → คนที่อนุมัติ PR ได้ (Boss) อนุมัติ/ไม่อนุมัติ · ไม่คุ้มกันการหักระหว่างรอ
// (ตัดสินตอนอนุมัติ เหมือนขอเลื่อนงาน — ขอตอนใกล้หมดเวลาแล้วอนุมัติช้า ก็หักตามกำหนดเดิม)

type PoActionResult = { ok: true } | { ok: false; error: string };

const PO_DUE_STAGES = ["approved", "ordered"]; // รอ Boss อนุมัติไม่มีกำหนดส่ง (เหมือนงานที่รอตรวจ)
const STAGE_NAME: Record<string, string> = { pending: "รออนุมัติ", approved: "รอเริ่มซื้อ", ordered: "กำลังซื้อ" };

async function poDueAllowed(orgId: string) {
  const ps = await prisma.performanceSetting.findUnique({
    where: { orgId },
    select: { poDaysPending: true, poDaysApproved: true, poDaysOrdered: true, poInspectEnabled: true },
  });
  return {
    days: { pending: ps?.poDaysPending ?? 2, approved: ps?.poDaysApproved ?? 3, ordered: ps?.poDaysOrdered ?? 7 },
    inspect: ps?.poInspectEnabled ?? false,
  };
}

/** สิทธิ์กำหนดส่ง PR/PO ของคนที่กด — กติกาเดียวกับใบงาน (poDueAccess) */
async function poDueRole(s: Awaited<ReturnType<typeof requireOrg>>, po: NonNullable<Awaited<ReturnType<typeof getPurchaseOrder>>>) {
  const { poResponsibleId } = await import("@/modules/report_task/lib/po-board");
  return poDueAccess(
    { userId: s.userId, viewAll: canViewAll(s), approver: hasPermission(s, MAINT_PERMS.poApprove) },
    { createdBy: po.createdBy, memberIds: [po.poAssignedTo, po.receiverAssignedTo, poResponsibleId(po)] }
  );
}

export async function requestPoDueAction(input: { id: string; date: string; reason: string }): Promise<PoActionResult> {
  const s = await requireOrg();
  const reason = tidyThaiMarks(String(input.reason ?? "")).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { ok: false, error: "เลือกวันที่ต้องการ" };
  if (!reason) return { ok: false, error: "บอกเหตุผลที่ขอเลื่อน" };
  const po = await getPurchaseOrder(s.orgId, input.id);
  if (!po || !PO_DUE_STAGES.includes(po.status)) return { ok: false, error: "ใบนี้ไม่ได้อยู่ในขั้นที่มีกำหนดส่ง" };
  const { poDueAt, bangkokDayOf } = await import("@/modules/report_task/lib/po-board");
  const role = await poDueRole(s, po);
  if (role.canEdit) return { ok: false, error: "คุณแก้กำหนดส่งเองได้เลย กด \"แก้กำหนดส่ง\"" };
  if (!role.canRequest) return { ok: false, error: "ขอเลื่อนได้เฉพาะคนที่รับผิดชอบใบนี้" };
  const { days } = await poDueAllowed(s.orgId);
  const currentDue = bangkokDayOf(poDueAt(po, days));
  if (input.date <= currentDue) return { ok: false, error: "วันที่ขอต้องหลังกำหนดเดิม" };
  const request = { date: input.date, reason, by: s.userId, at: new Date().toISOString(), stage: po.status, from: currentDue };
  const res = await prisma.purchaseOrder.updateMany({ where: { orgId: s.orgId, id: po.id, status: po.status }, data: { dueRequest: request } });
  if (res.count === 0) return { ok: false, error: "ใบนี้เปลี่ยนขั้นไปแล้ว ลองเปิดใหม่" };
  await poLog(s, po, "update", `ขอเลื่อนกำหนดส่ง (${STAGE_NAME[po.status]}) ${currentDue} → ${input.date}`, { reason });
  await addPoComment(s.orgId, po.id, s.userId, `ขอเลื่อนกำหนดส่ง ${fmtDay(currentDue)} → ${fmtDay(input.date)} · ${reason}`, [], { kind: "log" });
  // แจ้งแบบใบงาน: คนเปิด PR (อนุมัติเองได้) · ไม่มีคนเปิด/ปิดบัญชีแล้ว/คนเปิดคือคนขอเอง = คนที่อนุมัติ PR ได้ (Boss)
  // Boss ยังเข้าไปอนุมัติเองได้เหมือนเดิม (poDueAccess)
  const opener =
    po.createdBy && po.createdBy !== s.userId
      ? await prisma.user.findFirst({ where: { orgId: s.orgId, id: po.createdBy, isActive: true }, select: { id: true } })
      : null;
  const approvers = [...new Set(opener ? [opener.id] : await usersWithPermission(s.orgId, MAINT_PERMS.poApprove))].filter((u) => u !== s.userId);
  // การ์ดในห้อง "คำขออนุมัติ" ของคนเดียวกับที่ได้กระดิ่ง (เหมือนใบงาน) — ไม่ throw
  const { postPoDueRequestCards } = await import("@/modules/chat/data/approval-cards");
  await postPoDueRequestCards(s.orgId, { poId: po.id, approverIds: approvers });
  const who = await notifyActorName(s.userId);
  await notifyUsers(s.orgId, approvers, {
    title: `🗓️ ขอเลื่อนกำหนดส่ง: ${po.code} ${po.title}`,
    body: `${who} ขอเลื่อนเป็น ${fmtDay(input.date)} · ${reason}`,
    type: "purchase_order",
    referenceId: po.id,
    line: `🗓️ ขอเลื่อนกำหนดส่งใบสั่งซื้อ\n📝 ${po.code} ${po.title}\n${who} ขอเลื่อนเป็น ${fmtDay(input.date)}\nเหตุผล: ${reason}`,
  });
  revalidatePath(`/maintenance/purchase-orders/${po.id}`);
  return { ok: true };
}

/** at = เวลาที่ขอ (การ์ดในแชทส่งมา) — คำขอเปลี่ยนไปแล้ว = ไม่ตัดสินคำขอใหม่แทนคำขอเก่า */
export async function decidePoDueAction(input: { id: string; approve: boolean; note?: string; at?: string }): Promise<PoActionResult> {
  const s = await requireOrg();
  const note = tidyThaiMarks(String(input.note ?? "")).trim();
  if (!input.approve && !note) return { ok: false, error: "ใส่เหตุผลก่อนกดไม่อนุมัติ" };
  const po = await getPurchaseOrder(s.orgId, input.id);
  const { poDueRequestOf } = await import("@/modules/report_task/lib/po-board");
  const req = po ? poDueRequestOf(po.dueRequest) : null;
  if (!po || !req || req.stage !== po.status || (input.at && req.at !== input.at)) return { ok: false, error: "คำขอนี้ถูกตัดสินไปแล้ว" };
  if (!(await poDueRole(s, po)).canDecide(req.by)) {
    return { ok: false, error: req.by === s.userId ? "อนุมัติคำขอของตัวเองไม่ได้" : `อนุมัติได้เฉพาะ ${await ceoTitle()} หรือคนเปิด PR` };
  }
  const from = typeof (po.dueRequest as { from?: unknown } | null)?.from === "string" ? String((po.dueRequest as { from: string }).from) : null;
  const res = await prisma.purchaseOrder.updateMany({
    where: { orgId: s.orgId, id: po.id, status: po.status },
    data: input.approve
      ? { stageDueOn: new Date(`${req.date}T00:00:00Z`), dueRequest: Prisma.DbNull, remindedKey: null }
      : { dueRequest: Prisma.DbNull },
  });
  if (res.count === 0) return { ok: false, error: "ใบนี้เปลี่ยนขั้นไปแล้ว" };
  await poLog(s, po, "update", `${input.approve ? "อนุมัติ" : "ไม่อนุมัติ"}ขอเลื่อนกำหนดส่งเป็น ${req.date}${note ? ` · ${note}` : ""}`, {
    dueKind: "decided",
    requestAt: req.at,
    status: input.approve ? "approved" : "rejected",
    requestedBy: req.by,
    from,
    to: req.date,
    note: note || null,
  });
  await addPoComment(
    s.orgId,
    po.id,
    s.userId,
    input.approve
      ? `อนุมัติเลื่อนกำหนดส่ง ${from ? `${fmtDay(from)} → ` : ""}${fmtDay(req.date)}${note ? ` · ${note}` : ""}`
      : `ไม่อนุมัติเลื่อนกำหนดส่ง (ขอ ${fmtDay(req.date)})${note ? ` · ${note}` : ""}`,
    [],
    { kind: "log" }
  );
  await notifyUser(s.orgId, req.by === s.userId ? null : req.by, {
    title: input.approve ? `✅ อนุมัติให้เลื่อนกำหนดส่ง: ${po.code} ${po.title}` : `❌ ไม่อนุมัติขอเลื่อน: ${po.code} ${po.title}`,
    body: `${input.approve ? `กำหนดส่งใหม่ ${fmtDay(req.date)}` : "กำหนดส่งเดิมยังมีผล"}${note ? ` · ${note}` : ""}`,
    type: "purchase_order",
    referenceId: po.id,
  });
  await resolveActionNotifications(po.id, "purchase_order", ["ขอเลื่อนกำหนดส่ง"]);
  revalidatePath(`/maintenance/purchase-orders/${po.id}`);
  return { ok: true };
}

/** คนขอยกเลิกคำขอเลื่อนของตัวเอง (เหมือนใบงาน) */
export async function cancelPoDueAction(input: { id: string }): Promise<PoActionResult> {
  const s = await requireOrg();
  const po = await getPurchaseOrder(s.orgId, input.id);
  const { poDueRequestOf } = await import("@/modules/report_task/lib/po-board");
  const req = po ? poDueRequestOf(po.dueRequest) : null;
  if (!po || !req || req.stage !== po.status) return { ok: false, error: "ไม่มีคำขอเลื่อนที่รออยู่" };
  if (req.by !== s.userId) return { ok: false, error: "ยกเลิกได้เฉพาะคนที่ขอ" };
  const res = await prisma.purchaseOrder.updateMany({ where: { orgId: s.orgId, id: po.id, status: po.status }, data: { dueRequest: Prisma.DbNull } });
  if (res.count === 0) return { ok: false, error: "ใบนี้เปลี่ยนขั้นไปแล้ว" };
  await poLog(s, po, "update", `ยกเลิกคำขอเลื่อนกำหนดส่ง (${req.date})`, { dueKind: "cancelled", requestAt: req.at });
  await addPoComment(s.orgId, po.id, s.userId, "ยกเลิกคำขอเลื่อนกำหนดส่ง", [], { kind: "log" });
  await resolveActionNotifications(po.id, "purchase_order", ["ขอเลื่อนกำหนดส่ง"]);
  revalidatePath(`/maintenance/purchase-orders/${po.id}`);
  return { ok: true };
}

/**
 * แก้กำหนดส่งตรง ๆ (Boss / คนเปิด PR) — เลื่อนออก/เข้าได้ ไม่ก่อนวันนี้ · คำขอเลื่อนที่รออยู่ปิดไปด้วย (เหมือนใบงาน)
 * แจ้งคนที่รับผิดชอบใบ (ไม่รวมคนเปิด PR และคนแก้เอง)
 */
export async function editPoDueAction(input: { id: string; date: string; reason?: string }): Promise<PoActionResult> {
  const s = await requireOrg();
  const why = tidyThaiMarks(String(input.reason ?? "")).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { ok: false, error: "วันที่ไม่ถูกต้อง" };
  const po = await getPurchaseOrder(s.orgId, input.id);
  if (!po || !PO_DUE_STAGES.includes(po.status)) return { ok: false, error: "ใบนี้ไม่ได้อยู่ในขั้นที่มีกำหนดส่ง" };
  const role = await poDueRole(s, po);
  if (!role.canEdit) {
    return { ok: false, error: role.canRequest ? "ใบนี้คนอื่นเปิดให้คุณ — กด \"ขอเลื่อนกำหนดส่ง\" ไปหาคนเปิด PR แทน" : `แก้กำหนดส่งได้เฉพาะ ${await ceoTitle()} หรือคนเปิด PR` };
  }
  const { poDueAt, bangkokDayOf, poDueRequestOf, poResponsibleId } = await import("@/modules/report_task/lib/po-board");
  if (input.date < bangkokDayOf(new Date())) return { ok: false, error: "กำหนดส่งต้องไม่ก่อนวันนี้" };
  const { days } = await poDueAllowed(s.orgId);
  const currentDue = bangkokDayOf(poDueAt(po, days));
  const req = poDueRequestOf(po.dueRequest);
  const hadPending = !!req && req.stage === po.status;
  if (input.date === currentDue && !hadPending) return { ok: true };
  const res = await prisma.purchaseOrder.updateMany({
    where: { orgId: s.orgId, id: po.id, status: po.status },
    data: { stageDueOn: new Date(`${input.date}T00:00:00Z`), dueRequest: Prisma.DbNull, remindedKey: null },
  });
  if (res.count === 0) return { ok: false, error: "ใบนี้เปลี่ยนขั้นไปแล้ว ลองเปิดใหม่" };
  const range = `${fmtDay(currentDue)} → ${fmtDay(input.date)}`;
  await poLog(s, po, "update", `แก้กำหนดส่ง (${STAGE_NAME[po.status]}) ${currentDue} → ${input.date}${why ? ` · ${why}` : ""}`, {
    ...(why ? { reason: why } : {}),
    ...(hadPending ? { dueKind: "closed", requestAt: req!.at } : {}),
  });
  await addPoComment(s.orgId, po.id, s.userId, `แก้กำหนดส่ง ${range}${why ? ` · ${why}` : ""}`, [], { kind: "log" });
  if (hadPending) {
    await resolveActionNotifications(po.id, "purchase_order", ["ขอเลื่อนกำหนดส่ง"]);
    if (req!.by !== s.userId) {
      await notifyUser(s.orgId, req!.by, {
        title: `📅 คำขอเลื่อนถูกปิด: ${po.code} ${po.title}`,
        body: `แก้กำหนดส่งโดยตรงแล้ว · ${range}`,
        type: "purchase_order",
        referenceId: po.id,
      });
    }
  }
  const recipients = [...new Set([po.poAssignedTo, po.receiverAssignedTo, poResponsibleId(po)])].filter(
    (u): u is string => !!u && u !== s.userId && u !== po.createdBy && !(hadPending && u === req!.by)
  );
  if (recipients.length > 0) {
    const who = (await notifyActorName(s.userId)) ?? "ผู้เปิด PR";
    await notifyUsers(s.orgId, recipients, {
      title: `${who} · 📅 แก้กำหนดส่ง ${po.code}`,
      body: `${po.title} · ${range}${why ? ` · ${why}` : ""}`,
      type: "purchase_order",
      referenceId: po.id,
      line: `📅 แก้กำหนดส่งใบสั่งซื้อ\n📝 ${po.code} ${po.title}\n📅 ${range}${why ? `\n💬 ${why}` : ""}\n👤 ${who}`,
    });
  }
  revalidatePath(`/maintenance/purchase-orders/${po.id}`);
  return { ok: true };
}

export async function inspectPoAction(input: { id: string; pass: boolean; note: string }): Promise<PoActionResult> {
  const s = await requireOrg();
  const note = tidyThaiMarks(String(input.note ?? "")).trim();
  if (!input.pass && !note) return { ok: false, error: "บอกว่าของมีปัญหาอะไร" };
  const po = await getPurchaseOrder(s.orgId, input.id);
  if (!po || po.status !== "received" || po.inspectStatus !== "pending") return { ok: false, error: "ใบนี้ไม่ได้รอตรวจรับของ" };
  if (po.createdBy !== s.userId && !hasPermission(s, MAINT_PERMS.poApprove) && !hasPermission(s, MAINT_PERMS.admin)) {
    return { ok: false, error: "ตรวจรับได้เฉพาะคนเปิด PR" };
  }
  const res = await prisma.purchaseOrder.updateMany({
    where: { orgId: s.orgId, id: po.id, status: "received", inspectStatus: "pending" },
    data: { inspectStatus: input.pass ? "passed" : "failed", inspectedBy: s.userId, inspectedAt: new Date(), inspectNote: note || null },
  });
  if (res.count === 0) return { ok: false, error: "มีคนตรวจไปแล้ว" };
  await poLog(s, po, "status", input.pass ? "ตรวจรับของ: ผ่าน" : `ตรวจรับของ: ไม่ผ่าน · ${note}`);
  await notifyPoParties(s.orgId, po, [po.poAssignedTo, po.receivedBy, po.receiverAssignedTo], s.userId, input.pass
    ? { emoji: "✅", text: "ตรวจรับของผ่าน" }
    : { emoji: "⚠️", text: "ตรวจรับของไม่ผ่าน", body: note });
  await resolveActionNotifications(po.id, "purchase_order", ["รอตรวจรับของ"]);
  revalidatePath(`/maintenance/purchase-orders/${po.id}`);
  return { ok: true };
}

/** "2026-12-10" → "10 ธ.ค. 2569" */
function fmtDay(ymd: string): string {
  return new Date(`${ymd}T12:00:00+07:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
}

/** รับของแล้ว (สวิตช์ตรวจรับของเปิด) → รอคนเปิด PR ตรวจรับ + แจ้งเขา */
async function startInspection(s: { orgId: string; userId: string }, po: { id: string; code: string; title: string; createdBy: string | null }) {
  if (!(await poDueAllowed(s.orgId)).inspect) return;
  await prisma.purchaseOrder.updateMany({ where: { orgId: s.orgId, id: po.id, status: "received", inspectStatus: null }, data: { inspectStatus: "pending" } });
  await notifyUser(s.orgId, po.createdBy === s.userId ? null : po.createdBy, {
    title: `📋 รอตรวจรับของ: ${po.code} ${po.title}`,
    body: "ของมาถึงแล้ว ตรวจว่าครบและใช้ได้ แล้วกดผ่านหรือไม่ผ่านในใบ",
    type: "purchase_order",
    referenceId: po.id,
  });
}

/** ลบรูปที่แนบไปแล้ว (รูปประกอบ PR / รูปใบเสร็จ) — คนเปิด PR, ผู้ดำเนินการ หรือผู้จัดการ PR/PO */
export async function removePoImageAction(poId: string, kind: "pr" | "receipt", url: string) {
  const s = await requireOrg();
  const po = await getPurchaseOrder(s.orgId, poId);
  if (!po) return;
  await assertCanProcess(po, s);
  if (kind === "pr") {
    if (!po.prImageUrls.includes(url)) return;
    await updatePurchaseOrder(s.orgId, poId, { prImageUrls: po.prImageUrls.filter((u) => u !== url) });
  } else {
    const cur = po.receiptImageUrls.length > 0 ? po.receiptImageUrls : po.receiptImageUrl ? [po.receiptImageUrl] : [];
    if (!cur.includes(url)) return;
    const rest = cur.filter((u) => u !== url);
    await updatePurchaseOrder(s.orgId, poId, { receiptImageUrls: rest, receiptImageUrl: rest[0] ?? null });
  }
  await deleteFiles([url]).catch(() => 0);
  await poLog(s, po, "update", `ลบรูป${kind === "pr" ? "ประกอบ PR" : "ใบเสร็จ"} 1 รูป`);
  revalidatePath(`/maintenance/purchase-orders/${poId}`);
}

/** เพิ่มรูปเข้าใบที่มีอยู่แล้ว (รูปประกอบ PR / รูปใบเสร็จ) — สิทธิ์เดียวกับการลบรูป */
export async function addPoImagesAction(poId: string, kind: "pr" | "receipt", formData: FormData) {
  const s = await requireOrg();
  const po = await getPurchaseOrder(s.orgId, poId);
  if (!po) return;
  await assertCanProcess(po, s);
  const urls = await putFiles(
    "maintenance/purchase-orders",
    formData.getAll("images").filter((f): f is File => f instanceof File && f.size > 0)
  );
  if (urls.length === 0) return;
  if (kind === "pr") {
    await updatePurchaseOrder(s.orgId, poId, { prImageUrls: [...po.prImageUrls, ...urls] });
  } else {
    const cur = po.receiptImageUrls.length > 0 ? po.receiptImageUrls : po.receiptImageUrl ? [po.receiptImageUrl] : [];
    const all = [...cur, ...urls];
    await updatePurchaseOrder(s.orgId, poId, { receiptImageUrls: all, receiptImageUrl: all[0] });
  }
  await poLog(s, po, "update", `เพิ่มรูป${kind === "pr" ? "ประกอบ PR" : "ใบเสร็จ"} ${urls.length} รูป`);
  revalidatePath(`/maintenance/purchase-orders/${poId}`);
}

/**
 * แก้รายการ/จำนวน/ราคาหลังสั่งซื้อแล้ว (ผู้ใช้ 15/12/2569 "บันทึกผิดแก้ไขไม่ได้") — ใบที่สั่งซื้อแล้ว/รับของแล้ว
 * คนดำเนินการ/ผู้จัดการ PR/PO แก้ได้ · ยอดรวมคำนวณใหม่ และค่าใช้จ่ายที่ระบบลงไว้ตอนสั่งซื้อปรับตาม
 * (ยอดเป็น 0 = ลบรายการค่าใช้จ่ายนั้น · เดิมไม่มีแต่ยอดใหม่ > 0 = ลงให้) · เก็บเก่า→ใหม่ใน Log การใช้งาน
 */
export async function updateOrderedItemsAction(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const s = await requireOrg();
  const id = String(formData.get("id") ?? "");
  if (!id) return { ok: false, error: "ไม่พบ PO" };
  const po = await getPurchaseOrder(s.orgId, id);
  if (!po) return { ok: false, error: "ไม่พบ PO" };
  try {
    await assertCanProcess(po, s);
  } catch {
    return { ok: false, error: "ไม่มีสิทธิ์แก้รายการ" };
  }
  if (!["ordered", "received"].includes(po.status)) return { ok: false, error: "แก้ได้เฉพาะใบที่สั่งซื้อแล้วหรือรับของแล้ว" };
  const items = readItems(formData, true).map((it) => ({ ...it, name: tidyThaiMarks(it.name).slice(0, 200) }));
  if (items.length === 0) return { ok: false, error: "ต้องมีอุปกรณ์อย่างน้อย 1 รายการ" };
  const oldItems = poItemsFromJson(po.items);
  const total = poItemsTotal(items);
  const changed = await transitionPurchaseOrder(s.orgId, id, [po.status], {
    items: poItemsToJson(items),
    totalPrice: total,
  });
  if (!changed) return { ok: false, error: "สถานะใบนี้เพิ่งเปลี่ยน — โหลดหน้าใหม่แล้วลองอีกครั้ง" };
  const exps = await listPoOrderExpenses(s.orgId, id);
  if (exps.length === 0) {
    if (total > 0) await poExpense(s.orgId, po, total, s.userId, po.status === "received" && po.isSelfPurchase ? "(ซื้อเอง)" : "");
  } else if (total <= 0) {
    for (const e of exps) await deleteExpense(s.orgId, e.id);
  } else {
    await setExpenseAmount(s.orgId, exps[0]!.id, total);
    for (const e of exps.slice(1)) await deleteExpense(s.orgId, e.id);
  }
  await poLog(s, po, "update", `แก้รายการ/ราคาหลังสั่งซื้อ ยอด ฿${Number(po.totalPrice).toLocaleString()} → ฿${total.toLocaleString()}`, { before: oldItems, after: items });
  revalidatePath(`/maintenance/purchase-orders/${id}`);
  revalidatePath("/maintenance/purchase-orders");
  revalidatePath("/maintenance/expenses");
  if (po.workOrderId) revalidatePath(`/maintenance/work-orders/${po.workOrderId}`);
  return { ok: true };
}

/**
 * แก้ข้อมูลใบที่บันทึกแล้ว: หมายเหตุ · บ้าน · ผู้รับ PO · ผู้รับของ (ผู้ใช้ 15/12/2569 "บันทึกผิดแก้ไขไม่ได้")
 * คนดำเนินการ/คนเปิดใบ/ผู้จัดการ PR/PO ทำได้ · ใบที่ยกเลิกแล้วไม่ให้แก้ · เก่า→ใหม่ลง Log การใช้งาน
 * ผู้รับ PO / ผู้รับของ คนใหม่ได้แจ้งเตือน (ไม่แจ้งตัวเอง)
 */
export async function updatePoMetaAction(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const s = await requireOrg();
  const id = String(formData.get("id") ?? "");
  const po = id ? await getPurchaseOrder(s.orgId, id) : null;
  if (!po) return { ok: false, error: "ไม่พบ PO" };
  try {
    await assertCanProcess(po, s);
  } catch {
    return { ok: false, error: "ไม่มีสิทธิ์แก้ข้อมูลใบนี้" };
  }
  if (po.status === "cancelled") return { ok: false, error: "ใบที่ยกเลิกแล้วแก้ไม่ได้" };

  const notes = tidyThaiMarks(String(formData.get("notes") ?? "").trim()).slice(0, 1000) || null;
  const rawProp = String(formData.get("propertyId") ?? "");
  let propertyId: string | null = po.propertyId;
  if (rawProp !== "__keep__") {
    if (rawProp) {
      const ok = await prisma.property.findFirst({ where: { orgId: s.orgId, id: rawProp }, select: { id: true } });
      if (!ok) return { ok: false, error: "ไม่พบบ้านที่เลือก" };
      propertyId = ok.id;
    } else propertyId = null;
  }
  const poAssignedTo = await orgUserId(s.orgId, String(formData.get("poAssignedTo") ?? "") || null);
  const receiverAssignedTo = await orgUserId(s.orgId, String(formData.get("receiverAssignedTo") ?? "") || null);

  await updatePurchaseOrder(s.orgId, id, { notes, propertyId, poAssignedTo, receiverAssignedTo });
  // ค่าใช้จ่ายที่ผูกกับใบนี้ตามบ้านใหม่ด้วย (ไม่งั้นรายงานค่าใช้จ่ายรายบ้านผิด)
  if (propertyId !== po.propertyId) {
    await prisma.expense.updateMany({ where: { orgId: s.orgId, purchaseOrderId: id }, data: { propertyId } });
  }
  const names: Record<string, [unknown, unknown]> = {};
  if (notes !== po.notes) names["หมายเหตุ"] = [po.notes, notes];
  if (propertyId !== po.propertyId) names["บ้าน"] = [po.propertyId, propertyId];
  if (poAssignedTo !== po.poAssignedTo) names["ผู้รับ PO"] = [po.poAssignedTo, poAssignedTo];
  if (receiverAssignedTo !== po.receiverAssignedTo) names["ผู้รับของ"] = [po.receiverAssignedTo, receiverAssignedTo];
  if (Object.keys(names).length > 0) {
    await poLog(s, po, "update", `แก้ข้อมูลใบ (${Object.keys(names).join(", ")})`, { changes: names });
    const note = async (uid: string | null, old: string | null, title: string, body: string) => {
      if (uid && uid !== old && uid !== s.userId) {
        await notifyUser(s.orgId, uid, { title, body, type: "purchase_order", referenceId: id, line: `${title}\n${body}` });
      }
    };
    await note(poAssignedTo, po.poAssignedTo, `🛒 คุณเป็นผู้รับ PO: ${po.title}`, "ได้รับมอบหมายให้ดำเนินการซื้อ");
    await note(receiverAssignedTo, po.receiverAssignedTo, `📦 คุณเป็นผู้รับของ: ${po.title}`, "เมื่อของมาถึงแล้ว กดยืนยันรับของในระบบ");
  }
  revalidatePath(`/maintenance/purchase-orders/${id}`);
  revalidatePath("/maintenance/purchase-orders");
  return { ok: true };
}
