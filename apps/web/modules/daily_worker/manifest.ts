import type { ModuleManifest } from "@/module-registry";
import { DW_PERMS, WORKERS_MENU_CODE, WORKER_ROLE_CODE } from "./permissions";
import { HR_PERMS } from "@/modules/hr/permissions";

/**
 * แถว Module ของ code นี้ใน DB คุมแค่เมนู "คนงาน" ของหัวหน้าในระบบบุคคล (ปิดได้ถ้าบริษัทไม่มีคนงาน — /admin/modules)
 * เมนูของตัวคนงานเอง (ลงเวลา/ของฉัน) ข้างล่างเปิดตามโมดูลบุคคล ไม่ขึ้นกับสวิตช์นี้ คนงานจึงไม่มีวันเสียหน้าลงเวลา
 */
export const DAILY_WORKER_CODE = WORKERS_MENU_CODE;

/**
 * โมดูลคนงานรายวัน — คนงาน (บทบาท WORKER) ไม่คิดคะแนน เก็บแค่ลงเวลา วันหยุด และ OT
 * สิทธิ์ดู/จัดการของหัวหน้ายังลงทะเบียนที่นี่ (จัดการ/แก้สถานะได้ = ได้สิทธิ์ดูให้อัตโนมัติ ดู setRolePermissionsAction)
 */
export const dailyWorkerManifest: ModuleManifest = {
  id: DAILY_WORKER_CODE,
  name: "คนงานรายวัน",
  color: "#B45309",
  colorBg: "#FDF3E2",
  basePath: "/daily-workers",
  icon: "HardHat",
  requiresModule: "hr",
  menus: [
    // คนงาน: ลงเวลาที่นี่ที่เดียว (หน้าเดียวกับ HR → ลงเวลา) — เมนูนี้ขึ้นเฉพาะคนงาน ผู้ดูแลไม่เห็น
    { label: "ลงเวลา", path: "/daily-workers/clock", permission: HR_PERMS.access, icon: "Clock", onlyForRoles: [WORKER_ROLE_CODE] },
    // คนงาน: เข้า–ออกของตัวเองทั้งเดือน แยกจากหน้าลงเวลา
    { label: "เข้าออกของฉัน", shortLabel: "ของฉัน", path: "/daily-workers/me", permission: HR_PERMS.access, icon: "CalendarDays", onlyForRoles: [WORKER_ROLE_CODE] },
    // หน้าของหัวหน้า/HR (ลงเวลาวันนี้ ตารางคนงาน จ่ายเงิน) ย้ายไปเมนู "คนงาน" ในระบบบุคคลแล้ว (ผู้ใช้ 23/12/2569)
    // เป็นแท็บด้านบน: components/worker-tabs.tsx · โมดูลนี้จึงขึ้นเฉพาะตัวคนงานเอง
  ],
  permissions: Object.values(DW_PERMS),
};
