import { schema, withTenant } from '@workforce/db';
import { uuidv4, uuidv7 } from '@workforce/domain';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, createTestHarness, type TestHarness, type TestTenant } from './testing/test-app';

let harness: TestHarness;
let tenant: TestTenant;
let hrToken: string;
let adminToken: string;
let supervisorToken: string;
let dayShiftId: string;
let restShiftId: string;
let annualLeaveTypeId: string;
let unpaidLeaveTypeId: string;
let dayOffLeaveTypeId: string;

interface Employee {
  employmentId: string;
  personId: string;
  token: string;
}

async function createEmployee(name: string): Promise<Employee> {
  const person = await call(harness, 'POST', '/people', {
    token: hrToken,
    idempotencyKey: uuidv4(),
    payload: { first_name: name, last_name: 'ทดสอบ' },
  });
  const personId = person.body['id'] as string;

  const employment = await call(harness, 'POST', '/employments', {
    token: hrToken,
    idempotencyKey: uuidv4(),
    payload: {
      company_id: tenant.companyId,
      person_id: personId,
      employee_code: `W-${uuidv4().slice(0, 8)}`,
      employment_type: 'MONTHLY',
      hired_on: '2026-01-01',
    },
  });
  const employmentId = employment.body['id'] as string;

  const subject = `w|${uuidv4().slice(0, 8)}`;
  await harness.createPrincipal(tenant, { subject, roles: ['EMPLOYEE'], personId });

  await call(harness, 'POST', '/recurring-work-patterns', {
    token: adminToken,
    idempotencyKey: uuidv4(),
    payload: {
      employment_id: employmentId,
      monday_shift_id: dayShiftId,
      tuesday_shift_id: dayShiftId,
      wednesday_shift_id: dayShiftId,
      thursday_shift_id: dayShiftId,
      friday_shift_id: dayShiftId,
      saturday_shift_id: restShiftId,
      sunday_shift_id: restShiftId,
      effective_from: '2026-01-01',
    },
  });

  return { employmentId, personId, token: await harness.token(subject, tenant.tenantId) };
}

async function addEvent(employmentId: string, capturedAt: string, intent: string): Promise<void> {
  await withTenant(harness.database.db, tenant.tenantId, async (tx) => {
    await tx.insert(schema.rawTimeEvents).values({
      id: uuidv7(),
      tenantId: tenant.tenantId,
      companyId: tenant.companyId,
      employmentId,
      sourceType: 'MANUAL',
      eventIntent: intent,
      capturedAt: new Date(capturedAt),
      timeZone: 'Asia/Bangkok',
      payloadHash: Buffer.alloc(32),
      evidence: {},
      clientContext: {},
      status: 'ACCEPTED',
    });
  });
}

