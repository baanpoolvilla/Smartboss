"use server";

import { STANDARD_LEAVE_TYPES } from "@/modules/hr/lib/standard-leave-types";
import { RateSaveError, saveCompensationRate } from "@/modules/salary/lib/rate-save";
import { actorOf } from "@/modules/salary/lib/page";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, requireOrg, hasPermission } from "@smartboss/auth";
import { prisma as corePrisma } from "@smartboss/database";
import { HR_PERMS } from "@/modules/hr/permissions";
import { canActOnLeave, LEAVE_OUT_OF_SCOPE } from "@/modules/hr/lib/leave-scope";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { canSeeYearlyEntitlements } from "@/modules/hr/lib/yearly-entitlement-access";
import {
  wfFetch,
  wfTry,
  WorkforceError,
  WorkforceUnavailableError,
  type Company,
  type Employment,
  type LeaveType,
  type Me,
  type Paged,
  type Person,
  type TimeEventOrigin,
  type YearlyLeaveBalance,
} from "@/modules/hr/lib/api";
import { isDisplayNameFormat } from "@workforce/domain";
import { todayIso } from "@/modules/hr/lib/date";
import {
  DAYS_OFF_LIMITS,
  clearEmployeeDayOffStanding,
  INTERN_DAYS_PER_WEEK,
  loadDayOffOverrides,
  loadWeeklyDayOff,
  overrideDaysFor,
  saveDayOffQuota,
  saveWeeklyDayOff,
} from "@/lib/day-off-quota";
import { computePeriodClose } from "@/modules/hr/lib/period-close";
import { enqueuePeriodClose } from "@/lib/queue";
import { bullEnabled } from "@/lib/queue-rules";
import { loadScorePeriodConfig, loadScorePeriodReadyAt } from "@/lib/score-period-config";
import { saveCommissionEligibility, saveCommissionGradeShare, saveCommissionMethod, saveCommissionPool, saveCommissionRound, saveCommissionValues, saveCommissionWeights } from "@/modules/hr/lib/commission-data";
import { syncAllUserNames, syncUserName } from "@/modules/hr/lib/name-sync";
import { clearApprovalNotifications, notifyApprovers, notifyLeaveOwner, notifyRequester } from "@/modules/hr/lib/hr-notify";
import { dockAttendance, refundAttendanceDocks } from "@/lib/attendance-performance";
import { recalculateAttendanceAllOrgs } from "@/lib/attendance-recalc";
import { thaiHolidayEvents } from "@/modules/report_task/data/thai-holidays";
import { createOtFromHrApproval } from "@/modules/requests/lib/hr-ot-link";
import { salaryAccess } from "@/modules/salary/lib/access";
import { employeeCodeAllocator, type CodeAllocator } from "@/modules/hr/lib/employee-code";

import { ceoTitle } from "@/lib/ceo-title";
import { accountOfEmployment, bangkokDay, offboardAccount } from "@/lib/offboarding";
import { markWorkerLeaving, needsFingerConsent, recordFingerConsent, workerOfEmployment } from "@/modules/daily_worker/lib/worker-account";
/**
 * อนุมัติลา / แก้เวลาแล้ว → คำนวณผลลงเวลาใหม่และคืนคะแนนที่หักไปแล้วทันที ไม่ต้องรอ cron 08:00/17:00
 * (เจอจริง: อนุมัติ WFH ย้อนหลังแล้วหน้าคะแนนยังขึ้น "ขาดงาน" อยู่จนรอบถัดไป)
 * ทำเบื้องหลัง ไม่ให้ผู้อนุมัติต้องรอ · รันซ้ำกับ cron ได้ปลอดภัย (หัก/คืน ไม่ซ้ำด้วย unique key)
 */
function refreshAttendanceScores() {
  void dockAttendance().catch((err) => console.error("[hr] refresh attendance scores failed", err));
}

/**
 * ลงวันหยุดย้อนหลังแล้ว → คืนคะแนน "ขาดงาน/มาสาย" ของวันนั้นทันที (ใบที่อนุมัติอัตโนมัติไม่ผ่านปุ่มอนุมัติ
 * จึงไม่เคยมีอะไรมาคืนคะแนนให้) · คืนอย่างเดียว ไม่หักใหม่
 */
function refundScoresForPastDays(days: string[]) {
  if (days.length === 0) return;
  const sorted = [...days].sort();
  void recalculateAttendanceAllOrgs({ from: sorted[0]!, to: sorted[sorted.length - 1]! })
    .then(() => refundAttendanceDocks())
    .catch((err) => console.error("[hr] refund attendance scores failed", err));
}

/**
 * Server action ของโมดูลบุคคล — ทุกตัวยิงต่อไปที่ workforce API
 *
 * สิทธิ์ถูกตรวจสองชั้น: ชั้นนี้กันไม่ให้ยิงถ้าไม่มีสิทธิ์ใน Smartboss
 * และ workforce ตรวจซ้ำจาก role ของ principal เองเสมอ (การซ่อนปุ่มไม่ใช่ security control)
 */
/**
 * ข้อมูลเงินเดือนรายคน (ฐานเงินเดือน ค่าคอม) — CEO + คนที่ CEO เลือกเท่านั้น ไม่ใช่ตามบทบาท
 * (ผู้ใช้กำหนด 22/10/2569 · modules/salary/lib/access.ts)
 */
async function guardSalary() {
  const ceo = await ceoTitle();
  const session = await requireOrg();
  if (!(await salaryAccess(session)).canEdit) {
    throw new Error(`เฉพาะ ${ceo} และคนที่ ${ceo} เลือก (เงินเดือน › ตั้งค่า) เท่านั้นที่แก้ข้อมูลเงินเดือนได้`);
  }
  return session;
}

async function guard(permission: string) {
  const session = await requireOrg();
  if (!hasPermission(session, permission)) {
    throw new Error("ไม่มีสิทธิ์ดำเนินการนี้");
  }
  return session;
}

/**
 * ตั้งรหัสให้อัตโนมัติ
 *
 * API บังคับว่าต้องมี `code` ทุกรายการ แต่ผู้ใช้ไม่ควรต้องคิดรหัสเอง —
 * ชื่อภาษาไทยแปลงเป็นรหัสไม่ได้ตรง ๆ (จะได้ตัวอักษรที่อ่านไม่ออก) และการ
 * ให้คิดเองทุกครั้งคือการโยนงานของระบบไปให้คน แล้วยังเสี่ยงกรอกซ้ำจนโดน 409
 *
 * รหัสพวกนี้ไม่มีใครต้องพิมพ์หรือจำ ต่างจากรหัสเครื่องสแกนที่ต้องตรงกับ
 * สติกเกอร์บนตัวเครื่องจริง — ตัวนั้นยังให้กรอกเองอยู่
 */
