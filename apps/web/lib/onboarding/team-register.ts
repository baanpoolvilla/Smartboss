import "server-only";
import { prisma } from "@smartboss/database";
import { WorkforceError, wfFetch } from "@/modules/hr/lib/api";
import { employeeCodeAllocator } from "@/modules/hr/lib/employee-code";
import { tokenHolding } from "@/modules/hr/lib/system-token";
import { WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";
import { syncUserToWorkforce } from "@/modules/admin/data/user-guards";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import { type OnboardingState, type WorkSetup, selfSignupState } from "./state";
import { NO_LAST_NAME, bangkokToday, isYmd, shiftStart, splitName, weekPattern } from "./work-rules";

/**
 * บริษัทที่สมัครเอง: คนที่เข้าร่วมทีมขึ้นทะเบียนพนักงานและได้เวลาทำงานให้เลย (23/12/2569)
 * เดิมต้องมีคนไปกด "นำเข้า" ที่หน้าพนักงานก่อน พนักงานใหม่จึงลงเวลาไม่ได้ตั้งแต่วันแรก
 *
 * เรียกซ้ำได้เสมอ (หลังเข้าร่วม · ตอนบันทึกที่ทำงาน · เปิดหน้าตรวจรายชื่อ · ตอนพนักงานเปิดหน้าลงเวลา)
 * — ทำเฉพาะส่วนที่ยังขาด ระบบบุคคลล่มตอนเข้าร่วมก็ซ่อมตัวเองได้รอบถัดไป
 * บริษัทที่ไม่ได้สมัครเองไม่ผ่านทางนี้เลย (selfSignupState คืน null)
 */

/** ทำทีละคำขอต่อบริษัท — กดซ้อน/เข้าพร้อมกันไม่สร้างซ้ำ (เว็บรันตัวเดียว) */
const queue = new Map<string, Promise<unknown>>();
export function oneAtATime<T>(orgId: string, run: () => Promise<T>): Promise<T> {
  const next = (queue.get(orgId) ?? Promise.resolve()).then(run, run);
  const tail = next.catch(() => undefined).finally(() => {
    if (queue.get(orgId) === tail) queue.delete(orgId);
  });
  queue.set(orgId, tail);
  return next;
}

const registrarToken = (orgId: string) => tokenHolding(orgId, ["workforce.people.manage", "workforce.scheduling.manage"]);

export interface RegisterRow {
  personId: string;
  employmentId: string | null;
  /** เคยอยู่ในทะเบียนแต่พ้นสภาพแล้ว — ห้ามขึ้นทะเบียนใหม่ให้เอง */
  left: boolean;
  firstName: string;
  lastName: string;
  hiredOn: string | null;
}

/** ทะเบียนทั้งบริษัท จับคู่ด้วยอีเมล (ตัวเล็ก) */
export async function registerByEmail(orgId: string): Promise<Map<string, RegisterRow>> {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ email: string; person_id: string; employment_id: string | null; left: boolean; first_name: string; last_name: string; hired_on: Date | null }[]>`
      SELECT lower(pe.email) AS email, pe.id::text AS person_id, e.id::text AS employment_id, pe.first_name, pe.last_name, e.hired_on,
             (e.id IS NULL AND EXISTS (SELECT 1 FROM workforce.employments x WHERE x.person_id = pe.id)) AS left
        FROM workforce.people pe
        LEFT JOIN LATERAL (
          SELECT id, hired_on FROM workforce.employments
           WHERE person_id = pe.id AND status = 'ACTIVE' AND terminated_on IS NULL
           ORDER BY created_at LIMIT 1) e ON true
       WHERE pe.email IS NOT NULL
       ORDER BY e.id NULLS FIRST`,
  );
  return new Map(
    rows.map((r) => [
      r.email,
      { personId: r.person_id, employmentId: r.employment_id, left: r.left, firstName: r.first_name, lastName: r.last_name, hiredOn: r.hired_on ? r.hired_on.toISOString().slice(0, 10) : null },
    ]),
  );
}

