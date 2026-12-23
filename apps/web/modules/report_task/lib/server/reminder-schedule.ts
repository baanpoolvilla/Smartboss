import "server-only";

import { prisma } from "@smartboss/database";

/**
 * บริษัทไหนต้องตรวจเตือนรอบนี้ (ใช้เฉพาะ cron ทุกนาที) — ถึงเวลาเตือนถัดไปแล้ว หรือข้อมูลที่ใช้คิดเตือนเปลี่ยน
 * ถามเลขรุ่นของทุกบริษัทเป็นชุดเดียว ถูกกว่าอ่านงาน/ฟีดของทุกบริษัทมาคิดใหม่ทุกนาที
 * จำในหน่วยความจำของโปรเซสเว็บ (รันตัวเดียว) — รีสตาร์ทแล้วตรวจครบทุกบริษัทหนึ่งรอบก่อน
 */
const STORE_KEYS = ["reminder-settings", "meetings", "todos", "report-feed", "report-early-submit-days"];
const CHUNK = 5000;
const state = new Map<string, { stamp: string; nextAt: number }>();

async function stampsOf(orgIds: string[]): Promise<Map<string, string>> {
  const parts = new Map<string, string[]>(orgIds.map((id) => [id, []]));
  for (let i = 0; i < orgIds.length; i += CHUNK) {
    const ids = orgIds.slice(i, i + CHUNK);
    const [tasks, stores] = await Promise.all([
      prisma.reportTaskCollection.findMany({ where: { orgId: { in: ids } }, select: { orgId: true, version: true, updatedAt: true } }),
      prisma.reportTaskStore.findMany({
        where: { orgId: { in: ids }, key: { in: STORE_KEYS } },
        select: { orgId: true, key: true, version: true, updatedAt: true },
      }),
    ]);
    for (const t of tasks) parts.get(t.orgId)?.push(`tasks:${t.version}:${t.updatedAt.getTime()}`);
    for (const s of stores) parts.get(s.orgId)?.push(`${s.key}:${s.version}:${s.updatedAt.getTime()}`);
  }
  return new Map([...parts].map(([id, p]) => [id, p.sort().join("|")]));
}

/** บริษัทที่มีประชุม/สิ่งที่ต้องทำช่วงเมื่อวาน–พรุ่งนี้ (เผื่อเวลาแบบ UTC ที่วันที่เหลื่อม) */
async function orgsWithEventsSoon(nowMs: number): Promise<Set<string>> {
  const day = (offset: number) => new Date(nowMs + offset * 86_400_000).toISOString().slice(0, 10);
  const rows = await prisma.$queryRaw<{ org_id: string }[]>`
    SELECT DISTINCT s.org_id FROM report_task.stores s,
      jsonb_array_elements(CASE WHEN jsonb_typeof(s.data) = 'array' THEN s.data ELSE '[]'::jsonb END) e
    WHERE s.key IN ('meetings', 'todos') AND left(coalesce(e->>'start', e->>'date'), 10) BETWEEN ${day(-1)} AND ${day(1)}`;
  return new Set(rows.map((r) => r.org_id));
}

/**
 * `record` เรียกหลังตรวจบริษัทนั้นสำเร็จเท่านั้น — บริษัทที่ error/หมดเวลา/ชนกัน จะยังถือว่าถึงคิวในรอบหน้า
 * อ่านเลขรุ่น "ก่อน" ตรวจ: มีคนแก้ระหว่างตรวจ เลขจะไม่ตรง แล้วถูกตรวจซ้ำ
 */
export async function planReminderRound(orgIds: string[], nowMs = Date.now()) {
  const stamps = await stampsOf(orgIds);
  const due = orgIds.filter((id) => {
    const known = state.get(id);
    return !known || known.stamp !== stamps.get(id) || nowMs >= known.nextAt;
  });
  // ประชุม/สิ่งที่ต้องทำเตือนล่วงหน้าเป็นนาที มาช้าไม่ได้ — บริษัทที่มีของช่วงนี้ได้คิวก่อน (งาน/รีพอตมีเวลาเผื่อ)
  const soon = due.length > 0 ? await orgsWithEventsSoon(nowMs) : new Set<string>();
  return {
    urgent: due.filter((id) => soon.has(id)),
    due: due.filter((id) => !soon.has(id)),
    record(orgId: string, nextAt: number | undefined) {
      if (nextAt !== undefined) state.set(orgId, { stamp: stamps.get(orgId)!, nextAt });
    },
  };
}
