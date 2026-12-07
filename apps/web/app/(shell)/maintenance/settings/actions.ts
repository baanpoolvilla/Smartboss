"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@smartboss/database";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { notifyUsers, upsertLineConfig, usersWithPermission } from "@/modules/maintenance/data/notify";
import { loadCloserSettle } from "@/modules/maintenance/data/expense-tracking";
import { logActivity } from "@/modules/maintenance/data/activity";

/**
 * การจัดการผู้ใช้/บทบาท ย้ายไปหลังบ้านกลางที่ /admin/users แล้ว
 * หน้านี้เหลือเฉพาะการตั้งค่าที่เป็นของโมดูลแจ้งซ่อมบำรุงจริง ๆ (LINE OA ของบริษัท)
 */
async function requireAdmin(): Promise<string> {
  const s = await requireOrg();
  if (!hasPermission(s, MAINT_PERMS.admin)) {
    throw new Error("ไม่มีสิทธิ์");
  }
  return s.orgId;
}

/** กำหนดบันทึกค่าใช้จ่าย (lib/expense-deadline.ts) — ไม่ใส่วันเริ่มใช้ = ปิด */
export async function saveExpenseTrackingAction(formData: FormData) {
  const orgId = await requireAdmin();
  const fromRaw = String(formData.get("from") ?? "").trim();
  if (fromRaw && !/^\d{4}-\d{2}-\d{2}$/.test(fromRaw)) throw new Error("วันเริ่มใช้ไม่ถูกต้อง");
  const days = Number(formData.get("days"));
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error("จำนวนวันต้องอยู่ระหว่าง 1–90");
  const allowed = new Set(await usersWithPermission(orgId, MAINT_PERMS.expenseManage));
  const recorderIds = formData.getAll("recorderIds").map(String).filter((id) => allowed.has(id));
  if (fromRaw && recorderIds.length === 0) throw new Error("เลือกผู้บันทึกค่าใช้จ่ายอย่างน้อย 1 คนก่อนเปิดใช้");
  const data = {
    expenseTrackFrom: fromRaw ? new Date(`${fromRaw}T00:00:00.000Z`) : null,
    expenseTrackDays: days,
    expenseRecorderIds: recorderIds,
    expenseRecorderOnly: formData.get("recorderOnly") === "1",
  };
  await prisma.performanceSetting.upsert({ where: { orgId }, create: { orgId, ...data }, update: data });
  await logActivity(orgId, {
    userId: (await requireOrg()).userId,
    entity: "settings",
    action: "update",
    summary: fromRaw ? `ตั้งกำหนดบันทึกค่าใช้จ่าย เริ่ม ${fromRaw} · ${days} วัน · ผู้บันทึก ${recorderIds.length} คน` : "ปิดกำหนดบันทึกค่าใช้จ่าย",
  });
  revalidatePath("/maintenance/settings");
  revalidatePath("/maintenance/work-orders");
}

/**
 * งานจาก PR/PO ที่ค้าง (modules/report_task/lib/po-board.ts) — วันของแต่ละขั้น + วันเริ่มหักคะแนน
 * ไม่ใส่วันเริ่มหัก = ไม่หัก (ยังขึ้นเป็นงานพร้อมกำหนดส่งบนบอร์ดงาน) · ใบที่เข้าขั้นก่อนวันเริ่มหักไม่โดนหักย้อนหลัง
 */
export async function savePoTasksAction(formData: FormData) {
  const orgId = await requireAdmin();
  const num = (k: string) => Number(formData.get(k));
  const [pending, approved, ordered] = [num("pending"), num("approved"), num("ordered")];
  for (const n of [pending, approved, ordered]) if (!Number.isInteger(n) || n < 1 || n > 60) throw new Error("จำนวนวันต้องอยู่ระหว่าง 1–60");
  const fromRaw = String(formData.get("dockFrom") ?? "").trim();
  if (fromRaw && !/^\d{4}-\d{2}-\d{2}$/.test(fromRaw)) throw new Error("วันเริ่มหักไม่ถูกต้อง");
  const data = {
    poDaysPending: pending,
    poDaysApproved: approved,
    poDaysOrdered: ordered,
    poDockFrom: fromRaw ? new Date(`${fromRaw}T00:00:00.000Z`) : null,
  };
  await prisma.performanceSetting.upsert({ where: { orgId }, create: { orgId, ...data }, update: data });
  await logActivity(orgId, {
    userId: (await requireOrg()).userId,
    entity: "settings",
    action: "update",
    summary: `ตั้งงาน PR/PO ค้าง: รออนุมัติ ${pending} วัน · รอเริ่มซื้อ ${approved} วัน · กำลังซื้อ ${ordered} วัน · ${fromRaw ? `เริ่มหักคะแนน ${fromRaw}` : "ไม่หักคะแนน"}`,
  });
  revalidatePath("/maintenance/settings");
  revalidatePath("/report-task/tasks");
}

/** ฟอร์มเพิ่มค่าใช้จ่ายแบบย่อ (data/expense-tracking.ts loadExpenseSimpleForm) — ค่าตั้งต้นปิด */
export async function saveExpenseSimpleFormAction(formData: FormData) {
  const orgId = await requireAdmin();
  const enabled = formData.get("enabled") === "1";
  await prisma.performanceSetting.upsert({ where: { orgId }, create: { orgId, expenseSimpleForm: enabled }, update: { expenseSimpleForm: enabled } });
  await logActivity(orgId, {
    userId: (await requireOrg()).userId,
    entity: "settings",
    action: "update",
    summary: `${enabled ? "เปิด" : "ปิด"}ฟอร์มเพิ่มค่าใช้จ่ายแบบย่อ`,
  });
  revalidatePath("/maintenance/settings");
  revalidatePath("/maintenance/expenses");
}