beforeAll(async () => {
  harness = await createTestHarness();
  tenant = await harness.createTenant('workflow');

  await harness.createPrincipal(tenant, { subject: 'f|hr', roles: ['HR_OFFICER'] });
  await harness.createPrincipal(tenant, { subject: 'f|admin', roles: ['TENANT_ADMIN', 'HR_OFFICER'] });
  await harness.createPrincipal(tenant, { subject: 'f|sup', roles: ['SUPERVISOR'] });
  hrToken = await harness.token('f|hr', tenant.tenantId);
  adminToken = await harness.token('f|admin', tenant.tenantId);
  supervisorToken = await harness.token('f|sup', tenant.tenantId);

  await call(harness, 'POST', '/work-policies', {
    token: adminToken,
    idempotencyKey: uuidv4(),
    payload: {
      company_id: tenant.companyId,
      code: 'STD',
      name: 'มาตรฐาน',
      late_mode: 'GRACE',
      grace_minutes: 15,
      effective_from: '2026-01-01',
    },
  });

  const day = await call(harness, 'POST', '/shifts', {
    token: adminToken,
    idempotencyKey: uuidv4(),
    payload: {
      company_id: tenant.companyId,
      code: 'DAY',
      name: 'กะกลางวัน',
      start: '08:00',
      end: '17:00',
      breaks: [{ start: '12:00', duration_minutes: 60, paid: false, auto_deduct: true }],
    },
  });
  dayShiftId = day.body['id'] as string;

  const rest = await call(harness, 'POST', '/shifts', {
    token: adminToken,
    idempotencyKey: uuidv4(),
    payload: {
      company_id: tenant.companyId,
      code: 'REST',
      name: 'หยุดประจำสัปดาห์',
      start: '00:00',
      end: '00:00',
      rest_day: true,
    },
  });
  restShiftId = rest.body['id'] as string;

  const annual = await call(harness, 'POST', '/leave-types', {
    token: hrToken,
    idempotencyKey: uuidv4(),
    payload: {
      company_id: tenant.companyId,
      code: 'ANNUAL',
      name: 'ลาพักร้อน',
      paid: true,
      unit: 'HALF_DAY',
      quota_minutes_per_year: 2880,
      effective_from: '2026-01-01',
    },
  });
  annualLeaveTypeId = annual.body['id'] as string;

  const unpaid = await call(harness, 'POST', '/leave-types', {
    token: hrToken,
    idempotencyKey: uuidv4(),
    payload: {
      company_id: tenant.companyId,
      code: 'UNPAID',
      name: 'ลาไม่รับค่าจ้าง',
      paid: false,
      unit: 'DAY',
      quota_minutes_per_year: 0,
      allow_negative: true,
      effective_from: '2026-01-01',
    },
  });
  unpaidLeaveTypeId = unpaid.body['id'] as string;

  const dayOff = await call(harness, 'POST', '/leave-types', {
    token: hrToken,
    idempotencyKey: uuidv4(),
    payload: {
      company_id: tenant.companyId,
      code: 'DAYOFF',
      name: 'วันหยุดประจำเดือน',
      paid: true,
      unit: 'DAY',
      quota_minutes_per_year: 0,
      allow_negative: true,
      auto_approve: true,
      monthly_quota_days: 6,
      effective_from: '2026-01-01',
    },
  });
  dayOffLeaveTypeId = dayOff.body['id'] as string;

  const on = await call(harness, 'POST', `/leave-types/${dayOffLeaveTypeId}/forfeit-swap`, {
    token: hrToken,
    idempotencyKey: uuidv4(),
    payload: { enabled: true },
  });
  expect(on.status).toBe(200);
  expect(on.body['forfeit_swap_since']).toBe('2026-08-01');
  // คนอื่นในบริษัทสแกนทุกวัน — ไม่ให้ถูกมองว่าเครื่องยังส่งข้อมูลไม่ถึง
  colleague = await createEmployee('เพื่อนร่วมงาน');
});

afterAll(async () => {
  await harness.close();
});

let colleague: Employee;

/* นาฬิกาเริ่ม ส. 1 ส.ค. 2026 09:00 ไทย · ขอสลับ 20 ส.ค. → 4 ส.ค. (อังคาร) */
const DAY = '2026-08-04';
const OLD = '2026-08-20';
const START = '2026-08-01T02:00:00.000Z';
const NEXT_MORNING = '2026-08-04T23:10:00.000Z'; // พ. 5 ส.ค. 06:10 ไทย

/** เลื่อนนาฬิกาแล้วออก token ใหม่ (อายุ 8 ชม.) */
async function at(instant: string): Promise<void> {
  harness.clock.set(instant);
  hrToken = await harness.token('f|hr', tenant.tenantId);
  adminToken = await harness.token('f|admin', tenant.tenantId);
  supervisorToken = await harness.token('f|sup', tenant.tenantId);
}
beforeEach(async () => {
  await at(START);
  await recalc(colleague.employmentId, DAY, ['2026-08-04T00:50:00Z']);
});

const post = (token: string, path: string, payload: unknown) =>
  call(harness, 'POST', path, { token, idempotencyKey: uuidv4(), payload });

async function recalc(employmentId: string, day: string, scans: string[] = []): Promise<void> {
  for (const scan of scans) await addEvent(employmentId, scan, 'CLOCK_IN');
  const res = await post(hrToken, '/attendance-results:recalculate', { employment_id: employmentId, from: day, to: day });
  expect(res.status).toBe(200);
}

