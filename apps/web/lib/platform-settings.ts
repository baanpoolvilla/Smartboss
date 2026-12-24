import { prisma } from "@smartboss/database";

import { SETTING_DEFS } from "./platform-settings-keys";

/**
 * ค่าจากหน้าเว็บทับ env ของโปรเซสนี้ — โค้ดเดิมที่อ่าน process.env ใช้ได้เลยไม่ต้องแก้ (เว็บมีโปรเซสเดียว)
 * ลบค่าออกจากหน้าเว็บ = กลับไปใช้ค่าในไฟล์ env
 */
const g = globalThis as unknown as { __envBase?: Map<string, string | undefined> };
const base = () => (g.__envBase ??= new Map(SETTING_DEFS.map((d) => [d.key, process.env[d.key]])));

/** ค่าในไฟล์ env ของคีย์นี้ (ใช้เมื่อลบค่าออกจากหน้าเว็บ) */
export const envDefault = (key: string) => base().get(key);

export async function applyPlatformSettings(): Promise<Map<string, string>> {
  const original = base();
  const rows = await prisma.platformSetting.findMany();
  const saved = new Map(rows.map((r) => [r.key, r.value]));
  for (const def of SETTING_DEFS) {
    const value = saved.get(def.key) ?? original.get(def.key);
    if (value === undefined) delete process.env[def.key];
    else process.env[def.key] = value;
  }
  return saved;
}
