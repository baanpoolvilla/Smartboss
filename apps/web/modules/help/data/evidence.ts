import "server-only";
import { prisma } from "@smartboss/database";

import { scrubText } from "@/lib/error-scrub";
import { ACTIVITY_MODULES, collectActivity } from "@/modules/provider/data/activity";
import { pageLabel } from "./page-label";

const time = (d: Date) => d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * หลักฐานจากบันทึกจริงรอบข้อผิดพลาดหนึ่งรายการ สำหรับให้ AI วิเคราะห์
 * ไม่มีชื่อคน ชื่อบริษัท หรือรหัส — มีแต่ข้อความ error ที่ตัดข้อมูลแล้ว ตำแหน่งในโค้ด จำนวนคนที่เจอ และชนิดการกระทำ
 * อ่านเฉพาะของบริษัทเดียว · userId = จำกัดว่าต้องเป็น error ของคนนี้ (ฝั่งลูกค้า)
 */
export async function errorEvidence(orgId: string, errorId: string, userId?: string): Promise<string | null> {
  const row = await prisma.errorLog.findFirst({ where: { id: errorId, orgId, ...(userId ? { userId } : {}) } });
  if (!row) return null;
  const around = { gte: new Date(row.lastAt.getTime() - 10 * 60_000), lte: new Date(row.lastAt.getTime() + 60_000) };

  const [server, nearby, same, activity] = await Promise.all([
    row.ref ? prisma.errorLog.findFirst({ where: { orgId, ref: row.ref, id: { not: row.id } } }) : null,
    row.userId ? prisma.errorLog.findMany({ where: { orgId, userId: row.userId, lastAt: around, id: { not: row.id } }, orderBy: { lastAt: "desc" }, take: 5 }) : [],
    prisma.errorLog.findMany({ where: { orgId, name: row.name, message: row.message, lastAt: { gte: new Date(row.lastAt.getTime() - 7 * 86_400_000) } }, select: { userId: true, count: true }, take: 500 }),
    row.userId ? collectActivity(orgId, { from: around.gte, to: around.lte, userId: row.userId, take: 8 }) : { rows: [], failed: [] },
  ]);
  const frames = (stack: string) => stack.split("\n").slice(0, 6).map((l) => `  ${l.trim()}`).join("\n");

  return [
    `หน้า: ${pageLabel(row.page)} (${row.page || "-"})`,
    `เกิดที่: ${row.source === "browser" ? "เบราว์เซอร์ของผู้ใช้" : row.source === "hr" ? "บริการระบบบุคคล" : "เซิร์ฟเวอร์"}`,
    `ข้อความ error: ${row.name} ${scrubText(row.message, 600)}`,
    row.stack ? `ตำแหน่งในโค้ด (ย่อ):\n${frames(row.stack)}` : null,
    server ? `ฝั่งเซิร์ฟเวอร์ของคำขอเดียวกัน: ${server.name} ${scrubText(server.message, 400)}` : null,
    `อุปกรณ์: ${row.device || "ไม่ทราบ"}`,
    `จำนวนครั้งในชั่วโมงนั้น: ${row.count} · ครั้งแรก ${time(row.createdAt)} · ล่าสุด ${time(row.lastAt)}`,
    `คนในบริษัทที่เจอข้อความเดียวกันใน 7 วัน: ${new Set(same.map((s) => s.userId)).size} คน รวม ${same.reduce((n, s) => n + s.count, 0)} ครั้ง`,
    nearby.length ? `error อื่นของคนเดียวกันใน 10 นาทีก่อนหน้า:\n${nearby.map((n) => `  ${time(n.lastAt)} ${pageLabel(n.page)}: ${n.name} ${scrubText(n.message, 200)}`).join("\n")}` : "error อื่นของคนเดียวกันใน 10 นาทีก่อนหน้า: ไม่มี",
    activity.rows.length ? `สิ่งที่คนนี้ทำก่อนหน้า:\n${activity.rows.map((a) => `  ${time(a.at)} ${ACTIVITY_MODULES[a.module]}: ${a.what}`).join("\n")}` : "สิ่งที่คนนี้ทำก่อนหน้า: ไม่มีบันทึก",
  ].filter(Boolean).join("\n");
}
