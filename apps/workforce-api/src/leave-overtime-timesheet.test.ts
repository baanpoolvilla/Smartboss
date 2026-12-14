import { schema, withTenant } from '@workforce/db';
import { LocalDate, uuidv4, uuidv7 } from '@workforce/domain';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

async function grantLeave(employmentId: string, leaveTypeId: string, minutes: number): Promise<void> {
  const response = await call(harness, 'POST', '/leave-balances:grant', {
    token: hrToken,
    idempotencyKey: uuidv4(),
    payload: {
      employment_id: employmentId,
      leave_type_id: leaveTypeId,
      period_year: 2026,
      minutes,
      reason: 'สิทธิ์ประจำปี 2569',
    },
  });
  expect(response.status).toBe(201);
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
}, 180_000);

afterAll(async () => {
  await harness.close();
});

describe('leave balance ledger', () => {
  it('derives the balance from ledger entries, never from a stored total', async () => {
    const employee = await createEmployee('สิทธิ์ลา');
    await grantLeave(employee.employmentId, annualLeaveTypeId, 2880);

    const balance = await call(
      harness,
      'GET',
      `/leave-balances?employment_id=${employee.employmentId}&period_year=2026`,
      { token: hrToken },
    );

    const items = balance.body['items'] as { available_minutes: number; granted_minutes: number }[];
    expect(items[0]?.granted_minutes).toBe(2880);
    expect(items[0]?.available_minutes).toBe(2880);
  });

  it('reserves on submit and consumes only on approval', async () => {
    const employee = await createEmployee('จองสิทธิ์');
    await grantLeave(employee.employmentId, annualLeaveTypeId, 2880);

    const request = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: annualLeaveTypeId,
        starts_on: '2026-08-05',
        ends_on: '2026-08-05',
        total_minutes: 480,
        reason: 'ธุระส่วนตัว',
      },
    });
    expect(request.status).toBe(201);

    const afterSubmit = await call(
      harness,
      'GET',
      `/leave-balances?employment_id=${employee.employmentId}&period_year=2026`,
      { token: hrToken },
    );
    const reserved = (afterSubmit.body['items'] as { reserved_minutes: number; available_minutes: number }[])[0];
    expect(reserved?.reserved_minutes).toBe(480);
    expect(reserved?.available_minutes).toBe(2400);

    await call(harness, 'POST', `/leave-requests/${request.body['id'] as string}/decide`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { outcome: 'APPROVED', reason: 'อนุมัติ' },
    });

    const afterApproval = await call(
      harness,
      'GET',
      `/leave-balances?employment_id=${employee.employmentId}&period_year=2026`,
      { token: hrToken },
    );
    const consumed = (afterApproval.body['items'] as {
      reserved_minutes: number;
      consumed_minutes: number;
      available_minutes: number;
    }[])[0];
    expect(consumed?.reserved_minutes).toBe(0);
    expect(consumed?.consumed_minutes).toBe(480);
    expect(consumed?.available_minutes).toBe(2400);
  });

  it('returns the reservation when a request is rejected', async () => {
    const employee = await createEmployee('ถูกปฏิเสธ');
    await grantLeave(employee.employmentId, annualLeaveTypeId, 960);

    const request = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: annualLeaveTypeId,
        starts_on: '2026-08-05',
        ends_on: '2026-08-05',
        total_minutes: 480,
        reason: 'ขอลา',
      },
    });

    await call(harness, 'POST', `/leave-requests/${request.body['id'] as string}/decide`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { outcome: 'REJECTED', reason: 'งานเร่ง' },
    });

    const balance = await call(
      harness,
      'GET',
      `/leave-balances?employment_id=${employee.employmentId}&period_year=2026`,
      { token: hrToken },
    );
    expect((balance.body['items'] as { available_minutes: number }[])[0]?.available_minutes).toBe(960);
  });

  it('reverses an approved leave on cancellation without deleting history', async () => {
    const employee = await createEmployee('ยกเลิก');
    await grantLeave(employee.employmentId, annualLeaveTypeId, 960);

    const request = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: annualLeaveTypeId,
        starts_on: '2026-08-05',
        ends_on: '2026-08-05',
        total_minutes: 480,
        reason: 'ขอลา',
      },
    });
    const requestId = request.body['id'] as string;

    await call(harness, 'POST', `/leave-requests/${requestId}/decide`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { outcome: 'APPROVED', reason: 'อนุมัติ' },
    });
    await call(harness, 'POST', `/leave-requests/${requestId}/cancel`, {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: { reason: 'ไม่ได้ใช้วันลา' },
    });

    const balance = await call(
      harness,
      'GET',
      `/leave-balances?employment_id=${employee.employmentId}&period_year=2026`,
      { token: hrToken },
    );
    expect((balance.body['items'] as { available_minutes: number }[])[0]?.available_minutes).toBe(960);

    // ประวัติทุกรายการยังอยู่ — ยอดคงเหลือคือผลรวม ไม่ใช่ตัวเลขที่ถูกเขียนทับ
    const entries = await withTenant(harness.database.db, tenant.tenantId, async (tx) =>
      tx
        .select()
        .from(schema.leaveBalanceLedger)
        .where(eq(schema.leaveBalanceLedger.employmentId, employee.employmentId)),
    );
    expect(entries.map((entry) => entry.entryType).sort()).toEqual([
      'CONSUME',
      'OPENING',
      'RELEASE',
      'RESERVE',
      'REVERSAL',
    ]);
  });

  it('refuses to cancel another employment\'s leave request without approve permission', async () => {
    const owner = await createEmployee('เจ้าของใบลา');
    const outsider = await createEmployee('คนอื่น');
    await grantLeave(owner.employmentId, annualLeaveTypeId, 960);

    const request = await call(harness, 'POST', '/leave-requests', {
      token: owner.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: owner.employmentId,
        leave_type_id: annualLeaveTypeId,
        starts_on: '2026-08-06',
        ends_on: '2026-08-06',
        total_minutes: 480,
        reason: 'ขอลา',
      },
    });
    const requestId = request.body['id'] as string;

    const response = await call(harness, 'POST', `/leave-requests/${requestId}/cancel`, {
      token: outsider.token,
      idempotencyKey: uuidv4(),
      payload: { reason: 'ไม่เกี่ยวกับฉันแต่ลองยกเลิกดู' },
    });
    expect(response.status).toBe(403);
  });

  it('lets a supervisor with approve permission cancel someone else\'s leave', async () => {
    const owner = await createEmployee('เจ้าของใบลา2');
    await grantLeave(owner.employmentId, annualLeaveTypeId, 960);

    const request = await call(harness, 'POST', '/leave-requests', {
      token: owner.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: owner.employmentId,
        leave_type_id: annualLeaveTypeId,
        starts_on: '2026-08-07',
        ends_on: '2026-08-07',
        total_minutes: 480,
        reason: 'ขอลา',
      },
    });
    const requestId = request.body['id'] as string;

    // ฝ่ายบุคคลยกเลิกแทนคนอื่นต้องใช้เส้นทาง cancel-for — เส้นทาง cancel ธรรมดา
    // ต้องมี workforce.leave.request ซึ่งเป็นสิทธิ์ self-service ที่บทบาท
    // HR_OFFICER จงใจไม่มี (ถือ EMPLOYEE ควบต่างหากสำหรับเรื่องของตัวเอง)
    const response = await call(harness, 'POST', `/leave-requests/${requestId}/cancel-for`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { reason: 'ฝ่ายบุคคลยกเลิกให้' },
    });
    expect(response.status).toBe(200);

    const denied = await call(harness, 'POST', `/leave-requests/${requestId}/cancel`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { reason: 'ไม่ควรผ่านเส้นทางนี้' },
    });
    expect(denied.status).toBe(403);
  });

  it('lets an employee list only their own leave requests via /me/leave-requests', async () => {
    const employee = await createEmployee('ดูของตัวเอง');
    const other = await createEmployee('คนอื่นอีกคน');
    await grantLeave(employee.employmentId, annualLeaveTypeId, 960);
    await grantLeave(other.employmentId, annualLeaveTypeId, 960);

    await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: annualLeaveTypeId,
        starts_on: '2026-08-08',
        ends_on: '2026-08-08',
        total_minutes: 480,
        reason: 'ของฉัน',
      },
    });
    await call(harness, 'POST', '/leave-requests', {
      token: other.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: other.employmentId,
        leave_type_id: annualLeaveTypeId,
        starts_on: '2026-08-08',
        ends_on: '2026-08-08',
        total_minutes: 480,
        reason: 'ของคนอื่น',
      },
    });

    const response = await call(harness, 'GET', '/me/leave-requests', { token: employee.token });
    expect(response.status).toBe(200);
    const items = response.body['items'] as Record<string, unknown>[];
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((r) => r['employment_id'] === employee.employmentId)).toBe(true);
  });

  it('refuses a request with insufficient balance', async () => {
    const employee = await createEmployee('สิทธิ์ไม่พอ');
    await grantLeave(employee.employmentId, annualLeaveTypeId, 240);

    const response = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: annualLeaveTypeId,
        starts_on: '2026-08-05',
        ends_on: '2026-08-05',
        total_minutes: 480,
        reason: 'ขอลา',
      },
    });
    expect(response.status).toBe(400);
    expect(response.body['meta']).toMatchObject({ available_minutes: 240 });
  });

  it('allows unpaid leave to go negative when the type permits it', async () => {
    const employee = await createEmployee('ลาไม่รับค่าจ้าง');
    const response = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: unpaidLeaveTypeId,
        starts_on: '2026-08-05',
        ends_on: '2026-08-05',
        total_minutes: 480,
        reason: 'ธุระจำเป็น',
      },
    });
    expect(response.status).toBe(201);
  });

  it('rejects any attempt to modify a ledger entry', async () => {
    const employee = await createEmployee('แก้ ledger');
    await grantLeave(employee.employmentId, annualLeaveTypeId, 480);

    await expect(
      withTenant(harness.database.db, tenant.tenantId, async (tx) => {
        await tx
          .update(schema.leaveBalanceLedger)
          .set({ minutes: 99_999 })
          .where(eq(schema.leaveBalanceLedger.employmentId, employee.employmentId));
      }),
    ).rejects.toThrow();
  });
});