const book = (e: Employee, day: string, swapFrom?: string, extra: Record<string, unknown> = {}) =>
  post(e.token, '/leave-requests', {
    employment_id: e.employmentId,
    leave_type_id: dayOffLeaveTypeId,
    starts_on: day,
    ends_on: day,
    total_minutes: 480,
    reason: 'ทดสอบ',
    ...(swapFrom === undefined ? {} : { swap_from_date: swapFrom }),
    ...extra,
  });

interface Scene { e: Employee; oldId: string; swapId: string }
/** ลงวันหยุด 20 ส.ค. แล้วขอสลับมา 4 ส.ค. */
async function scene(old = OLD, day = DAY): Promise<Scene> {
  const e = await createEmployee(`คน${uuidv4().slice(0, 4)}`);
  const o = await book(e, old);
  expect(o.body['status']).toBe('APPROVED');
  const s = await book(e, day, old);
  expect(s.body['status']).toBe('SUBMITTED');
  return { e, oldId: o.body['id'] as string, swapId: s.body['id'] as string };
}

const row = (id: string) =>
  withTenant(harness.database.db, tenant.tenantId, async (tx) =>
    (await tx.select().from(schema.leaveRequests).where(eq(schema.leaveRequests.id, id)))[0]!,
  );
const ledger = (id: string) =>
  withTenant(harness.database.db, tenant.tenantId, async (tx) =>
    (await tx.select().from(schema.leaveBalanceLedger).where(eq(schema.leaveBalanceLedger.leaveRequestId, id)))
      .map((l) => `${l.entryType}${l.minutes}`).sort(),
  );
/** ผลรวมใบ: เดิม/สลับ/ผล */
async function state(s: Scene): Promise<string> {
  const [o, w] = [await row(s.oldId), await row(s.swapId)];
  return `${o.status}/${w.status}/${w.swapOutcome ?? '-'}`;
}
async function settle(s: Scene | string[]) {
  const ids = Array.isArray(s) ? s : [s.swapId];
  const res = await post(supervisorToken, '/leave-swaps/settle', { request_ids: ids });
  expect(res.status).toBe(200);
  return res.body as { items: { outcome: string; was_forfeited: boolean; was_pending: boolean }[]; waiting: number };
}
async function dayResult(e: Employee, day: string) {
  return withTenant(harness.database.db, tenant.tenantId, async (tx) =>
    (await tx.select().from(schema.attendanceResults).where(eq(schema.attendanceResults.employmentId, e.employmentId)))
      .find((r) => r.workDate === day && r.isCurrent)!,
  );
}
async function absentSettled(): Promise<Scene> {
  const s = await scene();
  await at(NEXT_MORNING);
  s.e.token = await freshToken(s.e);
  await recalc(s.e.employmentId, DAY);
  await settle(s);
  expect(await state(s)).toBe('FORFEITED/SUBMITTED/FORFEITED');
  return s;
}
const freshToken = (e: Employee) =>
  withTenant(harness.database.db, tenant.tenantId, async (tx) => {
    const p = (await tx.select().from(schema.principals).where(eq(schema.principals.personId, e.personId)))[0]!;
    return harness.token(p.subject, tenant.tenantId);
  });

describe('มาทำงานในวันที่ขอหยุด', () => {
  for (const [label, scan] of [['ตรงเวลา', '2026-08-04T00:50:00Z'], ['สาย', '2026-08-04T01:30:00Z']] as const) {
    it(`${label} → วันหยุดเดิมยังอยู่ และปิดคำขอที่ค้าง`, async () => {
      const s = await scene();
      await at(NEXT_MORNING);
      await recalc(s.e.employmentId, DAY, [scan]);
      await addEvent(s.e.employmentId, '2026-08-04T10:05:00Z', 'CLOCK_OUT');
      await recalc(s.e.employmentId, DAY);
      const r = await settle(s);
      expect(r.items).toMatchObject([{ outcome: 'RETURNED', was_pending: true }]);
      expect(await state(s)).toBe('APPROVED/REJECTED/RETURNED');
      expect(await ledger(s.swapId)).toEqual(['RELEASE480', 'RESERVE-480']);
      const d = await dayResult(s.e, DAY);
      // ส่วนที่สายถูกนับแบบเดิม ไม่ใช่ขาดทั้งวัน
      expect(d.absenceMinutes).toBeLessThan(60);
      expect(d.lateMinutes > 0).toBe(label === 'สาย');
    });
  }
  it('Boss กดไม่อนุมัติไปแล้ว → วันหยุดเดิมยังอยู่', async () => {
    const s = await scene();
    await post(supervisorToken, `/leave-requests/${s.swapId}/decide`, { outcome: 'REJECTED', reason: 'งานเยอะ' });
    await at(NEXT_MORNING);
    await recalc(s.e.employmentId, DAY, ['2026-08-04T00:50:00Z']);
    await settle(s);
    expect(await state(s)).toBe('APPROVED/REJECTED/RETURNED');
  });
});

