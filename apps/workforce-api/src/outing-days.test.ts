import { schema, withTenant } from '@workforce/db';
import { uuidv4, uuidv7 } from '@workforce/domain';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createTestHarness, type TestHarness, type TestTenant } from './testing/test-app';

/**
 * วัน outing ทั้งบริษัท (workforce.outing_days, migration 0026 · ผู้ใช้ 7/12/2569)
 *
 * บริษัทที่ใช้ Holiday สะสม: วันในปฏิทินวันหยุด = ตัวนับสิทธิ์ ยังเป็นวันทำงาน (ไม่มา = ขาด)
 * แต่วัน outing = หยุดจริงได้ค่าจ้าง เฉพาะคนที่อยู่ในรายชื่อ (NULL = ทุกคน)
 */

let harness: TestHarness;
let tenant: TestTenant;
let hrToken: string;
let adminToken: string;
let supervisorToken: string;
let dayShiftId: string;
let restShiftId: string;

const post = (token: string, path: string, payload: unknown) =>
  call(harness, 'POST', path, { token, idempotencyKey: uuidv4(), payload });

async function createEmployee(name: string): Promise<string> {
  const person = await post(hrToken, '/people', { first_name: name, last_name: 'ทดสอบ' });
  const employment = await post(hrToken, '/employments', {
    company_id: tenant.companyId,
    person_id: person.body['id'] as string,
    employee_code: `O-${uuidv4().slice(0, 8)}`,
    employment_type: 'MONTHLY',
    hired_on: '2026-01-01',
  });
  const employmentId = employment.body['id'] as string;
  await post(adminToken, '/recurring-work-patterns', {
    employment_id: employmentId,
    monday_shift_id: dayShiftId,
    tuesday_shift_id: dayShiftId,
    wednesday_shift_id: dayShiftId,
    thursday_shift_id: dayShiftId,
    friday_shift_id: dayShiftId,
    saturday_shift_id: restShiftId,
    sunday_shift_id: restShiftId,
    effective_from: '2026-01-01',
  });
  return employmentId;
}

async function result(employmentId: string, day: string) {
  const res = await post(hrToken, '/attendance-results:recalculate', { employment_id: employmentId, from: day, to: day });
  expect(res.status).toBe(200);
  return withTenant(harness.database.db, tenant.tenantId, async (tx) =>
    (await tx.select().from(schema.attendanceResults).where(eq(schema.attendanceResults.employmentId, employmentId)))
      .find((r) => r.workDate === day && r.isCurrent)!,
  );
}

async function addOuting(startsOn: string, endsOn: string, employmentIds: string[] | null): Promise<void> {
  await withTenant(harness.database.db, tenant.tenantId, async (tx) => {
    await tx.insert(schema.outingDays).values({
      id: uuidv7(),
      tenantId: tenant.tenantId,
      startsOn,
      endsOn,
      name: 'เที่ยวบริษัท',
      appliesTo: employmentIds === null ? 'all' : 'staff',
      employmentIds,
    });
  });
}

let a: string;
let b: string;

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

const exceptionsOn = (employmentId: string, day: string) =>
  withTenant(harness.database.db, tenant.tenantId, async (tx) =>
    (await tx.select().from(schema.attendanceExceptions).where(eq(schema.attendanceExceptions.employmentId, employmentId)))
      .filter((x) => x.workDate === day)
      .map((x) => x.code),
  );

