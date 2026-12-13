"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { prisma, Prisma } from "@smartboss/database";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { MODULE_GUIDES } from "@/lib/onboarding/guides";
import type { OnboardingState } from "@/lib/onboarding/progress";

/** หน้าเริ่มต้นใช้งาน: ติ๊กตั้งค่าโมดูลเสร็จ / ซ่อนการ์ดจากหน้าแรก (13/12/2569) — คนที่จัดการบริษัทได้เท่านั้น */
async function guard() {
  const s = await requireOrg();
  if (!hasPermission(s, ADMIN_PERMS.orgManage)) throw new Error("ไม่มีสิทธิ์");
  return s;
}

async function patch(orgId: string, fn: (s: OnboardingState) => OnboardingState) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { onboarding: true } });
  const next = fn((org.onboarding ?? {}) as OnboardingState);
  await prisma.organization.update({ where: { id: orgId }, data: { onboarding: next as unknown as Prisma.InputJsonValue } });
  revalidatePath("/start");
  revalidatePath("/");
}

export async function setModuleSetupAction(code: string, done: boolean): Promise<void> {
  const s = await guard();
  if (!MODULE_GUIDES.some((g) => g.code === code)) throw new Error("ไม่พบโมดูล");
  await patch(s.orgId, (st) => ({ ...st, modules: { ...(st.modules ?? {}), [code]: done } }));
  revalidatePath(`/start/${code}`);
}

export async function setOnboardingDismissedAction(dismissed: boolean): Promise<void> {
  const s = await guard();
  await patch(s.orgId, (st) => ({ ...st, dismissed }));
}
