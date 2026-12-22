import { randomBytes } from 'node:crypto';
import { schema, withTenant } from '@workforce/db';
import { uuidv4 } from '@workforce/domain';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeDevice } from '../testing/device-client';
import { call, createTestHarness, type TestHarness, type TestTenant } from '../testing/test-app';
import { sha256 } from './envelope-crypto';
import { BiometricVaultService } from './vault.service';

/**
 * Operational tests (retention, key rotation, slot reconciliation, load, offline recovery)
 * ข้อมูลทั้งหมดสังเคราะห์ — ผลนี้คือ SIMULATOR ไม่ใช่ฮาร์ดแวร์จริง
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
  harness = await createTestHarness({ BIOMETRIC_SYNC_ENABLED: 'true', BIOMETRIC_VAULT_KEY: VAULT_KEY });
  tenant = await harness.createTenant('ops');
  await harness.createPrincipal(tenant, { subject: 'o|admin', roles: ['TENANT_ADMIN', 'HR_OFFICER', 'DEVICE_TECHNICIAN'] });
  adminToken = await harness.token('o|admin', tenant.tenantId);
  expect(await setCentral(true)).toBe(200);
}, 180_000);

afterAll(async () => {
  await harness.close();
});

async function templatesOf(employmentId: string) {
  return withTenant(harness.database.db, tenant.tenantId, (tx) =>
    tx.select().from(schema.biometricTemplates).where(eq(schema.biometricTemplates.employmentId, employmentId)),
  );
}

/** เดินเวลาแล้วออก token ใหม่ (token เดิมหมดอายุตามนาฬิกาจำลอง) */
async function advance(ms: number): Promise<void> {
  harness.clock.advanceBy(ms);
  adminToken = await harness.token('o|admin', tenant.tenantId);
}

async function terminate(employmentId: string) {
  const r = await call(harness, 'POST', `/employments/${employmentId}/terminate`, {
    token: adminToken,
    idempotencyKey: uuidv4(),
    payload: { terminated_on: '2026-08-01', reason: 'resigned' },
  });
  expect([200, 201, 202]).toContain(r.status);
}

describe('Legacy firmware safety', () => {
  it('never sends SYNC_TEMPLATE to a device that has not reported sensor capacity (wf-1.x firmware)', async () => {
    const a = await provisionDevice('LEG-A');
    const legacy = await provisionDevice('LEG-OLD');
    await heartbeat(a);
    // เครื่องเก่า: heartbeat แบบไม่มี sensor_capacity
    const hb = await legacy.post('/device-ingestion/heartbeats', {
      device_time: harness.clock.now().toISOString(), queue_depth: 0, template_count: 0,
    });
    expect(hb.status).toBe(201);
    const employmentId = await createEmployment('เครื่องเก่า');
    await enrollWithUpload(a, employmentId, randomBytes(512));
    expect((await commandsOf(legacy)).some((c) => c.command_type === 'SYNC_TEMPLATE')).toBe(false);
    await heartbeat(legacy);                                    // อัปเกรดแล้วรายงานความจุ
    expect((await commandsOf(legacy)).some((c) => c.command_type === 'SYNC_TEMPLATE')).toBe(true);
  });
});

describe('Retention', () => {
  it('retention_days > 0: ciphertext is kept until purge_after, then shredded by the reconcile sweep', async () => {
    expect(await setCentral(true, { retention_days_after_termination: 30 })).toBe(200);
    const a = await provisionDevice('RET-A');
    await heartbeat(a);
    const employmentId = await createEmployment('เก็บ30วัน');
    await enrollWithUpload(a, employmentId, randomBytes(512));
    await terminate(employmentId);

    let rows = await templatesOf(employmentId);
    expect(rows[0]?.status).toBe('DELETE_PENDING');
    expect(rows[0]?.ciphertext).not.toBeNull();          // ยังไม่ทำลายก่อนครบกำหนด
    expect(rows[0]?.purgeAfter).not.toBeNull();

    await advance(29 * 86_400_000);
    await commandsOf(a);                                   // reconcile รอบนี้ยังไม่ถึงกำหนด
    expect((await templatesOf(employmentId))[0]?.ciphertext).not.toBeNull();

    await advance(2 * 86_400_000);
    await commandsOf(a);
    rows = await templatesOf(employmentId);
    expect(rows[0]?.ciphertext).toBeNull();
    expect(rows[0]?.wrappedDek).toBeNull();
    const events = await withTenant(harness.database.db, tenant.tenantId, (tx) => tx.select().from(schema.biometricSyncEvents));
    expect(events.some((e) => e.eventType === 'TEMPLATE_PURGED' && e.employmentId === employmentId)).toBe(true);
    expect(await setCentral(true, { retention_days_after_termination: 0 })).toBe(200);
  });

  it('retention_days = 0 shreds immediately on termination', async () => {
    const a = await provisionDevice('RET0-A');
    await heartbeat(a);
    const employmentId = await createEmployment('ลบทันที');
    await enrollWithUpload(a, employmentId, randomBytes(512));
    await terminate(employmentId);
    const rows = await templatesOf(employmentId);
    expect(rows[0]?.ciphertext).toBeNull();
  });
});