describe('leave swap', () => {
  it('forces SUBMITTED on a swap even though the leave type auto-approves, and keeps the old day untouched while pending', async () => {
    const employee = await createEmployee('สลับวันหยุด1');

    const original = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: dayOffLeaveTypeId,
        starts_on: '2026-09-05',
        ends_on: '2026-09-05',
        total_minutes: 480,
        reason: 'วันหยุดเดิม',
      },
    });
    expect(original.body['status']).toBe('APPROVED'); // auto_approve ทำงานปกติเมื่อไม่ใช่การสลับ

    const swap = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: dayOffLeaveTypeId,
        starts_on: '2026-09-12',
        ends_on: '2026-09-12',
        total_minutes: 480,
        reason: 'ขอสลับ',
        swap_from_date: '2026-09-05',
      },
    });
    // ต้องรออนุมัติเสมอ แม้ประเภทนี้ปกติจะอนุมัติทันที
    expect(swap.status).toBe(201);
    expect(swap.body['status']).toBe('SUBMITTED');

    // ระหว่างรออนุมัติ วันเดิมยังต้องเป็นวันหยุดที่มีผลอยู่ตามปกติ
    const originalRequestId = original.body['id'] as string;
    const stillActive = await withTenant(harness.database.db, tenant.tenantId, async (tx) =>
      tx
        .select()
        .from(schema.leaveRequests)
        .where(eq(schema.leaveRequests.id, originalRequestId)),
    );
    expect(stillActive[0]?.status).toBe('APPROVED');
  });

  it('cancels the old day off atomically when the swap is approved', async () => {
    const employee = await createEmployee('สลับวันหยุด2');

    const original = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: dayOffLeaveTypeId,
        starts_on: '2026-09-06',
        ends_on: '2026-09-06',
        total_minutes: 480,
        reason: 'วันหยุดเดิม',
      },
    });
    const originalRequestId = original.body['id'] as string;

    const swap = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: dayOffLeaveTypeId,
        starts_on: '2026-09-13',
        ends_on: '2026-09-13',
        total_minutes: 480,
        reason: 'ขอสลับ',
        swap_from_date: '2026-09-06',
      },
    });
    const swapRequestId = swap.body['id'] as string;

    await call(harness, 'POST', `/leave-requests/${swapRequestId}/decide`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { outcome: 'APPROVED', reason: 'อนุมัติการสลับ' },
    });

    const rows = await withTenant(harness.database.db, tenant.tenantId, async (tx) =>
      tx
        .select()
        .from(schema.leaveRequests)
        .where(eq(schema.leaveRequests.employmentId, employee.employmentId)),
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(originalRequestId)?.status).toBe('CANCELLED');
    expect(byId.get(swapRequestId)?.status).toBe('APPROVED');

    // ต้องหยุดสุทธิแค่วันเดียว ไม่ใช่ทั้งสองวัน
    const balance = await call(
      harness,
      'GET',
      `/leave-balances?employment_id=${employee.employmentId}&period_year=2026`,
      { token: hrToken },
    );
    const dayOffBalance = (
      balance.body['items'] as { leave_type_id: string; consumed_minutes: number; reserved_minutes: number }[]
    ).find((row) => row.leave_type_id === dayOffLeaveTypeId);
    expect(dayOffBalance?.consumed_minutes).toBe(480);
    expect(dayOffBalance?.reserved_minutes).toBe(0);
  });

  it('leaves the old day off untouched when the swap is rejected', async () => {
    const employee = await createEmployee('สลับวันหยุด3');

    const original = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: dayOffLeaveTypeId,
        starts_on: '2026-09-07',
        ends_on: '2026-09-07',
        total_minutes: 480,
        reason: 'วันหยุดเดิม',
      },
    });
    const originalRequestId = original.body['id'] as string;

    const swap = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: dayOffLeaveTypeId,
        starts_on: '2026-09-14',
        ends_on: '2026-09-14',
        total_minutes: 480,
        reason: 'ขอสลับ',
        swap_from_date: '2026-09-07',
      },
    });
    const swapRequestId = swap.body['id'] as string;

    await call(harness, 'POST', `/leave-requests/${swapRequestId}/decide`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { outcome: 'REJECTED', reason: 'ไม่อนุมัติการสลับ' },
    });

    const rows = await withTenant(harness.database.db, tenant.tenantId, async (tx) =>
      tx
        .select()
        .from(schema.leaveRequests)
        .where(eq(schema.leaveRequests.employmentId, employee.employmentId)),
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(originalRequestId)?.status).toBe('APPROVED');
    expect(byId.get(swapRequestId)?.status).toBe('REJECTED');
  });

  it('does not count a pending swap against the monthly quota it is replacing', async () => {
    const employee = await createEmployee('สลับวันหยุด4');

    // ใช้โควตาเต็ม 6 วันของเดือนนี้แล้ว รวมวันที่จะขอสลับด้วย
    const days = ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-08', '2026-09-09'];
    for (const day of days) {
      const response = await call(harness, 'POST', '/leave-requests', {
        token: employee.token,
        idempotencyKey: uuidv4(),
        payload: {
          employment_id: employee.employmentId,
          leave_type_id: dayOffLeaveTypeId,
          starts_on: day,
          ends_on: day,
          total_minutes: 480,
          reason: 'วันหยุดประจำเดือน',
        },
      });
      expect(response.status).toBe(201);
    }

    // สลับจากวันแรกไปวันใหม่ในเดือนเดียวกัน — ไม่ได้ขอเพิ่มวัน ต้องไม่ติดโควตา
    const swap = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: dayOffLeaveTypeId,
        starts_on: '2026-09-15',
        ends_on: '2026-09-15',
        total_minutes: 480,
        reason: 'ขอสลับ',
        swap_from_date: '2026-09-01',
      },
    });
    expect(swap.status).toBe(201);
  });

  // ผู้ใช้ 13/12/2569 — ยกเลิกวันหยุดเดิมแล้วคำขอสลับยังค้าง + ลงวันเดียวกันซ้ำได้ ("ชื่อซ้ำ" ในปฏิทิน)
  const dayOff = (employee: Employee, day: string, swapFrom?: string) =>
    call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: dayOffLeaveTypeId,
        starts_on: day,
        ends_on: day,
        total_minutes: 480,
        reason: swapFrom ? 'ขอสลับ' : 'วันหยุด',
        ...(swapFrom ? { swap_from_date: swapFrom } : {}),
      },
    });
  const statusOf = async (employee: Employee) => {
    const rows = await withTenant(harness.database.db, tenant.tenantId, async (tx) =>
      tx.select().from(schema.leaveRequests).where(eq(schema.leaveRequests.employmentId, employee.employmentId)),
    );
    return new Map(rows.map((r) => [r.id, r.status]));
  };

  it('cancels a pending swap when its original day off is cancelled', async () => {
    const employee = await createEmployee('สลับวันหยุด5');
    const original = await dayOff(employee, '2026-09-20');
    const swap = await dayOff(employee, '2026-09-21', '2026-09-20');
    expect(swap.body['status']).toBe('SUBMITTED');

    const cancel = await call(harness, 'POST', `/leave-requests/${original.body['id'] as string}/cancel`, {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: { reason: 'ไม่หยุดแล้ว' },
    });
    expect(cancel.status).toBe(200);
    expect(cancel.body['cancelled_swap_ids']).toEqual([swap.body['id']]);

    const byId = await statusOf(employee);
    expect(byId.get(original.body['id'] as string)).toBe('CANCELLED');
    expect(byId.get(swap.body['id'] as string)).toBe('CANCELLED');

    // คำขอสลับที่ถูกยกเลิกตามต้องปลดการจองด้วย ไม่งั้นยอด "จองไว้" ค้างตลอด
    const balance = await call(harness, 'GET', `/leave-balances?employment_id=${employee.employmentId}&period_year=2026`, { token: hrToken });
    const row = (balance.body['items'] as { leave_type_id: string; reserved_minutes: number }[]).find(
      (r) => r.leave_type_id === dayOffLeaveTypeId,
    );
    expect(row?.reserved_minutes ?? 0).toBe(0);
  });

  it('refuses to approve a swap whose original day off is already gone, but still allows rejecting it', async () => {
    const employee = await createEmployee('สลับวันหยุด6');
    const original = await dayOff(employee, '2026-09-22');
    const swap = await dayOff(employee, '2026-09-23', '2026-09-22');
    const swapId = swap.body['id'] as string;
    // ใบเดิมหายไปแบบที่ไม่ผ่าน cancelRequest (ข้อมูลเก่าก่อนแก้) — ตั้งตรงในฐานข้อมูล
    await withTenant(harness.database.db, tenant.tenantId, async (tx) =>
      tx.update(schema.leaveRequests).set({ status: 'CANCELLED' }).where(eq(schema.leaveRequests.id, original.body['id'] as string)),
    );

    // รายการรออนุมัติบอกหน้าจอว่าวันเดิมหายแล้ว (ซ่อนปุ่มอนุมัติ)
    const list = await call(harness, 'GET', `/leave-requests?employment_id=${employee.employmentId}&status=SUBMITTED`, { token: hrToken });
    const listed = (list.body['items'] as { id: string; swap_original_gone?: boolean }[]).find((r) => r.id === swapId);
    expect(listed?.swap_original_gone).toBe(true);

    const approve = await call(harness, 'POST', `/leave-requests/${swapId}/decide`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { outcome: 'APPROVED', reason: 'อนุมัติ' },
    });
    expect(approve.status).toBe(409);
    expect((await statusOf(employee)).get(swapId)).toBe('SUBMITTED');

    const reject = await call(harness, 'POST', `/leave-requests/${swapId}/decide`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { outcome: 'REJECTED', reason: 'วันเดิมไม่มีแล้ว' },
    });
    expect(reject.status).toBe(200);
  });

  it('refuses a second day off of the same type on a day that already has one (approved or pending swap)', async () => {
    const employee = await createEmployee('สลับวันหยุด7');
    await dayOff(employee, '2026-09-24');
    expect((await dayOff(employee, '2026-09-24')).status).toBe(400);

    // คำขอสลับมาวันที่ 25 รออนุมัติ — ลงวันที่ 25 ซ้ำไม่ได้
    const swap = await dayOff(employee, '2026-09-25', '2026-09-24');
    expect(swap.status).toBe(201);
    // วันเดิมยังอยู่ = อนุมัติได้ตามปกติ
    const list = await call(harness, 'GET', `/leave-requests?employment_id=${employee.employmentId}&status=SUBMITTED`, { token: hrToken });
    const listed = (list.body['items'] as { id: string; swap_original_gone?: boolean }[]).find((r) => r.id === swap.body['id']);
    expect(listed?.swap_original_gone).toBe(false);
    const dup = await dayOff(employee, '2026-09-25');
    expect(dup.status).toBe(400);
    expect(JSON.stringify(dup.body)).toContain('this day already has the same leave type');

    // วันอื่นยังลงได้ตามปกติ
    expect((await dayOff(employee, '2026-09-26')).status).toBe(201);
  });
});

