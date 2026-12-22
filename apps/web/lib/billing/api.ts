import "server-only";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { ADMIN_PERMS } from "@/modules/admin/permissions";
import type { Failure } from "./service";

/** ผู้ดูแลบริษัทที่ล็อกอินอยู่ — ไม่ใช่ = ตอบ error พร้อม status ให้ route ส่งต่อ */
export async function billingCaller(session: OrgSession | null): Promise<{ session: OrgSession } | { response: Response }> {
  if (!session) return { response: Response.json({ error: "ยังไม่ได้เข้าสู่ระบบ" }, { status: 401 }) };
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) return { response: Response.json({ error: "ต้องเป็นผู้ดูแลบริษัท" }, { status: 403 }) };
  const org = await prisma.organization.findUnique({ where: { id: session.orgId }, select: { signupSource: true } });
  if (org?.signupSource !== "self") return { response: Response.json({ error: "บริษัทนี้ไม่มีค่าบริการที่ต้องชำระ" }, { status: 404 }) };
  return { session };
}

const STATUS: Record<Failure["code"], number> = { forbidden: 403, closed: 404, invalid: 400, limit: 429, failed: 502 };
export const failureResponse = (f: Failure) => Response.json({ error: f.error, code: f.code }, { status: STATUS[f.code] });