describe('Key rotation', () => {
  const cfg = (o: Record<string, unknown>) => ({ BIOMETRIC_SYNC_ENABLED: true, ...o }) as never;
  const k1 = randomBytes(32).toString('base64');
  const k2 = randomBytes(32).toString('base64');

  it('records written under the old key stay readable after rotation; new records use the new key', () => {
    const before = new BiometricVaultService(cfg({ BIOMETRIC_VAULT_KEY: k1, BIOMETRIC_VAULT_KEY_ID: 'v1' }));
    const plain = randomBytes(512);
    const rec = before.store(plain, 'tpl-1');
    expect(rec.keyId).toBe('v1');

    const after = new BiometricVaultService(
      cfg({ BIOMETRIC_VAULT_KEY: k2, BIOMETRIC_VAULT_KEY_ID: 'v2', BIOMETRIC_VAULT_KEY_PREVIOUS: k1, BIOMETRIC_VAULT_KEY_PREVIOUS_ID: 'v1' }),
    );
    expect(after.load({ id: 'tpl-1', keyId: rec.keyId, ciphertext: rec.ciphertext, wrappedDek: rec.wrappedDek }).equals(plain)).toBe(true);
    const fresh = after.store(plain, 'tpl-2');
    expect(fresh.keyId).toBe('v2');
  });

  it('dropping the previous key makes old records unreadable (fail closed, no plaintext fallback)', () => {
    const before = new BiometricVaultService(cfg({ BIOMETRIC_VAULT_KEY: k1, BIOMETRIC_VAULT_KEY_ID: 'v1' }));
    const rec = before.store(randomBytes(512), 'tpl-3');
    const only2 = new BiometricVaultService(cfg({ BIOMETRIC_VAULT_KEY: k2, BIOMETRIC_VAULT_KEY_ID: 'v2' }));
    expect(() => only2.load({ id: 'tpl-3', keyId: 'v1', ciphertext: rec.ciphertext, wrappedDek: rec.wrappedDek })).toThrow();
  });

  it('a wrong key under the same id fails authentication; a record cannot be moved to another template id', () => {
    const v = new BiometricVaultService(cfg({ BIOMETRIC_VAULT_KEY: k1, BIOMETRIC_VAULT_KEY_ID: 'v1' }));
    const rec = v.store(randomBytes(512), 'tpl-4');
    const wrong = new BiometricVaultService(cfg({ BIOMETRIC_VAULT_KEY: k2, BIOMETRIC_VAULT_KEY_ID: 'v1' }));
    expect(() => wrong.load({ id: 'tpl-4', keyId: 'v1', ciphertext: rec.ciphertext, wrappedDek: rec.wrappedDek })).toThrow();
    expect(() => v.load({ id: 'tpl-OTHER', keyId: 'v1', ciphertext: rec.ciphertext, wrappedDek: rec.wrappedDek })).toThrow();
  });
});

describe('Slot reconciliation', () => {
  it('a SYNCED template missing from the sensor is re-queued automatically (MISSING_ON_SENSOR heal)', async () => {
    const a = await provisionDevice('HEAL-A');
    const b = await provisionDevice('HEAL-B');
    await heartbeat(a);
    await heartbeat(b);
    const employmentId = await createEmployment('หายจากเซนเซอร์');
    const template = randomBytes(512);
    await enrollWithUpload(a, employmentId, template);
    await runSync(b, template);

    await advance(3_600_000);                        // พ้นช่วงผ่อนผัน
    await heartbeat(b, { sensor_capacity: 162, sensor_slots: Buffer.alloc(32).toString('base64'), template_count: 0 });

    const events = await withTenant(harness.database.db, tenant.tenantId, (tx) => tx.select().from(schema.biometricSyncEvents));
    expect(events.some((e) => e.eventType === 'RECONCILE_MISSING' && e.employmentId === employmentId)).toBe(true);
    const sync = (await commandsOf(b)).find((c) => c.command_type === 'SYNC_TEMPLATE');
    expect(sync).toBeDefined();
    await runSync(b, template);                                // ซิงก์ซ้ำสำเร็จ
  });

  it('slots that exist on the sensor are not touched (no false heal)', async () => {
    const a = await provisionDevice('KEEP-A');
    const b = await provisionDevice('KEEP-B');
    await heartbeat(a);
    await heartbeat(b);
    const employmentId = await createEmployment('ยังอยู่');
    const template = randomBytes(512);
    await enrollWithUpload(a, employmentId, template);
    await runSync(b, template);
    const enr = await withTenant(harness.database.db, tenant.tenantId, (tx) =>
      tx.select().from(schema.biometricEnrollments).where(eq(schema.biometricEnrollments.employmentId, employmentId)),
    );
    const mine = enr.find((e) => e.deviceId === b.deviceId && e.status === 'ACTIVE');
    expect(mine).toBeDefined();
    const bitmap = Buffer.alloc(32);
    const s = mine?.templateSlot ?? 0;
    bitmap[s >> 3] |= 1 << (s & 7);
    await advance(3_600_000);
    await heartbeat(b, { sensor_slots: bitmap.toString('base64'), template_count: 1 });
    const jobs = await jobsOf(employmentId);
    expect(jobs.find((j) => j.deviceId === b.deviceId)?.status).toBe('SYNCED');
  });
});