describe('ไม่มาทำงาน', () => {
  it('ปล่อยค้าง → เสียวันเดิม ต้องมาทำงานวันนั้น และโควตาไม่คืน', async () => {
    const s = await absentSettled();
    expect(await ledger(s.oldId)).toEqual(['CONSUME-480', 'RELEASE480', 'RESERVE-480']);
    // วันเดิมกลายเป็นวันทำงาน: ไม่มา = ขาด ไม่ใช่วันหยุด
    await at('2026-08-20T23:10:00.000Z');
    await recalc(s.e.employmentId, OLD);
    const d = await dayResult(s.e, OLD);
    expect(d.isOnLeave).toBe(false);
    expect(d.absenceMinutes).toBeGreaterThan(0);
  });
  it('Boss กดไม่อนุมัติ → เสียวันเดิม', async () => {
    const s = await scene();
    await post(supervisorToken, `/leave-requests/${s.swapId}/decide`, { outcome: 'REJECTED', reason: 'งานเยอะ' });
    await at(NEXT_MORNING);
    await recalc(s.e.employmentId, DAY);
    expect((await settle(s)).items).toMatchObject([{ outcome: 'FORFEITED', was_pending: false }]);
    expect(await state(s)).toBe('FORFEITED/REJECTED/FORFEITED');
  });
  it('รันซ้ำไม่ตัดซ้ำ ไม่แจ้งซ้ำ', async () => {
    const s = await absentSettled();
    const again = await settle(s);
    expect(again.items).toEqual([]);
    expect(await state(s)).toBe('FORFEITED/SUBMITTED/FORFEITED');
  });
  it('วันที่ถูกตัดยังนับโควตา ลงวันใหม่แทนไม่ได้', async () => {
    const s = await absentSettled();
    for (const d of ['24', '25', '26', '27', '28']) {
      expect((await book(s.e, `2026-08-${d}`)).status).toBe(201);
    }
    const seventh = await book(s.e, '2026-08-31');
    expect(seventh.status).toBe(400);
    expect(JSON.stringify(seventh.body)).toContain('monthly quota exceeded');
  });
  it('ขอสลับวันเดียวกันสองใบ ตัดครั้งเดียว', async () => {
    const s = await scene();
    const o2 = await book(s.e, '2026-08-21');
    // ตั้งแต่ 13/12/2569 ยื่นสลับมาวันที่มีคำขอค้างอยู่แล้วไม่ได้ (ชื่อซ้ำในปฏิทิน)
    const blocked = await book(s.e, DAY, '2026-08-21');
    expect(blocked.status).toBe(400);
    expect(JSON.stringify(blocked.body)).toContain('this day already has the same leave type');
    // ข้อมูลเก่าก่อนกันซ้ำ — ยื่นไปวันอื่นแล้วย้ายมาวันเดียวกันตรงในฐานข้อมูล ยังต้องตัดครั้งเดียว
    const w2 = await book(s.e, '2026-08-05', '2026-08-21');
    await withTenant(harness.database.db, tenant.tenantId, async (tx) =>
      tx.update(schema.leaveRequests).set({ startsOn: DAY, endsOn: DAY }).where(eq(schema.leaveRequests.id, w2.body['id'] as string)),
    );
    await at(NEXT_MORNING);
    await recalc(s.e.employmentId, DAY);
    await settle([s.swapId, w2.body['id'] as string]);
    expect([(await row(s.oldId)).status, (await row(o2.body['id'] as string)).status].sort()).toEqual(['APPROVED', 'FORFEITED']);
  });
  it('ยื่นสลับใหม่จากวันเดิมหลังถูกไม่อนุมัติ → ใบใหม่ถูกปิดเมื่อวันเดิมโดนตัด', async () => {
    const s = await scene();
    await post(supervisorToken, `/leave-requests/${s.swapId}/decide`, { outcome: 'REJECTED', reason: 'x' });
    const w2 = await book(s.e, '2026-08-12', OLD);
    await at(NEXT_MORNING);
    await recalc(s.e.employmentId, DAY);
    await settle(s);
    expect((await row(w2.body['id'] as string)).status).toBe('REJECTED');
    expect(await ledger(w2.body['id'] as string)).toEqual(['RELEASE480', 'RESERVE-480']);
  });
});

