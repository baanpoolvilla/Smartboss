import { createElement } from "react";
import type { ModuleManifest } from "@/module-registry";
import { HR_PERMS } from "./permissions";
import { DW_PERMS, WORKERS_MENU_CODE, WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";
import { NotifCountBadge } from "@/modules/notifications/notif-count-badge";
import { MONEY_MENUS, SETTINGS_GROUP } from "@/modules/salary/manifest";

/** Module.code ใน DB ต้องตรงกับค่านี้ */
export const HR_CODE = "hr";

/**
 * โมดูลบุคคล — หน้าจอเป็นของ Smartboss แต่ข้อมูลทั้งหมดมาจาก workforce API
 * (ดู docs/workforce_integration.md)
 *
 * เมนู 5 กลุ่มตามงานของผู้ใช้ (ยุบจาก 15 รายการเดิมที่เรียงตามโครงสร้าง
 * ฐานข้อมูล) — แต่ละกลุ่มอาจมีหลาย tab อยู่ข้างในผ่าน `?tab=` query param
 * (ดู /hr/page.tsx, /hr/employees/page.tsx) ไม่ใช่ route แยก เพื่อให้แต่ละ
 * เมนูยังคุมสิทธิ์ได้ตรงจุดเหมือนเดิม ทุก URL เดิมยัง redirect มาที่ใหม่
 * (ดูไฟล์ page.tsx ที่ path เดิมของแต่ละอัน)
 */
export const hrManifest: ModuleManifest = {
  id: HR_CODE,
  name: "ระบบบุคคล",
  color: "#3B82F6",
  colorBg: "#EFF5FF",
  basePath: "/hr",
  // การเงินพนักงาน (เงินเดือน + เบิกจ่าย & OT) เป็นหัวข้อหนึ่งในระบบบุคคล (ผู้ใช้ 30/10/2569 "มันคือเรื่อง HR") — หน้าเดิม URL เดิม
  extraPaths: ["/salary", "/requests", "/daily-workers"],
  icon: "Users",
  menus: [
    // เมนูแรก = หน้าที่เปิดมาเจอเมื่อกดเข้าระบบบุคคล (app/(shell)/page.tsx's REDIRECT_ONLY_BASES)
    // ลงเวลาของตัวเองอยู่ที่นี่ที่เดียว — เอาออกจากหน้าแรกของแอปแล้ว ("ให้ไปอยู่ใน HR เป็นหัวข้อนึง")
    // คนงาน (WORKER) ลงเวลาที่ "คนงานรายวัน → ลงเวลา" แทน — ระบบบุคคลจึงไม่ขึ้นให้คนงานเลย
    { group: "บุคคล & เวลา", label: "ลงเวลา", path: "/hr/clock", permission: HR_PERMS.access, icon: "Clock", hideForRoles: [WORKER_ROLE_CODE] },
    {
      // เดิมชื่อ "หน้าหลัก" — ซ้ำกับปุ่ม "หน้าหลัก" (กลับหน้าแรกของแอป) ที่อยู่ข้างกันบนแถบล่าง
      group: "บุคคล & เวลา",
      label: "ภาพรวม",
      // คนงานรายวันใช้ระบบบุคคลแค่ลงเวลา — เมนูอื่นซ่อน (ดูคนงานที่โมดูลคนงานรายวัน)
      hideForRoles: [WORKER_ROLE_CODE],
      path: "/hr",
      permission: HR_PERMS.access,
      icon: "CalendarClock",
      // คำขอลา/แก้เวลาเข้า-ออกงานที่รออนุมัติ — ทั้งคู่จัดการอยู่ที่หน้านี้
      // (ปฏิทิน/การ์ดแก้เวลาบนแดชบอร์ด, ดู home-calendar.tsx/home-corrections.tsx)
      // ไม่มีเมนูย่อยแยกให้ผูกเฉพาะจุด เลยติดรวมไว้ที่เมนูบนสุดนี้
      badge: createElement(NotifCountBadge, {
        categories: ["hr_leave", "hr_attendance"],
        className:
          "ml-auto flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full bg-(--danger) px-1 text-[10px] font-bold text-white",
      }),
    },
    // ลงเวลาจากมือถือที่ GPS ผ่านแต่มีข้อสังเกต — นับเวลาแล้ว มีไว้ให้ HR เห็นแล้วไปถามเอง
    { group: "บุคคล & เวลา", label: "ลงเวลาผิดปกติ", shortLabel: "ผิดปกติ", path: "/hr/checkin-review", permission: HR_PERMS.employeeManage, icon: "ShieldCheck" },
    { group: "บุคคล & เวลา", label: "พนักงาน", path: "/hr/employees", permission: HR_PERMS.employeeView, icon: "Users" },
    // คนงานรายวันแยกจากพนักงาน (ไม่มีคะแนน/เกรด) — หน้าย่อยเป็นแท็บด้านบน (ผู้ใช้ 23/12/2569)
    // บริษัทที่ไม่มีคนงานปิดเมนูนี้ได้ที่ หลังบ้าน → โมดูล
    { group: "บุคคล & เวลา", label: "คนงาน", path: "/daily-workers/today", activeFor: ["/daily-workers"], requiresModule: WORKERS_MENU_CODE, permission: DW_PERMS.view, icon: "HardHat", hideForRoles: [WORKER_ROLE_CODE] },
    // "รอบจ่าย" (เงินเดือนตัวเก่าของระบบบุคคล) และ "ของฉัน" (สลิปเก่า) เอาออกจากเมนู 30/10/2569 — ใช้ "การเงินพนักงาน" ด้านล่างแทน
    // หน้าเดิม /hr/payroll, /hr/my-payslips ลบออกแล้ว 24/11/2569 (ไม่มีส่วนไหนใช้ · ข้อมูลใน workforce ไม่ได้ลบ)
    // ทุกคนเข้าได้ (HR_PERMS.access เดียวกับเมนู "ของฉัน") — คนละสิทธิ์กับหน้า
    // "คะแนน & เกรด" ของทั้งบริษัท (core.performance.view, ADMIN/CEO/MANAGER
    // เท่านั้น) หน้านี้เห็น "คะแนนของฉัน" คนเดียว ยื่นคำร้องขอแก้ไขได้เอง
    // (เดิมยื่นได้แค่จากหน้าคะแนนรวมที่พนักงานทั่วไปเข้าไม่ถึงด้วยซ้ำ)
    { group: "บุคคล & เวลา", label: "คะแนนของฉัน", shortLabel: "คะแนน", path: "/hr/my-score", permission: HR_PERMS.access, icon: "Award", hideForRoles: [WORKER_ROLE_CODE] },
    // เห็นได้ทุกคน (เข้าดูสถานะคำร้องของตัวเองได้) — หน้าเองเช็คซ้ำว่าอนุมัติได้
    // เฉพาะ CEO เท่านั้น (ดู penalty-requests/page.tsx) ก่อนหน้านี้อยู่ในเมนูของ
    // โมดูล "รายงานและงาน" ทั้งที่เนื้อหาเป็นเรื่องคะแนนผลงาน/HR — ย้ายมาที่นี่
    {
      group: "บุคคล & เวลา",
      label: "คำร้องขอแก้ไขคะแนน", shortLabel: "แก้คะแนน",
      path: "/hr/penalty-requests",
      permission: HR_PERMS.access,
      icon: "ShieldAlert",
      hideForRoles: [WORKER_ROLE_CODE],
      // คำขอแก้คะแนนที่รอคุณ (เจ้าของเรื่อง / CEO) — lib/score-requests.ts
      badge: createElement(NotifCountBadge, {
        categories: ["score"],
        className:
          "ml-auto flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full bg-(--danger) px-1 text-[10px] font-bold text-white",
      }),
    },
    // ตั้งค่าบุคคลย้ายลงไปอยู่หมวดตั้งค่าเดียวกับตั้งค่าเงินเดือน/เบิกจ่าย (ผู้ใช้ 30/10/2569 "จะได้หมวดเดียวกัน")
    ...MONEY_MENUS.filter((m) => m.group !== SETTINGS_GROUP),
    { group: SETTINGS_GROUP, label: "ตั้งค่าบุคคล", shortLabel: "ตั้งค่า", path: "/hr/settings", permission: HR_PERMS.settingManage, icon: "Settings" },
    // ใครแก้อะไรเมื่อไร ทุกเมนูของระบบบุคคล — เมนูแยก (ผู้ใช้ 27/11/2569 "ให้แยกออกมาเลยนะเป็น Log การบันทึกระบบบุคคล")
    { group: SETTINGS_GROUP, label: "Log การบันทึกระบบบุคคล", shortLabel: "Log", path: "/hr/log", permission: HR_PERMS.settingManage, icon: "History" },
    ...MONEY_MENUS.filter((m) => m.group === SETTINGS_GROUP),
  ],
  permissions: Object.values(HR_PERMS),
};
