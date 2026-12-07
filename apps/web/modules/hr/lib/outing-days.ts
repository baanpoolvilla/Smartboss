import "server-only";
import { randomUUID } from "node:crypto";
import { isSuperAdmin, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import { WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";

/**
 * วัน outing ทั้งบริษัท (workforce.outing_days, migration 0026)
 *
 * ผู้ใช้ 7/12/2569: Boss / ผู้ดูแลระบบสูงสุด เลือกช่วงวัน (เช่น 9–10) ที่บริษัทพาไปเที่ยว
 * - คนที่ได้ไป = หยุดได้ค่าจ้าง ไม่นับขาด (attendance.repository findOuting) ไม่ต้องส่งรายงาน
 *   (report-feed-exemptions outings) ไม่เพิ่มสิทธิ์ Holiday สะสม (แยกตารางจาก holiday_dates)
 * - งาน/ใบงานที่ครบกำหนดวันนั้น หักตามปกติ (ไม่แตะ)
 * - เลือกได้ว่าเฉพาะพนักงาน / เฉพาะคนงานรายวัน / ทุกคน · รายชื่อคิดตอนบันทึก (ระบบบุคคลไม่รู้ว่าใครเป็นคนงาน)
 */

export type OutingAudience = "staff" | "worker" | "all";

export const OUTING_AUDIENCE_LABEL: Record<OutingAudience, string> = {
  staff: "เฉพาะพนักงาน",
  worker: "เฉพาะคนงานรายวัน",
  all: "ทุกคน (พนักงาน + คนงาน)",
};

export interface OutingDay {
  id: string;
  startsOn: string;
  endsOn: string;
  name: string;
  appliesTo: OutingAudience;
  people: number | null;
  createdAt: string;
  createdBy: string | null;
}

/** คนที่ตั้ง/ลบวัน outing ได้ — Boss (CEO) และผู้ดูแลระบบสูงสุด */
export function canManageOutings(session: OrgSession): boolean {
  return isSuperAdmin(session) || session.roles.includes("CEO");
}

export async function outingTableReady(orgId: string): Promise<boolean> {
  const [row] = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ t: string | null }[]>`SELECT to_regclass('workforce.outing_days')::text AS t`,
  );
  return Boolean(row?.t);
}

export async function listOutings(orgId: string): Promise<OutingDay[]> {
  if (!(await outingTableReady(orgId))) return [];
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<
      {
        id: string;
        starts_on: string;
        ends_on: string;
        name: string;
        applies_to: string;
        people: number | null;
        created_at: Date;
        created_by: string | null;
      }[]
    >`
      SELECT id::text AS id, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on,
             name, applies_to, cardinality(user_ids) AS people, created_at, created_by
        FROM workforce.outing_days
       ORDER BY starts_on DESC
       LIMIT 200
    `,
  );
  const creatorIds = [...new Set(rows.map((r) => r.created_by).filter((v): v is string => !!v))];
  const creators =
    creatorIds.length === 0
      ? []
      : await prisma.user.findMany({ where: { orgId, id: { in: creatorIds } }, select: { id: true, name: true } });
  const nameOf = new Map(creators.map((u) => [u.id, u.name]));
  return rows.map((r) => ({
    id: r.id,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    name: r.name,
    appliesTo: (["staff", "worker", "all"].includes(r.applies_to) ? r.applies_to : "all") as OutingAudience,
    people: r.people === null ? null : Number(r.people),
    createdAt: r.created_at.toISOString(),
    createdBy: r.created_by ? (nameOf.get(r.created_by) ?? null) : null,
  }));
}

/**
 * รายชื่อคนที่ได้หยุด: user id (ใช้กับรายงาน) + employment id (ใช้กับลงเวลา)
 * คนงาน = มีบทบาท WORKER (เหมือนหน้าคนงานรายวัน) · ผูกคนกับทะเบียนพนักงานด้วย principal.person_id ก่อน ไม่มีค่อยเทียบอีเมล
 */
