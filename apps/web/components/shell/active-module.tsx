"use client";

import { createContext, useContext } from "react";

/**
 * ชื่อโมดูลที่กำลังอยู่ (ModuleFrame ใน shell.tsx ใส่ให้) — มือถือแถบล่างเปลี่ยนเป็นเมนูของโมดูล
 * หัวหน้าเลยต้องบอกว่าอยู่โมดูลไหน ("ระบบบุคคล" เหนือ "การลงเวลา") · นอกโมดูล = null
 */
const ActiveModuleContext = createContext<string | null>(null);

export const ActiveModuleProvider = ActiveModuleContext.Provider;

/** บรรทัดเล็กเหนือชื่อหน้า (มือถือเท่านั้น — คอมมีชื่อโมดูลบนเมนูซ้ายแล้ว) · ไม่แสดงเมื่อชื่อหน้าซ้ำชื่อโมดูล */
export function ModuleCrumb({ title }: { title: React.ReactNode }) {
  const name = useContext(ActiveModuleContext);
  if (!name || name === title) return null;
  return <p className="truncate text-center text-[11px] leading-tight text-(--ink-soft) lg:hidden">{name}</p>;
}
