import "server-only";
import { loadAuthUser, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { getOrgPlan, planAtLeast } from "@/modules/report_task/lib/plan";
import { WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";
import { readBriefSettings } from "./server";
import type { BossBriefSettings } from "./types";

/** จำนวนคำถามต่อคนต่อวันของพนักงาน ถ้าบริษัทไม่ได้ตั้งเอง */
export const DEFAULT_STAFF_DAILY = 10;

export interface AssistantAccess {
  /** session ที่บทบาท/สิทธิ์อ่านสดจากฐานข้อมูล — ใช้ค่านี้ตรวจสิทธิ์ต่อ */
  session: OrgSession;
  userName: string;
  boss: boolean;
  settings: BossBriefSettings;
  /** บริษัทเปิดให้ผู้ช่วยร่างรายการ */
  drafts: boolean;
  /** โมดูลที่บริษัทเปิดใช้ */
  modules: Set<string>;
}

/**
 * ใครใช้ผู้ช่วย AI ได้ตอนนี้ — ด่านเดียวของทุกทาง (ดูแชท ถาม ให้คะแนนคำตอบ กดยืนยันร่าง)
 * Boss (CEO) ใช้ได้ตามเดิม · พนักงานใช้ได้เมื่อบริษัทเปิดสวิตช์ (ค่าเริ่มต้นปิด) · คนงานรายวันใช้ไม่ได้
 */
export async function assistantAccess(session: OrgSession): Promise<AssistantAccess | null> {
  const settings = await readBriefSettings(session.orgId);
  const staffOn = settings.staffAssistant === true;
  if (!staffOn && !session.roles.includes("CEO")) return null;
  if (settings.assistantEnabled === false) return null;
  const [plan, user, enabled] = await Promise.all([
    getOrgPlan(session.orgId),
    loadAuthUser(session.userId),
    prisma.orgModule.findMany({ where: { orgId: session.orgId, isEnabled: true }, select: { module: { select: { code: true } } } }),
  ]);
  if (!planAtLeast(plan, "PRO")) return null;
  if (!user || user.orgId !== session.orgId) return null;
  const boss = user.roles.includes("CEO");
  if (!boss && (!staffOn || user.roles.includes(WORKER_ROLE_CODE))) return null;
  return {
    session: { userId: session.userId, orgId: session.orgId, roles: user.roles, permissions: user.permissions },
    userName: user.name,
    boss,
    settings,
    drafts: settings.assistantDrafts === true,
    modules: new Set(enabled.map((m) => m.module.code)),
  };
}
