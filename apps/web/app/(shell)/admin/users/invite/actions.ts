"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import {
  InviteError,
  createEmailInvites,
  createLinkInvite,
  resendEmailInvite,
  revokeInvite,
  type EmailInviteResult,
  type InviteActor,
} from "@/modules/admin/data/invites";

/** เชิญคนเข้าบริษัท (13/12/2569) — ต้องมีสิทธิ์จัดการผู้ใช้ */
async function actor(): Promise<InviteActor> {
  const s = await requireOrg();
  if (!hasPermission(s, ADMIN_PERMS.userManage)) throw new InviteError("ไม่มีสิทธิ์เชิญคน");
  return { orgId: s.orgId, userId: s.userId, canAssignAnyRole: hasPermission(s, ADMIN_PERMS.roleManage) };
}

async function origin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

type R<T> = ({ ok: true } & T) | { ok: false; error: string };

async function wrap<T>(fn: () => Promise<T>): Promise<R<{ data: T }>> {
  try {
    const data = await fn();
    revalidatePath("/admin/users/invite");
    return { ok: true, data };
  } catch (e) {
    if (e instanceof InviteError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function inviteByEmailAction(input: { emails: string; roleCode: string; departmentId: string }): Promise<R<{ data: EmailInviteResult[] }>> {
  const list = input.emails.split(/[\s,;]+/).filter(Boolean);
  if (list.length === 0) return { ok: false, error: "ใส่อีเมลอย่างน้อย 1 อีเมล" };
  const a = await actor();
  const o = await origin();
  return wrap(() => createEmailInvites(a, o, list, input.roleCode, input.departmentId || null));
}

export async function createInviteLinkAction(input: { roleCode: string; departmentId: string; days: number; maxUses: number }): Promise<R<{ data: string }>> {
  const a = await actor();
  const o = await origin();
  return wrap(() => createLinkInvite(a, o, input.roleCode, input.departmentId || null, input.days, input.maxUses));
}

export async function revokeInviteAction(id: string): Promise<R<{ data: null }>> {
  const a = await actor();
  return wrap(async () => {
    await revokeInvite(a, id);
    return null;
  });
}

export async function resendInviteAction(id: string): Promise<R<{ data: EmailInviteResult }>> {
  const a = await actor();
  const o = await origin();
  return wrap(() => resendEmailInvite(a, o, id));
}
