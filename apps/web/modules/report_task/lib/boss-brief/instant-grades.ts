import "server-only";
import { prisma } from "@smartboss/database";

import { directoryOwnerIds } from "@/modules/report_task/lib/db/employee-directory";
import { readBriefSettings } from "./server";
import type { AiGrade } from "./instant-rules";

/**
 * เกรดที่ AI เสนอต่อรายงานหนึ่งฉบับ (TOR แถว 118) — เป็นข้อเสนอเท่านั้น ไม่มีทางไปถึงคะแนนจริง
 * เก็บแถวละโพสต์ใน stores key `ai-report-grade:<postId>` · ไม่อยู่ใน store-registry และไม่ใส่ในฟีด
 * เพราะฟีดถูกส่งให้ทุกคนในห้อง — อ่านได้ผ่าน aiGradesFor เท่านั้น
 */
const PREFIX = "ai-report-grade:";
export const MAX_GRADE_IDS = 50;

export async function saveAiGrade(orgId: string, postId: string, grade: AiGrade): Promise<void> {
  const key = PREFIX + postId;
  const data = { ...grade };
  await prisma.reportTaskStore.upsert({
    where: { orgId_key: { orgId, key } },
    create: { orgId, key, data, version: 1 },
    update: { data, version: { increment: 1 } },
  });
}

/** โพสต์ถูกลบ = ข้อเสนอของโพสต์นั้นหายด้วย */
export async function deleteAiGrades(orgId: string, postIds: string[]): Promise<void> {
  if (postIds.length) await prisma.reportTaskStore.deleteMany({ where: { orgId, key: { in: postIds.map((id) => PREFIX + id) } } });
}

/** ให้เฉพาะคนที่ให้คะแนนรายงานได้ (กติกาเดียวกับสติกเกอร์ — recordReportStickerEvents) · on=false = หน้าจอไม่ต้องถามอีก */
export async function aiGradesFor(orgId: string, userId: string, postIds: string[]): Promise<{ on: boolean; grades: Record<string, AiGrade> }> {
  const settings = await readBriefSettings(orgId);
  if (!settings.enabled || !settings.instantReview) return { on: false, grades: {} };
  if (!(await directoryOwnerIds(orgId)).has(userId)) return { on: false, grades: {} };
  const ids = [...new Set(postIds)].slice(0, MAX_GRADE_IDS);
  if (!ids.length) return { on: true, grades: {} };
  const rows = await prisma.reportTaskStore.findMany({ where: { orgId, key: { in: ids.map((id) => PREFIX + id) } }, select: { key: true, data: true } });
  return { on: true, grades: Object.fromEntries(rows.map((r) => [r.key.slice(PREFIX.length), r.data as unknown as AiGrade])) };
}
