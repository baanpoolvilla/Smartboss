import type { ReactNode } from "react";
import { resolvePermission } from "@smartboss/auth/permissions";

import { adminManifest } from "@/modules/admin/manifest";
import { adsManifest } from "@/modules/ads/manifest";
import { adminIssueReportManifest } from "@/modules/admin/issue-report-manifest";
import { chatManifest } from "@/modules/chat/manifest";
import { companyFilesManifest } from "@/modules/company-files/manifest";
import { exampleManifest } from "@/modules/example/manifest";
import { hrManifest } from "@/modules/hr/manifest";
import { dailyWorkerManifest } from "@/modules/daily_worker/manifest";
import { lineInboxManifest } from "@/modules/line_inbox/manifest";
import { maintenanceManifest } from "@/modules/maintenance/manifest";
import { reportTaskManifest } from "@/modules/report_task/manifest";
import { chatReportManifest } from "@/modules/report_task/chat-report-manifest";
import { projectsManifest } from "@/modules/report_task/projects-manifest";
import { issueReportSelfManifest } from "@/modules/report_task/issue-report-self-manifest";

export interface ModuleMenuItem {
  label: string;
  /** ชื่อสั้นบนแถบล่างมือถือ (6 ปุ่ม ช่องละ ~65px) — ไม่ใส่ = ใช้ label · แผ่น "เพิ่มเติม" และเมนูซ้ายบนคอมใช้ label เต็มเสมอ */
  shortLabel?: string;
  path: string;
  permission: string; // เมนูแสดงเมื่อ user มี permission นี้
  /** มีสิทธิ์ข้อใดข้อหนึ่งในนี้ก็เห็นเมนู (นอกจาก permission ข้างบน) */
  anyPermission?: string[];
  icon?: string; // ชื่อ icon จาก lucide-react
  /**
   * Discord-style unread pill rendered at the end of this menu's row in
   * `Shell`'s rail nav (see components/shell/shell.tsx's RailItem) — optional
   * live client component slot, e.g. report_task's "งาน / Task" entry uses
   * it to show a count of tasks waiting on someone's sign-off. Built once
   * here (a plain React element referencing a "use client" component), not
   * per-request data — the element itself is static, but once it hydrates on
   * the client it's a fully live component subscribing to whatever client
   * state it wants, same as any other Client Component. Most modules leave
   * this unset; Shell renders nothing when it's absent.
   */
  badge?: ReactNode;
  /** ไม่ขึ้นบนแถบล่างมือถือของผู้ใช้คนนี้ (ตั้งรายคนตอนอ่านเมนู — lib/nav-data.ts) */
  hideOnPhoneBar?: boolean;
  /**
   * true = CEO/ADMIN ของ "บริษัทของเรา" (ISSUE_SUPPORT_ORG, ดู
   * modules/admin/support-org.ts) เห็นเมนูนี้ด้วย แม้ไม่มี permission ข้างบน —
   * ใช้กับเมนูแจ้งบัคของคอนโซลรับเรื่อง ตัวหน้าเช็คสิทธิ์จริงซ้ำอีกชั้นที่ server
   */
  allowSupportStaff?: boolean;
  /** เมนูย่อยของเมนู path นี้ — แถบซ้ายแสดงซ้อนใต้เมนูแม่เมื่ออยู่ในส่วนนั้น ไม่ขึ้นแถบล่างมือถือ (หน้ามีลิงก์ของตัวเอง) */
  parent?: string;
  /** ซ่อนเมนูนี้จากผู้ใช้ที่ถือบทบาทเหล่านี้ (เช่นคนงาน WORKER เห็นแค่ "ลงเวลา" ในระบบบุคคล) */
  hideForRoles?: string[];
  /** แสดงเมนูนี้เฉพาะผู้ใช้ที่ถือบทบาทเหล่านี้ (เช่น "ลงเวลา" ในโมดูลคนงานรายวัน ให้คนงานเท่านั้น) */
  onlyForRoles?: string[];
  /** เมนูนี้มีสวิตช์เปิด/ปิดของตัวเองที่ /admin/modules (Module.code) — บริษัทปิดไว้ = ซ่อนเฉพาะเมนูนี้ */
  requiresModule?: string;
  /** หัวข้อกลุ่มในเมนูซ้าย — เมนูติดกันที่ group เดียวกันอยู่ใต้หัวข้อเดียว (ไม่ใส่ = ไม่มีหัวข้อ เหมือนเดิม) */
  group?: string;
  /** เมนูที่ path = หน้าแรกของส่วนนั้น (ปกติ active เฉพาะหน้านั้นพอดี) ให้ active ด้วยเมื่ออยู่ใต้ path เหล่านี้ */
  activeFor?: string[];
}

