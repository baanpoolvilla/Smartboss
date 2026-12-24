import { billingConfig, billingPrice, cardEnabled } from "./rules";

/**
 * สิทธิ์ใช้งานตามสถานะค่าบริการ — ช่วงทดลองเปิดบางโมดูล หมดทดลองไม่จ่ายล็อกทั้งหมด (TOR แถว 21)
 * ปิดอยู่เป็นค่าเริ่มต้น (BILLING_ENFORCE) · ใช้กับบริษัทที่สมัครเองเท่านั้น · ฟังก์ชันล้วน ทดสอบได้
 */
type Env = Record<string, string | undefined>;

export interface TrialGroup {
  code: string;
  name: string;
  /** เส้นทางหน้าเว็บของโมดูลนี้ (ตรงทั้ง segment: "/hr" ตรง "/hr" และ "/hr/x" แต่ไม่ตรง "/hrx") */
  prefixes: string[];
  /** รหัสการ์ดโมดูลบนหน้าแรกที่ล็อกพร้อมกัน */
  tiles: string[];
}

/** กลุ่มที่เลือกเปิดให้ทดลองได้ (โมดูลที่ลูกค้าสมัครเองได้ตอนสมัคร) */
export const TRIAL_GROUPS: TrialGroup[] = [
  { code: "report_task", name: "งาน / Task และรายงาน", prefixes: ["/report-task", "/chat-report"], tiles: ["report_task", "chat_report", "projects"] },
  { code: "hr", name: "ระบบบุคคล (รวมเงินเดือน เบิกจ่าย คนงานรายวัน)", prefixes: ["/hr", "/salary", "/requests", "/daily-workers", "/clock"], tiles: ["hr", "daily_worker"] },
  { code: "maintenance", name: "แจ้งซ่อมบำรุง", prefixes: ["/maintenance"], tiles: ["maintenance"] },
  { code: "chat", name: "แชทองค์กร", prefixes: ["/chat"], tiles: ["chat"] },
  { code: "company_files", name: "ไฟล์บริษัท", prefixes: ["/company-files"], tiles: ["company_files"] },
];

/** เปิดได้เสมอแม้หมดอายุ: จ่ายเงินและบัญชีของตัวเอง (ออกจากระบบ/เปลี่ยนรหัสผ่าน) */
export const EXPIRED_OPEN = ["/billing", "/account"];

export const inPrefix = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);
export const groupOfPath = (path: string) => TRIAL_GROUPS.find((g) => g.prefixes.some((p) => inPrefix(path, p))) ?? null;

/** เปิดบังคับเมื่อสวิตช์เปิด และมีราคา + ช่องทางจ่ายพร้อมแล้ว (ไม่ล็อกคนที่ไม่มีทางจ่าย) */
export function enforceEnabled(env: Env = process.env): boolean {
  return env.BILLING_ENFORCE === "1" && billingPrice(env) > 0 && (billingConfig(env) !== null || cardEnabled(env));
}

/** โมดูลที่เปิดให้ทดลอง — null = ทุกโมดูล (ไม่ได้ตั้ง) · "-" = ไม่เปิดเลย */
export function trialModules(env: Env = process.env): Set<string> | null {
  const raw = env.TRIAL_MODULES?.trim();
  if (!raw) return null;
  if (raw === "-") return new Set();
  const valid = new Set(TRIAL_GROUPS.map((g) => g.code));
  return new Set(raw.split(",").map((x) => x.trim()).filter((x) => valid.has(x)));
}

/** หมดช่วงใช้ฟรีแล้วยังใช้ต่อได้อีกกี่วันก่อนล็อก (ผู้ใช้ 23/12/2569) — เฉพาะบริษัทที่ยังไม่เคยจ่าย */
export const GRACE_DAYS = 3;
const DAY = 86_400_000;
/** เหลืออีกกี่วัน (ปัดขึ้น) — การ์ดหน้าหลัก กระดิ่ง และอีเมลใช้ตัวนี้ตัวเดียว */
export const daysUntil = (d: Date, now = new Date()) => Math.max(0, Math.ceil((d.getTime() - now.getTime()) / DAY));
export const graceEndsAt = (trialEndsAt: Date) => new Date(trialEndsAt.getTime() + GRACE_DAYS * DAY);

export type Phase = "exempt" | "paid" | "trial" | "grace" | "expired";

export interface Entitlement {
  phase: Exclude<Phase, "exempt">;
  /** กลุ่มที่ล็อกอยู่ (ช่วงทดลอง) หรือทุกกลุ่ม (หมดอายุ) */
  locked: { code: string; name: string; prefixes: string[]; tiles: string[] }[];
  daysLeft: number | null;
}

export function entitlementOf(a: {
  signupSource: string | null;
  trialEndsAt: Date | null;
  paidUntil: Date | null;
  now?: Date;
  enforce: boolean;
  trial: Set<string> | null;
}): Entitlement | null {
  const now = a.now ?? new Date();
  if (!a.enforce || a.signupSource !== "self") return null;
  const left = (d: Date) => daysUntil(d, now);
  const trialLocked = TRIAL_GROUPS.filter((g) => a.trial !== null && !a.trial.has(g.code));
  if (a.paidUntil && a.paidUntil > now) return { phase: "paid", locked: [], daysLeft: left(a.paidUntil) };
  if (a.trialEndsAt && a.trialEndsAt > now) {
    return { phase: "trial", locked: trialLocked, daysLeft: left(a.trialEndsAt) };
  }
  if (a.trialEndsAt && !a.paidUntil && graceEndsAt(a.trialEndsAt) > now) return { phase: "grace", locked: trialLocked, daysLeft: left(graceEndsAt(a.trialEndsAt)) };
  return { phase: "expired", locked: TRIAL_GROUPS, daysLeft: 0 };
}

/** หน้านี้ถูกล็อกไหม · "expired" = ล็อกทั้งหมดยกเว้นหน้าจ่ายเงิน · ชื่อกลุ่ม = โมดูลที่ล็อกในช่วงทดลอง */
export function lockFor(e: Entitlement | null, path: string): { kind: "expired" } | { kind: "module"; name: string } | null {
  if (!e) return null;
  if (e.phase === "expired") return EXPIRED_OPEN.some((p) => inPrefix(path, p)) ? null : { kind: "expired" };
  const g = groupOfPath(path);
  const locked = g && e.locked.find((x) => x.code === g.code);
  return locked ? { kind: "module", name: locked.name } : null;
}
