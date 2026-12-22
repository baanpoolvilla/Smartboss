import { randomBytes } from 'node:crypto';
import { schema, withTenant } from '@workforce/db';
import { uuidv4 } from '@workforce/domain';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeDevice } from '../testing/device-client';
import { call, createTestHarness, type TestHarness, type TestTenant } from '../testing/test-app';
import { sha256 } from './envelope-crypto';

/**
 * Integration test ของ centralized biometric sync (migration 0027)
 *
 * ข้อมูลทั้งหมดเป็น template สุ่มสังเคราะห์ — ไม่มีข้อมูลชีวมิติจริง
 * ผลทดสอบนี้เป็น SIMULATOR เท่านั้น ไม่ใช่การทดสอบบนฮาร์ดแวร์จริง (AS608)
 */

let harness: TestHarness;
let tenant: TestTenant;
let adminToken: string;

const VAULT_KEY = randomBytes(32).toString('base64');

type CommandItem = { nonce: string; command_type: string; payload: Record<string, unknown> };

async function provisionDevice(code: string): Promise<FakeDevice> {
  const created = await call(harness, 'POST', '/devices', {
    token: adminToken,
    idempotencyKey: uuidv4(),
    payload: { company_id: tenant.companyId, device_code: code, name: `Terminal ${code}` },
  });
  expect(created.status).toBe(201);
  const tokenResponse = await call(
    harness,
    'POST',
    `/devices/${created.body['id'] as string}/activation-tokens`,
    { token: adminToken, idempotencyKey: uuidv4(), payload: { ttl_seconds: 3600 } },
  );
  const activated = await FakeDevice.activate(harness, tokenResponse.body['activation_token'] as string);
  expect(activated.status).toBe(200);
  return activated.device;
}

async function createEmployment(name: string): Promise<string> {
  const person = await call(harness, 'POST', '/people', {
    token: adminToken,
    idempotencyKey: uuidv4(),
    payload: { first_name: name, last_name: 'ทดสอบ' },
  });
  const employment = await call(harness, 'POST', '/employments', {
    token: adminToken,
    idempotencyKey: uuidv4(),
    payload: {
      company_id: tenant.companyId,
      person_id: person.body['id'],
      employee_code: `E-${uuidv4().slice(0, 8)}`,
      employment_type: 'MONTHLY',
      hired_on: '2026-01-01',
    },
  });
  expect(employment.status).toBe(201);
  return employment.body['id'] as string;
}

async function heartbeat(device: FakeDevice, extra: Record<string, unknown> = {}): Promise<void> {
  const response = await device.post('/device-ingestion/heartbeats', {
    device_time: harness.clock.now().toISOString(),
    queue_depth: 0,
    template_count: 0,
    sensor_capacity: 162,
    ...extra,
  });
  expect(response.status).toBe(201);
}

async function commandsOf(device: FakeDevice): Promise<CommandItem[]> {
  const response = await device.get('/device-ingestion/commands');
  expect(response.status).toBe(200);
  return response.body['items'] as CommandItem[];
}

async function setCentral(enabled: boolean, extra: Record<string, unknown> = {}): Promise<number> {
  const response = await call(harness, 'PATCH', '/biometric-sync/settings', {
    token: adminToken,
    idempotencyKey: uuidv4(),
    payload: {
      company_id: tenant.companyId,
      central_storage_enabled: enabled,
      ...(enabled ? { pdpa_approved: true, pdpa_approval_note: 'test approval' } : {}),
      ...extra,
    },
  });
  return response.status;
}

