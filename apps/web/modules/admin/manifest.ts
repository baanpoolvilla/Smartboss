import type { ModuleManifest } from "@/module-registry";
import { ADMIN_PERMS } from "./permissions";

export const ADMIN_CODE = "admin";

/**
 * หลังบ้าน — โมดูลแกน (alwaysOn) ทุกบริษัทมีเสมอ ไม่ต้องซื้อ
 * ใครเห็นบ้างขึ้นกับ permission core.* เท่านั้น (ไม่มีสิทธิ์เลย = ไม่เห็นไอคอนบนหน้ารวมแอป)
 */
export const adminManifest: ModuleManifest = {
  id: ADMIN_CODE,
  name: "หลังบ้าน",
  color: "#1B2537",
  colorBg: "#EEF1F6",
  basePath: "/admin",
  extraPaths: ["/billing/customers", "/billing/review", "/platform-settings"],
  icon: "ShieldCheck",
  alwaysOn: true,
  menus: [
    { label: "ภาพรวม", path: "/admin", permission: ADMIN_PERMS.access, icon: "LayoutDashboard" },
    { label: "ผู้ใช้งาน", path: "/admin/users", permission: ADMIN_PERMS.userView, icon: "Users" },
    { label: "บทบาท & สิทธิ์", shortLabel: "สิทธิ์", path: "/admin/roles", permission: ADMIN_PERMS.roleView, icon: "KeyRound" },
    { label: "แผนก", path: "/admin/departments", permission: ADMIN_PERMS.departmentView, icon: "Network" },
    { label: "โมดูล", path: "/admin/modules", permission: ADMIN_PERMS.moduleManage, icon: "Boxes" },
    { label: "ข้อมูลบริษัท", shortLabel: "บริษัท", path: "/admin/organization", permission: ADMIN_PERMS.orgManage, icon: "Building2" },
    // เมนูนี้โผล่เฉพาะ SUPER_ADMIN เพราะไม่มีบทบาทไหนถือ core.org.create
    { label: "บริษัททั้งหมด", shortLabel: "ทุกบริษัท", path: "/admin/organizations", permission: ADMIN_PERMS.orgCreate, icon: "Building" },
    // "แจ้งปัญหาระบบ (ทุกบริษัท)" ย้ายออกไปเป็นเมนูหลักแยกของตัวเองแล้ว — ดู
    // issue-report-manifest.ts ("อยากให้ไปอยู่ในเมนูแยกเลยอะ") ไม่ซ้อนอยู่ใต้
    // "หลังบ้าน" ที่นี่อีก
    // เมนูนี้โผล่เฉพาะ SUPER_ADMIN — คุมเพดานพื้นที่ไฟล์รายบริษัท (แพ็กเกจเสริม)
    // สองเมนูนี้ของผู้ให้บริการระบบ (เรา) เท่านั้น — บริษัทลูกค้าไม่เห็น และตัวหน้าเช็ก SUPER_ADMIN ซ้ำอีกชั้น
    { label: "ค่าบริการลูกค้า", shortLabel: "ค่าบริการ", path: "/billing/customers", permission: ADMIN_PERMS.orgCreate, icon: "ReceiptText" },
    { label: "ตั้งค่าแพลตฟอร์ม", shortLabel: "แพลตฟอร์ม", path: "/platform-settings", permission: ADMIN_PERMS.orgCreate, icon: "Settings" },
    { label: "พื้นที่จัดเก็บไฟล์ (ทุกบริษัท)", shortLabel: "พื้นที่ไฟล์", path: "/admin/storage", permission: ADMIN_PERMS.orgCreate, icon: "HardDrive" },
    { label: "ผลงานรายคน", shortLabel: "ผลงาน", path: "/admin/performance", permission: ADMIN_PERMS.performanceView, icon: "ChartColumn" },
    { label: "ความปลอดภัย", shortLabel: "ปลอดภัย", path: "/admin/security", permission: ADMIN_PERMS.securitySettingManage, icon: "ShieldCheck" },
    { label: "ประวัติการใช้งาน", shortLabel: "ประวัติ", path: "/admin/audit", permission: ADMIN_PERMS.auditView, icon: "History" },
    // เมนูย่อยของประวัติ (ผู้ใช้ 2/1/2570) — lib/nav-data.ts ตัดอันที่คนนี้เปิดไม่ได้ออก
    { label: "รวมทุกโมดูล", path: "/admin/audit", parent: "/admin/audit", permission: ADMIN_PERMS.auditView },
    { label: "การเข้าระบบ & สิทธิ์", path: "/admin/audit/security", parent: "/admin/audit", permission: ADMIN_PERMS.auditView },
    { label: "ระบบบุคคล", path: "/admin/audit/hr", parent: "/admin/audit", permission: ADMIN_PERMS.auditView },
    { label: "แจ้งซ่อมบำรุง", path: "/admin/audit/maintenance", parent: "/admin/audit", permission: ADMIN_PERMS.auditView },
    { label: "งาน / Task", path: "/admin/audit/tasks", parent: "/admin/audit", permission: ADMIN_PERMS.auditView },
  ],
  permissions: Object.values(ADMIN_PERMS),
};
