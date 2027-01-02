import { prisma } from "@smartboss/database";

export type AuditAction =
  // ── auth ──
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  // ── สมัครใช้งานเอง / คำเชิญ / เจ้าของบริษัท (13/12/2569) ──
  | "SIGNUP_COMPLETED"
  | "BILLING_SLIP_SUBMITTED"
  | "BILLING_CHECKOUT_STARTED"
  | "BILLING_PAID_STRIPE"
  | "BILLING_PROFILE_SAVED"
  | "BILLING_APPROVED"
  | "BILLING_REJECTED"
  | "PLATFORM_SETTINGS_UPDATED"
  | "INVITE_CREATED"
  | "INVITE_REVOKED"
  | "INVITE_ACCEPTED"
  | "ONBOARDING_WORKPLACE_SAVED"
  | "ONBOARDING_PERSON_CHECKED"
  | "PASSWORD_RESET_BY_EMAIL"
  | "OWNERSHIP_TRANSFER_REQUESTED"
  | "OWNERSHIP_TRANSFER_CANCELLED"
  | "OWNERSHIP_TRANSFER_DECLINED"
  | "OWNERSHIP_TRANSFERRED"
  | "OWNER_SET"
  | "ACCOUNT_LOCKED"
  | "LOGOUT"
  | "TOKEN_REFRESH"
  | "TOKEN_REUSE_DETECTED"
  // ── เข้าสู่ระบบผ่าน LINE Mini App ──
  | "LOGIN_SUCCESS_LINE"
  | "LINE_LOGIN_FAILED"
  | "LINE_LINKED"
  | "LINE_RELINKED"
  | "LINE_LINK_FAILED"
  | "LINE_LINK_CONFLICT"
  | "LINE_INVITE_CREATED"
  | "LINE_UNLINKED"
  // ── แชทกลุ่ม LINE ของพาร์ทเนอร์ (TOR แถว 20, 44) ──
  | "LINE_GROUP_CODE_CREATED"
  | "LINE_GROUP_CLAIMED"
  | "LINE_GROUP_UNCLAIMED"
  | "LINE_GROUP_REPLY"
  // ── หลังบ้าน (/admin) ──
  | "USER_CREATED"
  | "USER_UPDATED"
  | "USER_DELETED"
  | "USER_ENABLED"
  | "USER_DISABLED"
  | "USER_ROLES_CHANGED"
  | "USER_PASSWORD_RESET"
  | "USER_PASSWORD_CHANGED"
  | "USER_ORG_MOVED"
  | "ROLE_CREATED"
  | "ROLE_UPDATED"
  | "ROLE_DELETED"
  | "ROLE_PERMISSIONS_CHANGED"
  | "DEPARTMENT_CREATED"
  | "DEPARTMENT_UPDATED"
  | "DEPARTMENT_DELETED"
  | "DEPARTMENT_HEAD_ADDED"
  | "DEPARTMENT_HEAD_REMOVED"
  | "USER_DEPARTMENT_CHANGED"
  | "MODULE_ENABLED"
  | "MODULE_DISABLED"
  | "ORG_UPDATED"
  | "ORG_CREATED"
  | "ORG_WORKFORCE_PROVISIONED"
  | "PERFORMANCE_SETTINGS_UPDATED"
  | "SCORE_PERIOD_UPDATED"
  | "SECURITY_SETTINGS_UPDATED"
  | "ACCOUNT_UNLOCKED"
  // ── ยืนยันตัวตน 2 ชั้น / อุปกรณ์ ──
  | "TWO_FACTOR_ENABLED"
  | "TWO_FACTOR_DISABLED"
  | "TWO_FACTOR_RESET_BY_ADMIN"
  | "TWO_FACTOR_FAILED"
  | "TWO_FACTOR_RECOVERY_USED"
  | "TWO_FACTOR_RECOVERY_REGENERATED"
  | "SESSION_REVOKED"
  | "SESSION_IDLE_LOGOUT"
  | "LOGIN_NEW_DEVICE"
  // ── คนงานไม่มีอีเมล (23/12/2569) ──
  | "WORKER_ADDED"
  | "WORKER_CHAT_CHANGED"
  | "WORKER_QR_ISSUED"
  | "WORKER_QR_LOGIN"
  | "WORKER_FINGER_CONSENT"
  | "WORKER_LEFT"
  // ── เปิดดู/ส่งออกข้อมูลเงินเดือน (ใครดูของใคร เมื่อไหร่) ──
  | "PAYSLIP_VIEWED"
  | "SALARY_PROFILE_VIEWED"
  | "SALARY_EXPORTED"
  | "HR_LOG_EXPORTED"
  | "DAY_OFF_QUOTA_UPDATED"
  | "OUTING_DAY_CREATED"
  | "OUTING_DAY_DELETED"
  | "SALARY_ACCESS_BLOCKED_IP"
  // ── เงินเดือน ──
  | "PAYROLL_RUN_CREATED"
  | "PAYROLL_RUN_RECALCULATED"
  | "PAYROLL_RUN_APPROVED"
  | "PAYROLL_RUN_PAID"
  | "PAYROLL_RUN_DELETED"
  | "SALARY_CHANGED"
  // ── โมดูลรายงานและงาน ──
  | "REPORT_TASK_DATA_RESET"
  | "DATA_DELETED"
  | "SETTINGS_ACCESS_CHANGED"
  // ── ผู้ช่วย AI ร่างรายการ (TOR แถว 117) ──
  | "AI_DRAFT_CREATED"
  | "AI_DRAFT_CONFIRMED"
  | "AI_DRAFT_REFUSED"
  | "AI_DRAFT_FAILED"
  // ── งานซ่อมบำรุง ──
  | "PM_UPDATED"
  | "PM_ROUND_CLOSED";

