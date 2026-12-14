import { z } from 'zod';
import { isoDateSchema, isoDateTimeSchema, uuidSchema } from './common';

export const createLeaveTypeSchema = z.object({
  company_id: uuidSchema,
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(120),
  paid: z.boolean().default(true),
  unit: z.enum(['DAY', 'HALF_DAY', 'HOUR']).default('DAY'),
  /**
   * โควตาเก็บเป็นนาที ไม่ใช่วัน — ระบบเดิมเก็บเป็นวันจึงรองรับลาครึ่งวันหรือ
   * รายชั่วโมงไม่ได้ (spec §3.3 P7)
   */
  quota_minutes_per_year: z.number().int().min(0).max(525_600).default(0),
  advance_notice_days: z.number().int().min(0).max(365).default(0),
  /** true = อนุมัติทันทีตอนส่ง (สิทธิ์ ไม่ใช่คำขอ) */
  auto_approve: z.boolean().default(false),
  /** 0 = ไม่จำกัดรายเดือน — quota_minutes_per_year เป็นรายปี คุมรายเดือนไม่ได้ */
  monthly_quota_days: z.number().int().min(0).max(31).default(0),
  attachment_required: z.boolean().default(false),
  allow_negative: z.boolean().default(false),
  /**
   * false = ปฏิทินรวมของทีมไม่บอกว่าเป็นประเภทนี้ (คนอื่นเห็นแค่ "ลา")
   * ใช้กับประเภทที่บริษัทถือว่าเป็นเรื่องส่วนตัว เช่นลาป่วย
   */
  show_on_calendar: z.boolean().default(true),
  /** true = ยังต้องส่งรายงานตามปกติในวันที่ลาประเภทนี้ (Work From Home) */
  requires_reports: z.boolean().default(false),
  effective_from: isoDateSchema,
});

/** แก้ชื่อประเภทลาที่มีอยู่แล้ว (เช่นแก้คำสะกดผิด) — ไม่มี endpoint แก้ไขทั่วไปสำหรับ leave_types มาก่อน มีแค่ตัวนี้ */
export const renameLeaveTypeSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

/**
 * แก้ วัน/เดือน ของประเภทลา — จำนวนวันหยุดตามสิทธิ์ที่ทุกคนได้ในแต่ละเดือน (0 = ไม่จำกัด)
 * เดิมตั้งได้ครั้งเดียวตอนสร้าง บริษัทจะเปลี่ยนนโยบายทีต้องลบแล้วสร้างประเภทใหม่
 */
export const setLeaveTypeMonthlyQuotaSchema = z.object({
  monthly_quota_days: z.number().int().min(0).max(31),
});

/** ลบประเภทลาออกจากรายการ — merge_into = ย้ายใบที่ลงไว้ไปประเภทนี้ก่อน (รวมประเภทที่ซ้ำกัน) */
export const archiveLeaveTypeSchema = z.object({
  merge_into: uuidSchema.nullable().default(null),
});

/** เปิด/ปิดให้ประเภทลานับสิทธิ์ต่อเดือนจากวันหยุดบริษัท + ทบยอด (Holiday) */
export const setHolidayAccrualSchema = z.object({
  enabled: z.boolean(),
});

/**
 * ลงกระชั้นชิดต้องรออนุมัติ — ประเภทที่อนุมัติอัตโนมัติ (Day-Off) ลงห่างจากวันนี้น้อยกว่า days วันเข้า "รออนุมัติ"
 * 1 = ลงของวันนี้ · 2 = วันนี้หรือพรุ่งนี้ · 0 = ปิด
 */
export const setLeaveTypeApprovalNoticeSchema = z.object({
  days: z.number().int().min(0).max(30),
});

/** สลับวันไม่อนุมัติแล้วไม่มาทำงาน = เสียวันหยุดเดิม — ผู้ใช้ 3/12/2569 */
export const setForfeitSwapSchema = z.object({ enabled: z.boolean() });

/** ตัดสินผลคำขอสลับที่วันนั้นจบแล้ว — เฉพาะใบที่เพิ่งคำนวณผลลงเวลาใหม่ */
export const settleSwapsSchema = z.object({ request_ids: z.array(z.string().uuid()).max(500) });