describe('ยังไม่ตัด', () => {
  it('วันนั้นยังไม่จบ', async () => {
    const s = await scene();
    await at('2026-08-04T13:00:00.000Z');
    await recalc(s.e.employmentId, DAY);
    expect((await settle(s)).items).toEqual([]);
    expect(await state(s)).toBe('APPROVED/SUBMITTED/-');
  });
  it('ไม่มีผลลงเวลา → รอ', async () => {
    const s = await scene();
    await at(NEXT_MORNING);
    expect((await settle(s)).waiting).toBe(1);
    expect(await state(s)).toBe('APPROVED/SUBMITTED/-');
  });
  it('มีคำขอแก้เวลาค้าง (ลืมสแกน) → รอ', async () => {
    const s = await scene();
    await at(NEXT_MORNING);
    await recalc(s.e.employmentId, DAY);
    await withTenant(harness.database.db, tenant.tenantId, async (tx) => {
      await tx.insert(schema.timeEventAdjustments).values({
        id: uuidv7(), tenantId: tenant.tenantId, companyId: tenant.companyId, employmentId: s.e.employmentId,
        workDate: DAY, adjustmentType: 'ADD_PUNCH', punchAt: new Date('2026-08-04T01:00:00Z'), eventIntent: 'CLOCK_IN', reason: 'FORGOT_PUNCH',
      });
    });
    expect((await settle(s)).waiting).toBe(1);
    expect(await state(s)).toBe('APPROVED/SUBMITTED/-');
  });
  it('มีลาป่วยของวันนั้นรออนุมัติ → รอ · ไม่อนุมัติแล้วค่อยตัด', async () => {
    const s = await scene();
    const sick = await post(s.e.token, '/leave-requests', {
      employment_id: s.e.employmentId, leave_type_id: unpaidLeaveTypeId, starts_on: DAY, ends_on: DAY, total_minutes: 480, reason: 'ป่วย',
    });
    await at(NEXT_MORNING);
    await recalc(s.e.employmentId, DAY);
    expect((await settle(s)).waiting).toBe(1);
    await post(supervisorToken, `/leave-requests/${sick.body['id'] as string}/decide`, { outcome: 'REJECTED', reason: 'x' });
    await recalc(s.e.employmentId, DAY);
    await settle(s);
    expect(await state(s)).toBe('FORFEITED/SUBMITTED/FORFEITED');
  });
  it('ลาป่วยอนุมัติแล้ว → ไม่ตัด', async () => {
    const s = await scene();
    const sick = await post(s.e.token, '/leave-requests', {
      employment_id: s.e.employmentId, leave_type_id: unpaidLeaveTypeId, starts_on: DAY, ends_on: DAY, total_minutes: 480, reason: 'ป่วย',
    });
    await post(supervisorToken, `/leave-requests/${sick.body['id'] as string}/decide`, { outcome: 'APPROVED', reason: 'ok' });
    await at(NEXT_MORNING);
    await recalc(s.e.employmentId, DAY);
    expect((await settle(s)).items).toMatchObject([{ outcome: 'RETURNED' }]);
    expect((await row(s.oldId)).status).toBe('APPROVED');
  });
  it('วันนั้นเป็นวันหยุดประจำสัปดาห์ → ไม่ตัด', async () => {
    const s = await scene(OLD, '2026-08-08');
    await at('2026-08-08T23:10:00.000Z');
    await recalc(s.e.employmentId, '2026-08-08');
    expect((await settle(s)).items).toMatchObject([{ outcome: 'RETURNED' }]);
    expect((await row(s.oldId)).status).toBe('APPROVED');
  });
  it('ทั้งบริษัทไม่มีใครสแกน → รอ แล้วส่งให้ HR ดู', async () => {
    const s = await scene(OLD, '2026-08-10');
    await at('2026-08-10T23:10:00.000Z');
    await recalc(s.e.employmentId, '2026-08-10');
    expect((await settle(s)).waiting).toBe(1);
    await at('2026-08-14T23:10:00.000Z');
    expect((await settle(s)).items).toMatchObject([{ outcome: 'REVIEW' }]);
    expect((await row(s.oldId)).status).toBe('APPROVED');
  });
  it('วันเดิมมาถึงแล้ว → HR ดูเอง', async () => {
    const s = await scene('2026-08-05');
    await at(NEXT_MORNING);
    await recalc(s.e.employmentId, DAY);
    expect((await settle(s)).items).toMatchObject([{ outcome: 'REVIEW' }]);
    expect((await row(s.oldId)).status).toBe('APPROVED');
  });
  it('ขอครึ่งวัน → HR ดูเอง', async () => {
    const e = await createEmployee('ครึ่งวัน');
    const o = await book(e, OLD);
    const w = await book(e, DAY, OLD, { half_day_start: true, total_minutes: 240 });
    await at(NEXT_MORNING);
    await recalc(e.employmentId, DAY);
    expect((await settle([w.body['id'] as string])).items).toMatchObject([{ outcome: 'REVIEW' }]);
    expect((await row(o.body['id'] as string)).status).toBe('APPROVED');
  });
  it('อนุมัติทัน → ไม่เข้าคิวตัดสิน', async () => {
    const s = await scene();
    await post(supervisorToken, `/leave-requests/${s.swapId}/decide`, { outcome: 'APPROVED', reason: 'ok' });
    await at(NEXT_MORNING);
    await recalc(s.e.employmentId, DAY);
    expect((await settle(s)).items).toEqual([]);
    expect(await state(s)).toBe('CANCELLED/APPROVED/-');
  });
  it('ยื่นย้อนหลัง → ไม่เข้ากติกา', async () => {
    const e = await createEmployee('ย้อนหลัง');
    const o = await book(e, OLD);
    await at(NEXT_MORNING);
    e.token = await freshToken(e);
    const w = await book(e, DAY, OLD);
    await recalc(e.employmentId, DAY);
    expect((await settle([w.body['id'] as string])).items).toEqual([]);
    expect((await row(o.body['id'] as string)).status).toBe('APPROVED');
  });
  it('ประเภทอื่นที่ไม่ได้เปิด → ไม่แตะ', async () => {
    const e = await createEmployee('ลาอื่น');
    const leave = (day: string, swap?: string) => post(e.token, '/leave-requests', {
      employment_id: e.employmentId, leave_type_id: unpaidLeaveTypeId, starts_on: day, ends_on: day, total_minutes: 480, reason: 'x',
      ...(swap === undefined ? {} : { swap_from_date: swap }),
    });
    const o = await leave(OLD);
    await post(supervisorToken, `/leave-requests/${o.body['id'] as string}/decide`, { outcome: 'APPROVED', reason: 'ok' });
    const w = await leave(DAY, OLD);
    await at(NEXT_MORNING);
    await recalc(e.employmentId, DAY);
    expect((await settle([w.body['id'] as string])).items).toEqual([]);
    expect((await row(o.body['id'] as string)).status).toBe('APPROVED');
  });
});

