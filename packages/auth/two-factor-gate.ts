import { prisma } from "@smartboss/database";
import { SUPER_ADMIN_ROLE } from "./permissions";
import { platformRequiresTwoFactor } from "./two-factor-policy";

/**
 * "คนนี้ถูกบังคับให้เปิด 2 ชั้น แต่ยังไม่ได้เปิด" — ตัวตัดสินเดียวของฝั่งเซิร์ฟเวอร์ (TOR แถว 136)
 * getSession() เรียกทุกคำขอ และ proxy.ts เรียกผ่าน globalThis (instrumentation-node.ts เป็นคนวางให้)
 *
 * ไม่มีใครบังคับ = ไม่ query ผู้ใช้เลย · กติกาของบริษัทอ่านทีละบริษัททุก 10 วินาที
 * เก็บเฉพาะค่าที่อ่านเสร็จแล้ว ห้ามเก็บ Promise (เหตุผลที่ session.ts)
 */
export interface TwoFactorSubject {
  userId: string;
  orgId: string | null;
  roles: readonly string[];
  /** เปิดแล้วแน่ ๆ (อ่านมากับตัวผู้ใช้) — ไม่ต้องอ่านซ้ำ */
  enabled?: boolean;
}

const TTL_MS = 10_000;
type OrgRule = { at: number; roles: string[] };
// ใช้ร่วมกันทั้งโปรเซส — Next แยกชุดโค้ดของแต่ละเส้นทาง ตัวแปรในไฟล์จะมีหลายชุด
const g = globalThis as unknown as { __sbTwoFactorOrgs?: Map<string, OrgRule>; __sbTwoFactorOn?: Map<string, number> };
const orgs = (g.__sbTwoFactorOrgs ??= new Map());
const enabledSeen = (g.__sbTwoFactorOn ??= new Map());

// คำขอที่มาพร้อมกันตอนค่าที่จำไว้หมดอายุ รอคิวรีเดียวกัน — เอาออกทันทีที่อ่านเสร็จ
const reading = ((globalThis as unknown as { __sbTwoFactorReading?: Map<string, Promise<string[]>> }).__sbTwoFactorReading ??= new Map());

function companyRoles(orgId: string): Promise<string[]> {
  const hit = orgs.get(orgId);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.roles);
  let pending = reading.get(orgId);
  if (!pending) {
    pending = readCompanyRoles(orgId).finally(() => reading.delete(orgId));
    reading.set(orgId, pending);
  }
  return pending;
}

async function readCompanyRoles(orgId: string): Promise<string[]> {
  const now = Date.now();
  const hit = orgs.get(orgId);
  try {
    const row = await prisma.securitySetting.findUnique({ where: { orgId }, select: { twoFactorRoles: true } });
    const roles = row?.twoFactorRoles ?? [];
    orgs.set(orgId, { at: now, roles });
    return roles;
  } catch (err) {
    // ฐานข้อมูลสะดุด: ใช้ค่าล่าสุดที่รู้ ไม่รู้เลย = ไม่กันบริษัทที่ไม่ได้บังคับ
    console.error("[auth] อ่านกติกา 2 ชั้นของบริษัทไม่ได้:", err);
    return hit?.roles ?? [];
  }
}

async function requiredFor(who: TwoFactorSubject): Promise<boolean> {
  if (who.roles.includes(SUPER_ADMIN_ROLE) && platformRequiresTwoFactor()) return true;
  if (!who.orgId || who.roles.length === 0) return false;
  const roles = await companyRoles(who.orgId);
  return roles.some((r) => who.roles.includes(r));
}

/** อ่านสดเสมอเมื่อยังไม่รู้ว่าเปิดแล้ว — ตั้งเสร็จปุ๊บใช้งานต่อได้ทันที ไม่ต้องรอแคชหมดอายุ */
export async function mustSetupTwoFactor(who: TwoFactorSubject): Promise<boolean> {
  if (who.enabled || !(await requiredFor(who))) return false;
  const row = await prisma.user.findUnique({ where: { id: who.userId }, select: { totpEnabledAt: true } }).catch((err: unknown) => {
    console.error("[auth] อ่านสถานะ 2 ชั้นไม่ได้:", err);
    return null;
  });
  return !row?.totpEnabledAt;
}

/** สำหรับ proxy.ts: จำคนที่เปิดแล้ว 10 วินาที (คนที่เพิ่งปิด getSession ยังกันให้ภายใน 2 วินาที) */
export async function proxyTwoFactorBlocked(who: TwoFactorSubject): Promise<boolean> {
  const now = Date.now();
  if (now - (enabledSeen.get(who.userId) ?? 0) < TTL_MS) return false;
  if (!(await requiredFor(who))) return false;
  // บทบาทในบัตรผ่านเก่าได้ถึง 15 นาที — ก่อนกันจริงดูบทบาทปัจจุบันอีกครั้ง (เพิ่งถูกถอดบทบาทที่บังคับ = ไม่โดน)
  const row = await prisma.user.findUnique({ where: { id: who.userId }, select: { totpEnabledAt: true, roles: { select: { role: { select: { code: true } } } } } });
  if (!row?.totpEnabledAt) return requiredFor({ ...who, roles: row?.roles.map((r) => r.role.code) ?? who.roles });
  if (enabledSeen.size > 1000) enabledSeen.clear();
  enabledSeen.set(who.userId, now);
  return false;
}
