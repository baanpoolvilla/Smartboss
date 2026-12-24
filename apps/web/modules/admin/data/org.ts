import "server-only";
import { prisma } from "@smartboss/database";
import { moduleRegistry } from "@/module-registry";
import { activeWorkerCount } from "@/lib/worker-role";
import { WORKERS_MENU_CODE } from "@/modules/daily_worker/permissions";

export async function getOrganization(orgId: string) {
  return prisma.organization.findUnique({ where: { id: orgId } });
}

/**
 * โมดูลในแคตตาล็อกทั้งหมด + สถานะของบริษัทนี้
 * "ยังไม่พร้อมใช้" = มีในแคตตาล็อกแต่ยังไม่มีโค้ดใน registry (โมดูลอนาคต)
 */
export async function listOrgModules(orgId: string) {
  const [modules, orgModules, workers] = await Promise.all([
    prisma.module.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.orgModule.findMany({ where: { orgId } }),
    activeWorkerCount(orgId),
  ]);

  const enabled = new Map(orgModules.map((om) => [om.moduleId, om.isEnabled]));
  const installed = new Set(moduleRegistry.map((m) => m.id));

  // เมนู "คนงาน" เป็นส่วนหนึ่งของระบบบุคคล — ไม่ได้เปิดระบบบุคคลก็ไม่มีอะไรให้เปิด/ปิด
  const hrOn = modules.some((m) => m.code === "hr" && enabled.get(m.id));

  // แถวเมนูคนงานอยู่ใต้ระบบบุคคลทันที — เป็นส่วนย่อยของกัน หาเจอง่าย
  const order = (m: (typeof modules)[number]) => (m.code === WORKERS_MENU_CODE ? (modules.find((x) => x.code === "hr")?.sortOrder ?? 0) + 0.5 : m.sortOrder);

  return [...modules]
    .sort((a, b) => order(a) - order(b))
    .filter((m) => !moduleRegistry.some((r) => r.id === m.code && r.alwaysOn))
    .filter((m) => m.code !== WORKERS_MENU_CODE || hrOn)
    .map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      color: m.color,
      /** มีโค้ดอยู่ในระบบแล้วหรือยัง */
      installed: installed.has(m.code),
      // ยังมีคนงานอยู่ = เมนูคนงานเปิดเสมอ (ตรงกับ lib/nav-data.ts)
      enabled: (enabled.get(m.id) ?? false) || (m.code === WORKERS_MENU_CODE && workers > 0),
      /** คนงานที่ยังใช้งานอยู่ — เฉพาะแถวเมนูคนงาน (มากกว่า 0 = ปิดไม่ได้) */
      activeWorkers: m.code === WORKERS_MENU_CODE ? workers : 0,
    }));
}

export type OrgModuleRow = Awaited<ReturnType<typeof listOrgModules>>[number];

export async function listAuditLogs(orgId: string, limit = 100) {
  // audit_logs ไม่มี org_id → กรองผ่าน user ที่สังกัดบริษัทนี้
  const users = await prisma.user.findMany({
    where: { orgId },
    select: { id: true, name: true },
  });
  const nameById = new Map(users.map((u) => [u.id, u.name]));

  const logs = await prisma.auditLog.findMany({
    // actorOrgId = คนที่ลบบัญชีไปแล้ว ประวัติของเขายังต้องเห็น
    where: { OR: [{ userId: { in: users.map((u) => u.id) } }, { actorOrgId: orgId }] },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return logs.map((l) => ({
    id: l.id,
    userName: l.userId ? (nameById.get(l.userId) ?? "-") : (l.actorName ?? "ระบบ"),
    module: l.module,
    action: l.action,
    targetId: l.targetId,
    ip: l.ip,
    createdAt: l.createdAt,
  }));
}
