import { cache } from "react";
import { getSession } from "@smartboss/auth";

import { callAccount } from "@/lib/data-api/call";
import { moduleRegistry, type ModuleMenuItem } from "@/module-registry";
import type { ShellNav } from "@/lib/nav-data";

export type { ShellNav, ShellNavUser } from "@/lib/nav-data";

/**
 * ข้อมูลที่ทั้ง shell layout และหน้า launcher ต้องใช้ร่วมกัน — อ่านผ่าน API กลาง (TOR แถว 8, 63, 69)
 * ห่อด้วย cache() → เรียกกี่ที่ใน request เดียวก็อ่านครั้งเดียว · ตัวดึงข้อมูลอยู่ที่ lib/nav-data.ts
 */
export const loadShellNav = cache(async (): Promise<ShellNav | null> => {
  if (!(await getSession())) return null;
  const nav = await callAccount("shellNav");
  if (!nav) return null;
  // badge เป็นชิ้นส่วนหน้าจอ (ส่งผ่าน API ไม่ได้) — ใส่กลับจากทะเบียนเมนู
  const badges = new Map(moduleRegistry.flatMap((m) => m.menus.map((menu) => [`${m.id} ${menu.path}`, menu.badge] as const)));
  const modules = nav.modules.map((m) => ({
    ...m,
    menus: m.menus.map((menu): ModuleMenuItem => {
      const badge = badges.get(`${m.id} ${menu.path}`);
      return badge ? { ...menu, badge } : menu;
    }),
  }));
  return { ...nav, modules };
});
