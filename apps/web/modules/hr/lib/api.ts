import "server-only";
import { cookies } from "next/headers";

/** ตัวบันทึกข้อผิดพลาด — instrumentation-node เป็นคนใส่ให้ ไฟล์นี้จึงไม่ต้องผูกกับชั้นฐานข้อมูล (modules/data-api/coverage) */
function recordInRequest(entry: { source: "hr"; name: string; message: string }, error: unknown): void {
  (globalThis as { __sbRecordError?: (e: typeof entry, err: unknown) => void }).__sbRecordError?.(entry, error);
}

/**
 * เรียก workforce API จากฝั่งเซิร์ฟเวอร์ของ Next.js
 *
 * token ของ Smartboss อยู่ใน httpOnly cookie (`sb_access`) — อ่านได้เฉพาะฝั่งนี้
 * แล้วส่งต่อเป็น Bearer ให้ workforce ซึ่งตั้ง AUTH_PROVIDER=smartboss ไว้
 * จึงตรวจ token ใบเดียวกันได้ (ดู docs/workforce_integration.md ข้อ 2)
 *
 * ทุก mutation ต้องมี Idempotency-Key (ADR-0008 ของ workforce) — ใส่ให้อัตโนมัติ
 */

export const WORKFORCE_API_BASE =
  process.env.WORKFORCE_API_BASE ?? "http://127.0.0.1:4100/api/workforce/v1";

const COOKIE_ACCESS = "sb_access";

/** error ของ workforce เป็น RFC 7807 problem+json */
export interface ProblemDetail {
  type: string;
  title: string;
  status: number;
  detail?: string;
  code: string;
  errors?: { path: string; message: string }[];
}

export class WorkforceError extends Error {
  readonly status: number;
  readonly problem: ProblemDetail;

  constructor(problem: ProblemDetail) {
    super(problem.title);
    this.name = "WorkforceError";
    this.status = problem.status;
    this.problem = problem;
  }

  /** ข้อความพร้อมแสดงผล — รวม validation รายช่องถ้ามี */
  get displayMessage(): string {
    const fields = this.problem.errors ?? [];
    if (fields.length > 0) {
      return fields.map((e) => `${e.path}: ${e.message}`).join("\n");
    }
    return this.problem.detail ?? this.problem.title;
  }
}

/** ต่อ API ไม่ได้เลย (ยังไม่ได้สตาร์ต / เน็ตล่ม) — แยกจาก error ที่ API ตอบกลับมา */
export class WorkforceUnavailableError extends Error {
  constructor(cause: unknown) {
    super("เชื่อมต่อระบบบุคคลไม่ได้");
    this.name = "WorkforceUnavailableError";
    this.cause = cause;
  }
}

export interface Paged<T> {
  items: T[];
  next_cursor?: string | null;
}

interface FetchOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  idempotencyKey?: string;
  /** ส่ง token เอง — ใช้กับงานที่รันหลังส่งหน้าไปแล้ว (after()) ซึ่งอ่าน cookies() ไม่ได้ */
  token?: string;
}

export async function wfFetch<T>(path: string, options: FetchOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  const token = options.token ?? (await cookies()).get(COOKIE_ACCESS)?.value;

  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (method !== "GET") {
    headers["idempotency-key"] = options.idempotencyKey ?? crypto.randomUUID();
  }

  let response: Response;
  try {
    response = await fetch(`${WORKFORCE_API_BASE}${path}`, {
      method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      // ข้อมูลบุคคล/เงินเดือนเปลี่ยนตลอด — ห้ามให้ Next cache ไว้ข้ามคำขอ
      cache: "no-store",
    });
  } catch (error) {
    const down = new WorkforceUnavailableError(error);
    recordInRequest({ source: "hr", name: down.name, message: `ติดต่อระบบบุคคลไม่ได้ (${method} ${path.split("?")[0]}): ${error instanceof Error ? error.message : error}` }, down);
    throw down;
  }

  const text = await response.text();
  const parsed: unknown = text === "" ? null : JSON.parse(text);

  if (!response.ok) {
    const problem = parsed as ProblemDetail | null;
    const failed = new WorkforceError(
      problem ?? {
        type: "about:blank",
        title: `HTTP ${response.status}`,
        status: response.status,
        code: "UNKNOWN",
      }
    );
    // 4xx คือคำตอบปกติของกติกา (ไม่มีสิทธิ์ กรอกไม่ครบ) — บันทึกเฉพาะที่ระบบบุคคลพังเอง
    if (response.status >= 500) {
      recordInRequest({ source: "hr", name: "WorkforceError", message: `ระบบบุคคลตอบ ${response.status} (${method} ${path.split("?")[0]}): ${problem?.title ?? ""}` }, failed);
    }
    throw failed;
  }

  return parsed as T;
}