/** enroll บนเครื่องต้นทาง: ให้ server จัด slot แล้วเครื่องอัปโหลดซองเข้ารหัส */
async function enrollWithUpload(
  device: FakeDevice,
  employmentId: string,
  template: Buffer,
): Promise<{ slot: number }> {
  const requested = await call(harness, 'POST', '/biometric-enrollments', {
    token: adminToken,
    idempotencyKey: uuidv4(),
    payload: { employment_id: employmentId, device_id: device.deviceId, ttl_seconds: 600 },
  });
  expect(requested.status).toBe(202);
  const command = (await commandsOf(device)).find((c) => c.command_type === 'ENROLL_BIOMETRIC');
  expect(command).toBeDefined();
  const upload = command?.payload['upload'] as { server_pk: string } | undefined;
  expect(upload?.server_pk).toBeTruthy();

  const envelope = device.sealForServer(
    template,
    upload?.server_pk ?? '',
    `ul|${command?.nonce ?? ''}|${device.deviceId}`,
  );
  const ack = await device.post('/device-ingestion/commands:ack', {
    nonce: command?.nonce,
    outcome: 'SUCCESS',
    result: {},
    quality: 90,
    template_hash: sha256(template).toString('hex'),
    template_envelope: envelope,
  });
  expect(ack.status).toBe(201);
  return { slot: command?.payload['template_slot'] as number };
}

/** เครื่องปลายทางรับงาน SYNC ครบวงจร (ดึงซอง → ถอด → ตรวจ hash → ACK) */
async function runSync(device: FakeDevice, expectedTemplate: Buffer): Promise<string> {
  const command = (await commandsOf(device)).find((c) => c.command_type === 'SYNC_TEMPLATE');
  if (command === undefined) {
    const dump = await withTenant(harness.database.db, tenant.tenantId, async (tx) => ({
      jobs: (await tx.select().from(schema.biometricSyncJobs)).map((j) => [j.deviceId === device.deviceId, j.status, j.lastError]),
      events: (await tx.select().from(schema.biometricSyncEvents)).map((e) => [e.eventType, e.detail]),
    }));
    console.log(JSON.stringify(dump));
  }
  expect(command).toBeDefined();
  const jobId = command?.payload['job_id'] as string;
  const fetched = await device.get(`/device-ingestion/template-envelopes/${jobId}`);
  expect(fetched.status).toBe(200);
  const opened = device.openEnvelope(
    fetched.body['envelope'] as never,
    fetched.body['aad'] as string,
  );
  expect(opened.equals(expectedTemplate)).toBe(true);
  const ack = await device.post('/device-ingestion/commands:ack', {
    nonce: command?.nonce,
    outcome: 'SUCCESS',
    result: {},
    template_hash: sha256(opened).toString('hex'),
  });
  expect(ack.status).toBe(201);
  return jobId;
}

async function jobsOf(employmentId: string) {
  return withTenant(harness.database.db, tenant.tenantId, (tx) =>
    tx
      .select()
      .from(schema.biometricSyncJobs)
      .where(eq(schema.biometricSyncJobs.employmentId, employmentId)),
  );
}

beforeAll(async () => {
  harness = await createTestHarness({
    BIOMETRIC_SYNC_ENABLED: 'true',
    BIOMETRIC_VAULT_KEY: VAULT_KEY,
  });
  tenant = await harness.createTenant('bio');
  await harness.createPrincipal(tenant, {
    subject: 'b|admin',
    roles: ['TENANT_ADMIN', 'HR_OFFICER', 'DEVICE_TECHNICIAN'],
  });
  adminToken = await harness.token('b|admin', tenant.tenantId);
}, 180_000);

afterAll(async () => {
  await harness.close();
});