/** Holiday แบบสะสม: สิทธิ์ของแต่ละเดือนใช้ได้กี่เดือน (นับรวมเดือนนั้น) — ผู้ใช้ 19/11/2569 */
export const setHolidayValidMonthsSchema = z.object({
  months: z.number().int().min(1).max(12),
  /** ตัดตามรอบปี: สิทธิ์ของปีหนึ่งใช้ได้ถึงสิ้นเดือนที่ N ของปีถัดไป (0 = สิ้น ธ.ค. ปีเดียวกัน) · null = ไม่ตัด · ไม่ส่ง = ไม่แก้ */
  year_carry_months: z.number().int().min(0).max(11).nullable().optional(),
});

/** เปิด/ปิดสิทธิ์รายคนรายปีของประเภทลา (เช่น ลาพักร้อน) */
export const setYearlyEntitlementModeSchema = z.object({
  enabled: z.boolean(),
});

/** HR ตั้งจำนวนวันลาของคนหนึ่งในปีหนึ่ง (ปีปฏิทิน) — ตั้งเป็นยอด ไม่ใช่บวกเพิ่ม · ครึ่งวันได้ */
export const setYearlyEntitlementSchema = z.object({
  employment_id: uuidSchema,
  year: z.number().int().min(2000).max(2100),
  days: z.number().min(0).max(366).multipleOf(0.5),
  reason: z.string().trim().max(300).default(''),
});

/** จำนวนวัน Holiday ของเดือนหนึ่งที่ HR กำหนดทับ — days = null คือกลับไปนับจากปฏิทินวันหยุดบริษัท */
/** HR เพิ่มวัน Holiday ให้คนหนึ่ง เป็นสิทธิ์ของเดือนหนึ่ง (YYYY-MM) */
export const addPersonGrantSchema = z.object({
  employment_id: uuidSchema,
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  days: z.number().int().min(1).max(31),
  reason: z.string().trim().min(1).max(300),
});

export const setMonthAllowanceSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  days: z.number().int().min(0).max(31).nullable(),
});

export const grantLeaveBalanceSchema = z.object({
  employment_id: uuidSchema,
  leave_type_id: uuidSchema,
  period_year: z.number().int().min(2000).max(2200),
  minutes: z.number().int().min(0).max(525_600),
  reason: z.string().trim().min(1).max(500),
});

export const submitLeaveSchema = z.object({
  employment_id: uuidSchema,
  leave_type_id: uuidSchema,
  starts_on: isoDateSchema,
  ends_on: isoDateSchema,
  total_minutes: z.number().int().min(1).max(525_600),
  half_day_start: z.boolean().default(false),
  half_day_end: z.boolean().default(false),
  reason: z.string().trim().max(500).default(''),
  /**
   * ชื่อที่ขึ้นบนปฏิทินรวม ตั้งเองได้ — ว่าง = ให้ปฏิทินประกอบให้เอง
   * สั้นกว่า reason มากเพราะต้องอ่านออกในช่องวันกว้างไม่ถึง 5rem
   */
  display_label: z.string().trim().max(60).default(''),
  /**
   * มีค่า = นี่คือคำขอ "สลับวันหยุด" จากวันนี้มาเป็นวันที่ขอใหม่
   * บังคับ SUBMITTED เสมอแม้ประเภทการลาจะ auto_approve (ดู leave.service)
   */
  swap_from_date: isoDateSchema.optional(),
  /**
   * วันหยุดต่อเดือนของ "คนนี้ในเดือนนี้" — ใช้แทนโควตา วัน/เดือน ของประเภทวันหยุดตามสิทธิ์ (Day-Off)
   * ข้อตกลงรายคน/รายเดือนเก็บฝั่ง Smartboss (lib/day-off-quota.ts) เซิร์ฟเวอร์ของเว็บคำนวณแล้วส่งมา
   * ไม่ได้มาจากเบราว์เซอร์ · ไม่ส่ง = ใช้โควตาของประเภทตามเดิม · ไม่มีผลกับประเภทการลาอื่น
   * ส่งมาแล้วมีผลแม้ประเภทตั้งไว้ไม่จำกัด (0) — HR จำกัดเฉพาะคนได้
   */
  monthly_quota_days_override: z.number().int().min(0).max(31).optional(),
  /**
   * วันหยุดต่อ "สัปดาห์" (จันทร์–อาทิตย์) ของคนนี้ เช่น เด็กฝึกงาน หยุดสัปดาห์ละ 2 วัน เลือกวันเอง
   * ส่งมา = คุมวันหยุดตามสิทธิ์ของคนนี้รายสัปดาห์แทนรายเดือน (รวมทุกประเภทวันหยุดตามสิทธิ์) · เว็บเป็นคนส่ง แบบช่องบน
   */
  weekly_quota_days_override: z.number().int().min(1).max(7).optional(),
});