/**
 * เรียกแบบไม่ให้ล้มทั้งหน้า — คืน null เมื่อ API ใช้ไม่ได้หรือไม่มีสิทธิ์
 *
 * หน้าภาพรวมดึงหลายอย่างพร้อมกัน ผู้ใช้บางคนมีสิทธิ์แค่บางส่วน
 * ถ้าปล่อยให้ 403 ล้มทั้งหน้า คนที่มีสิทธิ์บางส่วนจะเข้าหน้าไม่ได้เลย
 */
export async function wfTry<T>(path: string, token?: string): Promise<T | null> {
  try {
    return await wfFetch<T>(path, token ? { token } : {});
  } catch {
    return null;
  }
}

/* ────────── shape ที่ API คืนกลับมา ────────── */

export interface Me {
  principal_id: string;
  tenant_id: string;
  subject: string;
  display_name: string;
  /** null = บัญชีนี้ยังไม่ถูกผูกกับทะเบียนจ้างงาน — ขอลาให้ตัวเองไม่ได้ */
  employment_id: string | null;
  permissions: string[];
  roles: { code: string; company_id: string | null }[];
}

/**
 * สิทธิ์รายคนรายปีของประเภทลา (GET /me/yearly-leave-balances, /leave-types/:id/yearly-entitlements)
 * used = อนุมัติแล้ว · pending = รออนุมัติ (กันไว้แล้ว) · available = entitled − used − pending
 */
export interface YearlyLeaveBalance {
  leave_type_id?: string;
  employment_id?: string;
  year: number;
  entitled_days: number;
  used_days: number;
  pending_days: number;
  available_days: number;
}

/** ยอด Holiday ที่ตัวเองยังลงได้ รายเดือน (GET /me/holiday-allowances) — มีเฉพาะประเภทที่นับสิทธิ์จากวันหยุดบริษัท */
export interface HolidayAllowance {
  leave_type_id: string;
  months: {
    month: string;
    available_days: number;
    buckets: { month: string; remaining_days: number; expires_month: string }[];
    /** ทุกเดือนในช่วงใช้ได้ รวมที่ใช้หมดแล้ว — ระบบบุคคลรุ่นเก่าไม่มี */
    grants?: { month: string; granted_days: number; remaining_days: number; expires_month: string }[];
  }[];
}

/** ยอด Holiday คงเหลือของพนักงานคนหนึ่ง ณ เดือนหนึ่ง (GET /leave-types/:id/holiday-balances) */
export interface HolidayBalanceRow {
  employment_id: string;
  available_days: number;
  /** ส่วนที่ต้องใช้ภายในเดือนนั้น ไม่งั้นถูกตัดทิ้ง */
  expiring_days: number;
  used_days: number;
  buckets: {
    month: string;
    remaining_days: number;
    expires_month: string;
    /** สิทธิ์ที่เหลือคือวันไหน — date null = HR เพิ่มให้ (name = เหตุผล) หรือไม่รู้ชื่อวัน (name ว่าง) · ระบบรุ่นเก่าไม่มี */
    days?: { date: string | null; name: string }[];
  }[];
}

/** สิทธิ์ Holiday ของเดือนหนึ่ง (GET /leave-types/:id/month-allowances) */
export interface MonthAllowance {
  month: string;
  holiday_count: number;
  holidays: { date: string; name: string }[];
  /** null = ไม่ได้กำหนดทับ ใช้จำนวนวันหยุดบริษัท */
  override_days: number | null;
  days: number;
}