describe('leave and attendance', () => {
  it('stops an approved leave day from counting as absence', async () => {
    const employee = await createEmployee('ลาแล้วไม่ขาด');
    await grantLeave(employee.employmentId, annualLeaveTypeId, 2880);

    const request = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: annualLeaveTypeId,
        starts_on: '2026-08-05',
        ends_on: '2026-08-05',
        total_minutes: 480,
        reason: 'ลาพักร้อน',
      },
    });
    await call(harness, 'POST', `/leave-requests/${request.body['id'] as string}/decide`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { outcome: 'APPROVED', reason: 'อนุมัติ' },
    });

    await call(harness, 'POST', '/attendance-results:recalculate', {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: employee.employmentId, from: '2026-08-05', to: '2026-08-05' },
    });

    const results = await call(
      harness,
      'GET',
      `/attendance-results?employment_id=${employee.employmentId}&from=2026-08-05&to=2026-08-05`,
      { token: hrToken },
    );
    const day = (results.body['items'] as Record<string, unknown>[])[0];

    expect(day?.['is_on_leave']).toBe(true);
    expect(day?.['absence_minutes']).toBe(0);
    expect(day?.['paid_minutes']).toBe(480);
  });
});

describe('overtime', () => {
  it('caps approved minutes at min(planned, actual)', async () => {
    const employee = await createEmployee('โอที');

    const request = await call(harness, 'POST', '/overtime-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        work_date: '2026-08-06',
        ot_category: 'WORKDAY',
        planned_minutes: 120,
        reason: 'ปิดงบเดือน',
      },
    });
    const requestId = request.body['id'] as string;

    await call(harness, 'POST', `/overtime-requests/${requestId}/pre-approve`, {
      token: supervisorToken,
      idempotencyKey: uuidv4(),
      payload: { reason: 'อนุมัติล่วงหน้า' },
    });

    // ทำจริง 180 นาที แต่ขออนุมัติไว้ 120 → eligible = 120 (spec §8.3)
    const approved = await call(harness, 'POST', `/overtime-requests/${requestId}/final-approve`, {
      token: supervisorToken,
      idempotencyKey: uuidv4(),
      payload: { actual_minutes: 180, approved_minutes: null, reason: 'ยืนยันเวลาจริง' },
    });

    expect(approved.body['eligible_minutes']).toBe(120);
    expect(approved.body['approved_minutes']).toBe(120);
  });

  it('refuses to approve more than the eligible minutes', async () => {
    const employee = await createEmployee('โอทีเกิน');
    const request = await call(harness, 'POST', '/overtime-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        work_date: '2026-08-06',
        planned_minutes: 60,
        reason: 'งานด่วน',
      },
    });

    const response = await call(
      harness,
      'POST',
      `/overtime-requests/${request.body['id'] as string}/final-approve`,
      {
        token: supervisorToken,
        idempotencyKey: uuidv4(),
        payload: { actual_minutes: 60, approved_minutes: 240, reason: 'ขอจ่ายเพิ่ม' },
      },
    );
    expect(response.status).toBe(400);
  });

  it('refuses self-approval', async () => {
    const employee = await createEmployee('อนุมัติเอง');
    const request = await call(harness, 'POST', '/overtime-requests', {
      token: supervisorToken,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        work_date: '2026-08-07',
        planned_minutes: 60,
        reason: 'งานด่วน',
      },
    });

    const response = await call(
      harness,
      'POST',
      `/overtime-requests/${request.body['id'] as string}/pre-approve`,
      { token: supervisorToken, idempotencyKey: uuidv4(), payload: { reason: 'อนุมัติเอง' } },
    );
    expect(response.status).toBe(403);
  });

  /** ใช้วันหยุดประจำเดือนแต่ยังมาสแกนทำงาน 08:00–17:00 แล้วคืนนาที OT ที่ระบบตรวจพบ */
  async function workOnDayOff(
    name: string,
    workDate: string,
  ): Promise<{ employee: Employee; detected: number }> {
    const employee = await createEmployee(name);
    const leave = await call(harness, 'POST', '/leave-requests', {
      token: employee.token,
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        leave_type_id: dayOffLeaveTypeId,
        starts_on: workDate,
        ends_on: workDate,
        total_minutes: 480,
        reason: 'วันหยุดประจำเดือน',
      },
    });
    expect(leave.status).toBe(201);

    await addEvent(employee.employmentId, `${workDate}T01:00:00Z`, 'CLOCK_IN');
    await addEvent(employee.employmentId, `${workDate}T10:00:00Z`, 'CLOCK_OUT');
    await call(harness, 'POST', '/attendance-results:recalculate', {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: employee.employmentId, from: workDate, to: workDate },
    });

    const results = await call(
      harness,
      'GET',
      `/attendance-results?employment_id=${employee.employmentId}&from=${workDate}&to=${workDate}`,
      { token: hrToken },
    );
    const day = (results.body['items'] as Record<string, unknown>[])[0];
    // วันหยุดตามสิทธิ์: ไม่มีสาย/ขาด เวลาที่มาทำงานเป็น OT ทั้งหมด
    expect(day?.['late_minutes']).toBe(0);
    expect(day?.['absence_minutes']).toBe(0);
    const detected = day?.['ot_candidate_minutes'] as number;
    expect(detected).toBeGreaterThan(0);
    return { employee, detected };
  }

  it('detects overtime on a day off and pays it only after approval', async () => {
    const workDate = '2026-08-18';
    const { employee, detected } = await workOnDayOff('โอทีวันหยุด', workDate);

    const period = await call(harness, 'POST', '/timesheet-periods', {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: {
        company_id: tenant.companyId,
        name: `งวด OT ${uuidv4().slice(0, 6)}`,
        starts_on: '2026-08-17',
        ends_on: '2026-08-23',
      },
    });
    expect(period.status).toBe(201);
    const periodId = period.body['id'] as string;

    const sheetOf = async (): Promise<Record<string, unknown> | undefined> => {
      await call(harness, 'POST', `/timesheet-periods/${periodId}/generate`, {
        token: hrToken,
        idempotencyKey: uuidv4(),
        payload: {},
      });
      const sheets = await call(harness, 'GET', `/timesheet-periods/${periodId}/timesheets`, {
        token: hrToken,
      });
      return (sheets.body['items'] as Record<string, unknown>[]).find(
        (item) => item['employment_id'] === employee.employmentId,
      );
    };

    // ตรวจพบแล้วแต่ยังไม่อนุมัติ = ยังไม่เข้าใบลงเวลา
    expect((await sheetOf())?.['ot_rest_day_minutes']).toBe(0);

    const decide = (payload: Record<string, unknown>) =>
      call(harness, 'POST', '/overtime-requests:decide', {
        token: supervisorToken,
        idempotencyKey: uuidv4(),
        payload: { employment_id: employee.employmentId, work_date: workDate, ...payload },
      });

    const overApproved = await decide({
      decision: 'APPROVE',
      approved_minutes: detected + 1,
      reason: 'ขอจ่ายเพิ่ม',
    });
    expect(overApproved.status).toBe(400);

    const approved = await decide({
      decision: 'APPROVE',
      approved_minutes: null,
      reason: 'หัวหน้าสั่งให้มาทำ',
    });
    expect(approved.status).toBe(201);
    expect(approved.body['ot_category']).toBe('REST_DAY');
    expect(approved.body['approved_minutes']).toBe(detected);

    const sheet = await sheetOf();
    expect(sheet?.['ot_rest_day_minutes']).toBe(detected);
    expect(sheet?.['ot_workday_minutes']).toBe(0);

    const again = await decide({ decision: 'REJECT', approved_minutes: null, reason: 'เปลี่ยนใจ' });
    expect(again.status).toBe(409);
  });

  it('refuses to decide overtime on your own employment', async () => {
    const workDate = '2026-08-19';
    const { employee, detected } = await workOnDayOff('อนุมัติโอทีตัวเอง', workDate);

    // หัวหน้าที่เป็นพนักงานคนเดียวกัน — มีสิทธิ์อนุมัติ OT แต่ต้องตัดสินของตัวเองไม่ได้
    const subject = `s|${uuidv4().slice(0, 8)}`;
    await harness.createPrincipal(tenant, {
      subject,
      roles: ['SUPERVISOR'],
      personId: employee.personId,
    });

    const response = await call(harness, 'POST', '/overtime-requests:decide', {
      token: await harness.token(subject, tenant.tenantId),
      idempotencyKey: uuidv4(),
      payload: {
        employment_id: employee.employmentId,
        work_date: workDate,
        decision: 'APPROVE',
        approved_minutes: detected,
        reason: 'อนุมัติเอง',
      },
    });
    expect(response.status).toBe(403);
  });
});

