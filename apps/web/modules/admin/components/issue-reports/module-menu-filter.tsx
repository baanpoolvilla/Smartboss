"use client";

import { useState } from "react";
import { selectClass } from "@/modules/admin/components/ui";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";

export interface FilterModule {
  id: string;
  name: string;
}
export interface FilterMenu {
  path: string;
  label: string;
}

/**
 * ตัวกรอง "โมดูลที่แจ้ง" + "เมนู" ที่สัมพันธ์กัน — ต้องเลือกโมดูลก่อน เมนูถึงจะเลือกได้
 * และแสดงเฉพาะเมนูของโมดูลนั้น (เปลี่ยนโมดูลแล้วเมนูที่เลือกไว้รีเซ็ต) วางในฟอร์ม GET
 * ของหน้ารายการ ส่งค่าเป็น ?module=…&menu=… เหมือนเดิม (select ที่ disabled ไม่ถูกส่งไปกับฟอร์ม)
 */
export function ModuleMenuFilter({
  modules,
  menusByModule,
  defaultModule,
  defaultMenu,
}: {
  modules: FilterModule[];
  menusByModule: Record<string, FilterMenu[]>;
  defaultModule: string;
  defaultMenu: string;
}) {
  const tx = useOfficeUiTx();
  const [moduleId, setModuleId] = useState(defaultModule);
  const [menu, setMenu] = useState(defaultMenu);
  const menus = moduleId ? (menusByModule[moduleId] ?? []) : [];

  return (
    <>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-(--ink-soft)">{tx.raw("k545")}</span>
        <select
          name="module"
          value={moduleId}
          onChange={(e) => {
            setModuleId(e.target.value);
            setMenu("");
          }}
          className={selectClass}
        >
          <option value="">{tx.raw("k546")}</option>
          {modules.map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-(--ink-soft)">{tx.raw("k547")}</span>
        <select
          name="menu"
          value={menu}
          onChange={(e) => setMenu(e.target.value)}
          disabled={!moduleId || menus.length === 0}
          className={selectClass}
        >
          <option value="">
            {!moduleId ? tx.raw("k548") : menus.length === 0 ? tx.raw("k549") : tx.raw("k550")}
          </option>
          {menus.map((m) => (
            <option key={m.path} value={m.path}>{m.label}</option>
          ))}
        </select>
      </label>
    </>
  );
}