function nextCode(prefix: string, existing: readonly { code?: string }[]): string {
  const used = new Set(existing.map((item) => (item.code ?? "").toUpperCase()));
  for (let n = 1; n <= 999; n += 1) {
    const code = `${prefix}${String(n).padStart(2, "0")}`;
    if (!used.has(code)) return code;
  }
  // เต็ม 999 แล้วจริง ๆ (ไม่น่าเกิด) — กันไม่ให้คืนรหัสซ้ำเงียบ ๆ
  return `${prefix}${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

/**
 * แปลข้อความ error ของระบบลาเป็นทางแก้ที่ทำตามได้
 *
 * ข้อความดิบเป็นอังกฤษและบอกแค่ "อะไรผิด" ไม่บอก "ต้องทำอะไรต่อ" —
 * ผู้ใช้เห็น "insufficient leave balance" แล้วไปต่อไม่ถูก ทั้งที่ทางแก้คือ
 * ให้ฝ่ายบุคคลสร้างประเภทการลาชุดใหม่
 */
function leaveErrorMessage(raw: string): string {
  if (raw.includes("insufficient leave balance")) {
    return (
      "ประเภทการลานี้ถูกตั้งให้ต้องตัดโควตาคงเหลือ แต่ยังไม่มีใครได้รับโควตา " +
      "⇒ ขอไม่ผ่านทุกใบ — ให้ฝ่ายบุคคลกด “สร้างชุดมาตรฐาน” ที่หน้านี้ " +
      "แล้วเลือกประเภทที่สร้างใหม่แทน"
    );
  }
  if (raw.includes("yearly leave entitlement exceeded")) {
    return "สิทธิ์ลาของปีนี้ไม่พอ (นับรวมใบที่รออนุมัติแล้ว) — ลดจำนวนวัน หรือติดต่อ HR ถ้าคิดว่าจำนวนวันไม่ถูก";
  }
  if (raw.includes("yearly entitlement is only for leave types that need approval")) {
    return "สิทธิ์รายคนรายปีใช้ได้เฉพาะประเภท \"การลา ต้องอนุมัติ\" (เช่น ลาพักร้อน)";
  }
  if (raw.includes("holiday balance exceeded")) {
    return "สิทธิ์ Holiday ของเดือนนี้ไม่พอ (รวมที่ทบมาแล้ว) — ลดจำนวนวัน หรือใช้ประเภทการลาอื่น";
  }
  if (raw.includes("weekly quota exceeded")) {
    return "สัปดาห์นี้ (จันทร์–อาทิตย์) ลงวันหยุดครบแล้ว — เลือกวันในสัปดาห์อื่น";
  }
  if (raw.includes("monthly quota exceeded")) {
    return "เดือนนี้ใช้สิทธิ์ครบแล้ว — เลือกวันในเดือนถัดไป หรือใช้ประเภทการลาอื่น";
  }
  if (raw.includes("days of notice")) {
    return "ประเภทการลานี้ต้องแจ้งล่วงหน้า — เลือกวันที่ไกลกว่านี้";
  }
  if (raw.includes("swap from was not found")) {
    return "วันเดิมที่จะสลับไม่มีผลแล้ว (อาจถูกยกเลิกไปก่อน) — รีเฟรชหน้าแล้วลองใหม่";
  }
  if (raw.includes("this day already has the same leave type")) {
    return "วันนั้นมีวันหยุดประเภทนี้อยู่แล้ว (รวมคำขอที่รออนุมัติ) — ยกเลิกใบเดิมก่อนถ้าจะลงใหม่";
  }
  if (raw.includes("swap from has been cancelled")) {
    return "อนุมัติไม่ได้ เพราะวันหยุดเดิมที่ขอสลับถูกยกเลิกไปแล้ว — กด “ไม่อนุมัติ” แทน";
  }
  if (raw.includes("already has a swap request")) {
    return "วันนี้มีคำขอสลับรออนุมัติอยู่แล้ว — ยกเลิกคำขอเดิมก่อนถ้าจะเปลี่ยนวันใหม่";
  }
  if (raw.includes("this swap can no longer be cancelled")) {
    return "ยกเลิกคำขอนี้เองไม่ได้แล้ว เพราะถึงวันที่ขอหยุดหรือมีผลแล้ว ถ้ามาทำงาน วันหยุดเดิมยังอยู่ · มีปัญหาให้แจ้ง HR";
  }
  if (raw.includes("waiting for its swap result")) {
    return "ยกเลิกวันนี้ยังไม่ได้ เพราะคำขอย้ายวันนี้กำลังรอสรุปผล · มีปัญหาให้แจ้ง HR";
  }
  if (raw.includes("forfeited day off must be restored")) return "วันหยุดนี้ถูกตัดแล้ว ให้ HR กด “คืนวันหยุด” ก่อน";
  if (raw.includes("leave request is not forfeited")) return "วันหยุดนี้ไม่ได้ถูกตัด หรือคืนไปแล้ว";
  if (raw.includes("another leave already covers this day")) return "วันนั้นมีวันหยุดหรือวันลาใบอื่นอยู่แล้ว จึงคืนซ้ำไม่ได้";
  if (raw.includes("cannot restore your own")) return "คืนวันหยุดของตัวเองไม่ได้ ให้ HR คนอื่นกด";
  return raw;
}

/** แปลง error ของ workforce เป็นข้อความไทยที่อ่านรู้เรื่อง */
function toMessage(error: unknown): string {
  if (error instanceof WorkforceUnavailableError) {
    return "เชื่อมต่อระบบบุคคลไม่ได้ — ตรวจว่า workforce API รันอยู่หรือไม่";
  }
  if (error instanceof WorkforceError) return error.displayMessage;
  return error instanceof Error ? error.message : "ดำเนินการไม่สำเร็จ";
}

/*
 * รอบจ่าย/งวด timesheet/สลิปของระบบบุคคลตัวเก่า (workforce payroll) ถอดหน้าจอออกแล้ว 24/11/2569 —
 * เงินเดือนใช้โมดูล salary ของเราเอง (/salary) ข้อมูลเก่าใน workforce ไม่ได้ลบ
 */

/*
 * createCompanyAction ถูกถอดออกแล้ว — นิติบุคคลถูกสร้างให้อัตโนมัติตอนเปิดบริษัท
 * ใน Smartboss (apps/web/lib/workforce-provisioning.ts) เพราะเป็นข้อมูลชุดเดียวกับ
 * core.organizations การให้ผู้ใช้กรอกซ้ำทำให้สองที่ไม่ตรงกันได้โดยไม่มีใครรู้
 *
 * นิติบุคคลตัวที่ 2 ขึ้นไป (ลูกค้าที่มีหลายบริษัทจดทะเบียน) ยังสร้างได้ผ่าน
 * workforce API ตามเดิม — ยังไม่มีหน้าจอให้ เพราะยังไม่มีลูกค้าที่ใช้
 */

/* ═══════════════════ พนักงาน ═══════════════════ */

/** ค่าว่างจากฟอร์มต้องส่งเป็น null ไม่ใช่ "" — schema ฝั่ง API เป็น nullable ไม่ใช่ optional string */
function orNull(value: FormDataEntryValue | null): string | null {
  const s = String(value ?? "").trim();
  return s === "" ? null : s;
}

/** ตัวออกรหัสพนักงานอัตโนมัติ จากรหัสที่มีอยู่แล้วทั้งหมด (รวมคนที่พ้นสภาพ) */
async function loadCodeAllocator(): Promise<CodeAllocator> {
  const rows = await wfTry<Paged<Employment>>("/employments?limit=200");
  return employeeCodeAllocator((rows?.items ?? []).map((row) => row.employee_code));
}

/**
 * POST /employments — ถ้ารหัสมาจากระบบ (ไม่ได้กรอกเอง) แล้ว API ตอบว่าซ้ำ (409 เช่นรหัสของคนที่
 * ไม่ได้อยู่ในรายการ) ขยับไปเลขถัดไปให้เอง ไม่เกิน 5 ครั้ง · รหัสที่กรอกเองซ้ำ = แจ้ง error ตามเดิม
 */
async function postEmployment(
  body: Record<string, unknown>,
  typedCode: string,
  codes: CodeAllocator,
): Promise<{ id: string }> {
  if (typedCode !== "") return wfFetch<{ id: string }>("/employments", { method: "POST", body: { ...body, employee_code: typedCode } });
  for (let attempt = 0; ; attempt += 1) {
    const code = codes.take();
    try {
      return await wfFetch<{ id: string }>("/employments", { method: "POST", body: { ...body, employee_code: code } });
    } catch (error) {
      if (!(error instanceof WorkforceError && error.status === 409) || attempt >= 4) throw error;
    }
  }
}

/**
 * สร้างพนักงาน = สร้าง person ก่อนแล้วค่อยผูก employment
 * workforce แยกสองตารางเพราะคนหนึ่งคนมีสัญญาจ้างได้หลายครั้ง (ลาออกแล้วกลับมา)
 */
export async function createEmployeeAction(formData: FormData) {
  await guard(HR_PERMS.employeeManage);

  const companyId = String(formData.get("company_id") ?? "");
  const employeeCode = String(formData.get("employee_code") ?? "").trim();
  const firstName = String(formData.get("first_name") ?? "").trim();
  const lastName = String(formData.get("last_name") ?? "").trim();
  const hiredOn = String(formData.get("hired_on") ?? "");

  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบ workforce");
  if (!firstName || !lastName) throw new Error("กรุณากรอกชื่อและนามสกุล");
  if (!hiredOn) throw new Error("กรุณาระบุวันเริ่มงาน");
  // เว้นว่าง = ระบบตั้งให้ต่อจากเลขล่าสุด (GL-023 → GL-024)
  const codes = await loadCodeAllocator();

  let employmentId: string;
  try {
    const person = await wfFetch<{ id: string }>("/people", {
      method: "POST",
      body: {
        first_name: firstName,
        last_name: lastName,
        preferred_name: String(formData.get("preferred_name") ?? "").trim(),
        email: orNull(formData.get("email")),
        phone: orNull(formData.get("phone")),
        date_of_birth: orNull(formData.get("date_of_birth")),
        national_id: orNull(formData.get("national_id")),
      },
    });

    const employment = await postEmployment(
      {
        company_id: companyId,
        person_id: person.id,
        employment_type: String(formData.get("employment_type") ?? "MONTHLY"),
        hired_on: hiredOn,
        time_zone: "Asia/Bangkok",
      },
      employeeCode,
      codes,
    );
    employmentId = employment.id;
  } catch (error) {
    throw new Error(toMessage(error));
  }

  // ตั้งฐานค่าจ้างให้เลยถ้ากรอกมา — แต่ต้องใช้สิทธิ์คนละตัว (workforce.payroll.prepare)
  // คนที่เพิ่มพนักงานได้อาจตั้งเงินเดือนไม่ได้ ซึ่งถูกต้องตามการแยกหน้าที่
  // ⇒ ล้มตรงนี้ต้องไม่ทำให้ดูเหมือนสร้างพนักงานไม่สำเร็จ (พนักงานถูกสร้างไปแล้วจริง)
  const amount = String(formData.get("amount") ?? "").trim();
  if (amount !== "" && (await salaryAccess(await requireOrg())).canEdit) {
    try {
      await wfFetch("/compensation-rates", {
        method: "POST",
        body: {
          employment_id: employmentId,
          pay_basis: String(formData.get("employment_type") ?? "MONTHLY"),
          amount,
          currency: "THB",
          effective_from: hiredOn,
          note: "ตั้งจาก Smartboss ตอนสร้างพนักงาน",
        },
      });
    } catch {
      // หน้ารายละเอียดจะบอกเองว่ายังไม่มีอัตราค่าจ้าง และตั้งได้ที่ไหน
    }
  }

  revalidatePath("/hr/employees");
  redirect(`/hr/employees/${employmentId}`);
}

/**
 * นำเข้าพนักงานหลายคนจากบัญชีผู้ใช้ของ Smartboss ในครั้งเดียว
 *
 * ── ทำไมไม่แปลง core.users → พนักงาน ให้อัตโนมัติตอน sync ──
 * ทะเบียนจ้างงานต้องมีวันเริ่มงาน รหัสพนักงาน และประเภทการจ้าง ซึ่ง `core.users`
 * ไม่มีสักตัว โดยเฉพาะ **วันเริ่มงาน** ที่เข้าไปคำนวณลงเวลา/เงินเดือน/สิทธิ์ลาโดยตรง
 * เดาให้แล้วผิด = ตัวเลขผิดทั้งระบบโดยไม่มีใครรู้ตัว · และไม่ใช่ทุกบัญชีจะเป็นพนักงาน
 * (บัญชี IT/ผู้ดูแลระบบล็อกอินได้แต่ไม่ได้อยู่ในทะเบียนจ้างงาน)
 * ⇒ ให้คนเลือกและกรอกเอง แต่ไม่ต้องพิมพ์ชื่อ/อีเมลซ้ำ
 *
 * ── ทำไมต้องหา person เดิมด้วยอีเมลก่อนสร้างใหม่ ──
 * ขั้นตอนเป็นสองคำสั่ง (สร้าง person แล้วค่อยผูก employment) ถ้า employment ล้ม
 * กลางทาง person จะค้างอยู่แล้ว การกดซ้ำจะสร้าง person ซ้ำอีกใบ — ใช้อีเมลเป็น
 * ตัวจับคู่เพราะเป็นค่าเดียวที่ทั้งสองระบบมีและไม่ซ้ำ (ตัวเดียวกับที่ provisionPrincipal ใช้)
 *
 * ล้มทีละแถว ไม่ล้มทั้งชุด — คนที่สำเร็จต้องไม่ถูก rollback เพราะเพื่อนกรอกรหัสซ้ำ
 */
export async function importEmployeesAction(formData: FormData) {
  const importer = await guard(HR_PERMS.employeeManage);
  // ฐานเงินเดือนตั้งได้เฉพาะ CEO + คนที่ CEO เลือก — คนอื่นนำเข้าพนักงานได้แต่ช่องเงินถูกข้าม (หน้าจอก็ไม่แสดงช่อง)
  const canSetPay = (await salaryAccess(importer)).canEdit;

  const companyId = String(formData.get("company_id") ?? "");
  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบบุคคล");

  const picked = formData.getAll("pick").map(String).filter(Boolean);
  if (picked.length === 0) throw new Error("ยังไม่ได้เลือกใครเลย");

  const field = (name: string, userId: string) =>
    String(formData.get(`${name}.${userId}`) ?? "").trim();

  // อีเมล → person ที่มีอยู่แล้ว ใช้ซ้ำแทนการสร้างใบใหม่
  let personByEmail = new Map<string, string>();
  try {
    const people = await wfFetch<Paged<Person>>("/people");
    personByEmail = new Map(
      people.items
        .filter((row) => row.email !== null && row.email !== "")
        .map((row) => [row.email!.toLowerCase(), row.id])
    );
  } catch {
    // อ่านไม่ได้ = ถือว่ายังไม่มีใคร แล้วปล่อยให้ API ฝั่งโน้นตัดสินเอง
  }

  // รหัสพนักงานที่เว้นว่าง = ระบบตั้งให้เรียงต่อกันตามลำดับคนที่ติ๊ก (ไม่มีเลขโดดข้าม)
  const codes = await loadCodeAllocator();
  for (const userId of picked) {
    const typed = field("employee_code", userId);
    if (typed !== "") codes.markUsed(typed);
  }

  let created = 0;
  const linked: string[] = [];
  const failures: string[] = [];

  for (const userId of picked) {
    const label = field("label", userId) || field("first_name", userId) || userId.slice(0, 8);
    const firstName = field("first_name", userId);
    const lastName = field("last_name", userId);
    const email = field("email", userId).toLowerCase();
    const employeeCode = field("employee_code", userId);
    const hiredOn = field("hired_on", userId);
    const employmentType = field("employment_type", userId) || "MONTHLY";
    const amount = field("amount", userId);

    if (!firstName || !lastName) {
      failures.push(`${label}: ยังไม่ได้กรอกชื่อ-นามสกุล`);
      continue;
    }
    if (!hiredOn) {
      failures.push(`${label}: ยังไม่ได้ระบุวันเริ่มงาน`);
      continue;
    }

    try {
      let personId = email === "" ? undefined : personByEmail.get(email);
      if (personId === undefined) {
        const person = await wfFetch<{ id: string }>("/people", {
          method: "POST",
          body: {
            first_name: firstName,
            last_name: lastName,
            preferred_name: field("preferred_name", userId),
            email: email === "" ? null : email,
          },
        });
        personId = person.id;
        if (email !== "") personByEmail.set(email, personId);
      }

      const employment = await postEmployment(
        {
          company_id: companyId,
          person_id: personId,
          employment_type: employmentType,
          hired_on: hiredOn,
          time_zone: "Asia/Bangkok",
        },
        employeeCode,
        codes,
      );
      created += 1;
      linked.push(userId);

      // ตั้งฐานค่าจ้างให้เลยถ้ากรอกมา — ใช้สิทธิ์คนละตัว (hr.salary.manage)
      // คนที่นำเข้าพนักงานได้อาจตั้งเงินเดือนไม่ได้ ซึ่งถูกต้องตามการแยกหน้าที่
      // ⇒ ล้มตรงนี้ต้องไม่ทำให้ดูเหมือนนำเข้าไม่สำเร็จ (พนักงานถูกสร้างไปแล้วจริง)
      if (amount !== "" && canSetPay) {
        try {
          await wfFetch("/compensation-rates", {
            method: "POST",
            body: {
              employment_id: employment.id,
              pay_basis: employmentType,
              amount,
              currency: "THB",
              effective_from: hiredOn,
              note: "ตั้งจาก Smartboss ตอนนำเข้าพนักงาน",
            },
          });
        } catch {
          failures.push(`${label}: สร้างพนักงานสำเร็จ แต่ตั้งฐานค่าจ้างไม่ได้ (ไปตั้งที่หน้ารายละเอียด)`);
        }
      }
    } catch (error) {
      failures.push(`${label}: ${toMessage(error)}`);
    }
  }

  // ผูกบัญชีผู้ใช้กับทะเบียนที่เพิ่งสร้างเลย (เดิมรอจนเจ้าตัวเปิดแอป) — ระหว่างรอ สลิปเงินเดือนของเจ้าตัวไม่ขึ้น
  // ล้มก็ไม่เป็นไร: เจ้าตัวเปิดแอปเมื่อไหร่ก็ผูกเองเหมือนเดิม
  if (linked.length > 0) {
    const { syncUserToWorkforce } = await import("@/modules/admin/data/user-guards");
    const { prisma } = await import("@smartboss/database");
    // id มาจากฟอร์ม — ผูกเฉพาะผู้ใช้ของบริษัทตัวเอง
    const own = await prisma.user.findMany({ where: { orgId: importer.orgId, id: { in: linked } }, select: { id: true } });
    for (const { id: userId } of own) {
      try {
        await syncUserToWorkforce(userId, importer.orgId, importer.userId);
      } catch {
        /* ผูกทีหลังได้ */
      }
    }
  }

  revalidatePath("/hr/employees");
  revalidatePath("/hr/employees/import");
  revalidatePath("/hr");

  // เก็บรายละเอียดไว้ไม่เกิน 3 บรรทัด — URL ยาวเกินจะโดนตัดกลางทาง
  const detail = failures.slice(0, 3).join(" · ");
  const params = new URLSearchParams({ ok: String(created) });
  if (failures.length > 0) {
    params.set("fail", String(failures.length));
    if (detail) params.set("msg", detail);
  }
  redirect(
    failures.length === 0
      ? `/hr/employees?imported=${created}`
      : `/hr/employees/import?${params.toString()}`
  );
}

export async function addCompensationRateAction(formData: FormData) {
  const ceo = await ceoTitle();
  const session = await guardSalary();
  const employmentId = String(formData.get("employment_id") ?? "");
  const amountRaw = String(formData.get("amount") ?? "").replace(/[,\s฿]/g, "").trim();
  const effectiveFrom = String(formData.get("effective_from") ?? "");

  if (!employmentId) throw new Error("ไม่พบพนักงาน");
  if (amountRaw === "") throw new Error("กรุณาระบุจำนวนเงิน");
  if (!effectiveFrom) throw new Error("กรุณาระบุวันที่มีผล");
  const amount = Number(amountRaw);
  if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) throw new Error("จำนวนเงินไม่ถูกต้อง");
  const basisRaw = String(formData.get("pay_basis") ?? "MONTHLY");
  const payBasis = basisRaw === "DAILY" || basisRaw === "HOURLY" ? basisRaw : "MONTHLY";
  const note = String(formData.get("note") ?? "").trim().slice(0, 200);

  // วันที่มีผลตรงกับช่วงล่าสุด = แก้ยอดช่วงนั้น · หลังจากนั้น = ช่วงใหม่ (ปิดช่วงเดิมให้) · เก็บประวัติทุกครั้ง (ผู้ใช้ 26/11/2569)
  try {
    await saveCompensationRate({
      orgId: session.orgId,
      actor: await actorOf(session.userId),
      employmentId,
      payBasis,
      amount,
      effectiveFrom,
      reason: note,
      note,
    });
  } catch (error) {
    if (error instanceof RateSaveError) throw new Error(error.message);
    if (error instanceof WorkforceError && error.status === 403) {
      throw new Error(
        `ระบบบุคคลยังไม่ได้เปิดสิทธิ์ฐานเงินเดือนให้บัญชีนี้ — ให้ ${ceo} เอาชื่อออกแล้วเพิ่มใหม่ที่ เงินเดือน › ตั้งค่า ` +
          "(ระบบจะส่งสิทธิ์ไปให้ใหม่) แล้วลองอีกครั้ง",
      );
    }
    throw new Error(toMessage(error));
  }
  revalidatePath(`/hr/employees/${employmentId}`);
  revalidatePath(`/salary/employees/${employmentId}`);
}

/* ═══════════════════ ค่าคอม Pool ═══════════════════ */

export async function saveCommissionPoolAction(formData: FormData) {
  const session = await guardSalary();
  await saveCommissionPool({
    orgId: session.orgId,
    userId: session.userId,
    month: String(formData.get("month") ?? ""),
    amount: String(formData.get("amount") ?? ""),
    note: String(formData.get("note") ?? ""),
  });
  revalidatePath("/hr/employees");
  revalidatePath("/salary/commission");
}

export async function saveCommissionWeightsAction(formData: FormData) {
  const session = await guardSalary();
  await saveCommissionWeights({
    orgId: session.orgId,
    userId: session.userId,
    grades: formData.getAll("gradeName").map(String),
    weights: formData.getAll("weight").map(String),
  });
  revalidatePath("/hr/employees");
  revalidatePath("/salary/commission");
}

/** วิธี grade_tier: ยอดรวมประจำรอบ + คะแนน Tier รายคน */
export async function saveCommissionRoundAction(formData: FormData) {
  const session = await guardSalary();
  await saveCommissionRound({
    orgId: session.orgId,
    userId: session.userId,
    month: String(formData.get("month") ?? ""),
    amount: String(formData.get("amount") ?? ""),
    note: String(formData.get("note") ?? ""),
    tierUserIds: formData.getAll("tierUserId").map(String),
    tierValues: formData.getAll("tier").map(String),
  });
  revalidatePath("/hr/employees");
  revalidatePath("/salary/commission");
}

/** กดคำนวณ "ยอดปิดรอบ" เอง — เปิดคิว Bull = ทำเบื้องหลัง · ปิด = ทำทันที (TOR แถว 25–26) */
export async function computePeriodCloseAction(formData: FormData) {
  const session = await guardSalary();
  const month = String(formData.get("month") ?? "");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
  const config = await loadScorePeriodConfig(session.orgId);
  if (Date.now() < (await loadScorePeriodReadyAt(session.orgId, config, month)).getTime()) return;
  if (bullEnabled()) await enqueuePeriodClose(session.orgId, month);
  else await computePeriodClose(session.orgId, month);
  revalidatePath("/hr/employees");
  revalidatePath("/salary/commission");
}

/** วิธี grade_tier: % ก้อน Grade */
export async function saveCommissionGradeShareAction(formData: FormData) {
  const session = await guardSalary();
  await saveCommissionGradeShare({ orgId: session.orgId, userId: session.userId, gradeShare: String(formData.get("gradeShare") ?? "") });
  revalidatePath("/hr/employees");
  revalidatePath("/salary/commission");
}

/** เลือกวิธีคิดค่าคอม (pool · percent · fixed · off) */
export async function saveCommissionMethodAction(formData: FormData) {
  const session = await guardSalary();
  await saveCommissionMethod({ orgId: session.orgId, userId: session.userId, method: String(formData.get("method") ?? "") });
  revalidatePath("/hr/employees");
  revalidatePath("/salary/commission");
}

/** % หรือบาทต่อเกรด */
export async function saveCommissionValuesAction(formData: FormData) {
  const session = await guardSalary();
  await saveCommissionValues({
    orgId: session.orgId,
    userId: session.userId,
    grades: formData.getAll("gradeName").map(String),
    values: formData.getAll("value").map(String),
  });
  revalidatePath("/hr/employees");
  revalidatePath("/salary/commission");
}

/** ใครได้ค่าคอม — แผนกที่ติ๊ก (ไม่ติ๊กเลย = ทุกแผนก) · คนที่ติ๊ก "ไม่ได้" */
export async function saveCommissionEligibilityAction(formData: FormData) {
  const session = await guardSalary();
  await saveCommissionEligibility({
    orgId: session.orgId,
    userId: session.userId,
    departmentIds: formData.getAll("departmentId").map(String),
    excludedUserIds: formData.getAll("excludedUserId").map(String),
    newHireUserIds: formData.getAll("newHireUserId").map(String),
  });
  revalidatePath("/hr/employees");
  revalidatePath("/salary/commission");
}

/** แก้ประเภทการจ้าง (รายเดือน/รายวัน/รายชั่วโมง) — ไม่แตะอัตราค่าจ้างที่ตั้งไว้ (แท็บค่าจ้างแยกกัน) */
export async function updateEmploymentTypeAction(formData: FormData) {
  await guard(HR_PERMS.employeeManage);
  const employmentId = String(formData.get("employment_id") ?? "");
  const employmentType = String(formData.get("employment_type") ?? "");
  if (!employmentId || !["MONTHLY", "DAILY", "HOURLY"].includes(employmentType)) throw new Error("ข้อมูลไม่ครบ");

  try {
    await wfFetch(`/employments/${employmentId}`, { method: "PATCH", body: { employment_type: employmentType } });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath(`/hr/employees/${employmentId}`);
  revalidatePath("/hr/employees");
}

export async function terminateEmploymentAction(formData: FormData) {
  const session = await guard(HR_PERMS.employeeManage);
  const employmentId = String(formData.get("employment_id") ?? "");
  const terminatedOn = String(formData.get("terminated_on") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!employmentId || !terminatedOn) throw new Error("ข้อมูลไม่ครบ");

  try {
    await wfFetch(`/employments/${employmentId}/terminate`, {
      method: "POST",
      body: { terminated_on: terminatedOn, reason: reason || "ระบุจาก Smartboss" },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }

  // พ้นสภาพสำเร็จแล้ว — ขั้นต่อจากนี้พลาดต้องไม่ทำให้ฟอร์มขึ้นว่าไม่สำเร็จ (หน้าพนักงานแสดงสถานะที่ค้างให้เห็นเอง)
  // คนงานที่หัวหน้าเพิ่มให้ (ไม่มีอีเมล): เลิกจ้างครั้งเดียวปิดทั้งแชทและลายนิ้วมือเสมอ ไม่ขึ้นกับช่องติ๊ก (23/12/2569)
  // คนงานที่มีอีเมลและพนักงานประจำ: ตามช่องติ๊กเหมือนเดิม
  const worker = await workerOfEmployment(session.orgId, employmentId).catch(() => null);
  const closing = !!worker?.user.workerAccess?.managed || formData.get("disable_account") === "on";
  if (worker && closing) await markWorkerLeaving(session.orgId, worker.user.id, terminatedOn).catch((err) => console.error("[offboarding] worker", err));
  if (closing) {
    await offboardAccount(session.orgId, employmentId, terminatedOn, session.userId).catch((err) =>
      console.error("[offboarding] ปิดบัญชีไม่สำเร็จ:", err instanceof Error ? err.message : err),
    );
  }
  // วันสุดท้ายผ่านไปแล้ว = ไม่ต้องสแกนนิ้วอีก ลบออกจากทุกเครื่องเลย (ข้อมูลชีวภาพไม่ควรค้างหลังหมดความจำเป็น)
  // วันสุดท้ายยังไม่ถึง: ยังต้องลงเวลาอยู่ — หน้าพนักงานจะเตือนให้กดลบเมื่อพ้นวันนั้น
  if (terminatedOn < bangkokDay()) {
    await wfFetch(`/employments/${employmentId}/biometric-enrollments:delete`, {
      method: "POST",
      body: { reason: "พ้นสภาพ — ลบอัตโนมัติจาก Smartboss" },
    }).catch(() => undefined);
  }
  revalidatePath(`/hr/employees/${employmentId}`);
  revalidatePath("/hr/employees");
}

/** ปิดบัญชีเข้าสู่ระบบของพนักงานที่พ้นสภาพไปแล้ว (คนที่แจ้งพ้นสภาพไว้ก่อนมีฟังก์ชันนี้ / ตอนนั้นไม่ได้ติ๊ก) */
export async function closeTerminatedAccountAction(formData: FormData) {
  const session = await guard(HR_PERMS.employeeManage);
  const employmentId = String(formData.get("employment_id") ?? "");
  const account = await accountOfEmployment(session.orgId, employmentId);
  if (!account?.terminatedOn) throw new Error("พนักงานคนนี้ยังไม่ได้แจ้งพ้นสภาพ");
  await offboardAccount(session.orgId, employmentId, account.terminatedOn, session.userId);
  revalidatePath(`/hr/employees/${employmentId}`);
}

/**
 * แก้ชื่อพนักงาน
 *
 * ชื่อจริง/นามสกุล/ชื่อเล่น เก็บที่ person ไม่ใช่ employment — คนหนึ่งคนมีสัญญาจ้าง
 * ได้หลายใบ (ลาออกแล้วกลับมา) แก้ที่นี่ทีเดียวจึงมีผลกับทุกใบของคนนี้
 *
 * "ชื่อ-นามสกุล" กับ "ชื่อที่แสดง" ที่เห็นทั้งระบบเป็นค่าที่ API คำนวณจากสามช่องนี้
 * ไม่ได้เก็บซ้ำไว้อีกที่ — แก้สามช่องนี้แล้วทุกหน้าเปลี่ยนตามเอง
 */
export async function updateEmployeeNameAction(formData: FormData) {
  const session = await guard(HR_PERMS.employeeManage);
  const employmentId = String(formData.get("employment_id") ?? "");
  const personId = String(formData.get("person_id") ?? "");
  const firstName = String(formData.get("first_name") ?? "").trim();
  const lastName = String(formData.get("last_name") ?? "").trim();
  // ชื่อเล่นลบทิ้งได้ — ส่งค่าว่างไปแล้วชื่อที่แสดงจะกลับไปใช้ชื่อจริงเอง
  const preferredName = String(formData.get("preferred_name") ?? "").trim();

  if (!personId) throw new Error("ไม่พบข้อมูลบุคคลของพนักงานคนนี้");
  if (!firstName || !lastName) throw new Error("กรุณากรอกชื่อและนามสกุล");

  let person: Person;
  try {
    person = await wfFetch<Person>(`/people/${personId}`, {
      method: "PATCH",
      body: {
        first_name: firstName,
        last_name: lastName,
        preferred_name: preferredName,
      },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }

  /*
   * ชื่อในแชท/บอร์ดงาน/รายงานอ่านจาก core.users.name ไม่ใช่ทะเบียนพนักงาน —
   * ไม่เขียนตามให้ที่นี่ คนแก้ชื่อจะเห็นชื่อใหม่แค่ในโมดูลบุคคล แล้วงงว่าทำไม
   * แชทยังเรียกชื่อเก่า (ดู name-sync.ts)
   *
   * ล้มตรงนี้ต้องไม่ทำให้ดูเหมือนแก้ชื่อไม่สำเร็จ — ทะเบียนถูกแก้ไปแล้วจริง
   */
  try {
    await syncUserName(session.orgId, person.email, person.display_name);
  } catch {
    // ชื่อบัญชีจะตามมาเองรอบหน้าที่บันทึกรูปแบบชื่อในหน้าตั้งค่า
  }

  revalidatePath(`/hr/employees/${employmentId}`);
  revalidatePath("/hr/employees");
}

/**
 * รูปแบบชื่อที่แสดงทั้งระบบ — ค่าของบริษัท ไม่ใช่ของรายคน (migration 0016)
 *
 * workforce ประกอบ display_name ใหม่ให้ทุกคนทันทีที่ค่าเปลี่ยน ส่วนชื่อบัญชีผู้ใช้
 * (core.users.name) ที่แชท/บอร์ด/รายงานใช้ ต้องเขียนตามเองทีละคน
 */
export async function setDisplayNameFormatAction(formData: FormData) {
  const session = await guard(HR_PERMS.settingManage);

  const companyId = String(formData.get("company_id") ?? "");
  const format = String(formData.get("display_name_format") ?? "");
  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบ workforce");
  if (!isDisplayNameFormat(format)) throw new Error("รูปแบบชื่อไม่ถูกต้อง");

  try {
    await wfFetch<Company>(`/companies/${companyId}`, {
      method: "PATCH",
      body: { display_name_format: format },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }

  // ทะเบียนพนักงานเปลี่ยนแล้วตั้งแต่บรรทัดบน — ที่เหลือคือไล่เขียนชื่อบัญชีให้ตรงกัน
  await syncAllUserNames(session.orgId);

  /*
   * ชื่อคนโผล่แทบทุกหน้าของระบบ ล้างทั้งเส้นทางแทนที่จะไล่ทีละหน้า —
   * ไล่ไม่หมดเมื่อไหร่คือหน้าที่ยังโชว์ชื่อรูปแบบเก่าปนกับรูปแบบใหม่
   */
  revalidatePath("/", "layout");
}

/* ═══════════════════ กะทำงาน ═══════════════════ */

export async function createShiftAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const companyId = String(formData.get("company_id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const start = String(formData.get("start") ?? "");
  const end = String(formData.get("end") ?? "");
  const restDay = formData.get("rest_day") === "1";

  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบ workforce");
  if (!name) throw new Error("กรุณากรอกชื่อกะ");
  if (!start || !end) throw new Error("กรุณาระบุเวลาเข้า-ออก");

  try {
    const existing = await wfFetch<Paged<{ code: string }>>(
      `/shifts?company_id=${companyId}`,
    );
    await wfFetch("/shifts", {
      method: "POST",
      body: {
        company_id: companyId,
        // แยกคำนำหน้าให้กะวันหยุด — หน้าลงวันหยุดต้องหยิบกะประเภทนี้ไปใช้
        // เห็น OFF01 แล้วรู้ทันทีว่าคือใบไหน ต่างจาก SHIFT03 ที่ต้องเปิดดู
        code: nextCode(restDay ? "OFF" : "SHIFT", existing.items),
        name,
        start,
        end,
        crosses_midnight: formData.get("crosses_midnight") === "1",
        rest_day: restDay,
        // ไม่ผูกนโยบาย = ไม่มีเกณฑ์ผ่อนผัน ⇒ สายนาทีเดียวก็นับสาย
        work_policy_id: orNull(formData.get("work_policy_id")),
      },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings");
}

/**
 * นโยบายการทำงาน — เกณฑ์ว่า "สายได้กี่นาที" ก่อนจะถูกนับว่าสาย
 *
 * late_mode 3 แบบต่างกันเป็นเงินจริง:
 *   STRICT = สายนาทีเดียวก็นับ
 *   GRACE  = ผ่อนผัน grace_minutes แรก (บังคับว่าต้อง > 0)
 *   FLEX   = เข้าได้ในช่วง flex_start-flex_end ขอให้ทำครบตามชั่วโมงที่กำหนด
 */
export async function createWorkPolicyAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const companyId = String(formData.get("company_id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const lateMode = String(formData.get("late_mode") ?? "GRACE");
  const graceMinutes = Number(formData.get("grace_minutes") ?? 0);
  const effectiveFrom = String(formData.get("effective_from") ?? "");

  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบ workforce");
  if (!name) throw new Error("กรุณากรอกชื่อนโยบาย");
  if (!effectiveFrom) throw new Error("กรุณาระบุวันที่เริ่มใช้");
  if (!Number.isInteger(graceMinutes) || graceMinutes < 0 || graceMinutes > 240) {
    throw new Error("เวลาผ่อนผันต้องเป็น 0-240 นาที");
  }
  // ดักตั้งแต่ที่นี่แทนปล่อยไปโดน 422 — ข้อความของ API เป็นอังกฤษและอ่านยากกว่า
  if (lateMode === "GRACE" && graceMinutes === 0) {
    throw new Error("เลือก \"ผ่อนผัน\" แล้วต้องกำหนดเวลาผ่อนผันมากกว่า 0 นาที");
  }

  try {
    const existing = await wfFetch<Paged<{ code: string }>>("/work-policies");
    await wfFetch("/work-policies", {
      method: "POST",
      body: {
        company_id: companyId,
        code: nextCode("POLICY", existing.items),
        name,
        late_mode: lateMode,
        grace_minutes: graceMinutes,
        grace_deduction: String(formData.get("grace_deduction") ?? "EXCESS_OVER_GRACE"),
        early_out_tolerance_minutes: Number(
          formData.get("early_out_tolerance_minutes") ?? 0,
        ),
        ot_requires_approval: formData.get("ot_requires_approval") === "1",
        ot_on_workdays: formData.get("ot_on_workdays") === "1",
        effective_from: effectiveFrom,
      },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings");
}

/**
 * ผูกกะกับพนักงานรายวันจันทร์-อาทิตย์
 *
 * ไม่ต้องสร้าง roster ก่อน — ตอนคำนวณผลลงเวลา ระบบอ่านตารางนี้ตรง ๆ
 * ตาม employment + วันที่ (attendance.repository.ts) ตั้งแล้วมีผลทันที
 *
 * คืนเป็นค่าไม่ throw เพราะฟอร์มมี 7 ช่อง ถ้าเด้ง error page ผู้ใช้ต้องกรอกใหม่หมด
 */
export interface PatternState {
  ok?: boolean;
  error?: string;
}

const WEEKDAY_FIELDS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

/**
 * ผูกกะให้พนักงานหนึ่งคน
 *
 * ฟอร์มถามคำถามเดียว ("คนนี้เข้ากะไหน") แต่ workforce เก็บเป็นตารางเจ็ดวัน —
 * การกางกะเดียวออกเป็นเจ็ดวันจึงเกิดที่นี่ ไม่ใช่ให้คนกรอกซ้ำเจ็ดรอบเอง
 *
 * ทั้งเจ็ดวันได้กะเดียวกันหมด เพราะกะคือ "เวลาทำงาน" ไม่ใช่ "ปฏิทิน" —
 * วันไหนหยุดมาจากปฏิทินรายเดือน (setEmployeeDaysOffAction) ซึ่งลง
 * shift assignment ทับรายวัน และ resolveShiftId ให้ roster ชนะ pattern เสมอ
 * ⇒ ถ้าที่นี่ตั้งวันหยุดด้วย จะมีสองที่ที่ตอบคำถามเดียวกันแล้วขัดกันเองได้
 */
export async function setRecurringPatternAction(
  _prev: PatternState,
  formData: FormData,
): Promise<PatternState> {
  try {
    await guard(HR_PERMS.settingManage);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้" };
  }

  const employmentId = String(formData.get("employment_id") ?? "");
  const effectiveFrom = String(formData.get("effective_from") ?? "");
  const workShiftId = String(formData.get("work_shift_id") ?? "");

  if (!employmentId) return { error: "กรุณาเลือกพนักงาน" };
  if (!effectiveFrom) return { error: "กรุณาระบุวันที่เริ่มใช้" };
  if (!workShiftId) return { error: "กรุณาเลือกกะทำงานของคนนี้" };

  const days = Object.fromEntries(
    WEEKDAY_FIELDS.map((day) => [`${day}_shift_id`, workShiftId]),
  );

  try {
    await wfFetch("/recurring-work-patterns", {
      method: "POST",
      body: {
        employment_id: employmentId,
        ...days,
        effective_from: effectiveFrom,
        effective_to: null,
        // ปิดตารางเดิมของคนนี้ให้อัตโนมัติ ไม่งั้นสองใบทับกันแล้วผลคำนวณกำกวม
        supersede_current: true,
      },
    });
  } catch (error) {
    const message = toMessage(error);
    /*
     * เคสนี้เคยเกิดทุกครั้งที่คนกดผูกกะแล้วนึกได้ว่าเลือกผิด แล้วกดใหม่วันเดิม —
     * แก้ที่ต้นเหตุแล้ว (scheduling.service ลบใบที่ถูกใบใหม่บังทั้งช่วงแทนที่จะ
     * โยน error) เหลือไว้เป็นตาข่ายรับกรณีที่ API ยังเป็นเวอร์ชันเก่าอยู่
     */
    if (message.includes("cannot supersede a pattern")) {
      return {
        error:
          "ระบบบุคคลที่รันอยู่ยังเป็นเวอร์ชันที่ทับตารางซึ่งเริ่มวันเดียวกันไม่ได้ — ทางแก้เฉพาะหน้าคือเปลี่ยน “เริ่มใช้ตั้งแต่” เป็นวันถัดไปแล้วกดใหม่ (ตารางผิดจะยังมีผลถึงสิ้นวันนี้) หรืออัปเดต workforce-api เป็นเวอร์ชันล่าสุด",
      };
    }
    return { error: message };
  }

  // ฟอร์มนี้อยู่ในหน้าของพนักงานคนนั้น ไม่ใช่หน้าตั้งค่ารวม
  revalidatePath(`/hr/employees/${employmentId}`);
  revalidatePath("/hr/attendance");
  return { ok: true };
}

/**
 * สั่งคำนวณผลลงเวลาใหม่
 *
 * การสแกนถูกเก็บเป็น raw_time_events ทันที แต่ไม่กลายเป็น attendance_results เอง —
 * ต้องมีคนสั่งคำนวณ ระบบถึงจะเอาไปเทียบกับกะแล้วสรุปว่าสาย/ขาด/OT กี่นาที
 * หน้า "ผลลงเวลา" อ่านจากตารางผลลัพธ์ ไม่ได้อ่าน raw event ⇒ ถ้าไม่เคยสั่งคำนวณ
 * จะขึ้น 0 ทุกช่องทั้งที่สแกนติดแล้ว ซึ่งอ่านแล้วนึกว่าเครื่องไม่ส่งข้อมูล
 *
 * API คำนวณทีละคน จึงต้องวนเองเมื่อเลือก "ทุกคน"
 */
export interface RecalcState {
  ok?: boolean;
  people?: number;
  failed?: number;
  error?: string;
}

export async function recalculateAttendanceAction(
  _prev: RecalcState,
  formData: FormData,
): Promise<RecalcState> {
  try {
    await guard(HR_PERMS.employeeView);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้" };
  }

  const target = String(formData.get("employment_id") ?? "");
  const from = String(formData.get("from") ?? "");
  const to = String(formData.get("to") ?? "");
  if (!from || !to) return { error: "ไม่พบช่วงวันที่" };

  let ids: string[];
  if (target === "ALL") {
    try {
      const list = await wfFetch<Paged<{ id: string; terminated_on: string | null }>>(
        "/employments",
      );
      ids = list.items.filter((e) => e.terminated_on === null).map((e) => e.id);
    } catch (error) {
      return { error: toMessage(error) };
    }
    if (ids.length === 0) return { error: "ยังไม่มีพนักงานในระบบ" };
  } else {
    if (!target) return { error: "กรุณาเลือกพนักงาน" };
    ids = [target];
  }

  // ล้มทีละคน ไม่ล้มทั้งชุด — คนที่คำนวณสำเร็จต้องไม่ถูกทิ้งเพราะเพื่อนข้อมูลไม่ครบ
  let failed = 0;
  for (const employmentId of ids) {
    try {
      await wfFetch("/attendance-results:recalculate", {
        method: "POST",
        body: { employment_id: employmentId, from, to },
      });
    } catch {
      failed += 1;
    }
  }

  if (failed === ids.length) {
    return { error: "คำนวณไม่สำเร็จสักคน — ตรวจว่าผูกกะให้พนักงานแล้วหรือยัง" };
  }

  revalidatePath("/hr/attendance");
  return { ok: true, people: ids.length - failed, failed };
}

/* ═══════════════════ วันหยุด ═══════════════════ */

/**
 * เพิ่มวันหยุด — สร้างปฏิทินให้อัตโนมัติถ้ายังไม่มี
 *
 * ผู้ใช้ไม่ควรต้องรู้จักคำว่า "ปฏิทินวันหยุด" ก่อนจะลงวันหยุดได้สักวัน
 * ทุกบริษัทใช้ใบเดียว (findHoliday จับคู่ด้วย company_id ไม่สนว่าปฏิทินไหน)
 * การให้เลือกปฏิทินจึงเป็นตัวเลือกที่ไม่มีความหมายกับผู้ใช้
 */
export interface HolidayState {
  ok?: boolean;
  added?: string;
  error?: string;
}

export async function addHolidayAction(
  _prev: HolidayState,
  formData: FormData,
): Promise<HolidayState> {
  try {
    await guard(HR_PERMS.settingManage);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้" };
  }

  const companyId = String(formData.get("company_id") ?? "");
  const date = String(formData.get("holiday_date") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!companyId) return { error: "ยังไม่มีบริษัทในระบบ workforce" };
  if (!date) return { error: "กรุณาเลือกวันที่" };
  if (!name) return { error: "กรุณาตั้งชื่อวันหยุด" };

  try {
    const calendarId = await mainHolidayCalendarId(companyId);
    await wfFetch(`/holiday-calendars/${calendarId}/dates`, {
      method: "POST",
      body: {
        dates: [
          { holiday_date: date, name, paid: formData.get("paid") !== "0" },
        ],
      },
    });
  } catch (error) {
    return { error: toMessage(error) };
  }

  revalidatePath("/hr/settings/holidays");
  return { ok: true, added: date };
}

/** ปฏิทินวันหยุดใบเดียวของบริษัท — ยังไม่มีก็สร้างให้ */
async function mainHolidayCalendarId(companyId: string): Promise<string> {
  const existing = await wfFetch<Paged<{ id: string; company_id: string }>>(
    `/holiday-calendars?company_id=${companyId}`,
  );
  const calendarId = existing.items[0]?.id;
  if (calendarId !== undefined) return calendarId;

  const created = await wfFetch<{ id: string }>("/holiday-calendars", {
    method: "POST",
    body: { company_id: companyId, code: "MAIN", name: "วันหยุดบริษัท" },
  });
  return created.id;
}

/**
 * นำเข้าวันหยุดราชการไทยของปีหนึ่งเป็นวันหยุดบริษัท
 *
 * ปฏิทินทีมโชว์วันหยุดราชการไทยจากชุดในตัว (data/thai-holidays.ts) แต่สิทธิ์ Holiday
 * นับจากวันหยุดบริษัทของโมดูลบุคคล ซึ่งเริ่มต้นว่างเปล่า ⇒ HR เห็นวันหยุดบนปฏิทิน
 * แต่ตารางสิทธิ์ขึ้น "ไม่มี" ทุกเดือน ปุ่มนี้คัดลอกชุดเดียวกันมาให้ในคลิกเดียว
 * วันที่มีอยู่แล้วข้ามไป (กดซ้ำได้ ไม่ทับชื่อที่ตั้งไว้) · ลบ/เพิ่มรายวันต่อได้ที่หน้าวันหยุดบริษัท
 */
export async function importThaiHolidaysAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const companyId = String(formData.get("company_id") ?? "");
  const year = Number(formData.get("year"));
  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบ workforce");
  if (!Number.isInteger(year)) throw new Error("ไม่พบปีที่จะนำเข้า");

  // end ของชุดในตัวเป็นแบบไม่รวมวันนั้น — แตกวันหยุดหลายวัน (สงกรานต์) ออกเป็นรายวัน
  const nameOf = new Map<string, string>();
  for (const event of thaiHolidayEvents) {
    for (let day = event.start.slice(0, 10); day < event.end.slice(0, 10); ) {
      if (day.startsWith(`${year}-`) && !nameOf.has(day)) nameOf.set(day, event.title);
      const next = new Date(`${day}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      day = next.toISOString().slice(0, 10);
    }
  }
  if (nameOf.size === 0) throw new Error(`ยังไม่มีข้อมูลวันหยุดราชการไทยของปี ${year + 543}`);

  try {
    const existing = await wfFetch<Paged<{ dates: { holiday_date: string }[] }>>(
      `/holiday-calendars?company_id=${companyId}&from=${year}-01-01&to=${year}-12-31`,
    );
    for (const calendar of existing.items) {
      for (const date of calendar.dates) nameOf.delete(date.holiday_date);
    }
    if (nameOf.size > 0) {
      const calendarId = await mainHolidayCalendarId(companyId);
      await wfFetch(`/holiday-calendars/${calendarId}/dates`, {
        method: "POST",
        body: {
          dates: [...nameOf].map(([holiday_date, name]) => ({ holiday_date, name, paid: true })),
        },
      });
    }
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings");
}

