import type { ModuleManifest } from "@/module-registry";

/**
 * เมนูของ "ผู้ให้บริการ" (28/12/2569) — ใช้แค่กำหนดแถบซ้าย/แถบล่างตอนอยู่ในหน้าเหล่านี้
 * ไม่อยู่ใน moduleRegistry จึงไม่มีผลกับสิทธิ์ ค่าบริการ หรือไอคอนหน้าแรก · shell.tsx ใส่ให้เฉพาะผู้ดูแลสูงสุด
 * หน้าที่มีอยู่เดิม (/admin/…, /billing/…, /platform-settings) ไม่ได้ย้าย แค่อยู่ใต้เมนูชุดนี้
 */
export function providerManifest(en: boolean): ModuleManifest {
  const menu = (th: string, eng: string, path: string, icon: string, activeFor?: string[]) => ({ label: en ? eng : th, path, icon, permission: "", ...(activeFor ? { activeFor } : {}) });
  return {
    id: "provider",
    name: en ? "Provider" : "ผู้ให้บริการ",
    color: "var(--tone-info)",
    colorBg: "color-mix(in srgb, var(--tone-info) 14%, transparent)",
    basePath: "/provider",
    extraPaths: ["/admin/organizations", "/admin/issue-reports", "/admin/storage", "/billing/customers", "/billing/review", "/platform-settings"],
    icon: "Headset",
    alwaysOn: true,
    permissions: [],
    menus: [
      menu("ภาพรวม", "Overview", "/provider", "LayoutDashboard"),
      menu("บริษัทลูกค้า", "Companies", "/admin/organizations", "Building2"),
      menu("ปัญหาลูกค้า", "Issues", "/admin/issue-reports", "Bug"),
      menu("บันทึกระบบ", "Logs", "/provider/logs", "TriangleAlert", ["/provider/errors"]),
      menu("ค่าบริการ", "Billing", "/billing/customers", "ReceiptText", ["/billing/review"]),
      menu("การใช้งาน", "Usage", "/provider/usage", "Users"),
      menu("ค่า AI", "AI cost", "/provider/ai", "Sparkles"),
      menu("พื้นที่ไฟล์", "Storage", "/admin/storage", "HardDrive"),
      menu("ตั้งค่าระบบ", "Settings", "/platform-settings", "Settings"),
    ],
  };
}