export interface ModuleManifest {
  id: string; // ต้องตรงกับ Module.code ใน DB เช่น 'hr'
  name: string; // 'ระบบบุคคล'
  color: string; // '#3B82F6'
  colorBg: string; // '#EFF5FF'
  basePath: string; // '/hr'
  icon: string;
  menus: ModuleMenuItem[];
  permissions: string[];
  /**
   * true = โมดูลแกนของแพลตฟอร์ม ไม่ต้องซื้อ/เปิดใช้ (ข้ามการเช็ค OrgModule)
   * ใช้กับหลังบ้าน /admin ที่ทุกบริษัทต้องมี — การมองเห็นยังคุมด้วย permission ตามปกติ
   */
  alwaysOn?: boolean;
  /**
   * โมดูลย่อยที่ไม่มีแถว Module ของตัวเองใน DB — เปิดให้เห็นตามที่บริษัทเปิดใช้
   * โมดูลอื่น (code นี้) แทน เช่น "แจ้งบัค" ของ user ทั่วไปผูกกับ report_task
   */
  requiresModule?: string;
  /** ซ่อนทั้งโมดูลจากผู้ใช้ที่ถือบทบาทเหล่านี้ (เช่นคนงาน WORKER ไม่เห็น Project Management) */
  hideForRoles?: string[];
  /**
   * path อื่นที่ใช้เมนูซ้ายของโมดูลนี้ด้วย (นอกจาก basePath) — เช่น "การเงินพนักงาน" (/salary) ครอบ /requests
   * แต่ละอันนับเป็น "หน้าแรก" ของส่วนนั้น (เมนูที่ path ตรงนี้ active เฉพาะหน้านั้นพอดี)
   */
  extraPaths?: string[];
}

/**
 * ทะเบียนโมดูลทั้งหมดที่ "มีโค้ดอยู่ในระบบ" (ติดตั้งแล้ว)
 * การจะแสดงจริงยังต้องผ่าน 2 เงื่อนไข: บริษัทเปิดใช้ (OrgModule) + ผู้ใช้มีสิทธิ์
 * เพิ่มโมดูลใหม่ = สร้างโฟลเดอร์ modules/<code>/ แล้ว import manifest มาต่อท้ายอาร์เรย์นี้
 */