describe('timesheet close', () => {
  // หนึ่งงวดต่อบริษัทต่อช่วงวันที่ — เลื่อนวันเริ่มถอยหลังให้แต่ละ test มีงวดของตัวเอง
  // โดยยังครอบวันที่ 2026-08-03 ที่ใช้ทดสอบไว้เสมอ
  let periodOffset = 0;

  async function createPeriod(): Promise<string> {
    periodOffset += 1;
    const startsOn = LocalDate.parse('2026-08-03').minusDays(periodOffset * 7).toString();

    const response = await call(harness, 'POST', '/timesheet-periods', {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: {
        company_id: tenant.companyId,
        name: `งวด ${uuidv4().slice(0, 6)}`,
        starts_on: startsOn,
        ends_on: '2026-08-09',
      },
    });
    expect(response.status).toBe(201);
    return response.body['id'] as string;
  }

  it('builds the snapshot on the server from attendance results', async () => {
    // ระบบเดิมรับตัวเลขจาก browser (spec §3.3 P3)
    const employee = await createEmployee('ปิดงวด');
    await addEvent(employee.employmentId, '2026-08-03T01:00:00Z', 'CLOCK_IN');
    await addEvent(employee.employmentId, '2026-08-03T10:00:00Z', 'CLOCK_OUT');

    await call(harness, 'POST', '/attendance-results:recalculate', {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: employee.employmentId, from: '2026-08-03', to: '2026-08-03' },
    });

    const periodId = await createPeriod();
    const generated = await call(harness, 'POST', `/timesheet-periods/${periodId}/generate`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: {},
    });
    expect(generated.status).toBe(200);

    const sheets = await call(harness, 'GET', `/timesheet-periods/${periodId}/timesheets`, {
      token: hrToken,
    });
    const mine = (sheets.body['items'] as Record<string, unknown>[]).find(
      (item) => item['employment_id'] === employee.employmentId,
    );

    expect(mine?.['worked_minutes']).toBe(480);
    expect(mine?.['worked_days']).toBe(1);
    expect(mine?.['blocking_exception_count']).toBe(0);
  });

  it('blocks closing while a blocking exception is open', async () => {
    const employee = await createEmployee('ยังไม่ครบ');
    await addEvent(employee.employmentId, '2026-08-03T01:00:00Z', 'CLOCK_IN');

    await call(harness, 'POST', '/attendance-results:recalculate', {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: employee.employmentId, from: '2026-08-03', to: '2026-08-03' },
    });

    const periodId = await createPeriod();
    await call(harness, 'POST', `/timesheet-periods/${periodId}/generate`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: {},
    });

    const blocked = await call(harness, 'POST', `/timesheet-periods/${periodId}/close`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { force: false, reason: '' },
    });
    // spec §10.2: missing punch ที่ยังไม่แก้ต้องกันการปิดงวด
    expect(blocked.status).toBe(409);

    const forced = await call(harness, 'POST', `/timesheet-periods/${periodId}/close`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { force: true, reason: 'พนักงานลาออกแล้ว เก็บเวลาออกไม่ได้' },
    });
    expect(forced.status).toBe(200);
  });

  it('freezes day snapshots once the period is closed', async () => {
    const employee = await createEmployee('แช่แข็ง');
    await addEvent(employee.employmentId, '2026-08-03T01:00:00Z', 'CLOCK_IN');
    await addEvent(employee.employmentId, '2026-08-03T10:00:00Z', 'CLOCK_OUT');
    await call(harness, 'POST', '/attendance-results:recalculate', {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: employee.employmentId, from: '2026-08-03', to: '2026-08-03' },
    });

    const periodId = await createPeriod();
    await call(harness, 'POST', `/timesheet-periods/${periodId}/generate`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: {},
    });
    const closed = await call(harness, 'POST', `/timesheet-periods/${periodId}/close`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { force: true, reason: 'ปิดงวดทดสอบ' },
    });
    expect(closed.status).toBe(200);

    // regenerate ต้องถูกปฏิเสธ — payroll ต้องอ่านตัวเลขเดิมได้เสมอ
    const regenerate = await call(harness, 'POST', `/timesheet-periods/${periodId}/generate`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: {},
    });
    expect(regenerate.status).toBe(409);

    // แม้เขียนตรงเข้า DB ก็ต้องถูก trigger ปฏิเสธ
    // ต้องเจาะจง timesheet ของพนักงานคนนี้ — คนอื่นในบริษัทไม่มี snapshot รายวัน
    // การ UPDATE ที่ไม่ตรงแถวไหนเลยจะไม่ปลุก trigger และทำให้ test ผ่านแบบหลอก ๆ
    const timesheets = await withTenant(harness.database.db, tenant.tenantId, async (tx) =>
      tx
        .select()
        .from(schema.timesheets)
        .where(
          and(
            eq(schema.timesheets.periodId, periodId),
            eq(schema.timesheets.employmentId, employee.employmentId),
          ),
        ),
    );
    const timesheetId = timesheets[0]?.id as string;
    expect(timesheetId).toBeTruthy();

    const snapshots = await withTenant(harness.database.db, tenant.tenantId, async (tx) =>
      tx
        .select()
        .from(schema.timesheetDaySnapshots)
        .where(eq(schema.timesheetDaySnapshots.timesheetId, timesheetId)),
    );
    expect(snapshots.length).toBeGreaterThan(0);

    await expect(
      withTenant(harness.database.db, tenant.tenantId, async (tx) => {
        await tx
          .update(schema.timesheetDaySnapshots)
          .set({ workedMinutes: 9999 })
          .where(eq(schema.timesheetDaySnapshots.timesheetId, timesheetId));
      }),
    ).rejects.toThrow();
  });

  it('requires a reason to reopen a closed period', async () => {
    const periodId = await createPeriod();
    await call(harness, 'POST', `/timesheet-periods/${periodId}/generate`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: {},
    });
    await call(harness, 'POST', `/timesheet-periods/${periodId}/close`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { force: true, reason: 'ปิดงวด' },
    });

    const noReason = await call(harness, 'POST', `/timesheet-periods/${periodId}/reopen`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { reason: '' },
    });
    expect(noReason.status).toBe(400);

    const reopened = await call(harness, 'POST', `/timesheet-periods/${periodId}/reopen`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { reason: 'พบเวลาที่บันทึกผิดหลังปิดงวด' },
    });
    expect(reopened.status).toBe(200);
    expect(reopened.body['status']).toBe('REOPENED');
  });
});