export async function deleteHolidayAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const id = String(formData.get("holidayDateId") ?? "");
  if (!id) throw new Error("ไม่พบวันหยุด");

  try {
    await wfFetch(`/holiday-dates/${id}/delete`, { method: "POST" });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/holidays");
}

/**
 * ลงวันหยุดของพนักงานหนึ่งคน ทั้งเดือนในครั้งเดียว
 *
 * ── ทำไมต้องส่งทั้งเดือน ไม่ใช่เฉพาะวันที่หยุด ──
 * roster เป็นตัวทับ recurring pattern รายวัน (resolveShiftId ดู roster ก่อน)
 * ถ้าส่งเฉพาะวันหยุด การ "ยกเลิกวันหยุด" จะทำไม่ได้ เพราะแถวเดิมยังค้างอยู่
 * ⇒ ให้ตารางเดือนนั้นเป็นแหล่งความจริงทั้งเดือนไปเลย วันไหนไม่หยุดก็ใส่กะปกติ
 *
 * ── ทำไมต้องสร้าง roster ใบใหม่ทุกครั้ง ──
 * bulkUpsertAssignments ปฏิเสธตารางที่ publish แล้ว (แก้เงียบ ๆ ไม่ได้ตามเจตนา)
 * การแก้จึงต้องเป็นใบใหม่เสมอ — publishRoster ล้างแถวของวันเดียวกันจากใบเก่าให้
 */