describe('หลังตัดแล้ว', () => {
  it('อนุมัติทีหลัง → วันที่หยุดเป็น Day-Off วันเดิมยกเลิก ยอดไม่เพี้ยน', async () => {
    const s = await absentSettled();
    const r = await post(supervisorToken, `/leave-requests/${s.swapId}/decide`, { outcome: 'APPROVED', reason: 'ok' });
    expect(r.status).toBe(200);
    expect(await state(s)).toBe('CANCELLED/APPROVED/-');
    expect(await ledger(s.oldId)).toEqual(['CONSUME-480', 'CONSUME480', 'RELEASE480', 'RESERVE-480']);
    expect(await ledger(s.swapId)).toEqual(['CONSUME-480', 'RELEASE480', 'RESERVE-480']);
    await recalc(s.e.employmentId, DAY);
    const d = await dayResult(s.e, DAY);
    expect(d.absenceMinutes).toBe(0);
  });
  it('กดไม่อนุมัติทีหลัง → ยังถูกตัดอยู่', async () => {
    const s = await absentSettled();
    await post(supervisorToken, `/leave-requests/${s.swapId}/decide`, { outcome: 'REJECTED', reason: 'x' });
    await settle(s);
    expect(await state(s)).toBe('FORFEITED/REJECTED/FORFEITED');
  });
  it('แก้เวลาทีหลังว่ามาทำงาน → คืนวันเดิมเอง', async () => {
    const s = await absentSettled();
    await recalc(s.e.employmentId, DAY, ['2026-08-04T00:50:00Z']);
    expect((await settle(s)).items).toMatchObject([{ outcome: 'RETURNED', was_forfeited: true }]);
    expect((await row(s.oldId)).status).toBe('APPROVED');
  });
  it('รู้ทีหลังว่ามาทำงาน แต่วันเดิมผ่านไปแล้ว → HR ดูเอง', async () => {
    const s = await absentSettled();
    await at('2026-08-21T23:10:00.000Z');
    await recalc(s.e.employmentId, DAY, ['2026-08-04T00:50:00Z']);
    expect((await settle(s)).items).toMatchObject([{ outcome: 'REVIEW', was_forfeited: true }]);
    expect((await row(s.oldId)).status).toBe('FORFEITED');
  });
  it('HR คืนให้ → กลับเป็นวันหยุด และไม่ถูกตัดซ้ำ · พนักงานคืนเองไม่ได้', async () => {
    const s = await absentSettled();
    expect((await post(s.e.token, `/leave-requests/${s.oldId}/restore-forfeited`, { reason: 'x' })).status).toBe(403);
    expect((await post(hrToken, `/leave-requests/${s.oldId}/restore-forfeited`, { reason: 'เข้าใจผิด' })).status).toBe(200);
    expect(await state(s)).toBe('APPROVED/SUBMITTED/RESTORED');
    expect((await settle(s)).items).toEqual([]);
    expect((await post(hrToken, `/leave-requests/${s.oldId}/restore-forfeited`, { reason: 'อีก' })).status).toBe(409);
    await at('2026-08-20T23:10:00.000Z');
    await recalc(s.e.employmentId, OLD);
    expect((await dayResult(s.e, OLD)).absenceMinutes).toBe(0);
  });
  it('มีลาอื่นทับวันเดิมแล้ว → HR คืนไม่ได้', async () => {
    const s = await absentSettled();
    expect((await book(s.e, OLD)).status).toBe(201);
    expect((await post(hrToken, `/leave-requests/${s.oldId}/restore-forfeited`, { reason: 'x' })).status).toBe(409);
  });
  it('ยกเลิกวันที่ถูกตัดไม่ได้ ทั้งเจ้าตัวและ HR', async () => {
    const s = await absentSettled();
    expect((await post(s.e.token, `/leave-requests/${s.oldId}/cancel`, { reason: 'x' })).status).toBe(409);
    expect((await post(hrToken, `/leave-requests/${s.oldId}/cancel-for`, { reason: 'x' })).status).toBe(409);
  });
});

