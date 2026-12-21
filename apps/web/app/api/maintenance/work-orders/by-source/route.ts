import { prisma } from "@smartboss/database";
import { hasPermission, requireOrg } from "@smartboss/auth";

import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { isWorkOrderSourceLink } from "@/modules/maintenance/lib/report-prefill";

/**
 * มีใบแจ้งซ่อมที่เปิดจากข้อความรีพอต/แชทนี้แล้วหรือยัง (ผู้ใช้ 21/12/2569 — พี่เปิดใบจากรีพอตแล้วอีกคนเปิดซ้ำ ได้ 2 ใบ)
 * เช็กจากลิงก์ต้นทางที่ใบเก็บไว้ (source_link) ไม่ต้องเพิ่มคอลัมน์ · ใบที่ยกเลิกแล้วไม่นับ · ใบส่วนตัวของคนอื่นไม่เห็น
 * เรียกก่อนกด "เปิดใบแจ้งซ่อม" — คนที่เปิดใบได้เท่านั้น
 */
export async function GET(req: Request) {
  const session = await requireOrg();
  if (!hasPermission(session, MAINT_PERMS.workorderManage)) return Response.json({ error: "ไม่มีสิทธิ์" }, { status: 403 });
  const link = new URL(req.url).searchParams.get("link") ?? "";
  if (!isWorkOrderSourceLink(link)) return Response.json({ items: [] });
  const rows = await prisma.workOrder.findMany({
    where: {
      orgId: session.orgId,
      sourceLink: link,
      status: { not: "cancelled" },
      OR: [{ isPrivate: false }, { createdBy: session.userId }],
    },
    select: { id: true, code: true, title: true, status: true },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  return Response.json({ items: rows });
}