beforeAll(async () => {
  harness = await createTestHarness();
  tenant = await harness.createTenant('outing');
  await harness.createPrincipal(tenant, { subject: 'o|hr', roles: ['HR_OFFICER'] });
  await harness.createPrincipal(tenant, { subject: 'o|admin', roles: ['TENANT_ADMIN', 'HR_OFFICER'] });
  await harness.createPrincipal(tenant, { subject: 'o|sup', roles: ['SUPERVISOR'] });
  hrToken = await harness.token('o|hr', tenant.tenantId);
  adminToken = await harness.token('o|admin', tenant.tenantId);
  supervisorToken = await harness.token('o|sup', tenant.tenantId);

  await post(adminToken, '/work-policies', {
    company_id: tenant.companyId,
    code: 'STD',
    name: 'มาตรฐาน',
    late_mode: 'GRACE',
    grace_minutes: 15,
    effective_from: '2026-01-01',
  });
  const day = await post(adminToken, '/shifts', {
    company_id: tenant.companyId,
    code: 'DAY',
    name: 'กะกลางวัน',
    start: '08:00',
    end: '17:00',
    breaks: [{ start: '12:00', duration_minutes: 60, paid: false, auto_deduct: true }],
  });
  dayShiftId = day.body['id'] as string;
  const rest = await post(adminToken, '/shifts', {
    company_id: tenant.companyId,
    code: 'REST',
    name: 'หยุดประจำสัปดาห์',
    start: '00:00',
    end: '00:00',
    rest_day: true,
  });
  restShiftId = rest.body['id'] as string;

  // บริษัทใช้ Holiday สะสม (เหมือนบริษัทผู้ใช้) — ปฏิทินวันหยุดไม่ใช่วันหยุดจริง
  const holidayType = await post(hrToken, '/leave-types', {
    company_id: tenant.companyId,
    code: 'HOLIDAY',
    name: 'Holiday',
    paid: true,
    unit: 'DAY',
    quota_minutes_per_year: 0,
    allow_negative: true,
    effective_from: '2026-01-01',
  });
  await withTenant(harness.database.db, tenant.tenantId, async (tx) => {
    await tx
      .update(schema.leaveTypes)
      .set({ accruesFromHolidays: true })
      .where(eq(schema.leaveTypes.id, holidayType.body['id'] as string));
  });
  const calendar = await post(adminToken, '/holiday-calendars', {
    company_id: tenant.companyId,
    code: 'TH',
    name: 'ไทย',
  });
  await post(adminToken, `/holiday-calendars/${calendar.body['id'] as string}/dates`, {
    dates: [{ holiday_date: '2026-08-12', name: 'วันแม่แห่งชาติ', paid: true }],
  });

  a = await createEmployee('เอ');
  b = await createEmployee('บี');
});

afterAll(async () => {
  await harness.close();
});

