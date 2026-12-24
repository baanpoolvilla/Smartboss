"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { deleteFiles } from "@/modules/maintenance/lib/storage";
import { NOT_WORKER } from "@/lib/worker-role";
import { postWorkOrderCard } from "@/modules/chat/data/task-cards";
import { notifyUser, usersWithPermission } from "@/modules/maintenance/data/notify";
import { addWorkOrderComment, createWorkOrder, updateWorkOrder } from "@/modules/maintenance/data/work-orders";
import { putWoFiles } from "@/modules/maintenance/lib/wo-media-store";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";

export interface IssueReportState {
  error?: string;
  code?: string;
  receiver?: string;
}

/**
 * คนรับเรื่อง: ผู้ดูแลบ้านหลังนั้น → เจ้าของบริษัท → Boss → คนแรกที่จัดการใบงานได้
 * (ต้องจัดการใบงานได้จริง ไม่งั้นมอบต่อ/ตั้งกำหนดส่งไม่ได้)
 */
async function pickReceiver(orgId: string, caretakerId: string | null): Promise<{ id: string; name: string } | null> {
  const managers = new Set(await usersWithPermission(orgId, MAINT_PERMS.workorderManage));
  if (managers.size === 0) return null;
  const [org, people] = await Promise.all([
    prisma.organization.findUnique({ where: { id: orgId }, select: { ownerUserId: true } }),
    prisma.user.findMany({
      where: { orgId, isActive: true, id: { in: [...managers] }, ...NOT_WORKER },
      select: { id: true, name: true, roles: { select: { role: { select: { code: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  return (
    people.find((p) => p.id === caretakerId) ??
    people.find((p) => p.id === org?.ownerUserId) ??
    people.find((p) => p.roles.some((r) => r.role.code === "CEO")) ??
    people[0] ??
    null
  );
}

/**
 * พนักงานแจ้งของเสีย (ผู้ใช้ 23/12/2569) — รับแค่สถานที่ อาการ รูป และ "ด่วน"
 * ใบที่ได้เป็นของคนรับเรื่อง (คนเปิด = ผู้รับผิดชอบ = คนรับเรื่อง) จึงมอบต่อ/ตั้งกำหนดส่ง/ตรวจงานได้ตามปกติ
 * คนแจ้งอยู่ใน CC เพื่อติดตามได้ แต่แก้หรือตรวจใบไม่ได้ · ยังไม่มีกำหนดส่ง จึงไม่มีใครถูกหักคะแนนจนกว่าจะตั้ง
 */
export async function reportIssueAction(_prev: IssueReportState, formData: FormData): Promise<IssueReportState> {
  const s = await requireOrg();
  if (!hasPermission(s, MAINT_PERMS.workorderReport)) return { error: "ไม่มีสิทธิ์แจ้งของเสีย" };

  const propertyId = String(formData.get("propertyId") ?? "");
  const title = String(formData.get("title") ?? "").trim().slice(0, 200);
  const detail = String(formData.get("description") ?? "").trim().slice(0, 4000);
  if (!propertyId) return { error: "เลือกสถานที่ก่อน" };
  if (!title) return { error: "พิมพ์ว่าอะไรเสียก่อน" };

  const property = await prisma.property.findFirst({ where: { orgId: s.orgId, id: propertyId }, select: { id: true, name: true, caretakerId: true } });
  if (!property) return { error: "ไม่พบสถานที่นี้" };
  const receiver = await pickReceiver(s.orgId, property.caretakerId);
  if (!receiver) return { error: "ยังไม่มีใครรับเรื่องแจ้งซ่อม ให้ผู้ดูแลบริษัทตั้งสิทธิ์ก่อน" };

  const me = await prisma.user.findFirst({ where: { orgId: s.orgId, id: s.userId }, select: { name: true } });
  const reporter = me?.name ?? "พนักงาน";
  const photos = formData.getAll("photos").filter((f): f is File => f instanceof File);
  const photoUrls = await putWoFiles(`${s.orgId}/maintenance/work-orders`, photos);

  const { workOrder: wo, duplicate } = await createWorkOrder(s.orgId, {
    propertyId: property.id,
    title,
    description: [`แจ้งโดย ${reporter}`, detail].filter(Boolean).join("\n"),
    priority: formData.get("urgent") === "1" ? "urgent" : "medium",
    dueDate: null,
    assignedTo: receiver.id,
    createdBy: receiver.id,
    ccUserIds: receiver.id === s.userId ? [] : [s.userId],
    photoUrls,
    requiresExpense: true,
  });
  // "ซ้ำ" = คนรับ/บ้าน/หัวข้อเดียวกันในไม่กี่นาที — คนเดิมกดซ้ำ กับอีกคนแจ้งเรื่องเดียวกัน ต้องแยกกัน
  const pressedTwice = duplicate && (wo.ccUserIds.includes(s.userId) || receiver.id === s.userId);
  if (pressedTwice) {
    if (photoUrls.length > 0) await deleteFiles(photoUrls).catch(() => 0);
  } else if (duplicate) {
    // อีกคนแจ้งเรื่องเดียวกัน: รูปและรายละเอียดของเขาต้องไม่หาย — เก็บเข้าใบเดิมและให้เขาติดตามด้วย
    await updateWorkOrder(s.orgId, wo.id, { ccUserIds: [...wo.ccUserIds, s.userId], photoUrls: [...wo.photoUrls, ...photoUrls] });
    await addWorkOrderComment(s.orgId, wo.id, s.userId, [`${reporter} แจ้งเรื่องเดียวกัน`, detail].filter(Boolean).join("\n"));
    await notifyUser(s.orgId, receiver.id, {
      title: `🛠️ ${reporter} แจ้งเรื่องเดียวกันเพิ่ม: ${title}`,
      body: detail || property.name,
      type: "work_order",
      referenceId: wo.id,
    });
  } else {
    await addWorkOrderComment(s.orgId, wo.id, s.userId, "แจ้งของเสีย", null, { kind: "log" });
    await notifyUser(s.orgId, receiver.id, {
      title: `🛠️ ${reporter} แจ้งของเสีย: ${title}`,
      body: `${property.name} · ยังไม่ได้ตั้งกำหนดส่ง เปิดใบเพื่อมอบหมาย`,
      type: "work_order",
      referenceId: wo.id,
      line: `🛠️ แจ้งของเสีย\n📝 ${title}\n🏠 ${property.name}\n👤 ${reporter}\nเข้าไปมอบหมายในระบบ Smartboss`,
    });
    if (receiver.id !== s.userId) await postWorkOrderCard(s.orgId, { assignerId: s.userId, assigneeId: receiver.id, workOrderId: wo.id, title, dueDate: null });
  }

  revalidatePath("/maintenance/work-orders");
  return { code: wo.code ?? "", receiver: receiver.name };
}