describe('late-notice day off needs approval (approval_notice_days)', () => {
  // ผู้ใช้ 8/11/2569: ลง Day-Off ของวันนี้/พรุ่งนี้ ต้องให้ HR อนุมัติ · ลงล่วงหน้าปกติยังอนุมัติทันที
  // นาฬิกาของชุดทดสอบตั้งไว้ 2026-08-01 09:00 เวลาไทย (FixedClock ใน testing/test-app.ts)
  const bangkokDay = (offsetDays: number): string =>
    new Date(harness.clock.now().getTime() + 7 * 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

  let lateTypeId: string;
  beforeAll(async () => {
    const created = await call(harness, 'POST', '/leave-types', {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: {
        company_id: tenant.companyId,
        code: 'DOFF_LATE',
        name: 'Day-Off กระชั้นชิด',
        paid: true,
        unit: 'DAY',
        quota_minutes_per_year: 0,
        allow_negative: true,
        auto_approve: true,
        monthly_quota_days: 0,
        effective_from: '2026-01-01',
      },
    });
    lateTypeId = created.body['id'] as string;
    const set = await call(harness, 'POST', `/leave-types/${lateTypeId}/approval-notice`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { days: 2 },
    });
    expect(set.status).toBe(200);
  });

  const submit = (token: string, employmentId: string, day: string) =>
    call(harness, 'POST', '/leave-requests', {
      token,
      idempotencyKey: uuidv4(),
      payload: { employment_id: employmentId, leave_type_id: lateTypeId, starts_on: day, ends_on: day, total_minutes: 480, reason: 'ธุระด่วน' },
    });

  it('puts today and tomorrow in SUBMITTED with late_notice, and approves two days ahead at once', async () => {
    const employee = await createEmployee('ลงกระชั้นชิด');
    const today = await submit(employee.token, employee.employmentId, bangkokDay(0));
    expect(today.status).toBe(201);
    expect(today.body['status']).toBe('SUBMITTED');
    expect(today.body['late_notice']).toBe(true);

    const tomorrow = await submit(employee.token, employee.employmentId, bangkokDay(1));
    expect(tomorrow.body['status']).toBe('SUBMITTED');

    const later = await submit(employee.token, employee.employmentId, bangkokDay(2));
    expect(later.body['status']).toBe('APPROVED');
    expect(later.body['late_notice']).toBeUndefined();
  });

  it('refuses the setting on a leave type that already needs approval', async () => {
    const res = await call(harness, 'POST', `/leave-types/${unpaidLeaveTypeId}/approval-notice`, {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: { days: 1 },
    });
    expect(res.status).toBe(400);
  });
});