describe('กันเลี่ยง', () => {
  it('ก่อนถึงวัน ยกเลิกคำขอสลับได้ตามปกติ', async () => {
    const s = await scene();
    expect((await post(s.e.token, `/leave-requests/${s.swapId}/cancel`, { reason: 'เปลี่ยนใจ' })).status).toBe(200);
  });
  it('ถึงวันแล้ว เจ้าตัวยกเลิกคำขอ/ยกเลิกวันเดิมไม่ได้ แต่ HR ยกเลิกแทนได้', async () => {
    const s = await scene();
    await at('2026-08-04T02:00:00.000Z');
    s.e.token = await freshToken(s.e);
    expect((await post(s.e.token, `/leave-requests/${s.swapId}/cancel`, { reason: 'x' })).status).toBe(409);
    expect((await post(s.e.token, `/leave-requests/${s.oldId}/cancel`, { reason: 'x' })).status).toBe(409);
    expect((await post(hrToken, `/leave-requests/${s.swapId}/cancel-for`, { reason: 'x' })).status).toBe(200);
  });
  it('วันหยุดอื่นที่ไม่เกี่ยวยังยกเลิกได้', async () => {
    const s = await scene();
    const other = await book(s.e, '2026-08-25');
    await at('2026-08-04T02:00:00.000Z');
    s.e.token = await freshToken(s.e);
    expect((await post(s.e.token, `/leave-requests/${other.body['id'] as string}/cancel`, { reason: 'x' })).status).toBe(200);
  });
  it('หลังมาทำงานและคืนแล้ว ยกเลิกวันเดิมได้ตามปกติ', async () => {
    const s = await scene();
    await at(NEXT_MORNING);
    s.e.token = await freshToken(s.e);
    await recalc(s.e.employmentId, DAY, ['2026-08-04T00:50:00Z']);
    await settle(s);
    expect((await post(s.e.token, `/leave-requests/${s.oldId}/cancel`, { reason: 'x' })).status).toBe(200);
  });
});