export interface LeaveType {
  /** มีเฉพาะตอนขอ ?include_archived=true — true = ลบออกจากรายการแล้ว */
  archived?: boolean;
  /** มีเฉพาะตอนขอ ?include_archived=true — จำนวนใบที่ยังเป็นประเภทนี้ */
  request_count?: number;
  id: string;
  code: string;
  name: string;
  paid: boolean;
  unit: "DAY" | "HALF_DAY" | "HOUR";
  /** true = สิทธิ์ ไม่ใช่คำขอ — อนุมัติทันทีตอนส่ง ไม่เข้าคิวรออนุมัติ */
  auto_approve: boolean;
  /** 0 = ไม่จำกัดรายเดือน */
  monthly_quota_days: number;
  /** true = สิทธิ์ต่อเดือนนับจากวันหยุดบริษัท (HR แก้ทับได้) ใช้ได้ภายใน holiday_valid_months เดือน — ไม่ใช้ monthly_quota_days */
  accrues_from_holidays?: boolean;
  /** Holiday แบบสะสม: สิทธิ์ของแต่ละเดือนใช้ได้กี่เดือน นับรวมเดือนนั้น (1–12) · ระบบบุคคลรุ่นเก่าไม่มี = 3 */
  holiday_valid_months?: number;
  /** ตัดตามรอบปี: สิทธิ์ของปีหนึ่งใช้ได้ถึงสิ้นเดือนที่ N ของปีถัดไป (0 = สิ้น ธ.ค. ปีเดียวกัน) · null/ไม่มี = ไม่ตัด */
  holiday_year_carry_months?: number | null;
  /** true = มีสิทธิ์รายคนรายปี (ลาพักร้อน) — HR ตั้งจำนวนวันของแต่ละคน ลงเกินไม่ได้ · ระบบบุคคลรุ่นเก่าไม่มี */
  yearly_entitlement?: boolean;
  /** ลงกระชั้นชิดต้องรออนุมัติ (ประเภทอนุมัติอัตโนมัติ) — ห่างจากวันนี้น้อยกว่า N วัน = รออนุมัติ · 0/ไม่มี = ปิด */
  approval_notice_days?: number;
  /** สลับวันไม่อนุมัติแล้วไม่มาทำงาน = เสียวันเดิม — วันที่เปิดใช้ · null/ไม่มี = ปิด */
  forfeit_swap_since?: string | null;
  /** เดือนแรกที่เริ่มนับสิทธิ์สะสม (YYYY-MM-01) — ก่อนหน้านี้ไม่นับย้อนหลัง · null = ยังไม่เคยเปิดใช้ */
  accrual_starts_on?: string | null;
  /**
   * false = ปฏิทินรวมไม่บอกว่าเป็นประเภทนี้ (คนอื่นเห็นแค่ "ลา")
   * ตั้งค่าได้รายบริษัทที่หน้า /hr/settings — ไม่ใช่กฎฝังในโค้ด
   */
  show_on_calendar: boolean;
  /** true = ยังต้องส่งรายงานตามปกติในวันที่ลาประเภทนี้ (Work From Home) */
  requires_reports?: boolean;
}

/**
 * รายการวันหยุดของทีมสำหรับปฏิทินรวม
 *
 * เปิดให้ทุกคนที่เข้าระบบเห็น แต่ **ไม่มีเหตุผล** — เหตุผลเป็นข้อความอิสระ
 * ที่มักมีเรื่องส่วนตัวปนอยู่ คนที่ต้องอ่านคือผู้อนุมัติ (ใช้ LeaveRequest)
 *
 * ส่วนประเภทการลาคืนมาตาม show_on_calendar ของประเภทนั้น — ประเภทที่บริษัท
 * ตั้งให้เป็นเรื่องส่วนตัวจะได้ leave_type_* เป็น null ทั้งชุด (ยกเว้นใบของ
 * ตัวเอง ซึ่งเห็นประเภทเสมอ)
 */
export interface LeaveCalendarEntry {
  id: string;
  employment_id: string;
  display_name: string;
  employee_code: string;
  starts_on: string;
  ends_on: string;
  status: "PENDING" | "APPROVED";
  /** null = ประเภทนี้ถูกตั้งให้ไม่แสดงบนปฏิทินรวม */
  leave_type_id: string | null;
  leave_type_name: string | null;
  leave_type_paid: boolean | null;
  leave_type_auto_approve: boolean | null;
  /** มีค่า = ใบนี้คือคำขอสลับมาแทนวันนั้น ยังไม่มีผลจนกว่าจะอนุมัติ */
  swap_from_date: string | null;
  /**
   * ชื่อที่เจ้าของใบตั้งเอง เช่น "Bee-Off" · "Aui-V3/6" — `""` = ยังไม่ได้ตั้ง
   * ให้หน้าจอประกอบจาก display_name + leave_type_name เอง
   *
   * ไม่ถูกปิดตาม show_on_calendar เพราะเป็นข้อความที่เจ้าตัวพิมพ์เอง
   */
  display_label: string;
}

