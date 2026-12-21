import "server-only";
import { redirect } from "next/navigation";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { SALARY_PERMS } from "../permissions";
import { salaryAccess, type SalaryAccess } from "./access";

/** เปิดหน้าของโมดูล — ต้องมีสิทธิ์เข้าเมนูเงินเดือน · `edit` = หน้าจัดการ (CEO + คนที่ CEO เลือก) */
export async function salaryGate(session: Awaited<ReturnType<typeof requireOrg>>, opts: { edit?: boolean; manageAccess?: boolean } = {}): Promise<{ redirect: string } | { access: SalaryAccess }> {
  if (!hasPermission(session, SALARY_PERMS.access) && !session.roles.includes("CEO")) return { redirect: "/" };
  const access = await salaryAccess(session);
  if ((opts.edit && !access.canEdit) || (opts.manageAccess && !access.canManageAccess)) return { redirect: "/salary" };
  return { access };
}

export async function salaryPage(opts: { edit?: boolean; manageAccess?: boolean } = {}) {
  const session = await requireOrg();
  const gate = await salaryGate(session, opts);
  if ("redirect" in gate) redirect(gate.redirect);
  return { session, access: gate.access };
}

export async function actorOf(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return { userId, name: u?.name ?? "ผู้ใช้" };
}
