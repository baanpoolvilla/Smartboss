/**
 * บันทึก error ลง core.error_logs ว่าเป็นของบริษัทไหน คนไหน หน้าไหน
 * กติกา: ห้าม throw · ห้ามทำให้คำขอช้า (ผู้เรียกไม่ต้อง await) · ห้ามท่วมฐาน (จำกัดต่อนาที + รวมแถวซ้ำรายชั่วโมง)
 */
import { createHash } from "node:crypto";
import { errorCause, isNoise, safeMessage, safePage, safeStack } from "./error-scrub";

export type ErrorSource = "server" | "caught" | "browser" | "hr";

export interface ErrorEntry {
  source: ErrorSource;
  orgId?: string | null;
  userId?: string | null;
  page?: string;
  name?: string;
  message: string;
  stack?: string;
  ref?: string | null;
  device?: string;
}

const KEEP_DAYS = 90;
// จำกัดแยกบริษัท — บริษัทที่พังรัว ๆ ต้องไม่กินโควตาจนของบริษัทอื่นหาย
const MAX_PER_ORG = 40;
const MAX_TOTAL = 400;
let windowStart = 0;
let written = 0;
const perOrg = new Map<string, number>();
let cleanedAt = 0;

export function deviceName(ua: string): string {
  const os = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : "";
  const app = /Line\//.test(ua) ? "LINE" : /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /Firefox\//.test(ua) ? "Firefox" : "";
  return [os, app].filter(Boolean).join(" · ");
}

export async function recordError(entry: ErrorEntry, now = new Date()): Promise<void> {
  try {
    const name = (entry.name ?? "").slice(0, 80);
    if (isNoise(name, entry.message, entry.ref ?? "", entry.stack)) return;
    if (now.getTime() - windowStart > 60_000) (windowStart = now.getTime()), (written = 0), perOrg.clear();
    const mine = (perOrg.get(entry.orgId ?? "") ?? 0) + 1;
    perOrg.set(entry.orgId ?? "", mine);
    if (mine > MAX_PER_ORG || ++written > MAX_TOTAL) return;

    const message = safeMessage(name, entry.message);
    const page = safePage(entry.page);
    const stack = safeStack(entry.stack);
    const orgId = entry.orgId ?? null;
    const userId = entry.userId ?? null;
    const hour = now.toISOString().slice(0, 13);
    // ตัวเลขและรหัสในข้อความต่างกันทุกครั้ง — ตัดออกก่อนจับคู่ว่าเป็นเรื่องเดียวกัน
    const groupKey = createHash("sha1")
      // ระบบบุคคลล่มครั้งเดียว หน้าเดียวเรียกหลายเส้นและโยนคนละชื่อ — รวมเป็นแถวเดียวต่อหน้า
      .update([hour, orgId, userId, page, ...(errorCause(name, message) === "hr" ? ["hr"] : [name, message.replace(/[0-9a-f-]{8,}|\d+/gi, "#")])].join("|"))
      .digest("hex");

    const { prisma } = await import("@smartboss/database");
    const bump = () => prisma.errorLog.updateMany({ where: { orgId, groupKey }, data: { count: { increment: 1 }, lastAt: now } });
    if ((await bump()).count === 0) {
      // สองคำขอพังพร้อมกันแล้วอีกตัวสร้างแถวไปก่อน — ข้าม (ไม่ให้ Prisma พ่น error) แล้วนับเพิ่มแทน
      const made = await prisma.errorLog.createMany({
        data: [{ orgId, userId, source: entry.source, page, name, message, stack, ref: entry.ref ?? null, device: (entry.device ?? "").slice(0, 60), groupKey, createdAt: now, lastAt: now }],
        skipDuplicates: true,
      });
      if (made.count === 0) await bump();
    }

    if (now.getTime() - cleanedAt > 86_400_000) {
      cleanedAt = now.getTime();
      const { crossOrg } = await import("@smartboss/database/cross-org");
      await crossOrg("cron:platform-job-resolves-org-per-row", () =>
        prisma.errorLog.deleteMany({ where: { lastAt: { lt: new Date(now.getTime() - KEEP_DAYS * 86_400_000) } } }),
      );
    }
  } catch {
    // ฐานล่มหรือยังไม่ได้ migrate — ทิ้งไป ห้ามกระทบคำขอเดิม และห้าม console.error (จะวนกลับเข้าตัวเอง)
  }
}

/** ใครเป็นคนส่งคำขอนี้ — อ่านจากคุกกี้เท่านั้น ไม่เชื่อค่าที่หน้าเว็บส่งมา */
export async function whoFromCookie(cookie: string): Promise<{ orgId: string | null; userId: string | null }> {
  try {
    const { COOKIE_ACCESS, verifyAccessToken } = await import("@smartboss/auth");
    const token = cookie.split(/;\s*/).find((c) => c.startsWith(`${COOKIE_ACCESS}=`))?.slice(COOKIE_ACCESS.length + 1);
    const claims = token ? await verifyAccessToken(token) : null;
    return { orgId: claims?.orgId ?? null, userId: claims?.sub ?? null };
  } catch {
    return { orgId: null, userId: null };
  }
}
