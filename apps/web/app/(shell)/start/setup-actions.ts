"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { audit, hasPermission, requireOrg, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { InviteError, createLinkInvite } from "@/modules/admin/data/invites";
import { tidyThaiMarks } from "@/modules/shared-text/tidy-thai";
import { WorkforceError, WorkforceUnavailableError, wfFetch } from "@/modules/hr/lib/api";
import { mergeOnboarding, selfSignupState } from "@/lib/onboarding/state";
import { ensureRegistered, registerByEmail } from "@/lib/onboarding/team-register";
import { SetupError, saveWorkplace, type WorkplaceInput } from "@/lib/onboarding/workplace";
import { boardHeads, setBoardHead } from "@/lib/onboarding/board-head";
import { hiredOnError } from "@/lib/onboarding/work-rules";

/** ปุ่มบันทึกของหน้าตั้งค่าเริ่มต้น 3 หน้า — คนที่จัดการบริษัทได้ และเฉพาะบริษัทที่สมัครเอง */
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function guard(): Promise<OrgSession> {
  const s = await requireOrg();
  if (!hasPermission(s, ADMIN_PERMS.orgManage)) throw new SetupError("บัญชีนี้ไม่มีสิทธิ์ตั้งค่าบริษัท");
  if (!(await selfSignupState(s.orgId))) throw new SetupError("หน้านี้ใช้ได้เฉพาะบริษัทที่สมัครใช้งานเอง");
  return s;
}

async function run<T extends object>(fn: (s: OrgSession) => Promise<T>): Promise<Result<T>> {
  try {
    const out = await fn(await guard());
    revalidatePath("/start", "layout");
    revalidatePath("/");
    return { ok: true, ...out };
  } catch (e) {
    if (e instanceof SetupError || e instanceof InviteError) return { ok: false, error: e.message };
    if (e instanceof WorkforceUnavailableError || e instanceof WorkforceError) {
      console.error("[onboarding] save failed", e);
      return { ok: false, error: "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง" };
    }
    throw e;
  }
}

export async function saveWorkplaceAction(input: WorkplaceInput): Promise<Result<{ failed: number }>> {
  return run(async (s) => {
    const out = await saveWorkplace(s.orgId, s.userId, input);
    await audit({ userId: s.userId, action: "ONBOARDING_WORKPLACE_SAVED", targetId: s.orgId, detail: { start: input.start, end: input.end, daysOff: input.daysOff } });
    return out;
  });
}

const TEAM_LINK_DAYS = 30;
const TEAM_LINK_USES = 200;
const LEAD_LINK_DAYS = 14;

/** STAFF = ลิงก์เดียวทั้งทีม · บทบาทอื่น = ลิงก์เฉพาะคน ใช้ได้ครั้งเดียว */
export async function createStartLinkAction(roleCode: string): Promise<Result<{ link: string }>> {
  return run(async (s) => {
    if (!hasPermission(s, ADMIN_PERMS.userManage)) throw new SetupError("บัญชีนี้ไม่มีสิทธิ์เชิญคน");
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
    const actor = { orgId: s.orgId, userId: s.userId, canAssignAnyRole: hasPermission(s, ADMIN_PERMS.roleManage) };
    const team = roleCode === "STAFF";
    return { link: await createLinkInvite(actor, `${proto}://${host}`, roleCode, null, team ? TEAM_LINK_DAYS : LEAD_LINK_DAYS, team ? TEAM_LINK_USES : 1) };
  });
}

async function member(orgId: string, userId: string) {
  const user = await prisma.user.findFirst({ where: { orgId, id: userId, isActive: true }, select: { id: true, name: true, email: true, departmentId: true } });
  if (!user) throw new SetupError("ไม่พบคนนี้ในบริษัทแล้ว ลองเปิดหน้านี้ใหม่");
  return user;
}

export interface PersonInput {
  userId: string;
  firstName: string;
  lastName: string;
  departmentId: string;
  hiredOn: string;
  /** หัวหน้า: ให้เห็นงานของคนในแผนกนี้ไหม (ไม่ส่ง = ไม่แตะ) */
  heads?: boolean;
}

/** ตั้งทั้งสองที่ (หน้าแผนก + บอร์ดงาน) ให้ตรงกัน · หัวหน้าแผนก = เห็นและตรวจงานของคนในแผนก · ใช้กับตำแหน่งหัวหน้าเท่านั้น */
async function setHead(s: OrgSession, userId: string, departmentId: string, on: boolean) {
  if (!hasPermission(s, ADMIN_PERMS.departmentManage)) throw new SetupError("บัญชีนี้ไม่มีสิทธิ์ตั้งหัวหน้าแผนก");
  // แผนกมีหัวหน้าคนอื่นอยู่แล้ว ไม่ตั้งทับ
  if (!(await setBoardHead(s.orgId, userId, departmentId, on, s.userId))) return;
  if (on) await prisma.departmentHead.upsert({ where: { departmentId_userId: { departmentId, userId } }, create: { departmentId, userId }, update: {} });
  else if ((await prisma.departmentHead.deleteMany({ where: { departmentId, userId } })).count === 0) return;
  await audit({ userId: s.userId, action: on ? "DEPARTMENT_HEAD_ADDED" : "DEPARTMENT_HEAD_REMOVED", targetId: departmentId, detail: { userId } });
}
const isLead = async (orgId: string, userId: string) => (await prisma.userRole.count({ where: { userId, user: { orgId }, role: { code: "MANAGER" } } })) > 0;

