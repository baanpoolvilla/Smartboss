"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { MODULE_GUIDES } from "@/lib/onboarding/guides";
import { mergeOnboarding, setOnboardingDismissed } from "@/lib/onboarding/state";

/** หน้าเริ่มต้นใช้งาน: ติ๊กตั้งค่าโมดูลเสร็จ / ซ่อนการ์ดจากหน้าแรก (13/12/2569) — คนที่จัดการบริษัทได้เท่านั้น */
async function guard() {
  const s = await requireOrg();
  if (!hasPermission(s, ADMIN_PERMS.orgManage)) throw new Error("ไม่มีสิทธิ์");
  return s;
}

export async function setModuleSetupAction(code: string, done: boolean): Promise<void> {
  const s = await guard();
  if (!MODULE_GUIDES.some((g) => g.code === code)) throw new Error("ไม่พบโมดูล");
  await mergeOnboarding(s.orgId, "modules", { [code]: done });
  revalidatePath("/start");
  revalidatePath("/");
  revalidatePath(`/start/${code}`);
}

export async function setOnboardingDismissedAction(dismissed: boolean): Promise<void> {
  const s = await guard();
  await setOnboardingDismissed(s.orgId, dismissed);
  revalidatePath("/start");
  revalidatePath("/");
}