/** ผู้ปิดงานจบใบเองได้ (lib/closer-settle.ts) — ค่าตั้งต้นปิด · ตอนเปิดเลือกแจ้งวิธีใช้ให้คนที่ปิดงานได้ */
export async function saveCloserSettleAction(formData: FormData) {
  const orgId = await requireAdmin();
  const userId = (await requireOrg()).userId;
  const enabled = formData.get("enabled") === "1";
  const was = await loadCloserSettle(orgId);
  await prisma.performanceSetting.upsert({ where: { orgId }, create: { orgId, closerSettle: enabled }, update: { closerSettle: enabled } });
  let told = 0;
  if (enabled && !was && formData.get("tell") === "1") {
    const bosses = new Set((await prisma.user.findMany({ where: { orgId, roles: { some: { role: { code: "CEO" } } } }, select: { id: true } })).map((u) => u.id));
    const people = [...new Set([...(await usersWithPermission(orgId, MAINT_PERMS.workorderComplete)), ...(await usersWithPermission(orgId, MAINT_PERMS.workorderManage))])].filter((id) => id !== userId && !bosses.has(id));
    told = people.length;
    await notifyUsers(orgId, people, {
      title: "วิธีปิดใบแจ้งซ่อมแบบใหม่: ใส่ค่าใช้จ่ายเองได้แล้ว",
      body: "กดยืนยันงานเสร็จสิ้น แนบรูป แล้วเลือก: ไม่มีค่าใช้จ่าย = ตรวจผ่านแล้วจบเลย · รู้ราคาแล้ว ใส่ราคา = ตรวจผ่านแล้วจบเลย · ยังไม่รู้ราคา = ตรวจผ่านแล้วส่งต่อให้คนลงค่าใช้จ่าย",
      type: "work_order",
      referenceId: "close-howto",
    });
  }
  await logActivity(orgId, {
    userId,
    entity: "settings",
    action: "update",
    summary: `${enabled ? "เปิด" : "ปิด"}ให้ผู้ปิดงานใส่ค่าใช้จ่ายใบแจ้งซ่อมเอง${told ? ` · แจ้งวิธีใช้ ${told} คน` : ""}`,
  });
  revalidatePath("/maintenance/settings");
  revalidatePath("/maintenance/work-orders");
}

/** ใบ PM อัตโนมัติส่งตรวจ ผ่าน/ไม่ผ่าน โดยคนสร้างแผน PM (ผู้ใช้ 6/12/2569) — ค่าตั้งต้นปิด */
export async function savePmReviewAction(formData: FormData) {
  const orgId = await requireAdmin();
  const enabled = formData.get("enabled") === "1";
  await prisma.performanceSetting.upsert({ where: { orgId }, create: { orgId, pmReviewEnabled: enabled }, update: { pmReviewEnabled: enabled } });
  await logActivity(orgId, {
    userId: (await requireOrg()).userId,
    entity: "settings",
    action: "update",
    summary: `${enabled ? "เปิด" : "ปิด"}การส่งตรวจใบงาน PM (คนสร้างแผน PM เป็นคนตรวจ)`,
  });
  revalidatePath("/maintenance/settings");
}

/** ตรวจใบงานก่อนบันทึกค่าใช้จ่าย (lib/work-order-review.ts) — ค่าตั้งต้นเปิด */
export async function saveWoReviewAction(formData: FormData) {
  const orgId = await requireAdmin();
  const enabled = formData.get("enabled") === "1";
  await prisma.performanceSetting.upsert({ where: { orgId }, create: { orgId, woReviewEnabled: enabled }, update: { woReviewEnabled: enabled } });
  await logActivity(orgId, {
    userId: (await requireOrg()).userId,
    entity: "settings",
    action: "update",
    summary: `${enabled ? "เปิด" : "ปิด"}การตรวจใบงานก่อนบันทึกค่าใช้จ่าย`,
  });
  revalidatePath("/maintenance/settings");
}

export async function saveLineConfigAction(formData: FormData) {
  const orgId = await requireAdmin();
  const token = String(formData.get("token") ?? "").trim() || null;
  const enabled = formData.get("enabled") === "1";
  await upsertLineConfig(orgId, token, enabled);
  // ไม่เก็บ token ลงบันทึก (เป็นความลับ) — บอกแค่ว่าเปลี่ยนหรือไม่
  await logActivity(orgId, {
    userId: (await requireOrg()).userId,
    entity: "settings",
    action: "update",
    summary: `ตั้งค่า LINE: ${enabled ? "เปิด" : "ปิด"}การส่ง${token ? " (บันทึก token)" : ""}`,
    detail: { enabled, tokenSet: !!token },
  });
  revalidatePath("/maintenance/settings");
}

/** รับของแล้วต้องให้คนเปิด PR ตรวจรับ ผ่าน/ไม่ผ่าน (ผู้ใช้ 7/12/2569) — ค่าตั้งต้นปิด */
export async function savePoInspectAction(formData: FormData) {
  const orgId = await requireAdmin();
  const enabled = formData.get("enabled") === "1";
  await prisma.performanceSetting.upsert({ where: { orgId }, create: { orgId, poInspectEnabled: enabled }, update: { poInspectEnabled: enabled } });
  await logActivity(orgId, {
    userId: (await requireOrg()).userId,
    entity: "settings",
    action: "update",
    summary: `${enabled ? "เปิด" : "ปิด"}การตรวจรับของใบสั่งซื้อ (คนเปิด PR เป็นคนตรวจ)`,
  });
  revalidatePath("/maintenance/settings");
}