export const moduleRegistry: ModuleManifest[] = [
  adminManifest,
  // เมนูหลักแยกต่างหากของ "แจ้งบัค" (รับเรื่องทุกบริษัท) — ไม่ซ้อนอยู่ใต้
  // เมนู "หลังบ้าน" ข้างบนแล้ว แม้หน้าจริงจะยังอยู่ใต้ /admin เหมือนเดิม
  adminIssueReportManifest,
  exampleManifest,
  maintenanceManifest,
  // หน้าจออยู่ใน Smartboss แต่ข้อมูลมาจาก workforce API (โปรเซสแยก)
  hrManifest,
  // คนงานรายวัน — เปิดตามโมดูลบุคคล เห็นเฉพาะคนที่มีสิทธิ์ (modules/daily_worker)
  dailyWorkerManifest,
  // การเงินพนักงาน (เงินเดือน + ค่าคอม + เบิกจ่าย & OT + เงินสดย่อย) อยู่ในระบบบุคคลเป็นกลุ่มเมนู
  // (hrManifest extraPaths /salary /requests · เมนูจาก modules/salary/manifest.ts MONEY_MENUS) — ไม่มีไอคอนแยก
  // พอร์ตมาจากแอป easyboss-workspace ที่เคยรันเดี่ยว ๆ
  reportTaskManifest,
  // แชท + รายงาน — แยกออกจากรายงานและงานเป็นโมดูลหลักของตัวเอง (เปิดตาม report_task)
  chatReportManifest,
  // "แจ้งบัค" ของ user ทั่วไป — โมดูลของตัวเอง เมนูเดียว "ตั๋วของฉัน" (ไม่ปนรายงานและงาน)
  issueReportSelfManifest,
  // MVP แชทองค์กร — ปิดใช้งานทุกบริษัทโดยดีฟอลต์ เปิดทีละบริษัทได้ที่ /admin/modules
  chatManifest,
  // ที่เก็บไฟล์กลางแบบ SharePoint/Teams Files — ปิดใช้งานทุกบริษัทโดยดีฟอลต์เหมือนแชท
  companyFilesManifest,
  // รายงาน Google Ads — ใช้ภายในบริษัท ปิดใช้งานโดยดีฟอลต์ เปิดที่ /admin/modules
  adsManifest,
  // โปรเจกต์ — ใช้ภายในก่อน ปิดโดยดีฟอลต์ เปิดที่ /admin/modules
  projectsManifest,
  // สวิตช์แชทกลุ่ม LINE ของพาร์ทเนอร์ — ปิดโดยดีฟอลต์ เมนูอยู่ใน แชท & รีพอต
  lineInboxManifest,
];

export interface VisibleModulesInput {
  /** permission codes ของผู้ใช้ */
  permissions: string[];
  /** role codes ของผู้ใช้ (SUPER_ADMIN เห็นทุกเมนู ยกเว้นกลุ่มเงินเดือน) */
  roles: string[];
  /** โมดูล (code) ที่บริษัทของผู้ใช้เปิดใช้งานอยู่ = subscription */
  enabledCodes: string[];
  /** CEO/ADMIN ของบริษัทเรา (ดู ModuleMenuItem.allowSupportStaff) */
  isSupportStaff?: boolean;
}

/**
 * คืนเฉพาะโมดูล+เมนูที่ผู้ใช้ควรเห็นบน Sidebar
 * เงื่อนไข: (1) บริษัทเปิดใช้โมดูลนั้น (2) ผู้ใช้มีสิทธิ์เมนูนั้น
 */
export function getVisibleModules({
  permissions,
  roles,
  enabledCodes,
  isSupportStaff = false,
}: VisibleModulesInput): ModuleManifest[] {
  const enabled = new Set(enabledCodes);

  return moduleRegistry
    .filter((m) => m.alwaysOn || enabled.has(m.requiresModule ?? m.id))
    .filter((m) => !m.hideForRoles?.some((r) => roles.includes(r)))
    .map((m) => ({
      ...m,
      // ใช้ตัวตัดสินเดียวกับฝั่ง server (packages/auth/permissions.ts) เพื่อไม่ให้
      // เมนูโผล่มาแล้วกดเข้าไปโดนเด้งออก — SUPER_ADMIN ผ่านหมดยกเว้นกลุ่มเงินเดือน
      menus: m.menus.filter(
        (menu) =>
          (!menu.requiresModule || enabled.has(menu.requiresModule)) &&
          !menu.hideForRoles?.some((r) => roles.includes(r)) &&
          (!menu.onlyForRoles || menu.onlyForRoles.some((r) => roles.includes(r))) &&
          ((isSupportStaff && menu.allowSupportStaff) ||
            [menu.permission, ...(menu.anyPermission ?? [])].some((permission) => resolvePermission({ permissions, roles, permission })))
      ),
    }))
    .filter((m) => m.menus.length > 0);
}