export async function savePersonAction(input: PersonInput): Promise<Result> {
  return run(async (s) => {
    const firstName = tidyThaiMarks(input.firstName.trim()).slice(0, 100);
    const lastName = tidyThaiMarks(input.lastName.trim()).slice(0, 100);
    if (!firstName || !lastName) throw new SetupError("กรอกชื่อและนามสกุล");
    const badDate = hiredOnError(input.hiredOn);
    if (badDate) throw new SetupError(badDate);
    const user = await member(s.orgId, input.userId);
    if (input.departmentId && !(await prisma.department.findFirst({ where: { orgId: s.orgId, id: input.departmentId }, select: { id: true } }))) throw new SetupError("ไม่พบแผนกนี้");
    const row = (await registerByEmail(s.orgId)).get(user.email.toLowerCase());
    if (!row?.employmentId) throw new SetupError("คนนี้ยังไม่อยู่ในทะเบียนพนักงาน");
    const lead = input.heads !== undefined && (await isLead(s.orgId, user.id));
    if (lead && input.heads && input.departmentId) {
      const now = (await boardHeads(s.orgId)).get(input.departmentId);
      if (now && now.id !== user.id) throw new SetupError(`แผนกนี้มี ${now.name} เป็นหัวหน้าอยู่แล้ว แผนกหนึ่งมีหัวหน้าได้คนเดียว`);
    }
    if (row.firstName !== firstName || row.lastName !== lastName) await wfFetch(`/people/${row.personId}`, { method: "PATCH", body: { first_name: firstName, last_name: lastName } });
    if (row.hiredOn !== input.hiredOn) await wfFetch(`/employments/${row.employmentId}`, { method: "PATCH", body: { hired_on: input.hiredOn } });
    await prisma.user.update({ where: { id: user.id }, data: { name: `${firstName} ${lastName}`, departmentId: input.departmentId || null } });
    if (lead) {
      // ย้ายแผนก = เลิกเป็นหัวหน้าแผนกเดิม
      if (user.departmentId && user.departmentId !== input.departmentId) await setHead(s, user.id, user.departmentId, false);
      if (input.departmentId) await setHead(s, user.id, input.departmentId, !!input.heads);
    }
    await mergeOnboarding(s.orgId, "checked", { [user.id]: true });
    await audit({ userId: s.userId, action: "ONBOARDING_PERSON_CHECKED", targetId: user.id, detail: { from: { name: user.name, hiredOn: row.hiredOn }, to: { name: `${firstName} ${lastName}`, hiredOn: input.hiredOn } } });
    return {};
  });
}

export async function confirmTeamAction(userIds: string[]): Promise<Result> {
  return run(async (s) => {
    const own = await prisma.user.findMany({ where: { orgId: s.orgId, isActive: true, id: { in: userIds.slice(0, 1000) } }, select: { id: true, departmentId: true, roles: { select: { role: { select: { code: true } } } } }, orderBy: { createdAt: "asc" } });
    if (own.length === 0) throw new SetupError("ไม่มีรายชื่อให้ยืนยัน");
    // หน้าจอบอกไว้แล้วว่ายืนยัน = ตั้งเป็นหัวหน้าแผนกที่อยู่ (คนที่เป็นหัวหน้าแผนกอื่นอยู่แล้วไม่แตะ)
    const heading = new Set([...(await boardHeads(s.orgId)).values()].map((h) => h.id));
    for (const u of own) if (u.departmentId && !heading.has(u.id) && u.roles.some((r) => r.role.code === "MANAGER")) await setHead(s, u.id, u.departmentId, true);
    await mergeOnboarding(s.orgId, "checked", Object.fromEntries(own.map((u) => [u.id, true])));
    return {};
  });
}

/** เจ้าของ/Boss ที่อยากลงเวลาด้วย — ขึ้นทะเบียนและให้เวลาทำงานเดียวกับทีม */
export async function addToClockAction(userId: string): Promise<Result> {
  return run(async (s) => {
    const user = await member(s.orgId, userId);
    await mergeOnboarding(s.orgId, "clock", { [user.id]: true });
    if (!(await ensureRegistered(s.orgId, user.id))) throw new SetupError("ยังเพิ่มไม่ได้ ลองใหม่อีกครั้ง");
    return {};
  });
}