describe('สิทธิ์และสวิตช์', () => {
  it('พนักงานสั่งตัดสินเองหรือเปิดสวิตช์ไม่ได้', async () => {
    const e = await createEmployee('ไม่มีสิทธิ์');
    expect((await post(e.token, '/leave-swaps/settle', { request_ids: [] })).status).toBe(403);
    expect((await call(harness, 'GET', '/leave-swaps/due', { token: e.token })).status).toBe(403);
    expect((await post(e.token, `/leave-types/${dayOffLeaveTypeId}/forfeit-swap`, { enabled: false })).status).toBe(403);
  });
  it('เปิดกับประเภทที่ต้องอนุมัติ (พักร้อน/ลาป่วย) ไม่ได้', async () => {
    expect((await post(hrToken, `/leave-types/${annualLeaveTypeId}/forfeit-swap`, { enabled: true })).status).toBe(400);
  });
  it('เปิดซ้ำไม่เลื่อนวันเริ่ม', async () => {
    await at(NEXT_MORNING);
    const r = await post(hrToken, `/leave-types/${dayOffLeaveTypeId}/forfeit-swap`, { enabled: true });
    expect(r.body['forfeit_swap_since']).toBe('2026-08-01');
  });
  it('รายการที่ต้องตัดสินมีใบที่ถึงกำหนด และไม่มีใบที่ตัดสินจบแล้ว', async () => {
    const s = await scene();
    const ids = async () => ((await call(harness, 'GET', '/leave-swaps/due', { token: supervisorToken })).body['items'] as { request_id: string }[]).map((i) => i.request_id);
    expect(await ids()).not.toContain(s.swapId);
    await at(NEXT_MORNING);
    expect(await ids()).toContain(s.swapId);
    await recalc(s.e.employmentId, DAY, ['2026-08-04T00:50:00Z']);
    await settle(s);
    expect(await ids()).not.toContain(s.swapId);
  });
  it('log บันทึกเป็นระบบ ไม่ใช่ชื่อคนที่ยืมสิทธิ์', async () => {
    const s = await absentSettled();
    const rows = await withTenant(harness.database.db, tenant.tenantId, async (tx) =>
      tx.select().from(schema.auditEvents).where(eq(schema.auditEvents.resourceId, s.oldId)));
    expect(rows.find((r) => r.action === 'leave.request.swap_forfeited')?.actorType).toBe('SYSTEM');
  });
  it('ปิดสวิตช์ = ไม่ตัด (ต้องเป็นเทสต์สุดท้าย) · เปิดใหม่ไม่ย้อนหลัง', async () => {
    const s = await scene();
    await post(hrToken, `/leave-types/${dayOffLeaveTypeId}/forfeit-swap`, { enabled: false });
    await at(NEXT_MORNING);
    await recalc(s.e.employmentId, DAY);
    expect((await settle(s)).items).toEqual([]);
    await post(hrToken, `/leave-types/${dayOffLeaveTypeId}/forfeit-swap`, { enabled: true });
    expect((await settle(s)).items).toEqual([]);
    expect(await state(s)).toBe('APPROVED/SUBMITTED/-');
  });
});
