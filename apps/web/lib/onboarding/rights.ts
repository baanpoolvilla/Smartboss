import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { WORKERS_MENU_CODE, DW_PERMS } from "@/modules/daily_worker/permissions";
import { HR_PERMS } from "@/modules/hr/permissions";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { REPORT_TASK_PERMS } from "@/modules/report_task/permissions";
import { REQ_PERMS } from "@/modules/requests/permissions";

/**
 * "ใครทำอะไรได้" แบบภาษาคน (ผู้ใช้ 23/12/2569) — แต่ละบรรทัดใช้ด่านเดียวกับที่หน้า/ปุ่มจริงตรวจ ไม่ใช่ชื่อสิทธิ์
 * ใช้ทั้งหน้า "วันแรกของคุณ" และตอนเลือกตำแหน่งที่จะเชิญ · ฟังก์ชันล้วน ทดสอบได้
 */
export interface RightsInput {
  roles: string[];
  permissions: Iterable<string>;
  /** โมดูลที่บริษัทเปิดใช้ */
  modules: Iterable<string>;
  boss: string;
  /** แผนกที่เป็นหัวหน้าอยู่ — undefined = ดูในนามตำแหน่ง ไม่ใช่คนใดคนหนึ่ง */
  headOf?: string[];
  /** บริษัทให้หัวหน้าแผนกกดตรวจงานได้ไหม (ตั้งค่าโมดูลงาน) — ไม่ส่ง = ได้ ตามค่าตั้งต้น */
  headsReview?: boolean;
  /** เห็นเงินเดือนคนอื่น — undefined = ตัดสินจากตำแหน่ง (คนที่ Boss เพิ่มชื่อเป็นรายคน) */
  salary?: boolean;
}
export interface Rights {
  can: string[];
  cannot: string[];
}

/** เห็นงานทุกคนในบริษัท — ตรงกับ OWNER_ROLE_CODES ใน modules/report_task/lib/db/employee-directory.ts */
const SEE_ALL_TASKS = ["SUPER_ADMIN", "ADMIN", "CEO"];

export function rightsOf(a: RightsInput): Rights {
  const perms = new Set(a.permissions);
  const mods = new Set(a.modules);
  const has = (p: string) => perms.has(p);
  const can: string[] = [];
  const cannot: string[] = [];
  const put = (ok: boolean, yes: string, no: string) => (ok ? can.push(yes) : cannot.push(no));

  const own = [
    ...(mods.has("hr") && has(HR_PERMS.access) ? ["ลงเวลา", "ขอลา", "ยื่น OT และเบิกเงิน", "ดูสลิปเงินเดือนของตัวเอง"] : []),
    ...(mods.has("report_task") && has(REPORT_TASK_PERMS.access) ? ["รับและส่งงาน", "ส่งรายงาน"] : []),
  ];
  if (own.length) can.push(own.join(" · "));

  if (mods.has("report_task")) {
    const see = a.headsReview === false ? "เห็น" : "เห็นและตรวจ";
    if (a.roles.some((r) => SEE_ALL_TASKS.includes(r))) can.push("เห็นงานและรายงานของทุกคนในบริษัท");
    else if (a.headOf?.length) can.push(`${see}งานของคนในแผนก${a.headOf.join(", ")}`);
    else if (a.headOf === undefined && a.roles.includes("MANAGER")) can.push(`${see}งานของคนในแผนกที่ตั้งให้เป็นหัวหน้า`);
    else cannot.push(a.roles.includes("MANAGER") ? "เห็นงานของทีม (ผู้ดูแลบริษัทต้องตั้งให้เป็นหัวหน้าแผนกก่อน)" : "เห็นงานของคนอื่นที่ไม่เกี่ยวกับตัวเอง");
  }
  if (mods.has("hr")) {
    put(has(HR_PERMS.leaveApprove), has(HR_PERMS.leaveApproveAll) ? "อนุมัติใบลาของพนักงาน" : "อนุมัติใบลาของคนในแผนกที่เป็นหัวหน้า", "อนุมัติใบลา");
    put(has(REQ_PERMS.approve) || has(REQ_PERMS.approveCeo), "อนุมัติ OT และคำขอเบิกเงิน", "อนุมัติ OT และคำขอเบิกเงิน");
    put(has(HR_PERMS.employeeManage), "แก้ข้อมูลพนักงานและกะทำงาน", "แก้ข้อมูลพนักงาน");
    put(a.salary ?? a.roles.includes("CEO"), "เห็นและแก้เงินเดือนของทุกคน", a.roles.includes("CEO") ? "เห็นเงินเดือนของคนอื่น" : `เห็นเงินเดือนของคนอื่น (${a.boss} เพิ่มชื่อให้เป็นรายคนได้)`);
    if (mods.has(WORKERS_MENU_CODE)) put(has(DW_PERMS.manage), "เพิ่มคนงานและดูแลเวลาทำงานของคนงาน", "เพิ่มและดูแลคนงาน");
  }
  if (mods.has("maintenance")) {
    if (!has(MAINT_PERMS.workorderManage) && has(MAINT_PERMS.workorderReport)) can.push("แจ้งของเสีย");
    put(has(MAINT_PERMS.workorderManage), "เปิดและมอบหมายใบแจ้งซ่อม", has(MAINT_PERMS.workorderReport) ? "มอบหมายงานซ่อมให้คนอื่น" : "เปิดใบแจ้งซ่อม");
    put(has(MAINT_PERMS.poApprove), "อนุมัติการสั่งซื้อ", "อนุมัติการสั่งซื้อ");
  }
  put(has(ADMIN_PERMS.userManage), "เชิญคนและปิดบัญชีคน", "เชิญหรือปิดบัญชีคน");
  put(has(ADMIN_PERMS.roleManage), "กำหนดว่าตำแหน่งไหนทำอะไรได้", "เปลี่ยนสิทธิ์ของตำแหน่ง");
  put(has(ADMIN_PERMS.orgManage), "ตั้งค่าบริษัทและดูแลค่าบริการ", "ตั้งค่าบริษัท");
  return { can, cannot };
}