/** ป้ายไทยของ action — ใช้บนหน้า /admin/audit */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  LOGIN_SUCCESS: "เข้าสู่ระบบสำเร็จ",
  HR_LOG_EXPORTED: "ดาวน์โหลดประวัติระบบบุคคล",
  WORKER_ADDED: "เพิ่มคนงาน",
  WORKER_CHAT_CHANGED: "เปลี่ยนสิทธิ์แชทของคนงาน",
  WORKER_QR_ISSUED: "ออก QR ให้คนงาน",
  WORKER_QR_LOGIN: "คนงานเข้าระบบด้วย QR",
  WORKER_FINGER_CONSENT: "บันทึกความยินยอมสแกนนิ้วของคนงาน",
  WORKER_LEFT: "คนงานออกจากงาน",
  DAY_OFF_QUOTA_UPDATED: "แก้โควตาวันหยุด",
  SIGNUP_COMPLETED: "สมัครใช้งานและสร้างบริษัท",
  INVITE_CREATED: "ส่งคำเชิญเข้าบริษัท",
  INVITE_REVOKED: "ยกเลิกคำเชิญ",
  INVITE_ACCEPTED: "รับคำเชิญเข้าบริษัท",
  ONBOARDING_WORKPLACE_SAVED: "ตั้งที่ทำงานและเวลาทำงาน",
  ONBOARDING_PERSON_CHECKED: "ตรวจข้อมูลคนที่เข้าร่วมทีม",
  PASSWORD_RESET_BY_EMAIL: "ตั้งรหัสผ่านใหม่ด้วยรหัสทางอีเมล",
  OWNERSHIP_TRANSFER_REQUESTED: "ขอโอนความเป็นเจ้าของบริษัท",
  OWNERSHIP_TRANSFER_CANCELLED: "ยกเลิกคำขอโอนเจ้าของ",
  OWNERSHIP_TRANSFER_DECLINED: "ปฏิเสธการรับเป็นเจ้าของ",
  OWNERSHIP_TRANSFERRED: "โอนความเป็นเจ้าของบริษัทแล้ว",
  OWNER_SET: "ตั้งเจ้าของบริษัท",
  OUTING_DAY_CREATED: "เพิ่มวันหยุดพิเศษบริษัท",
  OUTING_DAY_DELETED: "ลบวันหยุดพิเศษบริษัท",
  LOGIN_FAILED: "เข้าสู่ระบบไม่สำเร็จ",
  ACCOUNT_LOCKED: "บัญชีถูกล็อก",
  LOGOUT: "ออกจากระบบ",
  TOKEN_REFRESH: "ต่ออายุ session",
  TOKEN_REUSE_DETECTED: "ตรวจพบการใช้ token ซ้ำ",
  LOGIN_SUCCESS_LINE: "เข้าสู่ระบบผ่าน LINE",
  LINE_LOGIN_FAILED: "เข้าสู่ระบบผ่าน LINE ไม่สำเร็จ",
  LINE_LINKED: "ผูกบัญชี LINE",
  LINE_RELINKED: "เปลี่ยนบัญชี LINE ที่ผูกไว้",
  LINE_LINK_FAILED: "ผูกบัญชี LINE ไม่สำเร็จ",
  LINE_LINK_CONFLICT: "บัญชี LINE ถูกผูกกับคนอื่นแล้ว",
  LINE_INVITE_CREATED: "สร้างลิงก์ผูกบัญชี LINE",
  LINE_GROUP_CODE_CREATED: "สร้างรหัสเชื่อมกลุ่ม LINE",
  LINE_GROUP_CLAIMED: "เชื่อมกลุ่ม LINE",
  LINE_GROUP_UNCLAIMED: "เลิกเชื่อมกลุ่ม LINE",
  LINE_GROUP_REPLY: "ตอบข้อความในกลุ่ม LINE",
  LINE_UNLINKED: "ยกเลิกการผูกบัญชี LINE",
  USER_CREATED: "สร้างผู้ใช้",
  USER_UPDATED: "แก้ไขผู้ใช้",
  USER_DELETED: "ลบผู้ใช้",
  USER_ENABLED: "เปิดใช้งานผู้ใช้",
  USER_DISABLED: "ปิดใช้งานผู้ใช้",
  USER_ROLES_CHANGED: "เปลี่ยนบทบาทผู้ใช้",
  USER_ORG_MOVED: "ย้ายผู้ใช้ไปบริษัทอื่น",
  USER_PASSWORD_RESET: "รีเซ็ตรหัสผ่าน (แอดมินทำให้)",
  USER_PASSWORD_CHANGED: "เปลี่ยนรหัสผ่านด้วยตัวเอง",
  ROLE_CREATED: "สร้างบทบาท",
  ROLE_UPDATED: "แก้ไขบทบาท",
  ROLE_DELETED: "ลบบทบาท",
  ROLE_PERMISSIONS_CHANGED: "เปลี่ยนสิทธิ์ของบทบาท",
  DEPARTMENT_CREATED: "สร้างแผนก",
  DEPARTMENT_UPDATED: "แก้ไขแผนก",
  DEPARTMENT_DELETED: "ลบแผนก",
  DEPARTMENT_HEAD_ADDED: "เพิ่มหัวหน้าแผนก",
  DEPARTMENT_HEAD_REMOVED: "เอาหัวหน้าแผนกออก",
  USER_DEPARTMENT_CHANGED: "เปลี่ยนแผนกผู้ใช้",
  MODULE_ENABLED: "เปิดใช้โมดูล",
  MODULE_DISABLED: "ปิดใช้โมดูล",
  ORG_UPDATED: "แก้ไขข้อมูลบริษัท",
  BILLING_SLIP_SUBMITTED: "ส่งสลิปค่าบริการ",
  BILLING_CHECKOUT_STARTED: "เริ่มจ่ายค่าบริการด้วยบัตร/พร้อมเพย์",
  BILLING_PAID_STRIPE: "รับผลชำระค่าบริการจาก Stripe",
  BILLING_PROFILE_SAVED: "แก้ข้อมูลผู้ซื้อสำหรับใบเสร็จค่าบริการ",
  BILLING_APPROVED: "อนุมัติค่าบริการ",
  BILLING_REJECTED: "ปฏิเสธสลิปค่าบริการ",
  PLATFORM_SETTINGS_UPDATED: "แก้ไขค่าตั้งระบบตาม TOR",
  ORG_CREATED: "เปิดบริษัทใหม่",
  ORG_WORKFORCE_PROVISIONED: "เปิดใช้โมดูลบุคคลให้บริษัท",
  PERFORMANCE_SETTINGS_UPDATED: "แก้ไขเกณฑ์คะแนนผลงาน",
  SCORE_PERIOD_UPDATED: "แก้ไขวันตัดรอบเกรด",
  SECURITY_SETTINGS_UPDATED: "แก้ไขการตั้งค่าความปลอดภัย",
  ACCOUNT_UNLOCKED: "ปลดล็อกบัญชี",
  TWO_FACTOR_ENABLED: "เปิดยืนยันตัวตน 2 ชั้น",
  TWO_FACTOR_DISABLED: "ปิดยืนยันตัวตน 2 ชั้น (เจ้าตัวปิดเอง)",
  TWO_FACTOR_RESET_BY_ADMIN: "ล้างยืนยันตัวตน 2 ชั้น (แอดมินทำให้)",
  TWO_FACTOR_FAILED: "รหัสยืนยันตัวตน 2 ชั้นไม่ถูกต้อง",
  TWO_FACTOR_RECOVERY_USED: "เข้าสู่ระบบด้วยรหัสสำรอง",
  TWO_FACTOR_RECOVERY_REGENERATED: "ออกรหัสสำรองชุดใหม่",
  SESSION_REVOKED: "ออกจากระบบอุปกรณ์อื่น",
  SESSION_IDLE_LOGOUT: "ออกจากระบบเองเพราะไม่ได้ใช้งาน",
  LOGIN_NEW_DEVICE: "เข้าสู่ระบบจากอุปกรณ์ใหม่",
  PAYSLIP_VIEWED: "เปิดดูสลิปเงินเดือนของพนักงาน",
  SALARY_PROFILE_VIEWED: "เปิดดูข้อมูลเงินเดือนรายคน",
  SALARY_EXPORTED: "ส่งออกไฟล์เงินเดือน",
  SALARY_ACCESS_BLOCKED_IP: "ถูกกันจากหน้าเงินเดือน (IP ไม่อยู่ในรายการ)",
  PAYROLL_RUN_CREATED: "สร้างรอบจ่ายเงินเดือน",
  PAYROLL_RUN_RECALCULATED: "คำนวณรอบจ่ายใหม่",
  PAYROLL_RUN_APPROVED: "อนุมัติรอบจ่าย",
  PAYROLL_RUN_PAID: "ปิดรอบจ่าย (จ่ายแล้ว)",
  PAYROLL_RUN_DELETED: "ลบรอบจ่าย",
  SALARY_CHANGED: "ปรับฐานเงินเดือน",
  REPORT_TASK_DATA_RESET: "ล้างข้อมูลงานทั้งหมด (โมดูลรายงานและงาน)",
  DATA_DELETED: "ลบข้อมูลในรายงานและงาน",
  SETTINGS_ACCESS_CHANGED: "เปลี่ยนสิทธิ์เข้าหน้าตั้งค่า (รายงานและงาน)",
  AI_DRAFT_CREATED: "ผู้ช่วย AI ร่างรายการ",
  AI_DRAFT_CONFIRMED: "ยืนยันรายการที่ AI ร่าง",
  AI_DRAFT_REFUSED: "ไม่ทำรายการที่ AI ร่าง",
  AI_DRAFT_FAILED: "ทำรายการที่ AI ร่างไม่สำเร็จ",
  PM_UPDATED: "แก้ไขแผน PM",
  PM_ROUND_CLOSED: "ปิดรอบ PM ที่หน้าแผน PM",

  // ── legacy (ตัดออกจาก AuditAction แล้ว ไม่มีทางเขียนใหม่อีก) ──
  // แถวเก่าในฐานข้อมูลก่อน 20260816120000_role_only_department_heads ยังใช้
  // action code พวกนี้อยู่ — เก็บป้ายไทยไว้ไม่ให้ประวัติเก่าอ่านไม่รู้เรื่อง
  // (fallback เดิมคือโชว์ code ดิบ) ไม่ต้องเพิ่มกลับเข้า AuditAction union
  DEPARTMENT_PERMISSIONS_CHANGED: "เปลี่ยนสิทธิ์ของแผนก (เลิกใช้แล้ว)",
  POSITION_CREATED: "สร้างตำแหน่ง (เลิกใช้แล้ว)",
  POSITION_UPDATED: "แก้ไขตำแหน่ง (เลิกใช้แล้ว)",
  POSITION_DELETED: "ลบตำแหน่ง (เลิกใช้แล้ว)",
  POSITION_PERMISSIONS_CHANGED: "เปลี่ยนสิทธิ์ของตำแหน่ง (เลิกใช้แล้ว)",
  USER_DEPARTMENT_POSITION_CHANGED: "เปลี่ยนแผนก/ตำแหน่งผู้ใช้ (เลิกใช้แล้ว)",
};

export interface AuditInput {
  userId?: string | null;
  action: AuditAction;
  targetId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  detail?: Record<string, unknown> | null;
}

/** บันทึก AuditLog — ห้าม throw ให้ล้ม flow หลัก */
export async function audit(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        module: "core",
        userId: input.userId ?? null,
        action: input.action,
        targetId: input.targetId ?? null,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
        detail: (input.detail ?? undefined) as never,
      },
    });
  } catch (err) {
    console.error("[audit] failed to write audit log:", err);
  }
}
