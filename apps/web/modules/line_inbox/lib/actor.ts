import "server-only";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { LINE_INBOX_PERMS } from "../permissions";
import { lineInboxEnabled } from "./env";
import { InboxError, type Actor } from "./service";

/** ทุก API ของหน้านี้ผ่านตรงนี้: สวิตช์ของบริษัท + สิทธิ์ */
export async function inboxActor(session: OrgSession, need: "access" | "manage" = "access"): Promise<Actor> {
  if (!(await lineInboxEnabled(session.orgId))) throw new InboxError("บริษัทนี้ยังไม่ได้เปิดใช้แชทกลุ่ม LINE", 404);
  if (!hasPermission(session, LINE_INBOX_PERMS[need])) throw new InboxError("ไม่มีสิทธิ์ใช้งานส่วนนี้", 403);
  const user = await prisma.user.findFirst({ where: { orgId: session.orgId, id: session.userId }, select: { name: true } });
  return { orgId: session.orgId, userId: session.userId, name: user?.name ?? "", canManage: hasPermission(session, LINE_INBOX_PERMS.manage) };
}

export function inboxErrorResponse(err: unknown): Response {
  if (err && typeof err === "object" && "digest" in err && String((err as { digest: unknown }).digest).startsWith("NEXT_")) throw err;
  if (err instanceof InboxError) return Response.json({ error: err.message }, { status: err.status });
  console.error("[line-inbox]", err);
  return Response.json({ error: "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง" }, { status: 500 });
}
