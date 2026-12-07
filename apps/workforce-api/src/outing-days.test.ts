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

beforeAll(async () => {
  harness = await createTestHarness();
  tenant = await harness.createTenant('outing');
  await harness.createPrincipal(tenant, { subject: 'o|hr', roles: ['HR_OFFICER'] });
  await harness.createPrincipal(tenant, { subject: 'o|admin', roles: ['TENANT_ADMIN', 'HR_OFFICER'] });
  hrToken = await harness.token('o|hr', tenant.tenantId);
  adminToken = await harness.token('o|admin', tenant.tenantId);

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
});
