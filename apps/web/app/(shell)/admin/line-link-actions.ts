"use server";

import { audit, hasPermission, requireOrg, type OrgSession } from "@smartboss/auth";
import { createLineInvite, inviteEligibility, pendingLineInvite, personOfUser, phoneDigits, unlinkLine } from "@/lib/line-invite";
import { lineLoginConfigured } from "@/lib/line";
import { accountOfEmployment } from "@/lib/offboarding";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { assertCanManage } from "@/modules/admin/data/role-authority";
import { assertManageableUser } from "@/modules/admin/data/user-guards";
import { wfFetch, WorkforceError, WorkforceUnavailableError } from "@/modules/hr/lib/api";
import { HR_PERMS } from "@/modules/hr/permissions";

/** การ์ด "บัญชี LINE" บนหน้าผู้ใช้และหน้าพนักงาน (TOR แถว 17) — ทุกปุ่มต้องมีสิทธิ์จัดการผู้ใช้ */

export interface LineLinkTarget {
  userId?: string;
  employmentId?: string;
}

export interface LineLinkStatus {
  linked: boolean;
  /** เหตุผลที่สร้างลิงก์ไม่ได้ (null = สร้างได้ถ้ามีเบอร์) */
  blocked: string | null;
  hasPhone: boolean;
  canEditPhone: boolean;
  pendingUntil: string | null;
}

type Failure = { ok: false; error: string };

/** ส่งกลับเฉพาะข้อความที่เราเขียนเอง — ข้อความของฐานข้อมูล/ไลบรารีไม่ออกหน้าจอ */
function failure(error: unknown): Failure {
  if (error instanceof WorkforceError) return { ok: false, error: error.displayMessage };
  if (error instanceof WorkforceUnavailableError || (error instanceof Error && error.constructor === Error)) {
    return { ok: false, error: error.message };
  }
  console.error("[line-link]", error instanceof Error ? error.message : error);
  return { ok: false, error: "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง" };
}

async function resolve(session: OrgSession, target: LineLinkTarget) {
  if (!hasPermission(session, ADMIN_PERMS.userManage)) throw new Error("ไม่มีสิทธิ์จัดการผู้ใช้");
  let userId = target.userId;
  if (!userId && target.employmentId) userId = (await accountOfEmployment(session.orgId, target.employmentId))?.user?.id;
  if (!userId) throw new Error("พนักงานคนนี้ยังไม่มีบัญชีผู้ใช้ในระบบ");
  const user = await assertManageableUser(session, userId);
  await assertCanManage(session, userId);
  if (!user.orgId) throw new Error("บัญชีระดับแพลตฟอร์มผูกด้วยลิงก์ไม่ได้");
  return { orgId: user.orgId, user };
}

export async function lineLinkStatusAction(target: LineLinkTarget): Promise<{ ok: true; status: LineLinkStatus } | Failure> {
  const session = await requireOrg();
  try {
    const { orgId, user } = await resolve(session, target);
    const eligible = await inviteEligibility(orgId, user.id);
    const person = await personOfUser(orgId, user.id, user.email);
    const pendingUntil = await pendingLineInvite(orgId, user.id);
    return {
      ok: true,
      status: {
        linked: user.lineUserId !== null,
        blocked: !lineLoginConfigured() ? "ระบบยังไม่ได้เปิดใช้การเข้าสู่ระบบผ่าน LINE" : eligible.ok ? null : eligible.reason,
        hasPhone: phoneDigits(person?.phone) !== null,
        canEditPhone: person !== null && orgId === session.orgId && hasPermission(session, HR_PERMS.employeeManage),
        pendingUntil: pendingUntil?.toISOString() ?? null,
      },
    };
  } catch (error) {
    return failure(error);
  }
}

export async function createLineInviteAction(target: LineLinkTarget): Promise<{ ok: true; token: string; expiresAt: string } | Failure> {
  const session = await requireOrg();
  try {
    const { orgId, user } = await resolve(session, target);
    const made = await createLineInvite(orgId, user.id, session.userId);
    return made.ok ? { ok: true, token: made.token, expiresAt: made.expiresAt.toISOString() } : made;
  } catch (error) {
    return failure(error);
  }
}

export async function unlinkLineAction(target: LineLinkTarget): Promise<{ ok: true } | Failure> {
  const session = await requireOrg();
  try {
    const { orgId, user } = await resolve(session, target);
    await unlinkLine(orgId, user.id, session.userId);
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function saveEmployeePhoneAction(target: LineLinkTarget, phone: string): Promise<{ ok: true } | Failure> {
  const session = await requireOrg();
  try {
    const { orgId, user } = await resolve(session, target);
    // ระบบบุคคลแก้ได้เฉพาะบริษัทที่กำลังใช้งานอยู่
    if (orgId !== session.orgId || !hasPermission(session, HR_PERMS.employeeManage)) throw new Error("ไม่มีสิทธิ์แก้ทะเบียนพนักงาน");
    const value = phone.trim();
    if (value.length > 32 || !phoneDigits(value)) throw new Error("กรอกเบอร์โทรเบอร์เดียว 9–12 หลัก");
    const person = await personOfUser(orgId, user.id, user.email);
    if (!person) throw new Error("บัญชีนี้ยังไม่มีในทะเบียนพนักงาน เพิ่มพนักงานในฝ่ายบุคคลก่อน");
    await wfFetch(`/people/${person.id}`, { method: "PATCH", body: { phone: value } });
    await audit({ userId: session.userId, action: "USER_UPDATED", targetId: user.id, detail: { field: "phone" } });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}
