"use server";

import { hasPermission, requireOrg } from "@smartboss/auth";

import { REQ_PERMS } from "./permissions";
import { hideTypedName } from "./lib/hidden-names";

/** เอาชื่อออกจากแถว "เคยลงไว้" — คนที่ลงใบให้คนอื่นได้ (เห็นแถวนี้) เท่านั้น · ซ่อนอย่างเดียว ไม่แตะใบเก่า */
export async function hideTypedNameAction(name: string): Promise<{ ok: boolean; error?: string }> {
  const session = await requireOrg();
  if (!hasPermission(session, REQ_PERMS.fileOthers)) return { ok: false, error: "ไม่มีสิทธิ์" };
  const clean = String(name ?? "").slice(0, 120);
  if (!clean.trim()) return { ok: false, error: "ไม่พบชื่อ" };
  const ok = await hideTypedName(session.orgId, clean, session.userId);
  return ok ? { ok: true } : { ok: false, error: "บันทึกไม่สำเร็จ ลองอีกครั้ง" };
}