/**
 * คำขอลาหนึ่งใบ
 *
 * เฉพาะใบที่ APPROVED เท่านั้นที่เข้าการคำนวณผลลงเวลา
 * (attendance.service เรียก approvedMinutesByDate) ⇒ ใบที่ยังรออนุมัติ
 * ยังถูกนับเป็นขาดงานอยู่ ต้องบอกให้ชัดบนหน้าจอ
 */
export interface LeaveRequest {
  id: string;
  employment_id: string;
  leave_type_id: string;
  starts_on: string;
  ends_on: string;
  total_minutes: number;
  /** SUBMITTED = รออนุมัติ (ชื่อสถานะภายในของ workforce) */
  /** FORFEITED = วันหยุดที่ถูกตัด (ต้องมาทำงาน แต่ยังนับโควตา) */
  status: "SUBMITTED" | "APPROVED" | "REJECTED" | "CANCELLED" | "FORFEITED";
  /** ผลของคำขอสลับหลังวันนั้นจบ · null = ยังไม่ตัดสิน */
  swap_outcome?: "RETURNED" | "FORFEITED" | "REVIEW" | "RESTORED" | null;
  reason: string | null;
  /** มีค่า = คำขอสลับวันหยุด — อนุมัติแล้ววันเดิมจะถูกยกเลิกให้อัตโนมัติ */
  swap_from_date: string | null;
  /** คำขอสลับรออนุมัติแต่วันเดิมถูกยกเลิกไปแล้ว — อนุมัติไม่ได้ เหลือแค่ไม่อนุมัติ */
  swap_original_gone?: boolean;
  /** ชื่อที่ขึ้นบนปฏิทิน ตั้งเองได้ · `""` = ให้ปฏิทินประกอบให้เอง */
  display_label: string;
}

export interface Employment {
  id: string;
  company_id: string;
  person_id: string;
  employee_code: string;
  display_name: string;
  full_name: string;
  employment_type: string;
  hired_on: string;
  terminated_on: string | null;
  status: string;
  time_zone: string;
}

export interface Person {
  id: string;
  first_name: string;
  last_name: string;
  preferred_name: string;
  display_name: string;
  email: string | null;
  status: string;
}

export interface Company {
  id: string;
  code: string;
  legal_name: string;
  display_name: string;
  time_zone: string;
  currency: string;
  /** คำขอแก้เวลาต้องมีผู้อนุมัติกี่คน (1 หรือ 2) */
  attendance_correction_approvals: number;
  /** รูปแบบชื่อที่แสดงทั้งระบบ — NICK_FIRST | FIRST_NICK | FULL_NAME */
  display_name_format: string;
}

/**
 * สถานที่ทำงาน — พิกัดกับรัศมีคือตัวตัดสินว่าการลงเวลาด้วยมือถือผ่านหรือไม่ผ่าน
 * (`evaluateCheckin()` ฝั่ง workforce) ⇒ ไซต์ที่ไม่มีพิกัดใช้ลงเวลาแบบ check-in ไม่ได้
 *
 * latitude/longitude เป็น numeric(9,6) ใน Postgres ⇒ API คืนมาเป็น **สตริง**
 * ไม่ใช่ number (กันความคลาดเคลื่อนของ float) — อย่าเผลอเทียบด้วย ===
 */
export interface Site {
  id: string;
  company_id: string;
  code: string;
  name: string;
  time_zone: string;
  latitude: string | null;
  longitude: string | null;
  radius_m: number | null;
  status: string;
  version: number;
}

/**
 * นโยบายลงเวลาด้วยมือถือ ของกลุ่มพนักงานหนึ่งกลุ่ม
 *
 * ตัวนี้คือสิ่งที่ตัดสินว่าพนักงานกดลงเวลาแล้วผ่านหรือไม่ผ่าน · พนักงานที่ยังไม่
 * ถูกจัดเข้ากลุ่มไหนเลยจะตกไปใช้ค่า default ของ workforce ซึ่ง **เข้มมาก**
 * (บังคับถ่ายรูปทุกครั้ง + เครื่องต้องได้รับอนุมัติ) ⇒ `member_count` เป็น 0
 * ทุกกลุ่ม = ยังไม่มีใครได้ใช้นโยบายที่ตั้งไว้เลย
 */
