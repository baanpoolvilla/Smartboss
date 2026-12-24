import "server-only";
import { prisma } from "@smartboss/database";

/**
 * สถานะเริ่มต้นใช้งานของบริษัท (Organization.onboarding — JSON) · เพิ่ม 23/12/2569: work / joins / clock / checked
 * เขียนทีละส่วนด้วย jsonb ในคำสั่งเดียว — พนักงานหลายคนเข้าร่วมพร้อมกันได้ ไม่เขียนทับกัน
 */
export interface WorkSetup {
  siteId?: string;
  shiftId?: string;
  restShiftId?: string | null;
  start?: string;
  end?: string;
  /** วันหยุดประจำสัปดาห์ 0 = อาทิตย์ … 6 = เสาร์ · ว่าง = แต่ละคนหยุดไม่ตรงกัน */
  daysOff?: number[];
  /** ตั้งครบทุกส่วนแล้ว (บันทึกค้างกลางทาง = ยังไม่ขึ้นว่าเสร็จ กดบันทึกซ้ำได้) */
  done?: boolean;
}

/** ที่พนักงานกรอกเองตอนเข้าร่วม — ใช้ขึ้นทะเบียน ถ้าระบบบุคคลล่มตอนนั้น ยังขึ้นทะเบียนทีหลังได้ */
export interface JoinDetail {
  firstName: string;
  lastName: string;
  hiredOn: string;
}

export interface OnboardingState {
  dismissed?: boolean;
  modules?: Record<string, boolean>;
  work?: WorkSetup;
  joins?: Record<string, JoinDetail>;
  /** ตอบไว้ว่าต้องลงเวลาไหม (เจ้าของ/Boss) */
  clock?: Record<string, boolean>;
  /** ตรวจรายชื่อแล้ว — userId */
  checked?: Record<string, boolean>;
  /** เตือนใกล้หมดช่วงใช้ฟรีไปถึงขั้นไหนแล้ว (lib/billing/trial-remind.ts) */
  trialSent?: { end: string; stage: number };
}

/** รวมค่าเข้าไปในส่วนเดียว (ค่าเดิมส่วนอื่นอยู่ครบ) */
export async function mergeOnboarding<K extends "modules" | "work" | "joins" | "clock" | "checked">(
  orgId: string,
  key: K,
  value: Partial<NonNullable<OnboardingState[K]>>,
): Promise<void> {
  const json = JSON.stringify(value);
  await prisma.$executeRaw`
    UPDATE core.organizations
       SET onboarding = jsonb_set(
             CASE WHEN jsonb_typeof(onboarding) = 'object' THEN onboarding ELSE '{}'::jsonb END,
             ARRAY[${key}::text],
             CASE WHEN jsonb_typeof(onboarding -> ${key}::text) = 'object' THEN onboarding -> ${key}::text ELSE '{}'::jsonb END || ${json}::jsonb)
     WHERE id = ${orgId}`;
}

export async function setOnboardingDismissed(orgId: string, dismissed: boolean): Promise<void> {
  await prisma.$executeRaw`
    UPDATE core.organizations
       SET onboarding = CASE WHEN jsonb_typeof(onboarding) = 'object' THEN onboarding ELSE '{}'::jsonb END
                        || jsonb_build_object('dismissed', ${dismissed}::boolean)
     WHERE id = ${orgId}`;
}

/** จองขั้นเตือนก่อนส่ง — คำสั่งเดียว รันซ้อนกันส่งได้ครั้งเดียว · true = ขั้นนี้ยังไม่เคยส่ง (วันหมดเปลี่ยน = เริ่มนับใหม่) */
export async function claimTrialStage(orgId: string, end: string, stage: number): Promise<boolean> {
  const n = await prisma.$executeRaw`
    UPDATE core.organizations
       SET onboarding = CASE WHEN jsonb_typeof(onboarding) = 'object' THEN onboarding ELSE '{}'::jsonb END
                        || jsonb_build_object('trialSent', jsonb_build_object('end', ${end}::text, 'stage', ${stage}::int))
     WHERE id = ${orgId}
       AND NOT COALESCE(onboarding -> 'trialSent' ->> 'end' = ${end}::text AND (onboarding -> 'trialSent' ->> 'stage')::int <= ${stage}::int, false)`;
  return n > 0;
}

/** บริษัทที่สมัครเองผ่านหน้าเว็บเท่านั้น — บริษัทเดิมทั้งหมดได้ null และทำงานเหมือนเดิม */
export async function selfSignupState(orgId: string): Promise<{ state: OnboardingState; ownerUserId: string | null; businessType: string | null } | null> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { signupSource: true, onboarding: true, ownerUserId: true, businessType: true },
  });
  if (org?.signupSource !== "self") return null;
  return { state: (org.onboarding ?? {}) as OnboardingState, ownerUserId: org.ownerUserId, businessType: org.businessType };
}
