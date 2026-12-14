import type { ModuleManifest, ModuleMenuItem } from "@/module-registry";
import { WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";
import { PETTY_PAGE_PERMS, REQ_PERMS, VENDOR_PERMS } from "@/modules/requests/permissions";
import { SALARY_EDIT_MENU, SALARY_PERMS } from "./permissions";

/** Module.code — ไม่มีแถว Module ใน DB · เปิดตามโมดูลบุคคลของบริษัท (requiresModule) */
export const SALARY_CODE = "salary";

/**
 * การเงินพนักงาน — เงินเดือน + ค่าคอม + เบิกจ่าย & OT + เงินสดย่อย ในที่เดียว (ผู้ใช้เลือก "แบบ B เมนูซ้ายแบ่งกลุ่ม" 30/10/2569)
 * หน้าเดิมทั้งหมดอยู่ที่ path เดิม (/salary, /requests) — แค่รวมเมนูไว้ในโมดูลเดียว (extraPaths)
 *
 * ใครเห็นเมนูไหน:
 *  - SALARY_EDIT_MENU = คนทำเงินเดือน (CEO + คนที่ CEO เลือก — lib/nav.ts กรองให้ ไม่ใช่สิทธิ์ตามบทบาท)
 *  - เมนูเบิกจ่ายใช้สิทธิ์ requests.* เดิมทุกอัน · พนักงานทั่วไปเห็นแค่ คำขอ / ยื่นคำขอ / สลิปของฉัน
 * คนงานรายวันไม่เห็นทั้งโมดูล (จ่ายรายวันที่โมดูลคนงาน · OT/เบิกของคนงานแอดมินลงให้)
 */
/**
 * เมนูการเงินพนักงาน — แสดงเป็นกลุ่มในระบบบุคคล (modules/hr/manifest.ts) ตั้งแต่ 30/10/2569
 * salaryManifest ไม่อยู่ใน moduleRegistry แล้ว (ไม่มีไอคอนแยกบนหน้าแรก) — เก็บไว้เป็นที่รวมเมนูชุดนี้
 */
/** หัวข้อตั้งค่ารวมของระบบบุคคล — ตั้งค่าบุคคล (hr manifest) + ตั้งค่าเงินเดือน/เบิกจ่าย อยู่หมวดเดียวกัน (ผู้ใช้ 30/10/2569) */
export const SETTINGS_GROUP = "ตั้งค่า & อื่น ๆ";

export const MONEY_MENUS: ModuleMenuItem[] = [
    { group: "การเงิน · ทำทุกเดือน", label: "ทำเงินเดือน", shortLabel: "เงินเดือน", path: "/salary", permission: SALARY_EDIT_MENU, icon: "Banknote", activeFor: ["/salary/runs"], hideForRoles: [WORKER_ROLE_CODE] },
    { group: "การเงิน · ทำทุกเดือน", label: "ค่าคอม", path: "/salary/commission", permission: SALARY_EDIT_MENU, icon: "HandCoins", hideForRoles: [WORKER_ROLE_CODE] },

    { group: "การเงิน · คำขอเงิน", label: "OT & เบิกจ่าย", shortLabel: "OT/เบิก", path: "/requests", permission: REQ_PERMS.access, icon: "ClipboardList", hideForRoles: [WORKER_ROLE_CODE] },
    { group: "การเงิน · คำขอเงิน", label: "ยื่นคำขอ", path: "/requests/new", permission: REQ_PERMS.access, icon: "PenLine", hideForRoles: [WORKER_ROLE_CODE] },
    { group: "การเงิน · คำขอเงิน", label: "เงินสดย่อย", shortLabel: "สดย่อย", path: "/requests/petty-cash", permission: REQ_PERMS.pettyCash, anyPermission: PETTY_PAGE_PERMS, icon: "Wallet", hideForRoles: [WORKER_ROLE_CODE] },
    { group: "การเงิน · คำขอเงิน", label: "ค่าแรงเด็กฝึกงาน", shortLabel: "ฝึกงาน", path: "/requests/interns", permission: REQ_PERMS.pay, icon: "HandCoins", hideForRoles: [WORKER_ROLE_CODE] },
    { group: "การเงิน · คำขอเงิน", label: "ส่งเข้าเงินเดือน", shortLabel: "ส่งเงินเดือน", path: "/requests/payroll", permission: REQ_PERMS.pay, icon: "ScrollText", hideForRoles: [WORKER_ROLE_CODE] },
    { group: "การเงิน · คำขอเงิน", label: "ช่าง/ร้านภายนอก", shortLabel: "ช่างนอก", path: "/requests/vendors", permission: REQ_PERMS.pettyCash, anyPermission: VENDOR_PERMS, icon: "Contact", hideForRoles: [WORKER_ROLE_CODE] },

    { group: "การเงิน · ข้อมูล", label: "เงินเดือนรายคน", shortLabel: "รายคน", path: "/salary/employees", permission: SALARY_EDIT_MENU, icon: "Users", hideForRoles: [WORKER_ROLE_CODE] },
    { group: "การเงิน · ข้อมูล", label: "รายงานเบิกจ่าย", shortLabel: "รายงาน", path: "/requests/report", permission: REQ_PERMS.viewAll, icon: "ChartColumn", hideForRoles: [WORKER_ROLE_CODE] },
    { group: "การเงิน · ข้อมูล", label: "สรุปรายคน (OT/ยืม)", shortLabel: "สรุปรายคน", path: "/requests/people", permission: REQ_PERMS.viewAll, icon: "Users", hideForRoles: [WORKER_ROLE_CODE] },

    { group: SETTINGS_GROUP, label: "ตั้งค่าเงินเดือน", shortLabel: "ตั้งค่า", path: "/salary/settings", permission: SALARY_EDIT_MENU, icon: "Settings", hideForRoles: [WORKER_ROLE_CODE] },
    { group: SETTINGS_GROUP, label: "ตั้งค่าเบิกจ่าย", shortLabel: "ตั้งค่าเบิก", path: "/requests/settings", permission: REQ_PERMS.settings, icon: "Settings", hideForRoles: [WORKER_ROLE_CODE] },
    { group: SETTINGS_GROUP, label: "คู่มือ", path: "/salary/guide", permission: SALARY_EDIT_MENU, icon: "BookOpen", hideForRoles: [WORKER_ROLE_CODE] },
    { group: SETTINGS_GROUP, label: "สลิปของฉัน", shortLabel: "สลิป", path: "/salary/my", permission: SALARY_PERMS.access, icon: "ReceiptText", hideForRoles: [WORKER_ROLE_CODE] },
];

export const salaryManifest: ModuleManifest = {
  id: SALARY_CODE,
  name: "การเงินพนักงาน",
  // สีเดียวกับเบิกจ่าย & OT เดิม (packages/ui/tokens.css [data-app="salary"])
  color: "#7C3AED",
  colorBg: "#F4F0FF",
  basePath: "/salary",
  extraPaths: ["/requests"],
  icon: "Banknote",
  requiresModule: "hr",
  hideForRoles: [WORKER_ROLE_CODE],
  menus: MONEY_MENUS,
  permissions: Object.values(SALARY_PERMS),
};
