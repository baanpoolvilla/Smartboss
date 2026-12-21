import "server-only";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { rateLog } from "@/modules/salary/lib/rate-save";
import { redirect } from "next/navigation";
import { salaryAccess } from "@/modules/salary/lib/access";
import { cookies } from "next/headers";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n";

/**
 * ข้อมูลของหน้าเว็บ — หน้าเรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)
 * ทุกฟังก์ชันตรวจสิทธิ์เอง และคืน redirect/notFound ให้หน้าเว็บจัดการ
 */
type Params = Record<string, string | undefined>;

async function hr_clock(session: OrgSession, params: Params) {
  const en = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value) === "en";
  return { en };
}

async function hr_employeesImport(session: OrgSession, params: Params) {

  return {  };
}

async function hr_employees(session: OrgSession, params: Params) {
  const sp = params;
  // ค่าคอมรายคนเป็นตัวเงินรายคน — CEO + คนที่ CEO เลือก (เงินเดือน › ตั้งค่า) เท่านั้น
  const canManageCommission = (await salaryAccess(session)).canEdit;
  const canSeeCommission = canManageCommission;
  // ค่าคอมย้ายไปที่เดียว: ระบบบุคคล › การเงิน › ค่าคอม (/salary/commission) — ลิงก์/บุ๊กมาร์กเดิมพาไปที่ใหม่ (ผู้ใช้ 30/10/2569)
  if (sp.tab === "commission" && canSeeCommission) return { redirect: `/salary/commission${sp.month ? `?month=${encodeURIComponent(sp.month)}` : ""}` };
  return { canManageCommission };
}

async function hr_employeesId(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  // ค่าจ้าง/ค่าคอมรายคน: CEO + คนที่ CEO เลือกเท่านั้น (ผู้ใช้กำหนด 22/10/2569) — คนอื่นไม่เห็นแท็บค่าจ้างเลย
  const canManageSalary = (await salaryAccess(session)).canEdit;
  // ประวัติการตั้ง/แก้เงินเดือน (ใครแก้ เมื่อไหร่ จากเท่าไหร่เป็นเท่าไหร่) — ผู้ใช้ 26/11/2569
  const wageLog = canManageSalary && session.orgId ? await rateLog(session.orgId, id).catch(() => []) : [];
  return { canManageSalary, wageLog };
}

async function hr_settingsScoring(session: OrgSession, params: Params) {

  return {  };
}

export const hrLoaders = {
  "hr.settingsScoring": hr_settingsScoring,
  "hr.employeesId": hr_employeesId,
  "hr.employees": hr_employees,
  "hr.employeesImport": hr_employeesImport,
  "hr.clock": hr_clock,
};