async function resolveAudience(
  orgId: string,
  appliesTo: OutingAudience,
): Promise<{ userIds: string[]; employmentIds: string[] } | null> {
  if (appliesTo === "all") return null;
  const users = await prisma.user.findMany({
    where: {
      orgId,
      isActive: true,
      roles:
        appliesTo === "worker"
          ? { some: { role: { code: WORKER_ROLE_CODE } } }
          : { none: { role: { code: WORKER_ROLE_CODE } } },
    },
    select: { id: true, email: true },
  });
  if (users.length === 0) return { userIds: [], employmentIds: [] };
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRawUnsafe<{ id: string }[]>(
      `SELECT DISTINCT e.id::text AS id
         FROM unnest($1::text[], $2::text[]) AS u(subject, email)
         LEFT JOIN workforce.principals p ON p.subject = u.subject
         JOIN workforce.people pe ON pe.id = p.person_id OR (u.email <> '' AND lower(pe.email) = lower(u.email))
         JOIN workforce.employments e ON e.person_id = pe.id AND e.status <> 'TERMINATED'`,
      users.map((u) => u.id),
      users.map((u) => u.email ?? ""),
    ),
  );
  return { userIds: users.map((u) => u.id), employmentIds: rows.map((r) => r.id) };
}

export async function createOuting(
  orgId: string,
  actorId: string,
  input: { startsOn: string; endsOn: string; name: string; appliesTo: OutingAudience },
): Promise<{ id: string; employmentIds: string[] | null }> {
  const audience = await resolveAudience(orgId, input.appliesTo);
  const id = randomUUID();
  await withWorkforceTenant(orgId, (tx) =>
    tx.$executeRaw`
      INSERT INTO workforce.outing_days (id, tenant_id, starts_on, ends_on, name, applies_to, employment_ids, user_ids, created_by)
      VALUES (${id}::uuid, ${orgId}::uuid, ${input.startsOn}::date, ${input.endsOn}::date, ${input.name}, ${input.appliesTo},
              ${audience?.employmentIds ?? null}::uuid[], ${audience?.userIds ?? null}::text[], ${actorId})
    `,
  );
  return { id, employmentIds: audience?.employmentIds ?? null };
}

/** ลบแล้วคืนแถวเดิม (ไว้คำนวณลงเวลาวันที่ผ่านมาแล้วใหม่ + บันทึก log) */
export async function deleteOuting(
  orgId: string,
  id: string,
): Promise<{ startsOn: string; endsOn: string; name: string; employmentIds: string[] | null } | null> {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ starts_on: string; ends_on: string; name: string; employment_ids: string[] | null }[]>`
      DELETE FROM workforce.outing_days WHERE id = ${id}::uuid
      RETURNING to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on, name,
                employment_ids::text[] AS employment_ids
    `,
  );
  const row = rows[0];
  return row ? { startsOn: row.starts_on, endsOn: row.ends_on, name: row.name, employmentIds: row.employment_ids } : null;
}

/**
 * วันหยุดพิเศษที่คาบช่วงวันที่ — ใช้ติดป้าย "หยุดพิเศษ" ในหน้าลงเวลา/รายงาน (ผลลงเวลาบอกแค่ is_holiday)
 * employmentIds = null ⇒ ทุกคน · ตารางยังไม่มี (ยังไม่ได้รัน wf:migrate) ⇒ []
 */
export async function outingsInRange(
  orgId: string,
  from: string,
  to: string,
): Promise<{ startsOn: string; endsOn: string; name: string; employmentIds: string[] | null; appliesTo: OutingAudience }[]> {
  if (!(await outingTableReady(orgId))) return [];
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ starts_on: string; ends_on: string; name: string; employment_ids: string[] | null; applies_to: OutingAudience }[]>`
      SELECT to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on, name,
             employment_ids::text[] AS employment_ids, applies_to
        FROM workforce.outing_days
       WHERE ends_on >= ${from}::date AND starts_on <= ${to}::date
    `,
  );
  return rows.map((r) => ({ startsOn: r.starts_on, endsOn: r.ends_on, name: r.name, employmentIds: r.employment_ids, appliesTo: r.applies_to }));
}

/** ชื่อวันหยุดพิเศษของคนนี้ในวันนั้น (ไม่มี = undefined) */
export function outingNameOn(
  outings: { startsOn: string; endsOn: string; name: string; employmentIds: string[] | null }[],
  employmentId: string,
  date: string,
): string | undefined {
  return outings.find(
    (o) => o.startsOn <= date && o.endsOn >= date && (o.employmentIds === null || o.employmentIds.includes(employmentId)),
  )?.name;
}
