import "server-only";
import { prisma } from "@smartboss/database";
import { AUDIT_ACTION_LABELS } from "@smartboss/auth/audit";

import { actionLabel as hrActionLabel } from "@/modules/hr/lib/change-log-text";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import { withSalaryTenant } from "@/modules/salary/lib/db";
import { withRequestsTenant } from "@/modules/requests/lib/db";
import { withDailyWorkerTenant } from "@/modules/daily_worker/lib/db";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { ACTION_LABELS, ENTITY_LABELS } from "@/modules/maintenance/data/activity";
import { maintenanceVerb } from "../log-verb";

/**
 * "ใครทำอะไร" ของบริษัทหนึ่ง รวมจากทุกที่ที่ระบบเก็บประวัติไว้ — สำหรับทีมผู้ให้บริการไล่ปัญหา
 * ส่งออกเฉพาะ "ชนิดการกระทำ" กับเลขเอกสาร · ไม่ส่งข้อความสรุป จำนวนเงิน ชื่องาน ชื่อไฟล์ หรือค่าก่อน/หลังของลูกค้า
 * อ่านอย่างเดียว · การกระทำที่ระบบไม่เคยบันทึก (เปิดดูหน้า พิมพ์แชท) จะไม่มีในนี้
 */

export const ACTIVITY_MODULES: Record<string, string> = {
  report: "งานและรายงาน",
  maintenance: "แจ้งซ่อมบำรุง",
  hr: "ระบบบุคคล",
  requests: "เบิกจ่ายและ OT",
  salary: "เงินเดือน",
  daily_worker: "คนงานรายวัน",
  files: "ไฟล์บริษัท",
  system: "บัญชีและตั้งค่า",
};

export interface ActivityRow {
  id: string;
  at: Date;
  userId: string | null;
  /** ชื่อที่แหล่งข้อมูลจำไว้ — ว่าง = ให้ผู้เรียกหาจาก userId */
  actor: string;
  module: string;
  /** ส่วนย่อยในโมดูล เช่น สั่งซื้ออุปกรณ์ */
  part?: string;
  what: string;
}

export interface ActivityQuery {
  from: Date;
  to: Date;
  userId?: string;
  module?: string;
  take: number;
}

const EVENT: Record<string, string> = {
  create: "สร้าง", approve: "อนุมัติ", reject: "ไม่อนุมัติ", cancel: "ยกเลิก", pay: "จ่ายเงิน", pay_void: "ยกเลิกการจ่าย",
  receive: "รับเงิน", clear_submit: "ส่งเคลียร์เงิน", clear_confirm: "ยืนยันเคลียร์เงิน", deduct: "หักเงิน", vendor: "แก้ข้อมูลร้านค้า",
  petty: "เงินสดย่อย", settings: "แก้ตั้งค่า", compute: "คำนวณ", adjust: "ปรับรายการ", submit: "ส่งอนุมัติ", return: "ส่งกลับ",
  paid: "บันทึกว่าจ่ายแล้ว", rate: "แก้ฐานค่าจ้าง", item: "แก้รายการเงิน", employee: "แก้ข้อมูลพนักงาน", pay_rate: "แก้ค่าแรง",
  time_edit: "แก้เวลา", time_edit_revoke: "ยกเลิกการแก้เวลา", payment: "จ่ายเงิน", payment_void: "ยกเลิกการจ่าย",
  day_off: "ตั้งวันหยุด", day_off_clear: "ล้างวันหยุด", ot: "ลง OT", ot_delete: "ลบ OT", override: "แก้ยอด",
};
const eventLabel = (action: string) => EVENT[action] ?? action;

const FILE: Record<string, string> = { create: "สร้าง", delete: "ลบ", move: "ย้าย", purge: "ลบถาวร", restore: "กู้คืน", revoke: "ยกเลิกลิงก์แชร์", share: "แชร์", version: "อัปเดตเวอร์ชัน", rename: "เปลี่ยนชื่อ", upload: "อัปโหลด" };
const fileLabel = (action: string) => `${FILE[action.split(/[_.]/)[0]!] ?? action}ไฟล์/โฟลเดอร์`;

type Source = (orgId: string, q: ActivityQuery) => Promise<ActivityRow[]>;

const range = (q: ActivityQuery) => ({ gte: q.from, lt: q.to });

const events =
  (module: string, run: (orgId: string, q: ActivityQuery) => Promise<{ id: string; at: Date; byUserId: string; byName: string; action: string }[]>): Source =>
  async (orgId, q) =>
    (await run(orgId, q)).map((r) => ({ id: `${module}:${r.id}`, at: r.at, userId: r.byUserId, actor: r.byName, module, what: eventLabel(r.action) }));

const eventArgs = (orgId: string, q: ActivityQuery) => ({
  where: { orgId, at: range(q), ...(q.userId ? { byUserId: q.userId } : {}) },
  orderBy: { at: "desc" as const },
  take: q.take,
  select: { id: true, at: true, byUserId: true, byName: true, action: true },
});