describe('weekly day off chosen by the employee (weekly_quota_days_override)', () => {
  // เด็กฝึกงาน: หยุดสัปดาห์ละ 2 วัน เลือกวันเอง — 2026-09-07 เป็นวันจันทร์
  let typeId: string;
  beforeAll(async () => {
    const created = await call(harness, 'POST', '/leave-types', {
      token: hrToken,
      idempotencyKey: uuidv4(),
      payload: {
        company_id: tenant.companyId,
        code: 'DOFF_WEEK',
        name: 'Day-Off รายสัปดาห์',
        paid: true,
        unit: 'DAY',
        quota_minutes_per_year: 0,
        allow_negative: true,
        auto_approve: true,
        monthly_quota_days: 1,
        effective_from: '2026-01-01',
      },
    });
    typeId = created.body['id'] as string;
  });

  it('limits each Monday–Sunday week and ignores the monthly quota', async () => {
    const intern = await createEmployee('ฝึกงาน');
    const submit = (day: string, swapFrom?: string) =>
      call(harness, 'POST', '/leave-requests', {
        token: intern.token,
        idempotencyKey: uuidv4(),
        payload: {
          employment_id: intern.employmentId,
          leave_type_id: typeId,
          starts_on: day,
          ends_on: day,
          total_minutes: 480,
          reason: 'หยุด',
          weekly_quota_days_override: 2,
          ...(swapFrom === undefined ? {} : { swap_from_date: swapFrom }),
        },
      });

    expect((await submit('2026-09-08')).status).toBe(201);
    expect((await submit('2026-09-13')).status).toBe(201); // อาทิตย์ = ยังสัปดาห์เดิม · เกินโควตาเดือน (1) ได้
    expect((await submit('2026-09-10')).status).toBe(400); // วันที่ 3 ของสัปดาห์
    expect((await submit('2026-09-14')).status).toBe(201); // จันทร์ถัดไป = สัปดาห์ใหม่
    expect((await submit('2026-09-10', '2026-09-08')).status).toBe(201); // สลับภายในสัปดาห์ได้แม้ครบแล้ว
    expect((await submit('2026-09-11', '2026-09-14')).status).toBe(400); // สลับข้ามเข้าสัปดาห์ที่ครบแล้วไม่ได้
  });
});