describe('วัน outing ทั้งบริษัท', () => {
  it('ไม่มีวัน outing = เหมือนเดิม: วันหยุดในปฏิทินของบริษัท Holiday สะสม ยังเป็นวันทำงาน', async () => {
    const r = await result(a, '2026-08-12');
    expect(r.isHoliday).toBe(false);
    expect(r.absenceMinutes).toBeGreaterThan(0);
  });

  it('outing ทุกคน 2 วัน → หยุดได้ค่าจ้าง ไม่ขาดงาน ทั้งสองวัน ทั้งสองคน', async () => {
    await addOuting('2026-08-13', '2026-08-14', null);
    for (const e of [a, b]) {
      for (const d of ['2026-08-13', '2026-08-14']) {
        const r = await result(e, d);
        expect(r.isHoliday).toBe(true);
        expect(r.absenceMinutes).toBe(0);
      }
    }
    // วันถัดไปกลับเป็นวันทำงาน
    expect((await result(a, '2026-08-17')).absenceMinutes).toBeGreaterThan(0);
  });

  it('outing เฉพาะบางคน → คนในรายชื่อหยุด คนอื่นยังเป็นวันทำงาน', async () => {
    await addOuting('2026-08-18', '2026-08-18', [a]);
    const ra = await result(a, '2026-08-18');
    expect(ra.isHoliday).toBe(true);
    expect(ra.absenceMinutes).toBe(0);
    const rb = await result(b, '2026-08-18');
    expect(rb.isHoliday).toBe(false);
    expect(rb.absenceMinutes).toBeGreaterThan(0);
  });

  it('ไม่ลงเวลาเลย ไม่ยื่นลา → ไม่มีสาย ไม่มีขาด ไม่มีรายการผิดปกติให้ HR ตาม', async () => {
    const c = await createEmployee('ซี');
    await addOuting('2026-08-20', '2026-08-21', null);
    for (const d of ['2026-08-20', '2026-08-21']) {
      const r = await result(c, d);
      expect(r.isHoliday).toBe(true);
      expect(r.isOnLeave).toBe(false);
      expect(r.lateMinutes).toBe(0);
      expect(r.absenceMinutes).toBe(0);
      expect(r.earlyOutMinutes).toBe(0);
      expect(r.hasBlockingException).toBe(false);
      expect(await exceptionsOn(c, d)).toEqual([]);
    }
  });

  it('ใบลงเวลาทั้งงวด: วันหยุดพิเศษไม่นับเป็นวันต้องมา และไม่มีนาทีขาดงาน', async () => {
    const d = await createEmployee('ดี');
    await addOuting('2026-08-25', '2026-08-26', [d]);
    const period = await post(hrToken, '/timesheet-periods', {
      company_id: tenant.companyId,
      name: `งวดหยุดพิเศษ ${uuidv4().slice(0, 6)}`,
      starts_on: '2026-08-24',
      ends_on: '2026-08-28',
    });
    expect(period.status).toBe(201);
    const periodId = period.body['id'] as string;
    // มาทำงาน จ. 24, พฤ. 27, ศ. 28 ตรงเวลา · อ. 25–พ. 26 หยุดพิเศษ ไม่ได้มา
    for (const day of ['2026-08-24', '2026-08-27', '2026-08-28']) {
      await addEvent(d, `${day}T00:55:00Z`, 'CLOCK_IN');
      await addEvent(d, `${day}T10:05:00Z`, 'CLOCK_OUT');
    }
    for (const day of ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28']) await result(d, day);
    await post(hrToken, `/timesheet-periods/${periodId}/generate`, {});
    const sheets = await call(harness, 'GET', `/timesheet-periods/${periodId}/timesheets`, { token: hrToken });
    const sheet = (sheets.body['items'] as Record<string, unknown>[]).find((i) => i['employment_id'] === d)!;
    expect(sheet['scheduled_days']).toBe(3);
    expect(sheet['worked_days']).toBe(3);
    expect(sheet['absence_minutes']).toBe(0);
    expect(sheet['late_minutes']).toBe(0);
  });

  it('ใครมาทำงานในวันหยุดพิเศษ → ไม่สาย เวลาที่มาเป็น OT วันหยุด (ต้องอนุมัติเหมือนเดิม)', async () => {
    const e = await createEmployee('อี');
    await addOuting('2026-08-31', '2026-08-31', [e]);
    await addEvent(e, '2026-08-31T02:30:00Z', 'CLOCK_IN'); // 09:30 สายถ้าเป็นวันทำงาน
    await addEvent(e, '2026-08-31T06:30:00Z', 'CLOCK_OUT');
    const r = await result(e, '2026-08-31');
    expect(r.isHoliday).toBe(true);
    expect(r.lateMinutes).toBe(0);
    expect(r.otCandidateMinutes).toBeGreaterThan(0);
    const decided = await call(harness, 'POST', '/overtime-requests:decide', {
      token: supervisorToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: e, work_date: '2026-08-31', decision: 'APPROVE', approved_minutes: null, reason: 'เฝ้าออฟฟิศ' },
    });
    expect(decided.status).toBe(201);
    expect(decided.body['ot_category']).toBe('PUBLIC_HOLIDAY');
  });

  it('ลบวันหยุดพิเศษแล้วคำนวณใหม่ → กลับเป็นวันทำงาน (ไม่มา = ขาด)', async () => {
    const f = await createEmployee('เอฟ');
    await addOuting('2026-09-01', '2026-09-01', [f]);
    expect((await result(f, '2026-09-01')).isHoliday).toBe(true);
    await withTenant(harness.database.db, tenant.tenantId, async (tx) => {
      await tx.delete(schema.outingDays).where(eq(schema.outingDays.startsOn, '2026-09-01'));
    });
    const r = await result(f, '2026-09-01');
    expect(r.isHoliday).toBe(false);
    expect(r.absenceMinutes).toBeGreaterThan(0);
  });
});