export interface DaysOffState {
  ok?: boolean;
  offDays?: number;
  quota?: number;
  error?: string;
}

export async function setEmployeeDaysOffAction(
  _prev: DaysOffState,
  formData: FormData,
): Promise<DaysOffState> {
  let session: Awaited<ReturnType<typeof guard>>;
  try {
    session = await guard(HR_PERMS.settingManage);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้" };
  }

  const companyId = String(formData.get("company_id") ?? "");
  const employmentId = String(formData.get("employment_id") ?? "");
  const month = String(formData.get("month") ?? "");
  const workShiftId = String(formData.get("work_shift_id") ?? "");
  const restShiftId = String(formData.get("rest_shift_id") ?? "");
  const offDays = formData.getAll("off").map(String);

  if (!companyId) return { error: "ยังไม่มีบริษัทในระบบ workforce" };
  if (!employmentId) return { error: "กรุณาเลือกพนักงาน" };
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "เดือนไม่ถูกต้อง" };
  if (!workShiftId) return { error: "กรุณาเลือกกะสำหรับวันทำงาน" };
  if (!restShiftId) return { error: "ต้องมีกะประเภทวันหยุดก่อน — สร้างที่หน้า “กะทำงาน”" };

  /*
   * ทางนี้ (ลงวันหยุดลงตารางกะ) เลิกใช้ลงวันหยุดใหม่แล้ว — วันหยุดลงเป็นใบวันหยุดตามสิทธิ์ (Day-Off) ที่เดียว
   * ทั้งที่พนักงานลงเองและที่ HR ลงให้ (employee-day-off-calendar.tsx) สองทางนับจำนวนวันแยกกัน ลงคู่กันได้
   * วันหยุดเกิน เหลือไว้แค่ "ล้าง" ของเดือนที่เคยลงไว้
   */
  if (offDays.length > 0) {
    return { error: "ลงวันหยุดใหม่ที่ปฏิทินวันหยุดของหน้านี้ (เป็น Day-Off) — ทางนี้ใช้ล้างวันหยุดแบบเดิมอย่างเดียว" };
  }

  const [year, mon] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year!, mon!, 0)).getUTCDate();
  const startsOn = `${month}-01`;
  const endsOn = `${month}-${String(daysInMonth).padStart(2, "0")}`;
  const offSet = new Set(offDays);

  const assignments = Array.from({ length: daysInMonth }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, "0")}`;
    return {
      employment_id: employmentId,
      work_date: date,
      shift_id: offSet.has(date) ? restShiftId : workShiftId,
      note: offSet.has(date) ? "วันหยุดของพนักงาน" : "",
    };
  });

  try {
    const roster = await wfFetch<{ id: string }>("/roster-periods", {
      method: "POST",
      body: {
        company_id: companyId,
        // ใส่เวลาไว้ในชื่อเพื่อให้ไล่ย้อนได้ว่าใบไหนมาทีหลัง — มีหลายใบต่อเดือนแน่นอน
        name: `วันหยุด ${month} · ${new Date().toISOString().slice(11, 19)}`,
        starts_on: startsOn,
        ends_on: endsOn,
      },
    });

    await wfFetch(`/roster-periods/${roster.id}/shift-assignments:bulk-upsert`, {
      method: "POST",
      body: { assignments },
    });

    // ยังไม่ publish = ยังไม่มีผลกับการคำนวณเลย ขั้นนี้ข้ามไม่ได้
    await wfFetch(`/roster-periods/${roster.id}/publish`, { method: "POST" });
  } catch (error) {
    return { error: toMessage(error) };
  }

  revalidatePath("/hr/settings/holidays");
  revalidatePath(`/hr/employees/${employmentId}`);
  return { ok: true, offDays: offDays.length };
}

/* ═══════════════════ วันหยุดตามสิทธิ์รายคน ═══════════════════ */

/**
 * ตั้งว่าคนนี้ได้วันหยุดตามสิทธิ์ (Day-Off ฯลฯ) กี่วันในเดือนหนึ่ง — แยกตามประเภท
 *
 * เก็บฝั่ง Smartboss (lib/day-off-quota.ts) แล้วส่งให้ workforce ตอนลงวันหยุด (submitLeaveAction)
 * เดือนที่ไม่ได้แก้ใช้ วัน/เดือน ของประเภท (ตั้งที่ ตั้งค่า › ประเภทการลา)
 */
export interface QuotaState {
  ok?: boolean;
  daysPerMonth?: number;
  cleared?: boolean;
  /** month = ของเดือน/ประเภทที่กำลังดู · standing = ล้างค่าประจำเดิมของคนนี้ · weekly = ติ๊กเด็กฝึกงาน */
  scope?: "standing" | "month" | "weekly";
  error?: string;
}

export async function setDayOffQuotaAction(
  _prev: QuotaState,
  formData: FormData,
): Promise<QuotaState> {
  let session: Awaited<ReturnType<typeof guard>>;
  try {
    session = await guard(HR_PERMS.settingManage);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้" };
  }

  const employmentId = String(formData.get("employment_id") ?? "");
  if (!employmentId) return { error: "กรุณาเลือกพนักงาน" };

  // ค่าประจำของคน (ระบบเดิม) ตั้งใหม่ไม่ได้แล้ว — เหลือแต่ล้างทิ้ง ให้กลับไปใช้ค่าของประเภท
  // ใครตั้งวันหยุดรายเดือนของใคร เดิม→ใหม่ → Log การบันทึกระบบบุคคล (ผู้ใช้ 27/11/2569) · เก็บไม่ได้ไม่ให้การบันทึกล้ม
  const logQuota = async (detail: Record<string, unknown>) => {
    try {
      await audit({ userId: session.userId, action: "DAY_OFF_QUOTA_UPDATED", detail: { orgId: session.orgId, employmentId, ...detail } });
    } catch (error) {
      console.error("[day-off-quota] log", error);
    }
  };
  const quotaBefore = async (month: string, leaveTypeId: string) =>
    (await corePrisma.employeeDayOffQuota.findFirst({ where: { orgId: session.orgId, employmentId, month, leaveTypeId }, select: { daysPerMonth: true } }))?.daysPerMonth ?? null;

  if (formData.get("scope") === "weekly") {
    const on = formData.get("intern") === "1";
    await saveWeeklyDayOff(session.orgId, employmentId, on ? INTERN_DAYS_PER_WEEK : null, session.userId);
    await logQuota({ kind: "weekly", after: on ? INTERN_DAYS_PER_WEEK : null });
    revalidatePath(`/hr/employees/${employmentId}`);
    return { ok: true, scope: "weekly" };
  }

  if (formData.get("scope") === "standing") {
    await clearEmployeeDayOffStanding(session.orgId, employmentId);
    await logQuota({ kind: "standing_cleared" });
    revalidatePath(`/hr/employees/${employmentId}`);
    return { ok: true, cleared: true, scope: "standing" };
  }

  const month = String(formData.get("month") ?? "");
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "เดือนไม่ถูกต้อง" };
  if (!leaveTypeId) return { error: "ไม่พบประเภทวันหยุด" };
  const note = String(formData.get("note") ?? "").slice(0, 200);

  // ปุ่ม "กลับไปใช้ N วัน" = ล้างของเดือนนี้ ไม่สนค่าที่ค้างอยู่ในช่อง
  if (formData.get("reset") === "1") {
    const was = await quotaBefore(month, leaveTypeId);
    await saveDayOffQuota(session.orgId, employmentId, month, leaveTypeId, null, "", session.userId);
    await logQuota({ kind: "month", month, leaveTypeId, before: was, after: null });
    revalidatePath(`/hr/employees/${employmentId}`);
    return { ok: true, cleared: true, scope: "month" };
  }

  const raw = String(formData.get("month_days") ?? "").trim();
  const days = Number(raw);
  if (raw === "" || !Number.isInteger(days) || days < DAYS_OFF_LIMITS.min || days > DAYS_OFF_LIMITS.max) {
    return { error: `จำนวนวันต้องเป็นจำนวนเต็ม ${DAYS_OFF_LIMITS.min}–${DAYS_OFF_LIMITS.max} วัน` };
  }

  const was = await quotaBefore(month, leaveTypeId);
  await saveDayOffQuota(session.orgId, employmentId, month, leaveTypeId, days, note, session.userId);
  await logQuota({ kind: "month", month, leaveTypeId, before: was, after: days, note });
  revalidatePath(`/hr/employees/${employmentId}`);
  return { ok: true, daysPerMonth: days, scope: "month" };
}

/**
 * แก้ วัน/เดือน ของประเภทวันหยุด/ลา — จำนวนที่ทุกคนได้ในเดือนที่ไม่ได้แก้รายคน (0 = ไม่จำกัด)
 * เดิมตั้งได้ครั้งเดียวตอนสร้างประเภท · ใบที่ลงไว้แล้วไม่ถูกแตะ
 */
export async function setLeaveTypeMonthlyQuotaAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  const days = Number(String(formData.get("monthly_quota_days") ?? "").trim());
  if (!leaveTypeId) throw new Error("ไม่พบประเภทการลานี้");
  if (!Number.isInteger(days) || days < DAYS_OFF_LIMITS.min || days > DAYS_OFF_LIMITS.max) {
    throw new Error(`วัน/เดือน ต้องเป็นจำนวนเต็ม ${DAYS_OFF_LIMITS.min}–${DAYS_OFF_LIMITS.max} (0 = ไม่จำกัด)`);
  }
  try {
    await wfFetch(`/leave-types/${leaveTypeId}/monthly-quota`, {
      method: "POST",
      body: { monthly_quota_days: days },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings");
}

/* ═══════════════════ วันลา / วันหยุดของพนักงาน ═══════════════════ */

/**
 * พนักงานขอลาเอง
 *
 * ใช้ระบบ leave ของ workforce ไม่ใช่ปฏิทินของโมดูล PM — เพราะ **เฉพาะใบที่
 * APPROVED เท่านั้นที่เข้าการคำนวณผลลงเวลา** (attendance.service เรียก
 * approvedMinutesByDate) ปฏิทินของ PM เก็บใน ReportTaskStore คนละที่
 * และไม่มีผลกับเงินเดือน/ผลลงเวลาเลย
 *
 * ไม่ต้องมี hr.* permission — role EMPLOYEE ของ workforce มี
 * workforce.leave.request ติดตัวทุกคนอยู่แล้ว และ API ตรวจซ้ำเองอีกชั้น
 */
export interface LeaveState {
  ok?: boolean;
  days?: number;
  /** วันที่ลงกระชั้นชิด ต้องรอฝ่ายบุคคลอนุมัติก่อนมีผล (approval_notice_days ของประเภท) */
  lateNoticeDates?: string[];
  error?: string;
}

export async function submitLeaveAction(
  _prev: LeaveState,
  formData: FormData,
): Promise<LeaveState> {
  const session = await requireOrg();

  const employmentId = String(formData.get("employment_id") ?? "");
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  const dates = formData.getAll("day").map(String).sort();
  const reason = String(formData.get("reason") ?? "").trim();
  // ชื่อที่ขึ้นบนปฏิทิน — ว่างได้ แล้วหน้าจอจะประกอบจาก "ชื่อคน - ประเภท" ให้เอง
  const displayLabel = String(formData.get("display_label") ?? "").trim().slice(0, 60);

  if (!employmentId) {
    return { error: "บัญชีนี้ยังไม่ถูกผูกกับทะเบียนพนักงาน — แจ้งฝ่ายบุคคล" };
  }
  if (!leaveTypeId) return { error: "กรุณาเลือกประเภทการลา" };
  if (dates.length === 0) return { error: "คลิกเลือกวันที่จะหยุดก่อน" };

  // สิทธิ์รายปี: เช็กทั้งชุดก่อนยื่น ระบบบุคคลตรวจทีละใบ ถ้าปล่อยไปจะลงได้บางวันแล้วเหลือวันที่ไม่ผ่าน
  const overYearly = await yearlyOverError(leaveTypeId, employmentId, dates);
  if (overYearly) return { error: overYearly };

  /*
   * ส่งทีละใบต่อหนึ่งวัน ไม่รวบเป็นช่วงเดียว — วันที่เลือกอาจไม่ติดกัน
   * (เช่นหยุดจันทร์กับศุกร์) ถ้ารวบเป็น starts_on..ends_on จะกินวันกลางไปด้วย
   */
  let failed = 0;
  let lastError: string | undefined;
  // คำขอที่ยัง "รออนุมัติ" จริง — ประเภทลาที่ตั้งอนุมัติอัตโนมัติ (auto_approve) ได้ APPROVED ทันที
  // ไม่มีอะไรให้ใครอนุมัติ จึงไม่ต้องแจ้ง (เดิมแจ้ง "รออนุมัติ" ทุกใบ แม้ใบที่อนุมัติไปแล้ว)
  const pendingIds: string[] = [];
  // ลงกระชั้นชิด (ประเภทที่ปกติอนุมัติทันที แต่วันนี้/พรุ่งนี้ต้องรออนุมัติ) — แจ้งผู้อนุมัติแยกเรื่องให้ชัด
  const lateIds: string[] = [];
  const lateDates: string[] = [];
  const approvedPastDays: string[] = [];
  // จำนวนวันที่ HR แก้ไว้ให้คนนี้ สำหรับประเภทนี้ ในเดือนนั้น (ไม่ได้แก้ = ไม่ส่ง ให้ workforce ใช้ วัน/เดือน ของประเภท)
  // workforce ใช้เฉพาะกับประเภทวันหยุดตามสิทธิ์ ประเภทการลาอื่นไม่สนใจค่านี้ · เลือกวันข้ามเดือนได้ จึงหาแยกรายเดือน
  const quotaByMonth = new Map<string, number | null>();
  // เด็กฝึกงาน: คุมรายสัปดาห์แทนรายเดือน
  const weeklyQuota = await loadWeeklyDayOff(session.orgId, employmentId);
  for (const day of dates) {
    try {
      const month = day.slice(0, 7);
      let monthlyQuota = quotaByMonth.get(month);
      if (monthlyQuota === undefined) {
        monthlyQuota = overrideDaysFor(await loadDayOffOverrides(session.orgId, employmentId, month), leaveTypeId);
        quotaByMonth.set(month, monthlyQuota);
      }
      const created = await wfFetch<{ id?: string; status?: string; late_notice?: boolean }>("/leave-requests", {
        method: "POST",
        body: {
          employment_id: employmentId,
          leave_type_id: leaveTypeId,
          starts_on: day,
          ends_on: day,
          total_minutes: 480,
          reason,
          display_label: displayLabel,
          ...(monthlyQuota === null ? {} : { monthly_quota_days_override: monthlyQuota }),
          ...(weeklyQuota === null ? {} : { weekly_quota_days_override: weeklyQuota }),
        },
      });
      if (created?.late_notice && created.id) {
        lateIds.push(created.id);
        lateDates.push(day);
      } else if (created?.status !== "APPROVED" && created?.id) pendingIds.push(created.id);
      else if (created?.status === "APPROVED" && day < todayIso()) approvedPastDays.push(day);
    } catch (error) {
      failed += 1;
      lastError = leaveErrorMessage(toMessage(error));
    }
  }

  if (failed === dates.length) {
    // ข้อความรวม ๆ ("อาจ...หรือ...") ทำให้ผู้ใช้เดาต่อไม่ถูก — ส่งเหตุผลจริงจาก API
    return { error: lastError ?? "ส่งคำขอไม่สำเร็จ" };
  }

  const submitted = dates.length - failed;
  // ครั้งเดียวต่อการยื่นทั้งชุด ไม่ใช่ต่อวัน — ลาทีเดียว 5 วันไม่ควรได้ 5
  // แจ้งเตือนแยกกันในกระดิ่งของผู้อนุมัติ · referenceId = id ทุกใบ ไว้ลบออกตอนตัดสินแล้ว
  const typeName =
    pendingIds.length > 0 || lateIds.length > 0
      ? (await wfTry<Paged<LeaveType>>("/leave-types"))?.items.find((t) => t.id === leaveTypeId)?.name
      : undefined;
  if (lateIds.length > 0) {
    // แบบเดียวกับคำขอสลับวัน (ผู้ใช้ 8/11/2569) — บอกว่าลงกระชั้นชิด + วันที่ ผู้อนุมัติรู้ทันทีว่าต้องรีบดู
    const when = lateDates.map(dayLabel).join(", ");
    void notifyApprovers(session.orgId, "workforce.leave.approve", session.userId, {
      title: `มีคำขอลง ${typeName ?? "วันหยุด"} กระชั้นชิด รออนุมัติ`,
      body: reason ? `หยุด ${when} · ${reason}` : `หยุด ${when}`,
      type: "hr_leave_submitted",
      referenceId: lateIds.join(","),
    });
  }
  if (pendingIds.length > 0) {
    // บอกประเภทในหัวข้อเลย ผู้อนุมัติไม่ต้องเดาจากหมายเหตุที่พนักงานพิมพ์ (ผู้ใช้ 5/11/2569)
    const what = typeName && typeName.startsWith("ลา") ? `คำขอ${typeName}` : typeName ? `คำขอลา (${typeName})` : "คำขอลา";
    void notifyApprovers(session.orgId, "workforce.leave.approve", session.userId, {
      title: pendingIds.length > 1 ? `มี${what}ใหม่ ${pendingIds.length} วันรออนุมัติ` : `มี${what}ใหม่รออนุมัติ`,
      body: reason || undefined,
      type: "hr_leave_submitted",
      referenceId: pendingIds.join(","),
    });
  }

  refundScoresForPastDays(approvedPastDays);
  revalidatePath("/hr");
  return { ok: true, days: submitted, ...(lateDates.length > 0 ? { lateNoticeDates: lateDates } : {}) };
}

/** "8 พ.ย. (วันนี้)" / "9 พ.ย. (พรุ่งนี้)" — วันที่ในข้อความแจ้งเตือนคำขอลงกระชั้นชิด (เวลาไทย) */
function dayLabel(iso: string): string {
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 31 * 3600_000).toISOString().slice(0, 10);
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const text = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("th-TH", { day: "numeric", month: "short", timeZone: "UTC" });
  return iso === today ? `${text} (วันนี้)` : iso === tomorrow ? `${text} (พรุ่งนี้)` : text;
}

/**
 * ลงกระชั้นชิดต้องรออนุมัติ — ประเภทที่อนุมัติอัตโนมัติ (Day-Off) ลงห่างจากวันนี้น้อยกว่า N วันเข้า "รออนุมัติ"
 * ผู้ใช้ 8/11/2569 · 0 = ปิด (ค่าเริ่มต้นทุกบริษัท)
 */
export async function setLeaveTypeApprovalNoticeAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  const days = Number(formData.get("days") ?? 0);
  if (!leaveTypeId) throw new Error("ไม่พบประเภทการลา");
  if (!Number.isInteger(days) || days < 0 || days > 30) throw new Error("จำนวนวันไม่ถูกต้อง");
  try {
    await wfFetch(`/leave-types/${leaveTypeId}/approval-notice`, { method: "POST", body: { days } });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings/leave-types");
}

/**
 * ขอย้าย Day-Off แล้วไม่ได้รับอนุมัติ: มาทำงาน = วันเดิมยังอยู่ · ไม่มา = เสียวันเดิม (ผู้ใช้ 3/12/2569)
 * ปิดเป็นค่าเริ่มต้น · ตัดสินโดยงานประจำวัน lib/swap-forfeit-run.ts
 */
export async function setForfeitSwapAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  if (!leaveTypeId) throw new Error("ไม่พบประเภทการลา");
  try {
    await wfFetch(`/leave-types/${leaveTypeId}/forfeit-swap`, {
      method: "POST",
      body: { enabled: String(formData.get("enabled")) === "1" },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings/leave-types");
}

/** HR คืนวันหยุดที่ถูกตัด — แจ้งเจ้าของ และคำนวณคะแนนใหม่ถ้าวันนั้นผ่านไปแล้ว */
export async function restoreForfeitedDayAction(requestId: string, reason: string): Promise<{ error?: string }> {
  const session = await requireOrg();
  if (!hasPermission(session, HR_PERMS.leaveApprove)) return { error: "ไม่มีสิทธิ์อนุมัติใบลา" };
  if (!requestId || !reason.trim()) return { error: "ใส่เหตุผลก่อน" };
  if (!(await canActOnLeave(session, requestId))) return { error: LEAVE_OUT_OF_SCOPE };
  let restored: { starts_on: string };
  try {
    restored = await wfFetch<{ starts_on: string }>(`/leave-requests/${requestId}/restore-forfeited`, {
      method: "POST",
      body: { reason: reason.trim() },
    });
  } catch (error) {
    return { error: leaveErrorMessage(toMessage(error)) };
  }
  await clearApprovalNotifications(session.orgId, "hr_leave_decided", requestId);
  void notifyLeaveOwner(session.orgId, requestId, {
    title: `HR คืนวันหยุด ${dayLabel(restored.starts_on)} ให้แล้ว`,
    body: `เหตุผล: ${reason.trim()}`,
    type: "hr_leave_decided",
    referenceId: requestId,
  });
  refreshAttendanceScores();
  revalidatePath("/hr");
  return {};
}

/**
 * ยกเลิกใบลาที่ยื่นไว้ — ใช้ตอนลงผิดวัน/เปลี่ยนใจ
 *
 * ไม่ต้องมี hr.* permission เหมือน submitLeaveAction — workforce ตรวจเองว่า
 * ยกเลิกได้เฉพาะใบของตัวเอง เว้นแต่มีสิทธิ์อนุมัติ (ดู leave.service.ts
 * cancelRequest — เพิ่งเพิ่มการตรวจความเป็นเจ้าของ เดิมไม่มีเลย)
 */
export async function cancelLeaveAction(formData: FormData) {
  const session = await requireOrg();
  const id = String(formData.get("requestId") ?? "");
  if (!id) throw new Error("ไม่พบคำขอ");
  // workforce ให้คนที่อนุมัติได้ยกเลิกใบคนอื่นผ่านเส้นทางนี้ด้วย — หัวหน้าแผนกต้องอยู่ในขอบเขตเหมือนกัน
  if (hasPermission(session, HR_PERMS.leaveApprove) && !(await canActOnLeave(session, id))) throw new Error(LEAVE_OUT_OF_SCOPE);

  let res: { cancelled_swap_ids?: string[] } | null = null;
  try {
    res = await wfFetch<{ cancelled_swap_ids?: string[] }>(`/leave-requests/${id}/cancel`, {
      method: "POST",
      body: {
        reason: String(formData.get("reason") ?? "").trim() || "ยกเลิกจากปฏิทินวันหยุด",
      },
    });
  } catch (error) {
    throw new Error(leaveErrorMessage(toMessage(error)));
  }
  await clearCancelledSwapNotifications(res?.cancelled_swap_ids);
  revalidatePath("/hr");
}

/**
 * ผู้อนุมัติ (หัวหน้า/HR) ยกเลิกวันหยุด/วันลาแทนเจ้าของใบ — เช่นลงเกินโควตา หรือลงผิดวัน
 * เส้นทางคนละเส้นกับ /cancel ของเจ้าตัว: ฝั่ง workforce ต้องมีสิทธิ์ workforce.leave.approve
 */
export async function cancelLeaveForAction(requestId: string, reason: string): Promise<{ error?: string }> {
  const session = await requireOrg();
  // ติ๊กเดียวคุมทุกทาง (ปฏิทินทีม + หน้าพนักงาน) — อยากให้บทบาทไหนยกเลิกแทนคนอื่นไม่ได้ เอาติ๊กนี้ออก (ผู้ใช้ 15/12/2569)
  if (!hasPermission(session, HR_PERMS.leaveApprove)) {
    return { error: "ยกเลิกวันหยุดของคนอื่นไม่ได้ — ต้องมีสิทธิ์ “อนุมัติใบลา/วันหยุด”" };
  }
  if (!requestId) return { error: "ไม่พบใบนี้" };
  if (!(await canActOnLeave(session, requestId))) return { error: LEAVE_OUT_OF_SCOPE };
  let res: { cancelled_swap_ids?: string[] } | null = null;
  try {
    res = await wfFetch<{ cancelled_swap_ids?: string[] }>(`/leave-requests/${requestId}/cancel-for`, {
      method: "POST",
      body: { reason: reason.trim() || "ผู้อนุมัติยกเลิกจากปฏิทินทีม" },
    });
  } catch (error) {
    return { error: leaveErrorMessage(toMessage(error)) };
  }
  await clearCancelledSwapNotifications(res?.cancelled_swap_ids);
  revalidatePath("/hr");
  return {};
}

export interface SwapLeaveState {
  ok?: boolean;
  error?: string;
}

/**
 * สลับวันหยุดที่ลงไปแล้วเป็นอีกวันหนึ่ง — ต้อง "ขออนุญาติ" เสมอ แม้ประเภทการลา
 * เดิมจะเป็นชนิดที่ไม่ต้องอนุมัติ (workforce บังคับ SUBMITTED เมื่อมี
 * swap_from_date — ดู leave.service.ts submitRequest) เพราะกระทบวันที่คนอื่น
 * วางแผนงานไว้แล้ว ระหว่างรออนุมัติวันเดิมยังเป็นวันหยุดของเขาตามปกติ
 *
 * เรียกตรงจาก client component ได้เลยไม่ต้องผ่าน <form> เพราะไฟล์นี้เป็น
 * "use server" ทั้งไฟล์ — export function ทุกตัวเป็น server action อยู่แล้ว
 */
export async function swapLeaveAction(input: {
  employmentId: string;
  leaveTypeId: string;
  fromDate: string;
  toDate: string;
  reason: string;
  /** ชื่อของใบเดิม — พกมาด้วยไม่งั้นสลับวันแล้วชื่อที่ตั้งไว้หายเงียบ */
  displayLabel?: string;
}): Promise<SwapLeaveState> {
  const session = await requireOrg();

  if (!input.employmentId) {
    return { error: "บัญชีนี้ยังไม่ถูกผูกกับทะเบียนพนักงาน — แจ้งฝ่ายบุคคล" };
  }
  if (!input.leaveTypeId) return { error: "ไม่พบประเภทการลาของวันเดิม" };
  if (!input.fromDate || !input.toDate) return { error: "ไม่ได้เลือกวัน" };
  if (input.fromDate === input.toDate) return { error: "เลือกวันใหม่ให้ต่างจากวันเดิม" };

  const swapQuota = overrideDaysFor(
    await loadDayOffOverrides(session.orgId, input.employmentId, input.toDate.slice(0, 7)),
    input.leaveTypeId,
  );
  const swapWeekly = await loadWeeklyDayOff(session.orgId, input.employmentId);
  let swapped: { id?: string } | null = null;
  try {
    swapped = await wfFetch<{ id?: string }>("/leave-requests", {
      method: "POST",
      body: {
        employment_id: input.employmentId,
        leave_type_id: input.leaveTypeId,
        starts_on: input.toDate,
        ends_on: input.toDate,
        total_minutes: 480,
        reason: input.reason.trim() || `สลับวันหยุดจากวันที่ ${input.fromDate}`,
        display_label: (input.displayLabel ?? "").trim().slice(0, 60),
        swap_from_date: input.fromDate,
        ...(swapQuota === null ? {} : { monthly_quota_days_override: swapQuota }),
        ...(swapWeekly === null ? {} : { weekly_quota_days_override: swapWeekly }),
      },
    });
  } catch (error) {
    return { error: leaveErrorMessage(toMessage(error)) };
  }

  // สลับวันแล้วสถานะกลับไปเป็น "รออนุมัติ" ใหม่ (swap_from_date บังคับ
  // SUBMITTED ฝั่ง workforce-api) — ต้องมีคนอนุมัติวันใหม่นี้อีกรอบเหมือนใบ
  // ลาใหม่ปกติทุกอย่าง
  void notifyApprovers(session.orgId, "workforce.leave.approve", session.userId, {
    title: "มีคำขอสลับวันลาใหม่รออนุมัติ",
    body: input.reason.trim() || undefined,
    type: "hr_leave_submitted",
    ...(swapped?.id ? { referenceId: swapped.id } : {}),
  });

  revalidatePath("/hr");
  return { ok: true };
}

export interface RelabelLeaveState {
  ok?: boolean;
  error?: string;
}

/**
 * เปลี่ยนชื่อที่ขึ้นบนปฏิทินของวันหยุดที่ลงไปแล้ว
 *
 * ไม่กระทบสิทธิ์/ยอดวันลา/ผลลงเวลาเลย เป็นแค่ป้ายชื่อ — จึงไม่ต้องยกเลิกใบเดิม
 * แล้วยื่นใหม่เพียงเพราะพิมพ์ผิด · workforce ตรวจความเป็นเจ้าของเองอีกชั้น
 */
export async function relabelLeaveAction(input: {
  requestId: string;
  displayLabel: string;
}): Promise<RelabelLeaveState> {
  const session = await requireOrg();
  if (!input.requestId) return { error: "ไม่พบคำขอ" };
  if (hasPermission(session, HR_PERMS.leaveApprove) && !(await canActOnLeave(session, input.requestId))) return { error: LEAVE_OUT_OF_SCOPE };

  try {
    await wfFetch(`/leave-requests/${input.requestId}/relabel`, {
      method: "POST",
      body: { display_label: input.displayLabel.trim().slice(0, 60) },
    });
  } catch (error) {
    return { error: toMessage(error) };
  }

  revalidatePath("/hr");
  return { ok: true };
}

/**
 * ยกเลิกวันหยุดแล้ว workforce ยกเลิกคำขอสลับที่รออนุมัติจากวันนั้นให้ด้วย (ไม่มีวันให้สลับแล้ว)
 * — เอา "รออนุมัติ" ของคำขอพวกนั้นออกจากกระดิ่งผู้อนุมัติ
 */
async function clearCancelledSwapNotifications(ids: string[] | undefined): Promise<void> {
  if (!ids || ids.length === 0) return;
  const { orgId } = await requireOrg();
  await Promise.all(ids.map((swapId) => clearApprovalNotifications(orgId, "hr_leave_submitted", swapId)));
}

/** อนุมัติ/ไม่อนุมัติคำขอลา — ต้องมี workforce.leave.approve (SUPERVISOR ขึ้นไป) */
export async function decideLeaveAction(formData: FormData) {
  const session = await requireOrg();
  if (!hasPermission(session, HR_PERMS.leaveApprove)) throw new Error("ไม่มีสิทธิ์อนุมัติใบลา — ให้ผู้ดูแลติ๊ก “อนุมัติใบลา/วันหยุด” ที่บทบาท");
  const id = String(formData.get("requestId") ?? "");
  const outcome = String(formData.get("outcome") ?? "");
  if (!id) throw new Error("ไม่พบคำขอ");
  if (outcome !== "APPROVED" && outcome !== "REJECTED") throw new Error("ผลไม่ถูกต้อง");
  if (!(await canActOnLeave(session, id))) throw new Error(LEAVE_OUT_OF_SCOPE);

  const reason = String(formData.get("reason") ?? "").trim();
  try {
    await wfFetch(`/leave-requests/${id}/decide`, {
      method: "POST",
      body: {
        outcome,
        reason: reason || (outcome === "APPROVED" ? "อนุมัติจากปฏิทินวันหยุด" : "ไม่อนุมัติ"),
      },
    });
  } catch (error) {
    throw new Error(leaveErrorMessage(toMessage(error)));
  }
  // ตัดสินแล้ว ไม่มีอะไรให้ใครอนุมัติ — เอาออกจากกระดิ่งของผู้อนุมัติทุกคน
  void clearApprovalNotifications(session.orgId, "hr_leave_submitted", id);
  if (outcome === "APPROVED") {
    refreshAttendanceScores();
    // อนุมัติทีหลังจากวันเดิมถูกตัด — เอาแจ้งเตือน "วันหยุดถูกตัด" ออกก่อนแจ้งผลใหม่
    await clearApprovalNotifications(session.orgId, "hr_leave_decided", id);
  }
  // แจ้งผลกลับไปหาคนที่ยื่นลา (กระดิ่ง + เด้ง/เสียง) — ไม่รอ ไม่ให้ช้า
  void notifyRequester(session.orgId, "leave", { id }, session.userId, outcome, { reason: reason || undefined });
  revalidatePath("/hr");
}

/** ประเภทการลา — ต้องมีอย่างน้อยหนึ่งอันก่อนพนักงานจะขอลาได้ */
export async function createLeaveTypeAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const companyId = String(formData.get("company_id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบ workforce");
  if (!name) throw new Error("กรุณากรอกชื่อประเภทการลา");
  const kind = String(formData.get("kind") ?? "");

  try {
    const existing = await wfFetch<Paged<{ code: string }>>("/leave-types");
    await wfFetch("/leave-types", {
      method: "POST",
      body: {
        company_id: companyId,
        code: nextCode("LEAVE", existing.items),
        name,
        paid: formData.get("paid") !== "0",
        unit: "DAY",
        quota_minutes_per_year: Number(formData.get("quota_days") ?? 0) * 480,
        // ฟอร์มให้เลือก "แบบ" เป็นคำเดียว: วันหยุดตามสิทธิ์ / การลา ต้องอนุมัติ / ทำงานนอกสถานที่
        // (ยังรับช่องติ๊กแบบเดิมไว้ด้วย เผื่อฟอร์มเก่าที่เปิดค้างอยู่ตอน deploy)
        auto_approve: kind === "" ? formData.get("auto_approve") === "1" : kind !== "leave",
        monthly_quota_days: Number(formData.get("monthly_quota_days") ?? 0),
        requires_reports: kind === "" ? formData.get("requires_reports") === "1" : kind === "remote",
        /*
         * ตัวควบคุมคือ "ต้องได้รับอนุมัติ" ไม่ใช่โควตา
         *
         * ถ้า allow_negative เป็น false เซิร์ฟเวอร์จะเช็คยอดคงเหลือก่อนรับคำขอ
         * แต่ยอดคงเหลือต้องมีคนไป grant ให้ทีละคนทีละปี ซึ่งยังไม่มีหน้าจอ
         * ⇒ พนักงานขอลาไม่ผ่านเลยสักใบ ได้แค่ "insufficient leave balance"
         * ที่อ่านแล้วไม่รู้ว่าต้องทำอะไร
         *
         * เปิดไว้ก่อน แล้วให้ผู้อนุมัติเป็นคนตัดสิน — ตรงกับที่เจ้าของบอกว่า
         * ลาป่วย/ลากิจต้องกดขออนุญาต ส่วนโควตายังเก็บไว้เป็นตัวเลขอ้างอิง
         */
        allow_negative: true,
        // ไม่บังคับแจ้งล่วงหน้า/แนบเอกสารในเวอร์ชันแรก — เพิ่มทีหลังได้ที่ API เดิม
        effective_from: new Date().toISOString().slice(0, 10),
      },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings");
}

/**
 * ลบประเภทการลาออกจากรายการ — ฝั่ง workforce เป็นการเก็บเข้ากรุ (archive): เลือกใช้ใหม่ไม่ได้
 * ใบที่ลงด้วยประเภทนี้ไปแล้วยังอยู่ — คงชื่อเดิม หรือย้ายไปประเภทอื่นตาม mergeInto
 * คืน error เป็นข้อความให้ปุ่มแสดงในที่เดิม
 */
export async function deleteLeaveTypeAction(leaveTypeId: string, mergeInto: string | null = null): Promise<{ error?: string }> {
  await guard(HR_PERMS.settingManage);
  if (!leaveTypeId) return { error: "ไม่พบประเภทการลานี้" };
  try {
    // mergeInto = ย้ายใบที่ลงไว้ไปประเภทนั้นก่อนลบ (รวมประเภทที่ซ้ำกัน)
    await wfFetch(`/leave-types/${leaveTypeId}/archive`, { method: "POST", body: { merge_into: mergeInto } });
  } catch (error) {
    const message = toMessage(error);
    return { error: /at least one leave type/i.test(message) ? "ต้องเหลือประเภทการลาอย่างน้อยหนึ่งประเภท" : message };
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings");
  revalidatePath("/hr/settings/leave-types");
  return {};
}

/**
 * แก้ชื่อประเภทลาที่มีอยู่แล้ว (เช่นแก้คำสะกดผิดตอนสร้าง) — ค่าอื่น ๆ ของ
 * ประเภทลา (โควตา, ต้องอนุมัติหรือไม่ ฯลฯ) ยังตั้งได้ครั้งเดียวตอนสร้างเท่านั้น
 */
export async function renameLeaveTypeAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!leaveTypeId) throw new Error("ไม่พบประเภทการลานี้");
  if (!name) throw new Error("กรุณากรอกชื่อประเภทการลา");

  try {
    await wfFetch(`/leave-types/${leaveTypeId}/rename`, {
      method: "POST",
      body: { name },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings");
}

/**
 * เปิด/ปิดให้ประเภทลานับสิทธิ์ต่อเดือนจากวันหยุดบริษัท ใช้ได้ภายใน 3 เดือน (Holiday)
 * เปิดแล้วโควตา "วัน/เดือน" ของประเภทนั้นไม่ถูกใช้ — ปิดก็กลับไปใช้ตามเดิม
 */
export async function setHolidayModeAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  // fixed = หยุดตามวันหยุดบริษัท (ทุกคนหยุดตรงวัน) · floating = สะสมสิทธิ์ เลือกวันหยุดเอง
  const floating = formData.get("mode") === "floating";
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  const currentId = String(formData.get("current_id") ?? "");
  if (floating && !leaveTypeId) throw new Error("เลือกประเภทการลาที่จะใช้เป็น Holiday ก่อน");

  try {
    if (floating) {
      // เซิร์ฟเวอร์ปิดประเภทเดิมให้เอง — บริษัทหนึ่งมี Holiday แบบสะสมได้ประเภทเดียว
      await wfFetch(`/leave-types/${leaveTypeId}/holiday-accrual`, { method: "POST", body: { enabled: true } });
    } else if (currentId) {
      await wfFetch(`/leave-types/${currentId}/holiday-accrual`, { method: "POST", body: { enabled: false } });
    }
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings");
}

/**
 * Holiday แบบสะสม: สิทธิ์ของแต่ละเดือนใช้ได้กี่เดือน (ผู้ใช้ 19/11/2569 "อยากให้แก้ได้ว่าจะใช้ได้กี่เดือน ให้ HR/Boss เลือก")
 * นับรวมเดือนที่ได้ · 1–12 · ค่าเดิม 3 · มีผลทันทีกับยอดทุกคน (ยอดคิดใหม่ทุกครั้ง)
 */
export async function setHolidayValidMonthsAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  const months = Number(formData.get("months") ?? 0);
  // ตัดตามรอบปี (ผู้ใช้ 19/11/2569): "" = ไม่ตัด · 0 = สิ้น ธ.ค. ปีนั้น · 1 = สิ้น ม.ค. ปีถัดไป … · ไม่มีช่องนี้ในฟอร์ม = ไม่แก้
  const carryRaw = formData.get("year_carry_months");
  const yearCarry = carryRaw === null ? undefined : String(carryRaw) === "" ? null : Number(carryRaw);
  if (!leaveTypeId) throw new Error("ไม่พบประเภทการลา");
  if (!Number.isInteger(months) || months < 1 || months > 12) throw new Error("เลือกได้ 1–12 เดือน");
  if (typeof yearCarry === "number" && (!Number.isInteger(yearCarry) || yearCarry < 0 || yearCarry > 11)) throw new Error("ค่าตัดตามรอบปีไม่ถูกต้อง");
  try {
    await wfFetch(`/leave-types/${leaveTypeId}/holiday-valid-months`, {
      method: "POST",
      body: { months, ...(yearCarry !== undefined ? { year_carry_months: yearCarry } : {}) },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings/leave-types");
}

/**
 * HR กำหนดจำนวนวัน Holiday ของเดือนหนึ่งทับจำนวนวันหยุดบริษัท (บริษัทให้ไม่ตรงกับปฏิทิน)
 * ช่องว่าง = ลบค่าทับ กลับไปนับจากปฏิทินวันหยุดบริษัท
 */
/**
 * เปิด/ปิดสิทธิ์รายคนรายปีของประเภทลา (ลาพักร้อน) — เปิดแล้วพนักงานลงเกินจำนวนวันที่ HR ตั้งไม่ได้
 * ผู้ใช้ 5/11/2569: ลาพักร้อนแต่ละคนได้ไม่เท่ากัน ปีปฏิทิน หมดปีแล้วทิ้ง
 */
export async function setYearlyEntitlementModeAction(formData: FormData) {
  await guardYearlyEntitlements();
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  const enabled = formData.get("enabled") === "1";
  if (!leaveTypeId) throw new Error("ไม่พบประเภทการลา");
  try {
    await wfFetch(`/leave-types/${leaveTypeId}/yearly-entitlement-mode`, { method: "POST", body: { enabled } });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings/leave-types");
}

/**
 * ชุดวันที่เลือกเกินสิทธิ์รายปีที่เหลือไหม — คืนข้อความบอกตัวเลข · อ่านยอดไม่ได้ = ปล่อยให้ระบบบุคคลตรวจทีละใบตามเดิม
 * ลงให้ตัวเองอ่านจาก /me · ลงแทนคนอื่นอ่านจากตารางของ HR (คนที่ไม่มีสิทธิ์อ่านไม่ได้ ก็ไม่ได้ข้อความนี้)
 */
async function yearlyOverError(leaveTypeId: string, employmentId: string, dates: string[]): Promise<string | null> {
  const type = (await wfTry<Paged<LeaveType>>("/leave-types"))?.items.find((t) => t.id === leaveTypeId);
  if (!type?.yearly_entitlement) return null;
  const me = await wfTry<Me>("/me");
  const byYear = new Map<string, number>();
  for (const d of dates) byYear.set(d.slice(0, 4), (byYear.get(d.slice(0, 4)) ?? 0) + 1);
  for (const [year, days] of byYear) {
    const rows = await wfTry<{ items: YearlyLeaveBalance[] }>(
      me?.employment_id === employmentId
        ? `/me/yearly-leave-balances?year=${year}`
        : `/leave-types/${leaveTypeId}/yearly-entitlements?year=${year}`,
    );
    const row = rows?.items.find((r) => (r.leave_type_id ?? leaveTypeId) === leaveTypeId && (r.employment_id ?? employmentId) === employmentId);
    if (row && days > row.available_days) {
      return `${type.name}ปี ${Number(year) + 543} เหลือ ${Math.max(0, row.available_days)} วัน แต่เลือกไว้ ${days} วัน — ลดจำนวนวัน หรือติดต่อ HR (ยังไม่ได้บันทึกวันไหนเลย)`;
    }
  }
  return null;
}

/**
 * จำนวนวันลารายปีของแต่ละคน — เห็น/แก้ได้เฉพาะ HR (สิทธิ์จัดการพนักงาน) และ CEO
 * workforce ให้สิทธิ์ระดับ HR กับผู้ดูแลคนงานด้วย (smartboss-mapping.ts) จึงต้องคุมด้วยสิทธิ์ของ Smartboss อีกชั้น
 * ผู้ใช้ 5/11/2569 "ห้ามให้คนอื่นเห็นนอกจากเจ้าตัวเอง" (+ HR ที่กรอก และ CEO)
 */
async function guardYearlyEntitlements() {
  const ceo = await ceoTitle();
  const session = await requireOrg();
  if (!canSeeYearlyEntitlements(session)) throw new Error(`เฉพาะฝ่ายบุคคลและ ${ceo} เท่านั้น`);
}

export async function setYearlyEntitlementAction(formData: FormData): Promise<{ error?: string; ok?: boolean }> {
  try {
    await guardYearlyEntitlements();
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้" };
  }
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  const employmentId = String(formData.get("employment_id") ?? "");
  const year = Number(formData.get("year") ?? 0);
  const raw = String(formData.get("days") ?? "").trim();
  const days = Number(raw);
  if (!leaveTypeId || !employmentId || !Number.isInteger(year)) return { error: "ข้อมูลไม่ครบ" };
  if (raw === "" || !Number.isFinite(days) || days < 0 || days > 366 || !Number.isInteger(days)) {
    return { error: "จำนวนวันต้องเป็นจำนวนเต็ม 0–366 วัน (ไม่มีครึ่งวัน)" };
  }
  try {
    await wfFetch(`/leave-types/${leaveTypeId}/yearly-entitlements`, {
      method: "POST",
      body: { employment_id: employmentId, year, days, reason: "" },
    });
  } catch (error) {
    return { error: toMessage(error) };
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings/leave-types");
  return { ok: true };
}

/**
 * บันทึกสิทธิ์รายปีหลายคนพร้อมกัน — ผู้ใช้ 19/11/2569 "แก้ไขและบันทึกทีเดียวได้เลย"
 * ทำทีละคนตามลำดับ (คำสั่งเดียวกับ setYearlyEntitlementAction) · คนไหนพลาดบอกเป็นรายคน คนอื่นยังบันทึกต่อ
 */
export async function setYearlyEntitlementsAction(input: {
  leaveTypeId: string;
  year: number;
  items: { employmentId: string; days: string }[];
}): Promise<{ error?: string; results: { employmentId: string; error?: string }[] }> {
  try {
    await guardYearlyEntitlements();
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้", results: [] };
  }
  if (!input.leaveTypeId || !Number.isInteger(input.year)) return { error: "ข้อมูลไม่ครบ", results: [] };
  const results: { employmentId: string; error?: string }[] = [];
  for (const item of input.items.slice(0, 500)) {
    const raw = String(item.days ?? "").trim();
    const days = Number(raw);
    if (!item.employmentId) continue;
    if (raw === "" || !Number.isFinite(days) || days < 0 || days > 366 || !Number.isInteger(days)) {
      results.push({ employmentId: item.employmentId, error: "จำนวนวันต้องเป็นจำนวนเต็ม 0–366 วัน (ไม่มีครึ่งวัน)" });
      continue;
    }
    try {
      await wfFetch(`/leave-types/${input.leaveTypeId}/yearly-entitlements`, {
        method: "POST",
        body: { employment_id: item.employmentId, year: input.year, days, reason: "" },
      });
      results.push({ employmentId: item.employmentId });
    } catch (error) {
      results.push({ employmentId: item.employmentId, error: toMessage(error) });
    }
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings/leave-types");
  return { results };
}

/** HR เพิ่มวัน Holiday ให้คนหนึ่ง เป็นสิทธิ์ของเดือนที่เลือก — ต้องมีเหตุผล (audit ฝั่งระบบบุคคล) */
export async function addHolidayPersonGrantAction(formData: FormData): Promise<{ error?: string }> {
  try {
    await guard(HR_PERMS.settingManage);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้" };
  }
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  const employmentId = String(formData.get("employment_id") ?? "");
  const month = String(formData.get("month") ?? "");
  const days = Number(formData.get("days") ?? 0);
  const reason = String(formData.get("reason") ?? "").trim();
  if (!leaveTypeId || !employmentId || !/^\d{4}-\d{2}$/.test(month)) return { error: "ข้อมูลไม่ครบ" };
  if (!Number.isInteger(days) || days < 1 || days > 31) return { error: "จำนวนวันต้องเป็น 1–31" };
  if (!reason) return { error: "ต้องใส่เหตุผล" };
  try {
    await wfFetch(`/leave-types/${leaveTypeId}/person-grants`, {
      method: "POST",
      body: { employment_id: employmentId, month, days, reason },
    });
  } catch (error) {
    return { error: toMessage(error) };
  }
  revalidatePath("/hr/settings/leave-types");
  revalidatePath("/hr");
  return {};
}

export async function setMonthAllowanceAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const leaveTypeId = String(formData.get("leave_type_id") ?? "");
  const month = String(formData.get("month") ?? "");
  const raw = formData.get("reset") === "1" ? "" : String(formData.get("days") ?? "").trim();
  if (!leaveTypeId || !month) throw new Error("ไม่พบเดือนที่จะแก้");
  const days = raw === "" ? null : Number(raw);
  if (days !== null && (!Number.isInteger(days) || days < 0 || days > 31)) {
    throw new Error("จำนวนวันต้องเป็นเลข 0–31");
  }

  try {
    await wfFetch(`/leave-types/${leaveTypeId}/month-allowances`, {
      method: "POST",
      body: { month, days },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings");
}

/**
 * สร้างประเภทการลาชุดมาตรฐานให้ในคลิกเดียว
 *
 * ไม่ตั้งโควตาเป็นตัวเลขตายตัว เพราะสิทธิ์ลาต่างกันตามบริษัทและอายุงาน —
 * ใส่ 0 (ไม่จำกัด) แล้วคุมด้วยการอนุมัติ ปรับเป็นตัวเลขจริงทีหลังได้
 *
 * ข้ามอันที่มีชื่อซ้ำอยู่แล้ว กดซ้ำได้ไม่สร้างของซ้ำ
 */
export async function seedLeaveTypesAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const companyId = String(formData.get("company_id") ?? "");
  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบ workforce");

  try {
    const existing = await wfFetch<Paged<{ code: string; name: string }>>("/leave-types");
    const taken = new Set(existing.items.map((t) => t.name.trim()));
    const codes = existing.items.map((t) => ({ code: t.code }));

    for (const type of STANDARD_LEAVE_TYPES) {
      if (taken.has(type.name)) continue;
      const code = nextCode("LEAVE", codes);
      codes.push({ code });
      await wfFetch("/leave-types", {
        method: "POST",
        body: {
          company_id: companyId,
          code,
          name: type.name,
          paid: type.paid,
          unit: "DAY",
          quota_minutes_per_year: 0,
          allow_negative: true,
          auto_approve: type.autoApprove,
          monthly_quota_days: type.monthlyDays,
          effective_from: new Date().toISOString().slice(0, 10),
        },
      });
    }
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr");
  revalidatePath("/hr/settings");
}

/* ═══════════════════ สถานที่ทำงาน (geofence) ═══════════════════ */

/**
 * แปลงช่องพิกัดจากฟอร์มเป็นตัวเลข หรือ null เมื่อเว้นว่าง
 *
 * ช่องว่างกับเลข 0 ต้องแยกกันให้เด็ดขาด — ละติจูด 0 เป็นพิกัดจริง (เส้นศูนย์สูตร)
 * ถ้าใช้ `Number(x) || null` ตามปกติ พิกัดนั้นจะกลายเป็น null เงียบ ๆ
 */
function coordOrNull(raw: FormDataEntryValue | null): number | null {
  const text = String(raw ?? "").trim();
  if (text === "") return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export async function createSiteAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);

  const companyId = String(formData.get("company_id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบ workforce");
  if (!name) throw new Error("กรุณาตั้งชื่อสถานที่");

  const latitude = coordOrNull(formData.get("latitude"));
  const longitude = coordOrNull(formData.get("longitude"));
  // API ปฏิเสธพิกัดที่มาข้างเดียวด้วย 400 — ดักที่นี่เพื่อให้ข้อความเป็นภาษาคน
  if ((latitude === null) !== (longitude === null)) {
    throw new Error("ต้องกรอกละติจูดและลองจิจูดให้ครบทั้งคู่ หรือเว้นว่างทั้งคู่");
  }

  let existing: Paged<{ code?: string }> | null = null;
  try {
    existing = await wfFetch<Paged<{ code?: string }>>(`/sites?company_id=${companyId}`);
  } catch {
    // อ่านรายการเดิมไม่ได้ก็ยังสร้างได้ — แค่เสี่ยงรหัสชนแล้วได้ 409 ซึ่งบอกผู้ใช้ได้
    existing = null;
  }

  let createdId: string;
  try {
    const created = await wfFetch<{ id: string }>("/sites", {
      method: "POST",
      body: {
        company_id: companyId,
        code: nextCode("SITE", existing?.items ?? []),
        name,
        time_zone: "Asia/Bangkok",
        latitude,
        longitude,
        radius_m: coordOrNull(formData.get("radius_m")),
      },
    });
    createdId = created.id;
  } catch (error) {
    throw new Error(toMessage(error));
  }

  /*
   * นโยบายที่ตั้ง "จำกัดเฉพาะสถานที่" ไว้ ไม่รู้จักสถานที่ที่เพิ่มทีหลังเอง
   * พนักงานจะลงเวลาที่นี่ไม่ผ่าน และแผนที่ในมือถือไม่ขึ้นที่นี้เลยโดยไม่มีอะไร
   * บอกสาเหตุ (เจอจริง: เพิ่มไซต์ที่สองแล้วลงเวลาไม่ได้ ระบบเทียบระยะกับไซต์แรก
   * ที่อยู่ห่าง 57 กม.) ⇒ เพิ่มเข้าให้ทุกกลุ่มที่จำกัดอยู่ทันที
   * กลุ่มที่ไม่จำกัด (รายการว่าง) ครอบทุกสถานที่อยู่แล้ว ไม่ต้องแตะ
   */
  try {
    const groups = await wfFetch<{
      items: { id: string; company_id: string; allowed_site_ids: string[] }[];
    }>("/attendance-policy-groups");

    for (const group of groups.items) {
      if (group.company_id !== companyId || group.allowed_site_ids.length === 0) continue;
      await wfFetch(`/attendance-policy-groups/${group.id}/allowed-sites`, {
        method: "PATCH",
        body: { allowed_site_ids: [...group.allowed_site_ids, createdId] },
      });
    }
  } catch (error) {
    throw new Error(
      `เพิ่มสถานที่แล้ว แต่ใส่เข้านโยบายลงเวลาไม่สำเร็จ (${toMessage(error)}) — ` +
        "ไปติ๊กสถานที่นี้เองที่การ์ด “สถานที่ที่แต่ละนโยบายอนุญาต” ไม่งั้นพนักงานลงเวลาที่นี่ไม่ผ่าน",
    );
  }
  revalidatePath("/hr/settings/attendance");
}



/**
 * แก้ไขสถานที่ — ย้ายหมุด / แก้รัศมี / เปิด-ปิดใช้งาน
 *
 * ส่งเฉพาะฟิลด์ที่ฟอร์มนั้นมีจริง เพราะ PATCH ของ workforce ถือว่า "ไม่ส่ง = ไม่แก้"
 * ถ้าส่ง undefined ไปทั้งก้อนจะกลายเป็นการเคลียร์ค่าที่ผู้ใช้ไม่ได้สั่ง
 */
export async function updateSiteAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);

  const siteId = String(formData.get("site_id") ?? "");
  if (!siteId) throw new Error("ไม่พบสถานที่");

  const body: Record<string, unknown> = {};

  const name = String(formData.get("name") ?? "").trim();
  if (name !== "") body.name = name;

  const status = String(formData.get("status") ?? "").trim();
  if (status !== "") body.status = status;

  if (formData.has("radius_m")) body.radius_m = coordOrNull(formData.get("radius_m"));

  // พิกัดต้องไปเป็นคู่เสมอ (schema ฝั่ง API บังคับ) — ส่งข้างเดียวแล้วอีกข้าง
  // ค้างค่าเดิมไว้คือหมุดเพี้ยนแบบไม่มีใครรู้
  if (formData.has("latitude") || formData.has("longitude")) {
    const latitude = coordOrNull(formData.get("latitude"));
    const longitude = coordOrNull(formData.get("longitude"));
    if ((latitude === null) !== (longitude === null)) {
      throw new Error("ต้องกรอกละติจูดและลองจิจูดให้ครบทั้งคู่ หรือเว้นว่างทั้งคู่เพื่อล้างหมุด");
    }
    body.latitude = latitude;
    body.longitude = longitude;
  }

  if (Object.keys(body).length === 0) return;

  try {
    await wfFetch(`/sites/${siteId}`, { method: "PATCH", body });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/attendance");
}

/**
 * คำขอแก้เวลาต้องมีผู้อนุมัติกี่คน — 1 คนจบในครั้งเดียว, 2 คนต้องเป็นคนละคน
 *
 * เดิมบังคับ 2 คนตายตัว บริษัทที่มีหัวหน้าคนเดียวจึงมีคำขอค้างตลอดไป
 */
export async function setCorrectionApprovalsAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);

  const companyId = String(formData.get("company_id") ?? "");
  const approvals = Number(formData.get("approvals"));
  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบ workforce");
  if (approvals !== 1 && approvals !== 2) throw new Error("เลือกได้เฉพาะ 1 หรือ 2 คน");

  try {
    await wfFetch(`/companies/${companyId}`, {
      method: "PATCH",
      body: { attendance_correction_approvals: approvals },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/attendance");
  revalidatePath("/hr");
}

/* ═══════════════ นโยบายลงเวลาด้วยมือถือ ═══════════════ */

/** checkbox ที่ไม่ถูกติ๊กจะไม่อยู่ใน FormData เลย ⇒ ไม่มีค่า = false */
function checked(formData: FormData, field: string): boolean {
  return formData.get(field) !== null;
}

function intOr(formData: FormData, field: string, fallback: number): number {
  const value = Number(String(formData.get(field) ?? "").trim());
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : fallback;
}

export async function createCheckinPolicyAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);

  const companyId = String(formData.get("company_id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบ workforce");
  if (!name) throw new Error("กรุณาตั้งชื่อนโยบาย");

  const methods = formData.getAll("allowed_methods").map(String);
  if (methods.length === 0) {
    throw new Error("ต้องเลือกวิธีลงเวลาอย่างน้อยหนึ่งอย่าง ไม่งั้นกลุ่มนี้ลงเวลาไม่ได้เลย");
  }

  let existing: { items: { code?: string }[] } | null = null;
  try {
    existing = await wfFetch<{ items: { code?: string }[] }>("/attendance-policy-groups");
  } catch {
    existing = null;
  }

  try {
    await wfFetch("/attendance-policy-groups", {
      method: "POST",
      body: {
        company_id: companyId,
        code: nextCode("POL", existing?.items ?? []),
        name,
        allowed_methods: methods,
        photo_required: String(formData.get("photo_required") ?? "DISABLED"),
        photo_random_percent: 0,
        location_required: checked(formData, "location_required"),
        /*
         * ว่างเสมอ = ลงเวลาได้ทุกสถานที่ของนิติบุคคลนั้น
         *
         * ไม่เปิดให้เลือกสถานที่ตอนสร้างนโยบายอีกแล้ว — สถานที่ที่เพิ่มทีหลัง
         * ต้องใช้งานได้ทันทีโดยไม่ต้องกลับมาติ๊กอะไร ("เพิ่มไปแล้วก็จะขึ้นเลย
         * ไม่ต้องเลือกอะไรทั้งนั้น") การจำกัดไซต์คือต้นเหตุที่ไซต์ใหม่ลงเวลา
         * ไม่ผ่านแบบเงียบ ๆ
         */
        allowed_site_ids: [],
        radius_m: intOr(formData, "radius_m", 200),
        max_accuracy_m: intOr(formData, "max_accuracy_m", 100),
        capture_deadline_seconds: 30,
        allow_offline_capture: false,
        offline_max_age_minutes: 120,
        require_enrolled_device: checked(formData, "require_enrolled_device"),
        require_live_capture: checked(formData, "require_live_capture"),
        risk_action: String(formData.get("risk_action") ?? "REVIEW"),
        photo_retention_days: intOr(formData, "photo_retention_days", 90),
        // มีผลตั้งแต่วันนี้ — ตั้งวันในอดีตไม่ได้ช่วยอะไรเพราะผลลงเวลาที่คำนวณ
        // ไปแล้วไม่ได้ถูกคิดใหม่ให้อัตโนมัติ
        effective_from: todayIso(),
        effective_to: null,
      },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/attendance");
}

/**
 * จัดพนักงานเข้ากลุ่มนโยบาย
 *
 * `supersede_current: true` เสมอ — คนหนึ่งควรอยู่กลุ่มเดียว ณ เวลาหนึ่ง
 * ถ้าไม่ปิดของเดิม จะมีสองแถวเปิดค้างพร้อมกันแล้วผลลัพธ์ขึ้นกับว่า query
 * เจอแถวไหนก่อน = นโยบายที่มีผลจริงเดาไม่ได้
 */
export async function assignCheckinPolicyAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);

  const groupId = String(formData.get("policy_group_id") ?? "");
  const employmentId = String(formData.get("employment_id") ?? "");
  if (!groupId) throw new Error("กรุณาเลือกกลุ่มนโยบาย");
  if (!employmentId) throw new Error("กรุณาเลือกพนักงาน");

  try {
    await wfFetch(`/attendance-policy-groups/${groupId}/members`, {
      method: "POST",
      body: {
        employment_id: employmentId,
        effective_from: todayIso(),
        effective_to: null,
        supersede_current: true,
      },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/attendance");
}

/**
 * จัด "ทุกคนที่ยังไม่มีกลุ่ม" เข้ากลุ่มเดียวรวดเดียว
 *
 * มีเพราะการกดทีละคนสำหรับพนักงาน 50-300 คนคือสิ่งที่ไม่มีใครทำจนจบ แล้วจะจบลง
 * ที่คนส่วนใหญ่ยังตกไปใช้ค่า default ที่เข้มจนลงเวลาไม่ผ่าน โดยไม่มีใครรู้ว่าทำไม
 *
 * ตั้งใจไม่แตะคนที่ถูกจัดกลุ่มไว้แล้ว — การย้ายกลุ่มคนที่ตั้งใจแยกไว้เป็นการ
 * ทำลายการตั้งค่าของคนอื่น ซึ่งกู้กลับยากกว่าการกดเพิ่มทีละคนมาก
 */
export async function assignUnassignedToCheckinPolicyAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);

  const groupId = String(formData.get("policy_group_id") ?? "");
  if (!groupId) throw new Error("กรุณาเลือกกลุ่มนโยบาย");

  try {
    const [employments, memberships] = await Promise.all([
      wfFetch<Paged<{ id: string; terminated_on: string | null }>>("/employments"),
      wfFetch<{ items: { employment_id: string }[] }>("/attendance-policy-group-members"),
    ]);

    const assigned = new Set(memberships.items.map((m) => m.employment_id));
    const targets = employments.items.filter(
      (e) => e.terminated_on === null && !assigned.has(e.id)
    );

    // ยิงทีละคนตามลำดับ ไม่ขนานกัน — workforce ใช้ pool ขนาดเล็ก (max 10)
    // ยิงพร้อมกัน 300 คำขอจะกิน connection จนหน้าอื่นของโมดูลบุคคลค้างตาม
    for (const employment of targets) {
      await wfFetch(`/attendance-policy-groups/${groupId}/members`, {
        method: "POST",
        body: {
          employment_id: employment.id,
          effective_from: todayIso(),
          effective_to: null,
          supersede_current: true,
        },
      });
    }
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/attendance");
}

/* ═══════════════ ลงเวลาแบบ manual (ต้อง 2 ผู้จัดการอนุมัติ) ═══════════════ */

/**
 * ต่อวันที่ (`YYYY-MM-DD`) กับเวลา (`HH:mm` จาก input type="time") เป็น ISO
 * ที่มีโซนเวลากำกับชัดเจน (+07:00 = เวลาไทย) แทนที่จะพึ่ง TZ ของเครื่องที่รัน
 *
 * เครื่อง dev ไม่ได้ตั้ง TZ=Asia/Bangkok เหมือน production เสมอไป (ดู
 * modules/hr/lib/date.ts) — `new Date("2026-08-03 10:00")` แปลผลต่างกันไป
 * ตามเครื่อง ในขณะที่ต่อ offset เองแบบนี้ได้ค่าเดียวกันทุกที่ที่รันโค้ดนี้
 */
function bangkokIso(dateStr: string, timeStr: string): string {
  return `${dateStr}T${timeStr}:00+07:00`;
}

/**
 * วันที่จาก <input type="date"> ที่คนพิมพ์ปี พ.ศ. ลงไป ("2569-09-27") — เบราว์เซอร์รับเป็น ค.ศ. 2569
 * คำขอเลยไปลงวันในอีก 543 ปี ไม่มีผลกับวันจริงเลย (เจอจริง: ขอแก้เวลา 27–28 ก.ย. อนุมัติครบแล้ว
 * แต่ยังโดนหักมาสาย หน้ารายการขึ้น "27 ก.ย. 3112") ⇒ ปีเกิน 2400 = พ.ศ. แปลงกลับเป็น ค.ศ.
 */
function normalizeWorkDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return value;
  const year = Number(m[1]);
  return year >= 2400 ? `${year - 543}-${m[2]}-${m[3]}` : value;
}

export async function requestManualAttendanceAction(formData: FormData) {
  const session = await guard(HR_PERMS.access);

  // ไม่มีสิทธิ์จัดการ = ยื่นได้เฉพาะเวลาของตัวเอง ไม่เชื่อ employment_id จากฟอร์ม
  // (workforce API บังคับกติกาเดียวกันอีกชั้น)
  let employmentId = String(formData.get("employment_id") ?? "");
  if (!hasPermission(session, HR_PERMS.employeeManage)) {
    let me: Me;
    try {
      me = await wfFetch<Me>("/me");
    } catch (error) {
      throw new Error(toMessage(error));
    }
    if (me.employment_id === null) {
      throw new Error("บัญชีนี้ยังไม่ได้ผูกกับทะเบียนพนักงาน — แจ้งฝ่ายบุคคลก่อนยื่นคำขอแก้เวลา");
    }
    employmentId = me.employment_id;
  }
  const workDate = normalizeWorkDate(String(formData.get("work_date") ?? ""));
  const time = String(formData.get("time") ?? "");
  const intent = String(formData.get("event_intent") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();

  if (!employmentId) throw new Error("กรุณาเลือกพนักงาน");
  if (!workDate) throw new Error("กรุณาเลือกวันที่");
  const todayTh = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  if (workDate > todayTh) throw new Error("ขอแก้เวลาล่วงหน้าไม่ได้ — เลือกวันที่ผ่านมาแล้วหรือวันนี้");
  if (!time) throw new Error("กรุณาเลือกเวลา");
  if (intent !== "CLOCK_IN" && intent !== "CLOCK_OUT") throw new Error("กรุณาเลือกประเภทเวลา");
  if (!reason) throw new Error("กรุณาระบุเหตุผล — ใช้เป็นหลักฐานประกอบตอนตรวจสอบภายหลัง");

  let correction: { id?: string } | null = null;
  try {
    correction = await wfFetch<{ id?: string }>("/attendance-correction-requests", {
      method: "POST",
      body: {
        employment_id: employmentId,
        work_date: workDate,
        adjustment_type: "ADD_PUNCH",
        event_intent: intent,
        punch_at: bangkokIso(workDate, time),
        reason,
      },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }

  // ต้องมีคนอนุมัติ 2 รอบ (คนละคนกับผู้ขอ) ก่อนมีผลจริง (ดูคอมเมนต์
  // approveAttendanceCorrectionAction ด้านล่าง) — แจ้งให้รู้ว่ามีคำขอใหม่รอ
  void notifyApprovers(session.orgId, "workforce.attendance.correct.approve", session.userId, {
    title: "มีคำขอแก้ไขเวลาเข้า-ออกงานใหม่รออนุมัติ",
    body: reason || undefined,
    type: "hr_attendance_correction_submitted",
    ...(correction?.id ? { referenceId: correction.id } : {}),
  });

  revalidatePath("/hr");
}

/**
 * กดครั้งแรก = บันทึกว่า "ผู้จัดการคนที่ 1 เห็นด้วยแล้ว" ยังไม่มีผลจริง
 * กดครั้งที่สองโดย**คนละคน**กับคนแรกและคนละคนกับผู้ขอ = มีผลจริงทันที
 * ปุ่มเดียวกันทั้งสองครั้ง — workforce API เป็นคนตัดสินว่าตอนนี้เป็นรอบไหน
 */
export async function approveAttendanceCorrectionAction(formData: FormData) {
  const session = await guard(HR_PERMS.employeeManage);

  const adjustmentId = String(formData.get("adjustment_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!adjustmentId) throw new Error("ไม่พบคำขอ");
  if (!reason) throw new Error("กรุณาระบุเหตุผลที่อนุมัติ");

  let approved: { status?: string } | null = null;
  try {
    approved = await wfFetch<{ status?: string }>(`/attendance-correction-requests/${adjustmentId}/approve`, {
      method: "POST",
      body: { reason },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  // ต้องอนุมัติ 2 คน: คนแรกกดแล้ว = ของเขาหายจากกระดิ่ง (ยังต้องมีคนที่ 2 — ของคนอื่นยังอยู่)
  // ครบแล้ว (APPROVED) = ไม่มีอะไรให้ใครทำ เอาออกจากทุกคน
  void clearApprovalNotifications(
    session.orgId,
    "hr_attendance_correction_submitted",
    adjustmentId,
    approved?.status === "APPROVED" ? undefined : session.userId
  );
  if (approved?.status === "APPROVED") refreshAttendanceScores();
  void notifyRequester(session.orgId, "correction", { id: adjustmentId }, session.userId, "APPROVED", { reason });
  revalidatePath("/hr");
}

export async function rejectAttendanceCorrectionAction(formData: FormData) {
  const session = await guard(HR_PERMS.employeeManage);

  const adjustmentId = String(formData.get("adjustment_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!adjustmentId) throw new Error("ไม่พบคำขอ");
  if (!reason) throw new Error("กรุณาระบุเหตุผลที่ปฏิเสธ");

  try {
    await wfFetch(`/attendance-correction-requests/${adjustmentId}/reject`, {
      method: "POST",
      body: { reason },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  void clearApprovalNotifications(session.orgId, "hr_attendance_correction_submitted", adjustmentId);
  void notifyRequester(session.orgId, "correction", { id: adjustmentId }, session.userId, "REJECTED", { reason });
  revalidatePath("/hr");
}

/* ═══════════════════ OT จากเวลาสแกน ═══════════════════ */

/**
 * อนุมัติ/ไม่อนุมัติ OT ที่ระบบตรวจพบจากเวลาสแกน — decision มาจาก hidden input
 * ของแต่ละ <form> ไม่ใช่ formAction/value ของปุ่ม (ปุ่มกินค่าตัวเองจนฟอร์มพังเงียบ)
 */
export async function decideOvertimeAction(formData: FormData) {
  const ceo = await ceoTitle();
  const session = await guard(HR_PERMS.employeeManage);
  // เฉพาะคนที่อนุมัติ OT ในเบิกจ่าย & OT ได้ (พี่เซี้ย + CEO) — ผู้ใช้ 8/11/2569
  if (!hasPermission(session, REQ_PERMS.approve) && !hasPermission(session, REQ_PERMS.approveCeo)) {
    throw new Error(`อนุมัติ OT ได้เฉพาะ HR / ${ceo} ที่อนุมัติ OT ในเบิกจ่าย & OT`);
  }

  const employmentId = String(formData.get("employment_id") ?? "");
  const workDate = String(formData.get("work_date") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const minutesRaw = String(formData.get("approved_minutes") ?? "").trim();

  if (!employmentId || !workDate) throw new Error("ไม่พบรายการ OT");
  if (decision !== "APPROVE" && decision !== "REJECT") throw new Error("ไม่พบผลการตัดสิน");
  if (!reason) {
    throw new Error(decision === "APPROVE" ? "กรุณาระบุเหตุผลที่อนุมัติ" : "กรุณาระบุเหตุผลที่ไม่อนุมัติ");
  }

  let approvedMinutes: number | null = null;
  if (decision === "APPROVE" && minutesRaw) {
    const n = Number(minutesRaw);
    if (!Number.isInteger(n) || n < 1) throw new Error("จำนวนนาทีที่อนุมัติไม่ถูกต้อง");
    approvedMinutes = n;
  }

  let decided: { id: string; status: string; ot_category: string; approved_minutes: number };
  try {
    decided = await wfFetch("/overtime-requests:decide", {
      method: "POST",
      body: {
        employment_id: employmentId,
        work_date: workDate,
        decision,
        approved_minutes: approvedMinutes,
        reason,
      },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  // อนุมัติแล้ว → ใบ OT ในเบิกจ่าย & OT สร้างให้เอง (คิดเงิน/ส่งเข้าเงินเดือนที่นั่น) — พลาดก็ไม่ล้มการอนุมัติที่สำเร็จไปแล้ว
  if (decided?.status === "FINAL_APPROVED") {
    await createOtFromHrApproval(session, {
      overtimeRequestId: decided.id,
      employmentId,
      workDate,
      category: decided.ot_category,
      approvedMinutes: decided.approved_minutes,
    })
      // ข้ามเงียบ ๆ เคยทำให้ไม่มีใครรู้ว่าใบไม่ถูกสร้าง (16/11/2569 GL-011) — log ไว้ + มีปุ่ม "สร้างใบ OT อีกครั้ง" ในรายการตัดสินแล้ว
      .then((r) => { if ("skipped" in r) console.warn("[hr] auto OT request skipped", decided.id, r.skipped); })
      .catch((error: unknown) => console.error("[hr] auto OT request failed", error));
    revalidatePath("/requests");
  }
  void notifyRequester(
    session.orgId,
    "overtime",
    { employmentId, workDate },
    session.userId,
    decision === "APPROVE" ? "APPROVED" : "REJECTED",
    { reason, approvedMinutes }
  );
  revalidatePath("/hr");
}

/**
 * ลงเวลาครั้งนี้มาจากไหน (พิกัด/จุดเช็คอิน/เครื่องสแกน) — กดไอคอนช่องทางในรายชื่อวันนี้
 * workforce ตรวจสิทธิ์ attendance.read.all + บันทึก audit เอง ชั้นนี้แค่ส่งต่อและแปล error
 */
export async function getTimeEventOriginAction(
  eventId: string,
): Promise<{ origin?: TimeEventOrigin; error?: string }> {
  await requireOrg();
  try {
    return { origin: await wfFetch<TimeEventOrigin>(`/time-events/${encodeURIComponent(eventId)}/origin`) };
  } catch (error) {
    if (error instanceof WorkforceError && error.status === 403) {
      return { error: "บัญชีนี้ไม่มีสิทธิ์ดูการลงเวลาของทั้งบริษัท" };
    }
    return { error: toMessage(error) };
  }
}

/* ═══════════════════ เครื่องสแกน ═══════════════════ */

export async function createDeviceAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const companyId = String(formData.get("company_id") ?? "");
  const deviceCode = String(formData.get("device_code") ?? "").trim();

  if (!companyId) throw new Error("ยังไม่มีบริษัทในระบบ workforce");
  if (!deviceCode) throw new Error("กรุณากรอกรหัสเครื่อง");

  try {
    await wfFetch("/devices", {
      method: "POST",
      body: {
        company_id: companyId,
        device_code: deviceCode,
        name: String(formData.get("name") ?? "").trim(),
        device_type: String(formData.get("device_type") ?? "FINGERPRINT_TERMINAL"),
        time_zone: "Asia/Bangkok",
      },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/devices");
}

/**
 * ผลของการออกโทเคนผูกเครื่อง
 *
 * ต้องส่ง token กลับไปแสดงบนหน้าจอ ไม่ใช่ throw/void แบบ action ตัวอื่น —
 * เพราะ **เซิร์ฟเวอร์เก็บแค่ hash** (`hashActivationToken`) ค่าจริงมีอยู่ครั้งเดียว
 * ตอนตอบกลับ ถ้าไม่แสดงตรงนี้ก็ไม่มีทางรู้ค่าอีกเลย ต้องออกใบใหม่
 */
export interface IssueTokenState {
  token?: string;
  expiresAt?: string;
  error?: string;
}

export async function issueDeviceTokenAction(
  _prev: IssueTokenState,
  formData: FormData,
): Promise<IssueTokenState> {
  try {
    await guard(HR_PERMS.settingManage);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้" };
  }

  const deviceId = String(formData.get("deviceId") ?? "");
  if (!deviceId) return { error: "ไม่พบเครื่อง" };

  try {
    const result = await wfFetch<{ activation_token: string; expires_at: string }>(
      `/devices/${deviceId}/activation-tokens`,
      { method: "POST" },
    );
    // ไม่ revalidate — ไม่มีคอลัมน์ไหนบนตารางเปลี่ยนจนกว่าเครื่องจะ activate สำเร็จ
    // และการ refresh จะล้าง token ที่เพิ่งแสดงทิ้งไปทั้งที่ผู้ใช้ยังไม่ได้คัดลอก
    return { token: result.activation_token, expiresAt: result.expires_at };
  } catch (error) {
    return { error: toMessage(error) };
  }
}

/**
 * ผลของการสั่งลงทะเบียนลายนิ้วมือ
 *
 * ต้องคืนเป็นค่า ไม่ใช่ throw — คำสั่งนี้ "สั่งแล้วยังไม่จบ" ผู้ใช้ต้องเดินไป
 * วางนิ้วที่เครื่องต่อ ถ้าไม่บอกบนหน้าจอว่าสั่งสำเร็จและต้องทำอะไรต่อ
 * จะไม่มีทางรู้เลยว่ากดติดหรือไม่ (เหมือนปัญหาปุ่มออกโทเคนเดิม)
 */
export interface EnrollState {
  ok?: boolean;
  slot?: number;
  error?: string;
  /** คนงานที่ยังไม่ได้ยินยอมให้เก็บลายนิ้วมือ — หน้าจอแสดงช่องยืนยัน */
  needConsent?: string;
}

export async function requestEnrollmentAction(
  _prev: EnrollState,
  formData: FormData,
): Promise<EnrollState> {
  try {
    await guard(HR_PERMS.settingManage);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้" };
  }

  const employmentId = String(formData.get("employment_id") ?? "");
  const deviceId = String(formData.get("device_id") ?? "");

  if (!employmentId) return { error: "กรุณาเลือกพนักงาน" };
  if (!deviceId) return { error: "กรุณาเลือกเครื่องสแกน" };

  // คนงานรายวันต้องยินยอมก่อนลงนิ้วครั้งแรก (23/12/2569) · พนักงานประจำขั้นตอนเดิม
  const { orgId, userId } = await requireOrg();
  if (await needsFingerConsent(orgId, employmentId)) {
    if (formData.get("consent_for") !== employmentId) {
      return { needConsent: employmentId, error: "คนนี้เป็นคนงานรายวัน อธิบายให้คนงานฟังแล้วติ๊กยืนยันการยินยอมก่อน" };
    }
    await recordFingerConsent(orgId, userId, employmentId);
  }

  /*
   * slot ถูกจัดโดย server (ตามความจุจริงที่เซนเซอร์รายงาน + slot ที่ถูกจองทุกสถานะ)
   * เดิมหน้าเว็บนับเองและตัดที่ 1000 ซึ่งผิดกับเซนเซอร์ AS608 ที่จุแค่ ~162 และชนกันได้เมื่อสั่งพร้อมกัน
   */
  let slot: number;
  try {
    const created = await wfFetch<{ template_slot: number }>("/biometric-enrollments", {
      method: "POST",
      body: {
        employment_id: employmentId,
        device_id: deviceId,
        finger_position: orNull(formData.get("finger_position")),
        ttl_seconds: 600,
      },
    });
    slot = created.template_slot;
  } catch (error) {
    return { error: toMessage(error) };
  }

  revalidatePath("/hr/settings/devices");
  return { ok: true, slot };
}

/**
 * ลบลายนิ้วมือของพนักงานออกจากทุกเครื่อง
 *
 * workforce ไม่มี endpoint ลบทีละ enrollment — ลบเป็นรายคนเสมอ (spec §6.2)
 * เพราะการปล่อยให้เหลือนิ้วค้างอยู่เครื่องใดเครื่องหนึ่งหลังคนลาออก
 * คือช่องให้ลงเวลาแทนกันได้
 */
export async function deleteEnrollmentsAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const employmentId = String(formData.get("employmentId") ?? "");
  const reason =
    String(formData.get("reason") ?? "").trim() || "ลบจากหน้าเครื่องสแกนของ Smartboss";
  if (!employmentId) throw new Error("ไม่พบพนักงาน");

  try {
    await wfFetch(`/employments/${employmentId}/biometric-enrollments:delete`, {
      method: "POST",
      body: { reason },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/devices");
}

export async function revokeDeviceAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const deviceId = String(formData.get("deviceId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim() || "revoked from Smartboss";
  if (!deviceId) throw new Error("ไม่พบเครื่อง");

  try {
    await wfFetch(`/devices/${deviceId}/revoke`, {
      method: "POST",
      body: { reason },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/devices");
}


/* ═══════════════════ Fingerprint central sync (migration 0027) ═══════════════════ */

function formInt(formData: FormData, key: string): number | undefined {
  const raw = String(formData.get(key) ?? "").trim();
  if (raw === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.trunc(value) : undefined;
}

/**
 * ตั้งค่าการเก็บ template กลาง — เปิดใช้ต้องติ๊กยืนยัน PDPA ทุกครั้ง (server บังคับซ้ำที่ DB CHECK)
 * ค่ากฎธุรกิจทั้งหมด (retention, retry, offline) เป็น setting รายบริษัท ไม่ใช่ค่าตายตัวในโค้ด
 */
export async function updateBiometricSettingsAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const companyId = String(formData.get("company_id") ?? "");
  if (!companyId) throw new Error("ไม่พบบริษัท");

  const enable = formData.get("central_storage_enabled") === "on";
  const body: Record<string, unknown> = {
    company_id: companyId,
    central_storage_enabled: enable,
    auto_delete_on_termination: formData.get("auto_delete_on_termination") === "on",
    default_access_mode: String(formData.get("default_access_mode") ?? "ALL_DEVICES"),
  };
  if (enable) {
    body.pdpa_approved = formData.get("pdpa_approved") === "on";
    body.pdpa_approval_note = String(formData.get("pdpa_approval_note") ?? "").trim();
  }
  for (const key of [
    "retention_days_after_termination",
    "retry_max_attempts",
    "retry_backoff_seconds",
    "offline_after_seconds",
    "sync_command_ttl_seconds",
    "deletion_command_ttl_hours",
  ]) {
    const value = formInt(formData, key);
    if (value !== undefined) body[key] = value;
  }

  try {
    await wfFetch("/biometric-sync/settings", { method: "PATCH", body });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/devices");
}

/** Sync All / Sync เครื่องเดียว / Retry Failed — ไม่ส่ง device_id = ทุกเครื่องของบริษัท */
export async function resyncBiometricAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const deviceId = String(formData.get("deviceId") ?? "");
  const employmentId = String(formData.get("employmentId") ?? "");
  try {
    await wfFetch("/biometric-sync/resync", {
      method: "POST",
      body: {
        ...(deviceId ? { device_id: deviceId } : {}),
        ...(employmentId ? { employment_id: employmentId } : {}),
      },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/devices");
  if (employmentId) revalidatePath(`/hr/employees/${employmentId}`);
}

export async function retryBiometricJobAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const jobId = String(formData.get("jobId") ?? "");
  if (!jobId) throw new Error("ไม่พบงาน sync");
  try {
    await wfFetch(`/biometric-sync/jobs/${jobId}:retry`, { method: "POST" });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/devices");
}

/** สิทธิ์ใช้เครื่องรายพนักงาน: ทุกเครื่อง หรือเลือกเฉพาะบางเครื่อง/สาขา */
export async function saveBiometricAccessAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const employmentId = String(formData.get("employmentId") ?? "");
  if (!employmentId) throw new Error("ไม่พบพนักงาน");
  const mode = String(formData.get("mode") ?? "ALL_DEVICES");
  const deviceIds = formData.getAll("device_ids").map(String).filter(Boolean);
  if (mode === "SELECTED" && deviceIds.length === 0) {
    throw new Error("เลือกอย่างน้อย 1 เครื่อง หรือเปลี่ยนเป็น “ทุกเครื่อง”");
  }
  try {
    await wfFetch(`/employments/${employmentId}/biometric-access`, {
      method: "PATCH",
      body: { mode, device_ids: mode === "SELECTED" ? deviceIds : [] },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath(`/hr/employees/${employmentId}`);
  revalidatePath("/hr/settings/devices");
}

/** นำเข้าลายนิ้วที่ลงทะเบียนไว้เดิมเข้าตู้กลาง (ไม่ต้องสแกนใหม่) — confirm=false คือแค่นับ (dry run) */
export interface ImportState {
  candidates?: number;
  commands?: number;
  dryRun?: boolean;
  error?: string;
}

export async function importExistingBiometricAction(
  _prev: ImportState,
  formData: FormData,
): Promise<ImportState> {
  try {
    await guard(HR_PERMS.settingManage);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้" };
  }
  const deviceId = String(formData.get("deviceId") ?? "");
  const confirm = formData.get("confirm") === "yes";
  if (!deviceId) return { error: "ไม่พบเครื่อง" };
  try {
    const result = await wfFetch<{ candidates: number; commands_created: number; dry_run: boolean }>(
      `/devices/${deviceId}/biometric-import`,
      { method: "POST", body: { confirm } },
    );
    if (!result.dry_run) revalidatePath("/hr/settings/devices");
    return { candidates: result.candidates, commands: result.commands_created, dryRun: result.dry_run };
  } catch (error) {
    return { error: toMessage(error) };
  }
}

/** ล้าง slot กำพร้า (มีบนเซนเซอร์แต่ server ไม่รู้จัก) — ลบจริงบนเครื่อง ต้องมีเหตุผล */
export async function clearOrphanSlotAction(formData: FormData) {
  await guard(HR_PERMS.settingManage);
  const deviceId = String(formData.get("deviceId") ?? "");
  const slot = formInt(formData, "slot");
  if (!deviceId || slot === undefined) throw new Error("ข้อมูลไม่ครบ");
  try {
    await wfFetch(`/devices/${deviceId}/biometric-orphans:clear`, {
      method: "POST",
      body: { template_slot: slot, reason: "ล้าง slot กำพร้าจากหน้าเครื่องสแกนของ Smartboss" },
    });
  } catch (error) {
    throw new Error(toMessage(error));
  }
  revalidatePath("/hr/settings/devices");
}


/**
 * สร้างใบ OT ใน เบิกจ่าย & OT ให้ OT ที่อนุมัติแล้วแต่ยังไม่มีใบ (ตอนอนุมัติสร้างไม่สำเร็จ) — ผู้ใช้ 16/11/2569
 * อ่านรายการจาก workforce เอง ไม่เชื่อนาที/ประเภทจากหน้าจอ · คืนข้อความให้ขึ้นบนจอ ไม่เงียบ
 */
export async function retryOtSlipAction(overtimeRequestId: string, workDate: string): Promise<{ ok: boolean; message: string }> {
  const session = await guard(HR_PERMS.employeeManage);
  if (!hasPermission(session, REQ_PERMS.approve) && !hasPermission(session, REQ_PERMS.approveCeo)) {
    return { ok: false, message: "ไม่มีสิทธิ์อนุมัติ OT" };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return { ok: false, message: "วันที่ไม่ถูกต้อง" };
  const list = await wfTry<{ items: { id: string; employment_id: string; work_date: string; ot_category: string; approved_minutes: number; status: string }[] }>(
    `/overtime-requests?from=${workDate}&to=${workDate}`,
  );
  const row = list?.items.find((r) => r.id === overtimeRequestId);
  if (!row || row.status !== "FINAL_APPROVED") return { ok: false, message: "ไม่พบ OT ที่อนุมัติแล้วรายการนี้" };
  try {
    const result = await createOtFromHrApproval(session, {
      overtimeRequestId: row.id,
      employmentId: row.employment_id,
      workDate: row.work_date.slice(0, 10),
      category: row.ot_category,
      approvedMinutes: row.approved_minutes,
    });
    revalidatePath("/hr");
    revalidatePath("/requests");
    if ("skipped" in result) return { ok: false, message: `ไม่ได้สร้าง: ${result.skipped}` };
    return { ok: true, message: `สร้างใบ ${result.created.join(", ")} แล้ว` };
  } catch (error) {
    console.error("[hr] retry OT request failed", overtimeRequestId, error);
    return { ok: false, message: `สร้างไม่สำเร็จ: ${error instanceof Error ? error.message : String(error)}` };
  }
}