export const decideLeaveSchema = z.object({
  outcome: z.enum(['APPROVED', 'REJECTED']),
  reason: z.string().trim().min(1).max(500),
});

export const cancelLeaveSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

/** เปลี่ยนชื่อที่ขึ้นบนปฏิทินของใบที่ยื่นไปแล้ว — ว่าง = กลับไปใช้ชื่อที่ประกอบเอง */
export const relabelLeaveSchema = z.object({
  display_label: z.string().trim().max(60).default(''),
});

export const leaveBalanceSchema = z.object({
  leave_type_id: uuidSchema,
  period_year: z.number().int(),
  granted_minutes: z.number().int(),
  reserved_minutes: z.number().int(),
  consumed_minutes: z.number().int(),
  available_minutes: z.number().int(),
});

export const submitOvertimeSchema = z.object({
  employment_id: uuidSchema,
  work_date: isoDateSchema,
  ot_category: z.enum(['WORKDAY', 'REST_DAY', 'PUBLIC_HOLIDAY']).default('WORKDAY'),
  planned_minutes: z.number().int().min(0).max(1440),
  reason: z.string().trim().max(500).default(''),
});

export const preApproveOvertimeSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export const finalApproveOvertimeSchema = z.object({
  actual_minutes: z.number().int().min(0).max(1440),
  /** null = ใช้ค่า eligible ที่ policy คำนวณให้ */
  approved_minutes: z.number().int().min(0).max(1440).nullable().default(null),
  reason: z.string().trim().min(1).max(500),
});

/**
 * อนุมัติ/ไม่อนุมัติ OT ที่ระบบตรวจพบจากเวลาสแกน — ไม่ต้องมีคำขอล่วงหน้า
 * approved_minutes = null → อนุมัติเต็มตามที่ตรวจพบ
 */
export const decideOvertimeFromAttendanceSchema = z.object({
  employment_id: uuidSchema,
  work_date: isoDateSchema,
  decision: z.enum(['APPROVE', 'REJECT']),
  approved_minutes: z.number().int().min(1).max(1440).nullable().default(null),
  reason: z.string().trim().min(1).max(500),
});

export const overtimeRequestSchema = z.object({
  id: uuidSchema,
  employment_id: uuidSchema,
  work_date: isoDateSchema,
  ot_category: z.string(),
  planned_minutes: z.number().int(),
  actual_minutes: z.number().int(),
  eligible_minutes: z.number().int(),
  approved_minutes: z.number().int(),
  status: z.string(),
});

export const createTimesheetPeriodSchema = z.object({
  company_id: uuidSchema,
  name: z.string().trim().min(1).max(120),
  starts_on: isoDateSchema,
  ends_on: isoDateSchema,
});

export const closeTimesheetPeriodSchema = z.object({
  /** ปิดทั้งที่ยังมี exception ค้าง — ต้องมีเหตุผลเสมอ (spec §10.2) */
  force: z.boolean().default(false),
  reason: z.string().trim().max(500).default(''),
});

export const reopenTimesheetPeriodSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export const timesheetSchema = z.object({
  id: uuidSchema,
  employment_id: uuidSchema,
  status: z.enum(['DRAFT', 'MANAGER_APPROVED', 'HR_APPROVED', 'CLOSED']),
  scheduled_days: z.number().int(),
  worked_days: z.number().int(),
  worked_minutes: z.number().int(),
  paid_minutes: z.number().int(),
  late_minutes: z.number().int(),
  absence_minutes: z.number().int(),
  early_out_minutes: z.number().int(),
  paid_leave_minutes: z.number().int(),
  unpaid_leave_minutes: z.number().int(),
  ot_workday_minutes: z.number().int(),
  ot_rest_day_minutes: z.number().int(),
  ot_holiday_minutes: z.number().int(),
  blocking_exception_count: z.number().int(),
});

export const timesheetPeriodSchema = z.object({
  id: uuidSchema,
  company_id: uuidSchema,
  name: z.string(),
  starts_on: isoDateSchema,
  ends_on: isoDateSchema,
  status: z.enum(['OPEN', 'REVIEW', 'CLOSED', 'REOPENED']),
  closed_at: isoDateTimeSchema.nullable(),
});

export type SubmitLeaveInput = z.infer<typeof submitLeaveSchema>;
export type SubmitOvertimeInput = z.infer<typeof submitOvertimeSchema>;