export async function workforceCompanyId(orgId: string): Promise<string | null> {
  const rows = await withWorkforceTenant(orgId, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM workforce.companies ORDER BY created_at LIMIT 1`);
  return rows[0]?.id ?? null;
}

/** ตอบว่าไม่ต้องลงเวลา แต่เคยได้กะของหน้านี้ไปแล้ว — ถอดกะออก ไม่งั้นขึ้นขาดงานทุกวัน (กะอื่นที่ HR ผูกให้เองไม่แตะ) */
async function stopShift(token: string, orgId: string, employmentId: string, shiftIds: string[]): Promise<void> {
  const [open] = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ ids: string[]; from: string }[]>`
      SELECT array_remove(ARRAY[sunday_shift_id, monday_shift_id, tuesday_shift_id, wednesday_shift_id, thursday_shift_id, friday_shift_id, saturday_shift_id]::text[], NULL) AS ids,
             greatest(effective_from, ${bangkokToday()}::date)::text AS from
        FROM workforce.recurring_work_patterns
       WHERE employment_id = ${employmentId}::uuid AND effective_to IS NULL
       ORDER BY effective_from DESC LIMIT 1`,
  );
  if (!open || !open.ids.some((id) => shiftIds.includes(id))) return;
  await wfFetch("/recurring-work-patterns", { method: "POST", token, body: { employment_id: employmentId, effective_from: open.from, effective_to: null, supersede_current: true } });
}

/** ตอบเองว่าไม่ต้องลงเวลา = ซ่อนปุ่มลงเวลาบนหน้าแรก · บริษัทที่ไม่ได้สมัครเอง = false เสมอ */
export async function saidNoClock(orgId: string | null | undefined, userId: string): Promise<boolean> {
  if (!orgId) return false;
  return (await selfSignupState(orgId))?.state.clock?.[userId] === false;
}

/** คนที่ตอบว่าไม่ต้องลงเวลาแต่อยู่ในทะเบียน — หน้าบุคคลไม่ต้องทวงให้ผูกกะ · บริษัทที่ไม่ได้สมัครเอง = ว่างเสมอ */
export async function clockFree(orgId: string): Promise<string[]> {
  const ctx = await selfSignupState(orgId);
  const ids = Object.entries(ctx?.state.clock ?? {}).filter(([, on]) => !on).map(([id]) => id);
  if (ids.length === 0) return [];
  const [users, register] = await Promise.all([prisma.user.findMany({ where: { orgId, id: { in: ids } }, select: { email: true } }), registerByEmail(orgId)]);
  return users.flatMap((u) => register.get(u.email.toLowerCase())?.employmentId ?? []);
}

/** คนที่เวลาทำงานเริ่มหลังวันที่ดู (เข้าร่วมกลางวัน = เริ่มพรุ่งนี้) — หน้าบุคคลไม่ต้องบอกว่ายังไม่ผูกกะ · บริษัทที่ไม่ได้สมัครเอง = ว่างเสมอ */
export async function startingLater(orgId: string, day: string): Promise<{ employmentId: string; from: string }[]> {
  if (!isYmd(day) || !(await selfSignupState(orgId))) return [];
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ id: string; start: string }[]>`
      SELECT employment_id::text AS id, min(effective_from)::text AS start
        FROM workforce.recurring_work_patterns
       WHERE effective_from > ${day}::date
         AND COALESCE(sunday_shift_id, monday_shift_id, tuesday_shift_id, wednesday_shift_id, thursday_shift_id, friday_shift_id, saturday_shift_id) IS NOT NULL
       GROUP BY employment_id`,
  );
  return rows.map((r) => ({ employmentId: r.id, from: r.start }));
}

/** ต้องขึ้นทะเบียนและลงเวลาไหม — ตอบไว้แล้วใช้คำตอบ · ไม่ได้ตอบ: เจ้าของและ Boss ไม่ต้อง คนอื่นต้อง */
export function needsClock(state: OnboardingState, ownerUserId: string | null, userId: string, roleCodes: string[]): boolean {
  // คนงานรายวันไม่ใช่พนักงาน — ขึ้นทะเบียนและได้เวลาทำงานจากหน้าคนงานรายวันเท่านั้น
  if (roleCodes.includes(WORKER_ROLE_CODE)) return false;
  return state.clock?.[userId] ?? !(userId === ownerUserId || roleCodes.includes("CEO"));
}

async function createEmployment(token: string, orgId: string, companyId: string, personId: string, hiredOn: string): Promise<string> {
  const used = await withWorkforceTenant(orgId, (tx) => tx.$queryRaw<{ code: string }[]>`SELECT employee_code AS code FROM workforce.employments`);
  const codes = employeeCodeAllocator(used.map((r) => r.code));
  for (let attempt = 0; ; attempt += 1) {
    try {
      const row = await wfFetch<{ id: string }>("/employments", {
        method: "POST",
        token,
        body: { company_id: companyId, person_id: personId, employee_code: codes.take(), employment_type: "MONTHLY", hired_on: hiredOn, time_zone: "Asia/Bangkok" },
      });
      return row.id;
    } catch (error) {
      if (!(error instanceof WorkforceError && error.status === 409) || attempt >= 4) throw error;
    }
  }
}

/**
 * ให้เวลาทำงานของบริษัทกับคนนี้ — ข้ามคนที่ HR ผูกกะอื่นให้เองแล้ว
 * replaceShiftId = กะเดิมของหน้านี้ก่อนแก้เวลา (คนที่ใช้กะนั้นอยู่ได้กะใหม่)
 */
async function giveShift(token: string, orgId: string, employmentId: string, hiredOn: string, work: WorkSetup, replaceShiftId?: string): Promise<void> {
  if (!work.done || !work.shiftId || !work.start) return;
  const today = bangkokToday();
  const open = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ ids: string[]; started: boolean }[]>`
      SELECT array_remove(ARRAY[sunday_shift_id, monday_shift_id, tuesday_shift_id, wednesday_shift_id, thursday_shift_id, friday_shift_id, saturday_shift_id]::text[], NULL) AS ids,
             effective_from <= ${today}::date AS started
        FROM workforce.recurring_work_patterns
       WHERE employment_id = ${employmentId}::uuid AND effective_to IS NULL
       ORDER BY effective_from DESC LIMIT 1`,
  );
  const current = open[0];
  if (current && current.ids.length > 0 && !(replaceShiftId && current.ids.includes(replaceShiftId))) return;
  const send = (days: Record<string, string>, from: string) =>
    wfFetch("/recurring-work-patterns", { method: "POST", token, body: { employment_id: employmentId, ...days, effective_from: from, effective_to: null, supersede_current: true } });
  const when = shiftStart(hiredOn, work.start);
  // วันนี้ไม่คิดสาย: ตารางว่างของวันนี้ (ปุ่มลงเวลายังขึ้น) — คนที่มีกะเดิมมีผลอยู่แล้ววันนี้ใช้กะเดิมจนจบวัน
  if (when.freeToday && !(current?.started && current.ids.length > 0)) await send({}, today);
  await send(weekPattern(work.shiftId, work.restShiftId, work.daysOff ?? []), when.from);
}

type TeamUser = { id: string; name: string; email: string; createdAt: Date; roles: { role: { code: string } }[] };
const USER_SELECT = { id: true, name: true, email: true, createdAt: true, roles: { select: { role: { select: { code: true } } } } } as const;

async function registerUsers(orgId: string, users: TeamUser[], ctx: NonNullable<Awaited<ReturnType<typeof selfSignupState>>>, replaceShiftId?: string): Promise<string[]> {
  const wanted = users.filter((u) => needsClock(ctx.state, ctx.ownerUserId, u.id, u.roles.map((r) => r.role.code)));
  const work = ctx.state.work ?? {};
  const stopped = work.shiftId ? users.filter((u) => ctx.state.clock?.[u.id] === false) : [];
  if (wanted.length + stopped.length === 0) return [];
  const [token, companyId, register] = await Promise.all([registrarToken(orgId), workforceCompanyId(orgId), registerByEmail(orgId)]);
  if (!token || !companyId) throw new Error("ระบบบุคคลของบริษัทนี้ยังไม่พร้อม");
  const failed: string[] = [];
  for (const user of stopped) {
    const row = register.get(user.email.toLowerCase());
    if (!row?.employmentId) continue;
    await stopShift(token, orgId, row.employmentId, [work.shiftId!, replaceShiftId ?? ""]).catch((error) => {
      console.error("[onboarding] stop shift failed", user.id, error);
      failed.push(user.id);
    });
  }
  for (const user of wanted) {
    try {
      let row = register.get(user.email.toLowerCase());
      if (row?.left) continue;
      const detail = ctx.state.joins?.[user.id];
      const hiredOn = row?.hiredOn ?? detail?.hiredOn ?? bangkokToday(user.createdAt);
      if (!row) {
        const name = detail ?? splitName(user.name);
        const firstName = name.firstName || user.name;
        const lastName = name.lastName || NO_LAST_NAME;
        const person = await wfFetch<{ id: string }>("/people", { method: "POST", token, body: { first_name: firstName, last_name: lastName, email: user.email.toLowerCase() } });
        row = { personId: person.id, employmentId: null, left: false, firstName, lastName, hiredOn: null };
      }
      if (!row.employmentId) {
        row.employmentId = await createEmployment(token, orgId, companyId, row.personId, hiredOn);
        await syncUserToWorkforce(user.id, orgId, user.id);
      }
      await giveShift(token, orgId, row.employmentId, hiredOn, ctx.state.work ?? {}, replaceShiftId);
    } catch (error) {
      console.error("[onboarding] register failed", user.id, error);
      failed.push(user.id);
    }
  }
  return failed;
}

/** คนเดียว (หลังเข้าร่วม / เปิดหน้าลงเวลา) — ไม่โยน error: ขึ้นทะเบียนไม่ได้ต้องไม่ทำให้เข้าร่วมทีมไม่ได้ */
export async function ensureRegistered(orgId: string, userId: string): Promise<boolean> {
  try {
    if (!(await selfSignupState(orgId))) return false;
    return await oneAtATime(orgId, async () => {
      const ctx = await selfSignupState(orgId);
      const user = await prisma.user.findFirst({ where: { orgId, id: userId, isActive: true }, select: USER_SELECT });
      return !!ctx && !!user && (await registerUsers(orgId, [user], ctx)).length === 0;
    });
  } catch (error) {
    console.error("[onboarding] ensureRegistered failed", userId, error);
    return false;
  }
}

/** ทุกคนที่ยังขาด — ผู้เรียกต้องอยู่ใน oneAtATime ของบริษัทแล้ว */
export async function registerWholeTeam(orgId: string, replaceShiftId?: string): Promise<string[]> {
  const ctx = await selfSignupState(orgId);
  if (!ctx) return [];
  const users = await prisma.user.findMany({ where: { orgId, isActive: true }, select: USER_SELECT, orderBy: { createdAt: "asc" } });
  return registerUsers(orgId, users, ctx, replaceShiftId);
}