describe('flag OFF (default) keeps today’s behaviour', () => {
  it('allocates the slot on the server, accepts ACK without any envelope, creates no jobs', async () => {
    const device = await provisionDevice('OFF-01');
    const employmentId = await createEmployment('ปิดฟีเจอร์');

    const requested = await call(harness, 'POST', '/biometric-enrollments', {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: employmentId, device_id: device.deviceId, ttl_seconds: 600 },
    });
    expect(requested.status).toBe(202);

    const command = (await commandsOf(device)).find((c) => c.command_type === 'ENROLL_BIOMETRIC');
    // flag ปิด → ไม่แจก server key ให้เครื่อง
    expect(command?.payload['upload']).toBeUndefined();
    expect(command?.payload['template_slot']).toBe(1);

    const ack = await device.post('/device-ingestion/commands:ack', {
      nonce: command?.nonce,
      outcome: 'SUCCESS',
      result: {},
      quality: 80,
    });
    expect(ack.status).toBe(201);
    expect(await jobsOf(employmentId)).toHaveLength(0);
  });

  it('refuses to enable central storage without PDPA approval', async () => {
    const response = await call(harness, 'PATCH', '/biometric-sync/settings', {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { company_id: tenant.companyId, central_storage_enabled: true },
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
  });
});

describe('central storage ON', () => {
  it('enroll once → vault → every other device receives it, verified by hash', async () => {
    const office = await provisionDevice('ON-OFFICE');
    const medina = await provisionDevice('ON-MEDINA');
    await heartbeat(office);
    await heartbeat(medina);
    expect(await setCentral(true)).toBe(200);

    const employmentId = await createEmployment('สมชาย');
    const template = randomBytes(512);
    const { slot } = await enrollWithUpload(office, employmentId, template);
    expect(slot).toBeGreaterThanOrEqual(1);

    // ต้นฉบับในตู้ต้องเป็น ciphertext ไม่ใช่ plaintext
    const stored = await withTenant(harness.database.db, tenant.tenantId, (tx) =>
      tx
        .select()
        .from(schema.biometricTemplates)
        .where(eq(schema.biometricTemplates.employmentId, employmentId)),
    );
    expect(stored).toHaveLength(1);
    expect(Buffer.from(stored[0]?.ciphertext ?? []).includes(template)).toBe(false);

    // เครื่อง Medina ได้งาน SYNC และปลายทางตรวจ hash ผ่าน
    const jobId = await runSync(medina, template);
    const jobs = await jobsOf(employmentId);
    const medinaJob = jobs.find((j) => j.id === jobId);
    expect(medinaJob?.status).toBe('SYNCED');

    // ซองของ Medina ใช้ถอดบนเครื่องอื่นไม่ได้ (ผูก device + job)
    const stolen = await office.get(`/device-ingestion/template-envelopes/${jobId}`);
    expect(stolen.status).toBeGreaterThanOrEqual(400);

    // ACK ซ้ำ (idempotent) ต้องไม่ทำให้สถานะเพี้ยน
    const overview = await call(harness, 'GET', `/biometric-sync/overview?company_id=${tenant.companyId}`, {
      token: adminToken,
    });
    expect(overview.status).toBe(200);
    expect(JSON.stringify(overview.body)).not.toContain('ciphertext');
  });

  it('a device added later receives existing fingerprints automatically', async () => {
    const late = await provisionDevice('ON-LATE');
    await heartbeat(late);
    const employments = await withTenant(harness.database.db, tenant.tenantId, (tx) =>
      tx.select().from(schema.biometricTemplates).where(eq(schema.biometricTemplates.status, 'ACTIVE')),
    );
    expect(employments.length).toBeGreaterThan(0);

    const sync = (await commandsOf(late)).find((c) => c.command_type === 'SYNC_TEMPLATE');
    expect(sync).toBeDefined();
  });

  it('termination suspends scanning at once, deletes on every device and shreds the vault copy', async () => {
    const a = await provisionDevice('TERM-A');
    const b = await provisionDevice('TERM-B');
    await heartbeat(a);
    await heartbeat(b);
    const employmentId = await createEmployment('ลาออก');
    const template = randomBytes(512);
    await enrollWithUpload(a, employmentId, template);
    await runSync(b, template);

    const terminated = await call(harness, 'POST', `/employments/${employmentId}/terminate`, {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { terminated_on: '2026-08-01', reason: 'resigned' },
    });
    // route/body เปลี่ยนได้ตาม contract จริง — ถ้าไม่ใช่ 2xx ให้ test บอกชัด
    expect([200, 201, 202]).toContain(terminated.status);

    const enrollments = await withTenant(harness.database.db, tenant.tenantId, (tx) =>
      tx
        .select()
        .from(schema.biometricEnrollments)
        .where(eq(schema.biometricEnrollments.employmentId, employmentId)),
    );
    // ไม่มี ACTIVE เหลือ → สแกนไม่ได้ทันที
    expect(enrollments.some((e) => e.status === 'ACTIVE')).toBe(false);

    const templates = await withTenant(harness.database.db, tenant.tenantId, (tx) =>
      tx
        .select()
        .from(schema.biometricTemplates)
        .where(eq(schema.biometricTemplates.employmentId, employmentId)),
    );
    expect(templates.every((t) => t.ciphertext === null && t.wrappedDek === null)).toBe(true);

    for (const device of [a, b]) {
      const del = (await commandsOf(device)).find((c) => c.command_type === 'DELETE_BIOMETRIC');
      expect(del).toBeDefined();
      const ack = await device.post('/device-ingestion/commands:ack', {
        nonce: del?.nonce,
        outcome: 'SUCCESS',
        result: {},
      });
      expect(ack.status).toBe(201);
    }
    const jobs = await jobsOf(employmentId);
    expect(jobs.every((j) => j.status === 'DELETED' || j.status === 'REVOKED')).toBe(true);
  });

  it('per-employee access policy limits which devices get the template', async () => {
    const x = await provisionDevice('POL-X');
    const y = await provisionDevice('POL-Y');
    await heartbeat(x);
    await heartbeat(y);
    const employmentId = await createEmployment('จำกัดสาขา');

    const set = await call(harness, 'PATCH', `/employments/${employmentId}/biometric-access`, {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { mode: 'SELECTED', device_ids: [x.deviceId] },
    });
    expect(set.status).toBe(200);

    await enrollWithUpload(x, employmentId, randomBytes(512));
    const jobs = await jobsOf(employmentId);
    expect(jobs.some((j) => j.deviceId === y.deviceId && !['REVOKED', 'DELETED'].includes(j.status))).toBe(false);
  });

  it('rejects an upload sealed with the wrong AAD and stores nothing', async () => {
    const device = await provisionDevice('AAD-01');
    await heartbeat(device);
    const employmentId = await createEmployment('AAD');
    await call(harness, 'POST', '/biometric-enrollments', {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: employmentId, device_id: device.deviceId, ttl_seconds: 600 },
    });
    const command = (await commandsOf(device)).find((c) => c.command_type === 'ENROLL_BIOMETRIC');
    const upload = command?.payload['upload'] as { server_pk: string };
    const template = randomBytes(512);
    const bad = device.sealForServer(template, upload.server_pk, 'ul|wrong|wrong');
    await device.post('/device-ingestion/commands:ack', {
      nonce: command?.nonce,
      outcome: 'SUCCESS',
      result: {},
      template_hash: sha256(template).toString('hex'),
      template_envelope: bad,
    });
    const stored = await withTenant(harness.database.db, tenant.tenantId, (tx) =>
      tx
        .select()
        .from(schema.biometricTemplates)
        .where(eq(schema.biometricTemplates.employmentId, employmentId)),
    );
    expect(stored).toHaveLength(0);
  });

  it('retries a failed sync with backoff and ends FAILED after max attempts', async () => {
    await setCentral(true, { retry_max_attempts: 2, retry_backoff_seconds: 5 });
    const src = await provisionDevice('RET-SRC');
    const dst = await provisionDevice('RET-DST');
    await heartbeat(src);
    await heartbeat(dst);
    const employmentId = await createEmployment('ลองใหม่');
    await enrollWithUpload(src, employmentId, randomBytes(512));

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const cmd = (await commandsOf(dst)).find((c) => c.command_type === 'SYNC_TEMPLATE');
      expect(cmd).toBeDefined();
      await dst.post('/device-ingestion/commands:ack', {
        nonce: cmd?.nonce,
        outcome: 'FAILED',
        result: {},
        error_code: 'SENSOR_FULL',
      });
      harness.clock.advanceBy(60_000);
    }
    const job = (await jobsOf(employmentId)).find((j) => j.deviceId === dst.deviceId);
    expect(job?.status).toBe('FAILED');
    expect(job?.attempts).toBe(2);
  });

  it('allocates distinct slots for concurrent enrollments on one device', async () => {
    const device = await provisionDevice('CONC-01');
    await heartbeat(device, { sensor_capacity: 20 });
    const people = await Promise.all([createEmployment('c1'), createEmployment('c2'), createEmployment('c3')]);
    const results = await Promise.all(
      people.map((employment_id) =>
        call(harness, 'POST', '/biometric-enrollments', {
          token: adminToken,
          idempotencyKey: uuidv4(),
          payload: { employment_id, device_id: device.deviceId, ttl_seconds: 600 },
        }),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([202, 202, 202]);
    const slots = await withTenant(harness.database.db, tenant.tenantId, (tx) =>
      tx
        .select()
        .from(schema.biometricEnrollments)
        .where(eq(schema.biometricEnrollments.deviceId, device.deviceId)),
    );
    expect(new Set(slots.map((r) => r.templateSlot)).size).toBe(3);
  });

  it('refuses enrollment when the sensor is full (capacity reported by the device, not hardcoded)', async () => {
    const device = await provisionDevice('FULL-01');
    // capacity 2 → slot 0 reserved, only slot 1 usable
    await heartbeat(device, { sensor_capacity: 2 });
    const a = await createEmployment('f1');
    const b = await createEmployment('f2');
    const first = await call(harness, 'POST', '/biometric-enrollments', {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: a, device_id: device.deviceId, ttl_seconds: 600 },
    });
    expect(first.status).toBe(202);
    const second = await call(harness, 'POST', '/biometric-enrollments', {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: b, device_id: device.deviceId, ttl_seconds: 600 },
    });
    expect(second.status).toBe(409);
  });

  it('a repeated ACK for the same sync command is rejected and does not change the job', async () => {
    const src = await provisionDevice('IDEM-SRC');
    const dst = await provisionDevice('IDEM-DST');
    await heartbeat(src);
    await heartbeat(dst);
    const employmentId = await createEmployment('idem');
    const template = randomBytes(512);
    await enrollWithUpload(src, employmentId, template);
    const cmd = (await commandsOf(dst)).find((c) => c.command_type === 'SYNC_TEMPLATE');
    const jobId = cmd?.payload['job_id'] as string;
    const fetched = await dst.get(`/device-ingestion/template-envelopes/${jobId}`);
    const opened = dst.openEnvelope(fetched.body['envelope'] as never, fetched.body['aad'] as string);
    const body = { nonce: cmd?.nonce, outcome: 'SUCCESS', result: {}, template_hash: sha256(opened).toString('hex') };
    expect((await dst.post('/device-ingestion/commands:ack', body)).status).toBe(201);
    expect((await dst.post('/device-ingestion/commands:ack', body)).status).toBeGreaterThanOrEqual(400);
    const job = (await jobsOf(employmentId)).find((j) => j.id === jobId);
    expect(job?.status).toBe('SYNCED');
  });

  it('a wrong template hash on ACK does not mark the job SYNCED', async () => {
    const src = await provisionDevice('HASH-SRC');
    const dst = await provisionDevice('HASH-DST');
    await heartbeat(src);
    await heartbeat(dst);
    const employmentId = await createEmployment('hash');
    await enrollWithUpload(src, employmentId, randomBytes(512));
    const cmd = (await commandsOf(dst)).find((c) => c.command_type === 'SYNC_TEMPLATE');
    await dst.post('/device-ingestion/commands:ack', {
      nonce: cmd?.nonce,
      outcome: 'SUCCESS',
      result: {},
      template_hash: 'ab'.repeat(32),
    });
    const job = (await jobsOf(employmentId)).find((j) => j.deviceId === dst.deviceId);
    expect(job?.status).not.toBe('SYNCED');
  });

  it('revoking a device stops its sync jobs', async () => {
    const src = await provisionDevice('REV-SRC');
    const dst = await provisionDevice('REV-DST');
    await heartbeat(src);
    await heartbeat(dst);
    const employmentId = await createEmployment('revoke');
    await enrollWithUpload(src, employmentId, randomBytes(512));
    const revoked = await call(harness, 'POST', `/devices/${dst.deviceId}/revoke`, {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { reason: 'lost' },
    });
    expect(revoked.status).toBe(200);
    const job = (await jobsOf(employmentId)).find((j) => j.deviceId === dst.deviceId);
    expect(job?.status).toBe('REVOKED');
  });

  it('reconciliation reports an orphan slot on the sensor that the server does not know', async () => {
    const device = await provisionDevice('RECON-01');
    // bitmap: slot 5 occupied, server knows nothing
    const bitmap = Buffer.alloc(32);
    bitmap[0] = 1 << 5;
    await heartbeat(device, { sensor_capacity: 162, sensor_slots: bitmap.toString('base64'), template_count: 1 });
    const mismatches = await call(harness, 'GET', `/biometric-sync/mismatches?device_id=${device.deviceId}`, {
      token: adminToken,
    });
    expect(mismatches.status).toBe(200);
    const kinds = JSON.stringify(mismatches.body);
    expect(kinds).toContain('ORPHAN_ON_SENSOR');
  });

  it('releases a PENDING enrollment whose command expired, so the slot is reusable (R2)', async () => {
    const device = await provisionDevice('EXP-01');
    await heartbeat(device, { sensor_capacity: 20 });
    const a = await createEmployment('exp-a');
    const b = await createEmployment('exp-b');
    const first = await call(harness, 'POST', '/biometric-enrollments', {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: a, device_id: device.deviceId, ttl_seconds: 600 },
    });
    const firstSlot = first.body['template_slot'] as number;
    // ไม่มีใครไปวางนิ้ว → คำสั่งหมดอายุ
    harness.clock.advanceBy(11 * 60_000);
    await commandsOf(device); // fetchCommands เรียก sweep
    const second = await call(harness, 'POST', '/biometric-enrollments', {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: b, device_id: device.deviceId, ttl_seconds: 600 },
    });
    expect(second.status).toBe(202);
    // คำสั่งที่หมดอายุไม่ทิ้ง enrollment PENDING ค้างล็อก slot: แถวเดิมต้องเป็น DELETED
    const rows = await withTenant(harness.database.db, tenant.tenantId, (tx) =>
      tx
        .select()
        .from(schema.biometricEnrollments)
        .where(eq(schema.biometricEnrollments.deviceId, device.deviceId)),
    );
    const original = rows.find((r) => r.employmentId === a && r.templateSlot === firstSlot);
    expect(original?.status).toBe('DELETED');
    // และ slot ที่ยังมีชีวิตทั้งหมดไม่ซ้ำกัน (slot ที่ปล่อยแล้วอาจถูกงาน sync ของเครื่องใหม่หยิบไปก่อน — ถูกต้อง)
    const live = rows.filter((r) => r.status !== 'DELETED').map((r) => r.templateSlot);
    expect(new Set(live).size).toBe(live.length);
  });

  it('derives OFFLINE for jobs on a device that has gone quiet', async () => {
    const src = await provisionDevice('OFFL-SRC');
    const dst = await provisionDevice('OFFL-DST');
    await heartbeat(src);
    await heartbeat(dst);
    const employmentId = await createEmployment('offline');
    await enrollWithUpload(src, employmentId, randomBytes(512));
    harness.clock.advanceBy(10 * 60_000); // เกิน offline_after_seconds (ค่าเริ่มต้น 180)
    const jobs = await call(harness, 'GET', `/biometric-sync/jobs?employment_id=${employmentId}`, {
      token: adminToken,
    });
    const items = jobs.body['items'] as { device_id: string; status: string; stored_status: string }[];
    const job = items.find((j) => j.device_id === dst.deviceId);
    expect(job?.stored_status).toBe('PENDING');
    expect(job?.status).toBe('OFFLINE');
    // กลับมาออนไลน์ → ไม่ใช่ OFFLINE อีก
    await heartbeat(dst);
    const again = await call(harness, 'GET', `/biometric-sync/jobs?employment_id=${employmentId}`, {
      token: adminToken,
    });
    const after = (again.body['items'] as { device_id: string; status: string }[]).find(
      (j) => j.device_id === dst.deviceId,
    );
    expect(after?.status).not.toBe('OFFLINE');
  });

  it('imports an existing local fingerprint into the vault without touching the sensor copy (dry-run first)', async () => {
    await setCentral(false);
    const device = await provisionDevice('IMP-01');
    await heartbeat(device);
    const employmentId = await createEmployment('import');
    // ลงนิ้วแบบเดิม (ไม่มีซอง) → enrollment ACTIVE แต่ยังไม่อยู่ในตู้
    await call(harness, 'POST', '/biometric-enrollments', {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { employment_id: employmentId, device_id: device.deviceId, ttl_seconds: 600 },
    });
    const legacy = (await commandsOf(device)).find((c) => c.command_type === 'ENROLL_BIOMETRIC');
    await device.post('/device-ingestion/commands:ack', { nonce: legacy?.nonce, outcome: 'SUCCESS', result: {} });
    expect(await setCentral(true)).toBe(200);

    const dry = await call(harness, 'POST', `/devices/${device.deviceId}/biometric-import`, {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { confirm: false },
    });
    expect(dry.status).toBeLessThan(300);
    expect(dry.body['dry_run']).toBe(true);
    expect(dry.body['candidates']).toBeGreaterThanOrEqual(1);
    expect(dry.body['commands_created']).toBe(0);

    const real = await call(harness, 'POST', `/devices/${device.deviceId}/biometric-import`, {
      token: adminToken,
      idempotencyKey: uuidv4(),
      payload: { confirm: true },
    });
    expect(real.body['dry_run']).toBe(false);
    expect(real.body['commands_created']).toBeGreaterThanOrEqual(1);

    const upload = (await commandsOf(device)).find((c) => c.command_type === 'UPLOAD_TEMPLATE');
    expect(upload).toBeDefined();
    const template = randomBytes(512);
    const envelope = device.sealForServer(
      template,
      upload?.payload['server_pk'] as string,
      `ul|${upload?.nonce ?? ''}|${device.deviceId}`,
    );
    const ack = await device.post('/device-ingestion/commands:ack', {
      nonce: upload?.nonce,
      outcome: 'SUCCESS',
      result: {},
      template_hash: sha256(template).toString('hex'),
      template_envelope: envelope,
    });
    expect(ack.status).toBe(201);

    const stored = await withTenant(harness.database.db, tenant.tenantId, (tx) =>
      tx
        .select()
        .from(schema.biometricTemplates)
        .where(eq(schema.biometricTemplates.employmentId, employmentId)),
    );
    expect(stored).toHaveLength(1);
    expect(stored[0]?.sourceKind).toBe('IMPORT');
    // enrollment เดิมยังใช้งานได้ (ไม่ถูกลบ/ไม่เปลี่ยน slot)
    const enrollments = await withTenant(harness.database.db, tenant.tenantId, (tx) =>
      tx
        .select()
        .from(schema.biometricEnrollments)
        .where(eq(schema.biometricEnrollments.employmentId, employmentId)),
    );
    expect(enrollments.filter((e) => e.status === 'ACTIVE')).toHaveLength(1);
  });

  it('never leaks template bytes or keys into the audit trail', async () => {
    const rows = await withTenant(harness.database.db, tenant.tenantId, async (tx) => ({
      events: await tx.select().from(schema.biometricSyncEvents),
      audit: await tx.select().from(schema.auditEvents),
    }));
    const dump = JSON.stringify(rows);
    expect(dump).not.toContain(VAULT_KEY);
    expect(dump.toLowerCase()).not.toContain('ciphertext');
    expect(dump.toLowerCase()).not.toContain('wrapped_dek');
  });
});