export interface CheckinPolicyGroup {
  id: string;
  company_id: string;
  code: string;
  name: string;
  allowed_methods: string[];
  photo_required: string;
  photo_random_percent: number;
  location_required: boolean;
  allowed_site_ids: string[];
  radius_m: number;
  max_accuracy_m: number;
  capture_deadline_seconds: number;
  require_enrolled_device: boolean;
  require_live_capture: boolean;
  risk_action: string;
  photo_retention_days: number;
  effective_from: string;
  effective_to: string | null;
  member_count: number;
}

export interface CheckinPolicyMembership {
  employment_id: string;
  policy_group_id: string;
}

/**
 * คำขอแก้ไข/เพิ่มเวลาลงงานแบบ manual (เช่น ลืมสแกน เครื่องเสีย)
 *
 * ต้องมีผู้จัดการขึ้นไป **สองคนที่ไม่ซ้ำกัน** กดอนุมัติก่อนถึงจะมีผลจริงและ
 * เริ่มคำนวณผลลงเวลาใหม่ — `approval_stage` บอกว่าตอนนี้รอใครอยู่
 * (คำนวณจากฝั่ง workforce ไม่ได้เก็บเป็นค่าจริงใน DB)
 */
export interface AttendanceCorrection {
  id: string;
  employment_id: string;
  employee_code: string;
  full_name: string;
  work_date: string;
  adjustment_type: "ADD_PUNCH" | "IGNORE_EVENT" | "CHANGE_INTENT";
  punch_at: string | null;
  event_intent: string | null;
  reason: string;
  comment: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  approval_stage:
    | "AWAITING_FIRST_APPROVAL"
    | "AWAITING_SECOND_APPROVAL"
    | "APPROVED"
    | "REJECTED"
    | "CANCELLED";
  requested_by_name: string | null;
  first_approved_by_name: string | null;
  first_approved_at: string | null;
  second_approved_by_name: string | null;
  second_approved_at: string | null;
  rejected_by_name: string | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface Device {
  id: string;
  company_id: string;
  device_code: string;
  name: string;
  device_type: string;
  status: string;
  firmware_version: string | null;
  last_seen_at: string | null;
  has_active_credential: boolean;
}

/**
 * การสแกนหนึ่งครั้งตามที่เครื่องส่งมา ยังไม่ผ่านการคำนวณ
 *
 * เก็บทุกครั้งแม้จับคู่กับพนักงานไม่ได้ (spec §3.3 C9 — ระบบเดิมสร้าง log
 * ให้ 'Unknown' ซึ่งทำให้ข้อมูลเพี้ยน) ⇒ `employment_id` เป็น null ได้
 */
export interface RawTimeEvent {
  id: string;
  employment_id: string | null;
  display_name: string | null;
  employee_code: string | null;
  captured_at: string;
  received_at: string;
  source_type: string;
  device_code: string | null;
  device_name: string | null;
  event_intent: string;
  status: string;
  template_slot: number | null;
  /** false = สแกนติดแต่ระบบไม่รู้ว่าใคร — จะไม่กลายเป็นเวลาทำงานของใครเลย */
  slot_resolved: boolean;
  match_score: number | null;
}

/**
 * ปฏิทินวันหยุดของบริษัท
 *
 * ผูกที่ระดับบริษัท ไม่ใช่รายคน — findHoliday() จับคู่ด้วย company_id
 * ⇒ ลงวันหยุดหนึ่งครั้งมีผลกับพนักงานทุกคนในบริษัทนั้น
 */
export interface HolidayCalendar {
  id: string;
  company_id: string;
  code: string;
  name: string;
  dates: HolidayDate[];
}

export interface HolidayDate {
  id: string;
  holiday_date: string;
  name: string;
  /** true = วันหยุดมีค่าจ้าง (ตั้งต้น) · false = หยุดแต่ไม่จ่าย */
  paid: boolean;
}

/**
 * เหตุที่ทำให้วันนั้นคำนวณผลลงเวลาไม่ได้หรือได้ไม่ครบ
 *
 * blocking = true คือคำนวณต่อไม่ได้จริง ๆ ไม่ใช่แค่เตือน
 * เช่น NO_SHIFT_ASSIGNED — มีการสแกนแต่ไม่รู้ว่าวันนั้นควรเข้ากี่โมง
 * จึงบอกไม่ได้ว่าสายหรือไม่
 */
export interface AttendanceException {
  id: string;
  employment_id: string;
  work_date: string;
  code: string;
  blocking: boolean;
  detail: string | null;
  status: "OPEN" | "RESOLVED" | "WAIVED";
  created_at: string;
}

/** ลายนิ้วมือหนึ่งนิ้วที่ผูก slot บนเครื่องหนึ่งเครื่องเข้ากับสัญญาจ้างหนึ่งใบ */
/* ────────── Centralized fingerprint sync (migration 0027) ────────── */

export type SyncJobStatus =
  | "PENDING" | "SYNCING" | "SYNCED" | "FAILED" | "OFFLINE" | "RETRYING"
  | "REVOKED" | "DELETE_PENDING" | "DELETED";

export interface BiometricSettings {
  company_id: string;
  /** env BIOMETRIC_SYNC_ENABLED ของ server — ปิดอยู่ = ฟีเจอร์ไม่ทำงานแม้บริษัทเปิด */
  server_feature_enabled: boolean;
  central_storage_enabled: boolean;
  pdpa_approved_at: string | null;
  pdpa_approval_note: string;
  default_access_mode: "ALL_DEVICES" | "SELECTED";
  retention_days_after_termination: number;
  auto_delete_on_termination: boolean;
  retry_max_attempts: number;
  retry_backoff_seconds: number;
  offline_after_seconds: number;
  sync_command_ttl_seconds: number;
  deletion_command_ttl_hours: number;
  enroll_command_ttl_seconds: number;
  reconcile_interval_seconds: number;
}

export interface BiometricDeviceOverview {
  device_id: string;
  device_code: string;
  name: string;
  status: string;
  online: boolean;
  last_seen_at: string | null;
  sensor_capacity: number | null;
  sensor_template_count: number | null;
  free_slots: number | null;
  server_template_count: number;
  jobs: Record<string, number>;
  last_synced_at: string | null;
  progress_percent: number;
  mismatch_count: number;
}

export interface BiometricOverview {
  enabled: boolean;
  devices: BiometricDeviceOverview[];
  totals: Record<string, number>;
}

export interface SyncJob {
  id: string;
  template_id: string;
  employment_id: string;
  device_id: string;
  template_slot: number | null;
  status: SyncJobStatus;
  stored_status: string;
  is_source: boolean;
  attempts: number;
  max_attempts: number;
  next_attempt_at: string;
  last_error: string | null;
  last_attempt_at: string | null;
  synced_at: string | null;
  updated_at: string;
}

export interface SyncEvent {
  id: string;
  job_id: string | null;
  employment_id: string | null;
  device_id: string | null;
  event_type: string;
  detail: Record<string, unknown>;
  created_at: string;
}

export interface BiometricMismatch {
  device_id: string;
  kind: "MISSING_ON_SENSOR" | "ORPHAN_ON_SENSOR" | "COUNT_DIFFERS";
  template_slot: number | null;
  employment_id: string | null;
  detail: string;
}

export interface BiometricAccess {
  employment_id: string;
  mode: "ALL_DEVICES" | "SELECTED";
  device_ids: string[];
  effective_device_ids: string[];
}

export interface BiometricEnrollment {
  id: string;
  employment_id: string;
  device_id: string;
  template_slot: number;
  template_version: number;
  quality: number | null;
  finger_position: string | null;
  /** PENDING = สั่งไปแล้วแต่เครื่องยังไม่ ack — ยังผูกการสแกนกับใครไม่ได้ */
  status: "PENDING" | "ACTIVE" | "SUSPENDED" | "DELETE_PENDING" | "DELETED";
  enrolled_at: string | null;
  deleted_at: string | null;
  created_at: string;
}

export interface PayrollRun {
  id: string;
  period_id: string;
  period_name?: string;
  run_type: string;
  status: string;
  locked_at: string | null;
}

export interface PayrollEmployeeResult {
  id: string;
  employment_id: string;
  currency: string;
  gross: string;
  total_deduction: string;
  employer_contribution: string;
  net_pay: string;
  warnings: string[];
  lines: {
    code: string;
    name: string;
    category: string;
    amount: string;
    employer_only: boolean;
  }[];
}

export interface Payslip {
  id: string;
  run_id: string;
  document_version: number;
  gross: string;
  total_deduction: string;
  net_pay: string;
  currency: string;
  published_at: string;
}

export interface TimesheetPeriod {
  id: string;
  company_id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  status: string;
}

export interface Shift {
  id: string;
  company_id: string;
  code: string;
  name: string;
  starts_at: string;
  ends_at: string;
  break_minutes: number;
  status?: string;
}

/** กะหนึ่งวันในตารางประจำสัปดาห์ — `id: null` คือวันที่ไม่ได้ผูกกะไว้ */
export interface PatternDay {
  id: string | null;
  code: string | null;
  name: string | null;
  rest_day: boolean;
}

/** ตารางกะประจำสัปดาห์ที่ผูกไว้จริง (GET /recurring-work-patterns) */
export interface RecurringPattern {
  id: string;
  employment_id: string;
  effective_from: string;
  effective_to: string | null;
  monday: PatternDay;
  tuesday: PatternDay;
  wednesday: PatternDay;
  thursday: PatternDay;
  friday: PatternDay;
  saturday: PatternDay;
  sunday: PatternDay;
}

export interface StatutoryRuleSet {
  id: string;
  rule_type: string;
  name: string;
  status: string;
  effective_from: string;
  effective_to: string | null;
  jurisdiction?: string;
}

export interface AuditEvent {
  id: string;
  occurred_at: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  outcome: string;
  actor_principal_id: string | null;
}

export interface EmployeeAttendanceStat {
  employment_id: string;
  days: number;
  worked_days: number;
  worked_minutes: number;
  late_minutes: number;
  late_days: number;
  early_out_minutes: number;
  absence_minutes: number;
  absent_days: number;
  ot_minutes: number;
}

export interface AttendanceSummary {
  from: string;
  to: string;
  totals: Omit<EmployeeAttendanceStat, "employment_id"> & { employees: number };
  employees: EmployeeAttendanceStat[];
}

/** เจตนาของการตอกแต่ละครั้ง — ตรงกับ EVENT_INTENTS ฝั่ง workforce */
export type TimeEventIntent =
  | "AUTO"
  | "CLOCK_IN"
  | "CLOCK_OUT"
  | "BREAK_START"
  | "BREAK_END"
  | "SITE_CHECK_IN"
  | "SITE_CHECK_OUT";

/** ช่องทางที่ใช้ตอก — ตรงกับ SOURCE_TYPES ฝั่ง workforce */
export type TimeEventSource =
  | "FINGERPRINT_DEVICE"
  | "MOBILE_APP"
  | "WEB"
  | "MANUAL"
  | "LEGACY_UNTRUSTED"
  | "IMPORT";

/**
 * การตอกบัตรหนึ่งครั้ง — หน้า Timeline แสดงทีละแถวตามนี้
 * ต่างจาก AttendanceSummary ที่เป็นผลรวมของทั้งวันหลังคำนวณแล้ว
 */
/** ที่มาของการลงเวลาหนึ่งครั้ง — GET /time-events/:id/origin (ต้องมีสิทธิ์ evidence.read) */
export interface TimeEventOrigin {
  id: string;
  source_type: TimeEventSource;
  event_intent: TimeEventIntent;
  captured_at: string;
  received_at: string;
  /** พิกัดที่มือถือส่งมาตอนกดลงเวลา — null = ไม่ใช่มือถือ หรือไม่ได้แนบพิกัด */
  location: { latitude: number; longitude: number; accuracy_m: number | null } | null;
  distance_from_site_m: number | null;
  /** มือถือ = จุดเช็คอินที่จับคู่ได้ · เครื่องสแกน = สถานที่ที่ผูกเครื่องไว้ */
  site: {
    id: string;
    name: string;
    latitude: number | null;
    longitude: number | null;
    radius_m: number | null;
  } | null;
  device: { name: string; device_code: string } | null;
  platform: string | null;
  app_version: string | null;
  photo_evidence_id: string | null;
  decision: string | null;
  risk_flags: string[];
}

export interface TimeEvent {
  id: string;
  employment_id: string;
  display_name: string;
  employee_code: string;
  captured_at: string;
  event_intent: TimeEventIntent;
  source_type: TimeEventSource;
  /** เวลาเข้ากะเป็นนาทีจากเที่ยงคืน — null = วันนั้นไม่ได้ผูกกะไว้ */
  scheduled_start_minutes: number | null;
  is_rest_day: boolean;
  /** > 0 เฉพาะครั้งที่เป็นการเข้างานและเกินเวลากะ */
  late_minutes: number;
}
