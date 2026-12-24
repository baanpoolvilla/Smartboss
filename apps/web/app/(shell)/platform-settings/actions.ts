"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, isSuperAdmin, requireAuth } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { wouldLockOut } from "@/lib/platform-security";
import { applyPlatformSettings, envDefault } from "@/lib/platform-settings";
import { normalizeSetting, SETTING_DEFS } from "@/lib/platform-settings-keys";

export async function savePlatformSettingsAction(form: FormData): Promise<void> {
  const session = await requireAuth();
  if (!isSuperAdmin(session)) redirect("/");
  const before = new Map((await prisma.platformSetting.findMany()).map((r) => [r.key, r.value]));
  const changes: { key: string; before: string | null; after: string | null }[] = [];
  const invalid: string[] = [];

  // บังคับ 2 ชั้นได้ต่อเมื่อคนกดผูกแอปแล้ว (TOR แถว 136) — เช็กก่อนบันทึกค่าใด ๆ
  const linked = !!(await prisma.user.findUnique({ where: { id: session.userId }, select: { totpEnabledAt: true } }))?.totpEnabledAt;
  const twoFactor = Object.fromEntries(
    ["TOR_STRICT", "PLATFORM_SUPERADMIN_2FA"].map((key) => {
      const def = SETTING_DEFS.find((d) => d.key === key)!;
      const next = normalizeSetting(def, String(form.get(key) ?? ""));
      return [key, (next === undefined ? before.get(key) : next) ?? envDefault(key)];
    }),
  );
  if (wouldLockOut(linked, process.env, twoFactor)) {
    redirect(`/platform-settings?msg=${encodeURIComponent("ยังไม่ได้บันทึก — ผูกแอป Authenticator ที่ บัญชีของฉัน › ความปลอดภัย และเก็บรหัสสำรองก่อน แล้วค่อยเปิดบังคับ 2 ชั้น")}`);
  }

  for (const def of SETTING_DEFS) {
    // ติ๊กหลายช่อง: ส่งมาเป็นหลายค่า + ตัวบอกว่าฟอร์มนี้มีช่องนี้ (ไม่ติ๊กเลย = "-" ไม่เปิดโมดูลใดเลย)
    const raw = def.type === "modules" ? (form.get(`${def.key}__present`) ? (form.getAll(def.key).map(String).join(",") || "-") : "") : String(form.get(def.key) ?? "");
    const next = normalizeSetting(def, raw);
    if (next === undefined) {
      invalid.push(def.label);
      continue;
    }
    const prev = before.get(def.key) ?? null;
    if (next === prev) continue;
    if (next === null) await prisma.platformSetting.deleteMany({ where: { key: def.key } });
    else await prisma.platformSetting.upsert({ where: { key: def.key }, create: { key: def.key, value: next, updatedBy: session.userId }, update: { value: next, updatedBy: session.userId } });
    changes.push({ key: def.key, before: prev, after: next });
  }
  if (changes.length) {
    await applyPlatformSettings();
    await audit({ userId: session.userId, action: "PLATFORM_SETTINGS_UPDATED", detail: { changes } });
  }
  revalidatePath("/platform-settings");
  const msg = invalid.length ? `ไม่ได้บันทึก (ค่าไม่ถูกต้อง): ${invalid.join(", ")}` : changes.length ? "บันทึกแล้ว มีผลทันที" : "ไม่มีค่าที่เปลี่ยน";
  redirect(`/platform-settings?msg=${encodeURIComponent(msg)}`);
}