const SOURCES: Record<string, Source> = {
  maintenance: async (orgId, q) => {
    const rows = await prisma.maintenanceActivity.findMany({
      where: { orgId, createdAt: range(q), ...(q.userId ? { userId: q.userId } : {}) },
      orderBy: { createdAt: "desc" },
      take: q.take,
      select: { id: true, createdAt: true, userId: true, actorLabel: true, entity: true, entityCode: true, action: true, summary: true },
    });
    return rows.map((r) => {
      // รหัสเอกสารเท่านั้น — บางรายการเก็บชื่อบ้าน/ชื่อคนไว้ในช่องนี้
      const code = r.entityCode && /^[A-Z]{1,4}-[\d-]+$/.test(r.entityCode) ? ` ${r.entityCode}` : "";
      const kind = maintenanceVerb(r.action, r.summary) ?? ACTION_LABELS[r.action as keyof typeof ACTION_LABELS] ?? r.action;
      return { id: `maintenance:${r.id}`, at: r.createdAt, userId: r.userId, actor: r.userId ? "" : "ระบบ/ช่างภายนอก", module: "maintenance", part: ENTITY_LABELS[r.entity as keyof typeof ENTITY_LABELS], what: `${kind} ${ENTITY_LABELS[r.entity as keyof typeof ENTITY_LABELS] ?? r.entity}${code}` };
    });
  },
  system: async (orgId, q) => {
    const rows = await prisma.auditLog.findMany({
      // ต่ออายุ session ระบบทำเองทุกไม่กี่นาที ไม่ใช่สิ่งที่คนทำ
      where: { orgId, createdAt: range(q), action: { not: "TOKEN_REFRESH" }, ...(q.userId ? { userId: q.userId } : {}) },
      orderBy: { createdAt: "desc" },
      take: q.take,
      select: { id: true, createdAt: true, userId: true, actorName: true, action: true },
    });
    return rows.map((r) => ({ id: `system:${r.id}`, at: r.createdAt, userId: r.userId, actor: r.userId ? "" : (r.actorName ?? "ระบบ"), module: "system", what: AUDIT_ACTION_LABELS[r.action] ?? r.action }));
  },
  files: async (orgId, q) => {
    const rows = await prisma.companyFileActivity.findMany({
      where: { orgId, createdAt: range(q), ...(q.userId ? { actorId: q.userId } : {}) },
      orderBy: { createdAt: "desc" },
      take: q.take,
      select: { id: true, createdAt: true, actorId: true, action: true },
    });
    return rows.map((r) => ({ id: `files:${r.id}`, at: r.createdAt, userId: r.actorId, actor: "", module: "files", what: fileLabel(r.action) }));
  },
  report: async (orgId, q) => {
    const { data } = await readStore<{ id: string; userId: string; action: string; createdAt: string; privateTo?: string[] }[]>(orgId, "activity-log");
    return (Array.isArray(data) ? data : [])
      .filter((e) => !e.privateTo?.length && (!q.userId || e.userId === q.userId))
      .map((e) => ({ id: `report:${e.id}`, at: new Date(e.createdAt), userId: e.userId || null, actor: "", module: "report", what: e.action === "DATA_DELETED" ? "ลบข้อมูล" : e.action.slice(0, 60) }))
      .filter((r) => r.at >= q.from && r.at < q.to)
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, q.take);
  },
  hr: async (orgId, q) => {
    const rows = await withWorkforceTenant(orgId, (tx) =>
      tx.$queryRawUnsafe<{ id: string; occurred_at: Date; actor_type: string; actor_display: string; action: string; outcome: string; user_id: string | null }[]>(
        `SELECT a.id::text AS id, a.occurred_at, a.actor_type, a.actor_display, a.action, a.outcome, p.subject AS user_id
           FROM workforce.audit_events a
           LEFT JOIN workforce.principals p ON p.id = a.actor_id
          WHERE a.occurred_at >= $1 AND a.occurred_at < $2 AND ($3::text IS NULL OR p.subject = $3)
          ORDER BY a.occurred_at DESC
          LIMIT ${Math.floor(q.take)}`,
        q.from,
        q.to,
        q.userId ?? null,
      ),
    );
    return rows.map((r) => ({
      id: `hr:${r.id}`,
      at: r.occurred_at,
      userId: r.user_id,
      actor: r.actor_type === "SYSTEM" ? "ระบบ" : r.actor_type === "DEVICE" ? "เครื่องสแกน" : r.actor_display,
      module: "hr",
      what: `${hrActionLabel(r.action)}${r.outcome === "SUCCESS" ? "" : r.outcome === "DENIED" ? " (ถูกปฏิเสธสิทธิ์)" : " (ไม่สำเร็จ)"}`,
    }));
  },
  salary: events("salary", (orgId, q) => withSalaryTenant(orgId, (tx) => tx.salaryEvent.findMany(eventArgs(orgId, q)))),
  requests: events("requests", (orgId, q) => withRequestsTenant(orgId, (tx) => tx.moneyRequestEvent.findMany(eventArgs(orgId, q)))),
  daily_worker: events("daily_worker", (orgId, q) => withDailyWorkerTenant(orgId, (tx) => tx.dailyWorkerAuditEvent.findMany(eventArgs(orgId, q)))),
};

/** แหล่งไหนอ่านไม่ได้ (เช่น ระบบบุคคลยังไม่ได้ติดตั้ง) ข้ามไปและบอกชื่อ — ไม่ให้ทั้งหน้าล่ม */
export async function collectActivity(orgId: string, q: ActivityQuery): Promise<{ rows: ActivityRow[]; failed: string[] }> {
  const failed: string[] = [];
  const wanted = Object.entries(SOURCES).filter(([name]) => !q.module || q.module === name);
  const lists = await Promise.all(
    wanted.map(([name, run]) =>
      run(orgId, q).catch((err) => {
        console.warn(`[activity] ${name} failed`, (err as Error).message);
        failed.push(ACTIVITY_MODULES[name]!);
        return [] as ActivityRow[];
      }),
    ),
  );
  return { rows: lists.flat().sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, q.take), failed };
}