describe('Offline recovery', () => {
  it('a device that was offline during enrollment receives the template when it comes back', async () => {
    const a = await provisionDevice('OFFR-A');
    const b = await provisionDevice('OFFR-B');
    await heartbeat(a);
    await heartbeat(b);
    const employmentId = await createEmployment('ออฟไลน์');
    const template = randomBytes(512);
    await enrollWithUpload(a, employmentId, template);
    await advance(30 * 60_000);                       // B เงียบไป 30 นาที
    const waiting = await jobsOf(employmentId);
    expect(waiting.find((j) => j.deviceId === b.deviceId)?.status).toBe('PENDING');
    await heartbeat(b);                                         // กลับมาออนไลน์
    await runSync(b, template);
    expect((await jobsOf(employmentId)).find((j) => j.deviceId === b.deviceId)?.status).toBe('SYNCED');
  });

  it('a replayed ACK from the device outbox after reconnect is harmless', async () => {
    const a = await provisionDevice('OUTB-A');
    const b = await provisionDevice('OUTB-B');
    await heartbeat(a);
    await heartbeat(b);
    const employmentId = await createEmployment('ack ซ้ำ');
    const template = randomBytes(512);
    await enrollWithUpload(a, employmentId, template);
    const command = (await commandsOf(b)).find((c) => c.command_type === 'SYNC_TEMPLATE');
    const jobId = command?.payload['job_id'] as string;
    const fetched = await b.get(`/device-ingestion/template-envelopes/${jobId}`);
    const opened = b.openEnvelope(fetched.body['envelope'] as never, fetched.body['aad'] as string);
    const ack = { nonce: command?.nonce, outcome: 'SUCCESS', result: {}, template_hash: sha256(opened).toString('hex') };
    expect((await b.post('/device-ingestion/commands:ack', ack)).status).toBe(201);
    const replay = await b.post('/device-ingestion/commands:ack', ack);
    expect(replay.status).toBeLessThan(500);
    expect((await jobsOf(employmentId)).find((j) => j.deviceId === b.deviceId)?.status).toBe('SYNCED');
  });
});

describe('High load', () => {
  it('4 devices × 10 employees: every job reaches SYNCED, slots unique per device, no cross-device leaks', async () => {
    const devices: FakeDevice[] = [];
    for (let i = 0; i < 4; i++) {
      const d = await provisionDevice(`LOAD-${i}`);
      await heartbeat(d, { sensor_capacity: 162 });
      devices.push(d);
    }
    const [src, ...others] = devices as [FakeDevice, ...FakeDevice[]];
    const started = Date.now();
    const people: { id: string; tpl: Buffer }[] = [];
    for (let i = 0; i < 10; i++) {
      const id = await createEmployment(`โหลด${i}`);
      const tpl = randomBytes(512);
      await enrollWithUpload(src, id, tpl);
      people.push({ id, tpl });
    }
    for (const d of others) {
      for (let guard = 0; guard < 100; guard++) {
        const cmd = (await commandsOf(d)).find((c) => c.command_type === 'SYNC_TEMPLATE');
        if (cmd === undefined) break;
        const jobId = cmd.payload['job_id'] as string;
        const f = await d.get(`/device-ingestion/template-envelopes/${jobId}`);
        const opened = d.openEnvelope(f.body['envelope'] as never, f.body['aad'] as string);
        // เครื่องใหม่ได้ template เดิมของ tenant ด้วย (ถูกต้อง) — ตรวจเฉพาะของรอบนี้ในขั้นสรุป
        const ack = await d.post('/device-ingestion/commands:ack', {
          nonce: cmd.nonce, outcome: 'SUCCESS', result: {}, template_hash: sha256(opened).toString('hex'),
        });
        expect(ack.status).toBe(201);
      }
    }
    const all = await withTenant(harness.database.db, tenant.tenantId, async (tx) => ({
      jobs: await tx.select().from(schema.biometricSyncJobs),
      enr: await tx.select().from(schema.biometricEnrollments),
    }));
    const ours = new Set(people.map((p) => p.id));
    const mine = new Set(devices.map((d) => d.deviceId));
    const jobs = all.jobs.filter((j) => ours.has(j.employmentId) && mine.has(j.deviceId));
    expect(jobs).toHaveLength(40); // 3 เครื่องปลายทาง + งานของเครื่องต้นทาง (SYNCED ตั้งแต่ enroll)
    expect(jobs.every((j) => j.status === 'SYNCED')).toBe(true);
    for (const d of devices) {
      const slots = all.enr.filter((e) => e.deviceId === d.deviceId && e.status === 'ACTIVE' && ours.has(e.employmentId)).map((e) => e.templateSlot);
      expect(slots).toHaveLength(10);
      expect(new Set(slots).size).toBe(10);
    }
    console.log(`[load] 10 enroll + 30 sync in ${Date.now() - started} ms (SIMULATOR/PGlite)`);
  }, 300_000);
});
