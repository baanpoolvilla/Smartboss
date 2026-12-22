import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '@workforce/config';
import type { TransportEnvelope } from '@workforce/contracts';
import type { Tx } from '@workforce/db';
import { AppError, uuidv7, type Clock, type DeviceIdentity } from '@workforce/domain';
import type { UnitOfWorkContext } from '../infrastructure/unit-of-work';
import { RequestContextService } from '../shared/request-context';
import { APP_CONFIG, CLOCK } from '../shared/tokens';
import { bitmapSlots, sha256, slotInBitmap } from './envelope-crypto';
import {
  BiometricRepository,
  SLOT_OCCUPYING,
  type CommandRow,
  type DeviceRow,
  type EnrollmentRow,
  type JobRow,
  type SettingsRow,
  type TemplateRow,
} from './biometric.repository';
import { BiometricVaultService } from './vault.service';

export interface AckInput {
  nonce: string;
  outcome: 'SUCCESS' | 'FAILED';
  result: Record<string, unknown>;
  template_hash?: string;
  quality?: number;
  template_envelope?: TransportEnvelope;
  error_code?: string;
}

export interface SensorReport {
  capacity?: number | undefined;
  slots?: string | undefined;
  templateCount: number;
}

const OFFLINE_ELIGIBLE = new Set(['PENDING', 'RETRYING', 'SYNCING']);
/** ตัดข้อความ error ก่อนเก็บ — กัน log/DB บวมและกันข้อมูลหลุด */
const MAX_ERROR_LENGTH = 300;
/** ความคลาดเคลื่อนระหว่างเวลา sync สำเร็จกับเวลาที่ heartbeat อ่าน bitmap */
const RECONCILE_GRACE_MS = 30_000;

function toHex(buffer: Uint8Array): string {
  return Buffer.from(buffer).toString('hex');
}

function sanitizeError(code: string | undefined, detail: unknown): string {
  const text = typeof detail === 'string' ? detail : '';
  return `${code ?? 'ERROR'}${text.length > 0 ? `: ${text}` : ''}`.slice(0, MAX_ERROR_LENGTH);
}

/**
 * Centralized encrypted biometric sync
 *
 * หลักการ:
 *  - สวิตช์สองชั้นปิดเป็นค่าเริ่มต้น (env + ตั้งค่าบริษัทที่ต้องยืนยัน PDPA) — ปิดอยู่ = ระบบเดิมทุกประการ
 *  - template ไม่ถูกเก็บ plaintext และไม่ถูกส่ง/ log ที่ใด; ผ่าน API ได้เฉพาะซองเข้ารหัสต่อเครื่อง
 *  - slot ถูกจัดต่อเครื่องโดย server; slot ไม่ถูก reuse จนกว่าเครื่อง ACK การลบ
 *  - ทุกการเปลี่ยนสถานะอยู่ใน transaction เดียวกับ audit/event
 */
@Injectable()
export class BiometricSyncService {
  constructor(
    private readonly repo: BiometricRepository,
    private readonly vault: BiometricVaultService,
    private readonly requestContext: RequestContextService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // =========================================================================
  // gating & helpers
  // =========================================================================

  isActive(settings: SettingsRow): boolean {
    return this.vault.isOperational && settings.centralStorageEnabled;
  }

  /** ใช้ก่อน requestEnrollment: ให้เครื่องแนบ template (เข้ารหัส) กลับมากับ ACK */
  async enrollmentUploadHint(
    tx: Tx,
    tenantId: string,
    companyId: string,
  ): Promise<Record<string, unknown>> {
    const settings = await this.repo.getSettings(tx, tenantId, companyId);
    if (!this.isActive(settings)) return {};
    return { upload: { server_pk: this.vault.serverTransportPublicKey().toString('base64') } };
  }

  private async logEvent(
    tx: Tx,
    tenantId: string,
    event: {
      type: string;
      jobId?: string | null;
      templateId?: string | null;
      employmentId?: string | null;
      deviceId?: string | null;
      detail?: Record<string, unknown>;
    },
  ): Promise<void> {
    await this.repo.insertEvent(tx, {
      id: uuidv7(),
      tenantId,
      jobId: event.jobId ?? null,
      templateId: event.templateId ?? null,
      employmentId: event.employmentId ?? null,
      deviceId: event.deviceId ?? null,
      eventType: event.type,
      detail: event.detail ?? {},
    });
  }

  private backoffAt(settings: SettingsRow, attempts: number): Date {
    const seconds = Math.min(
      settings.retryBackoffSeconds * 2 ** Math.max(0, attempts - 1),
      86_400,
    );
    return new Date(this.clock.now().getTime() + seconds * 1000);
  }

  /** เลือก slot ว่างต่อเครื่อง (1..capacity-1) — null เมื่อเต็ม; ไม่รู้ความจุ = ไม่จำกัดเอง */
  async allocateSlot(tx: Tx, deviceId: string): Promise<number | null> {
    const device = await this.repo.lockDevice(tx, deviceId);
    if (device === undefined) throw AppError.notFound('device');
    const occupied = await this.repo.occupiedSlots(tx, deviceId);
    const limit = device.sensorCapacity ?? Number.POSITIVE_INFINITY;
    for (let slot = 1; slot < limit; slot += 1) {
      if (!occupied.has(slot)) return slot;
    }
    return null;
  }

  private allowedOn(
    policy: { mode: string; deviceIds: Set<string> | string[] } | undefined,
    defaultMode: string,
    deviceId: string,
  ): boolean {
    const mode = policy?.mode ?? defaultMode;
    if (mode === 'ALL_DEVICES') return true;
    const ids = policy?.deviceIds;
    if (ids === undefined) return false;
    return Array.isArray(ids) ? ids.includes(deviceId) : ids.has(deviceId);
  }

  // =========================================================================
  // dispatch (เรียกตอนเครื่อง poll คำสั่ง) — ใช้ได้ทั้งเมื่อ flag ปิด (ส่วน R2) และเปิด
  // =========================================================================

  async dispatchForDevice(uow: UnitOfWorkContext, identity: DeviceIdentity): Promise<void> {
    const tx = uow.tx;
    const device = await this.repo.findDevice(tx, identity.deviceId);
    if (device === undefined || device.status !== 'ACTIVE') return;

    const settings = await this.repo.getSettings(tx, device.tenantId, device.companyId);
    const now = this.clock.now();

    await this.expireStale(uow, device, settings, now);
    if (!this.isActive(settings)) return;

    const intervalMs = settings.reconcileIntervalSeconds * 1000;
    if (device.lastReconciledAt === null || now.getTime() - device.lastReconciledAt.getTime() >= intervalMs) {
      await this.purgeDueTemplates(uow, now);
      await this.reconcileDeviceJobs(uow, device, settings);
      await this.repo.updateDevice(tx, device.id, { lastReconciledAt: now });
    }

    await this.dispatchNext(uow, device, settings, now);
  }

  /** R2: คำสั่งหมดอายุต้องไม่ทิ้ง enrollment PENDING ค้างจนล็อก slot */
  private async expireStale(
    uow: UnitOfWorkContext,
    device: DeviceRow,
    settings: SettingsRow,
    now: Date,
  ): Promise<void> {
    const tx = uow.tx;
    const open = await this.repo.listOpenCommands(tx, device.id);
    for (const command of open) {
      if (command.expiresAt > now) continue;
      await this.repo.updateCommand(tx, command.id, { status: 'EXPIRED' });
      const payload = command.payload as Record<string, unknown>;

      if (command.commandType === 'ENROLL_BIOMETRIC' && typeof payload['enrollment_id'] === 'string') {
        const enrollment = await this.repo.findEnrollment(tx, payload['enrollment_id']);
        if (enrollment?.status === 'PENDING') {
          await this.repo.updateEnrollment(tx, enrollment.id, { status: 'DELETED', deletedAt: now });
        }
      } else if (command.commandType === 'SYNC_TEMPLATE') {
        const job = await this.repo.findJobByCommand(tx, command.id);
        if (job !== undefined && job.status === 'SYNCING') {
          await this.failJob(uow, job, settings, 'COMMAND_EXPIRED', 'device did not acknowledge in time', true);
        }
      } else if (command.commandType === 'DELETE_BIOMETRIC') {
        await this.reissueDelete(uow, device, settings, command);
      }
    }
  }

  private async reissueDelete(
    uow: UnitOfWorkContext,
    device: DeviceRow,
    settings: SettingsRow,
    old: CommandRow,
  ): Promise<void> {
    const tx = uow.tx;
    const payload = old.payload as Record<string, unknown>;
    if (typeof payload['enrollment_id'] === 'string') {
      const enrollment = await this.repo.findEnrollment(tx, payload['enrollment_id']);
      if (enrollment === undefined || enrollment.status === 'DELETED') return;
    }
    const command = await this.repo.insertCommand(tx, {
      id: uuidv7(),
      tenantId: device.tenantId,
      deviceId: device.id,
      commandType: 'DELETE_BIOMETRIC',
      payload,
      nonce: randomBytes(16),
      expiresAt: new Date(this.clock.now().getTime() + settings.deletionCommandTtlHours * 3_600_000),
      reason: old.reason,
    });
    await this.repo.updateDeletionJobsByCommand(tx, old.id, { commandId: command.id, status: 'PENDING' });
    const job = await this.repo.findJobByCommand(tx, old.id);
    if (job !== undefined) await this.repo.updateJob(tx, job.id, { commandId: command.id });
  }

  private async dispatchNext(
    uow: UnitOfWorkContext,
    device: DeviceRow,
    settings: SettingsRow,
    now: Date,
  ): Promise<void> {
    const tx = uow.tx;
    // เครื่องที่ยังไม่เคยรายงานความจุเซนเซอร์ = เฟิร์มแวร์รุ่นเก่า (wf-1.x) ที่ไม่รู้จัก SYNC_TEMPLATE
    // → ไม่ส่งคำสั่งใหม่ให้ จนกว่าจะอัปเกรดเป็น sb-2.x และ heartbeat แรกรายงานความจุเข้ามา
    if (device.sensorReportedAt === null) return;
    // เครื่องหนึ่งทำงานกับเซ็นเซอร์ได้ทีละงาน — ไม่ออกคำสั่งซ้อน
    const outstanding = await this.repo.listOpenCommands(tx, device.id, ['SYNC_TEMPLATE', 'UPLOAD_TEMPLATE']);
    if (outstanding.some((c) => c.expiresAt > now)) return;

    const due = await this.repo.listDueJobs(tx, device.id, now, 5);
    for (const job of due) {
      const template = await this.repo.findTemplate(tx, job.templateId);
      const employment = await this.repo.findEmployment(tx, job.employmentId);
      if (
        template === undefined ||
        template.status !== 'ACTIVE' ||
        employment === undefined ||
        employment.status === 'TERMINATED'
      ) {
        await this.repo.updateJob(tx, job.id, { status: 'REVOKED', commandId: null });
        await this.logEvent(tx, device.tenantId, {
          type: 'JOB_REVOKED',
          jobId: job.id,
          templateId: job.templateId,
          employmentId: job.employmentId,
          deviceId: device.id,
          detail: { reason: 'template_unavailable_or_employment_terminated' },
        });
        continue;
      }

      const slot = await this.allocateSlot(tx, device.id);
      if (slot === null) {
        await this.failJob(uow, job, settings, 'DEVICE_FULL', 'no free slot on sensor', false);
        continue;
      }

      const enrollment = await this.repo.insertEnrollment(tx, {
        id: uuidv7(),
        tenantId: device.tenantId,
        employmentId: job.employmentId,
        deviceId: device.id,
        templateSlot: slot,
        templateVersion: template.version,
        fingerPosition: template.fingerPosition === '' ? null : template.fingerPosition,
        status: 'PENDING',
        templateId: template.id,
        source: 'SYNC',
      });

      const command = await this.repo.insertCommand(tx, {
        id: uuidv7(),
        tenantId: device.tenantId,
        deviceId: device.id,
        commandType: 'SYNC_TEMPLATE',
        payload: {
          job_id: job.id,
          enrollment_id: enrollment.id,
          template_id: template.id,
          template_version: template.version,
          template_slot: slot,
          template_hash: toHex(template.templateHash),
          template_size: template.templateSize,
        },
        nonce: randomBytes(16),
        expiresAt: new Date(now.getTime() + settings.syncCommandTtlSeconds * 1000),
        reason: 'biometric template sync',
      });

      await this.repo.updateJob(tx, job.id, {
        status: 'SYNCING',
        templateSlot: slot,
        enrollmentId: enrollment.id,
        commandId: command.id,
        attempts: job.attempts + 1,
        lastAttemptAt: now,
        lastError: null,
      });
      await this.logEvent(tx, device.tenantId, {
        type: 'DISPATCHED',
        jobId: job.id,
        templateId: template.id,
        employmentId: job.employmentId,
        deviceId: device.id,
        detail: { slot, attempt: job.attempts + 1 },
      });
      return; // หนึ่งงานต่อรอบ poll
    }
  }

  private async failJob(
    uow: UnitOfWorkContext,
    job: JobRow,
    settings: SettingsRow,
    code: string,
    detail: string,
    retryable: boolean,
  ): Promise<void> {
    const tx = uow.tx;
    if (job.enrollmentId !== null) {
      const enrollment = await this.repo.findEnrollment(tx, job.enrollmentId);
      if (enrollment?.status === 'PENDING') {
        // ปล่อย slot ให้จัดใหม่ — ถ้าเซ็นเซอร์เขียนไปแล้วบางส่วนก็ถูกเขียนทับตอนลองใหม่
        await this.repo.updateEnrollment(tx, enrollment.id, {
          status: 'DELETED',
          deletedAt: this.clock.now(),
        });
      }
    }
    const exhausted = !retryable || job.attempts >= job.maxAttempts;
    await this.repo.updateJob(tx, job.id, {
      status: exhausted ? 'FAILED' : 'RETRYING',
      nextAttemptAt: exhausted ? job.nextAttemptAt : this.backoffAt(settings, job.attempts),
      lastError: sanitizeError(code, detail),
      commandId: null,
      enrollmentId: null,
    });
    await this.logEvent(tx, job.tenantId, {
      type: exhausted ? 'JOB_FAILED' : 'RETRY_SCHEDULED',
      jobId: job.id,
      templateId: job.templateId,
      employmentId: job.employmentId,
      deviceId: job.deviceId,
      detail: { code, attempts: job.attempts, max_attempts: job.maxAttempts },
    });
  }

  // =========================================================================
  // jobs: สร้างจาก template / reconcile เครื่องใหม่
  // =========================================================================

  private async createJob(
    uow: UnitOfWorkContext,
    settings: SettingsRow,
    template: TemplateRow,
    deviceId: string,
  ): Promise<JobRow | undefined> {
    const tx = uow.tx;
    const existing = await this.repo.findLiveJob(tx, template.id, deviceId);
    if (existing !== undefined) return undefined;
    const job = await this.repo.insertJob(tx, {
      id: uuidv7(),
      tenantId: template.tenantId,
      templateId: template.id,
      employmentId: template.employmentId,
      deviceId,
      status: 'PENDING',
      maxAttempts: settings.retryMaxAttempts,
      // ใช้ clock ของ service ไม่ใช่ default now() ของ DB เพื่อให้ due-check ตรงกับ clock เดียวกันเสมอ
      nextAttemptAt: this.clock.now(),
    });
    await this.logEvent(tx, template.tenantId, {
      type: 'JOB_CREATED',
      jobId: job.id,
      templateId: template.id,
      employmentId: template.employmentId,
      deviceId,
    });
    return job;
  }

  private async createJobsForTemplate(
    uow: UnitOfWorkContext,
    settings: SettingsRow,
    template: TemplateRow,
  ): Promise<number> {
    const tx = uow.tx;
    const devices = await this.repo.listActiveDevices(tx, template.companyId);
    const policy = await this.repo.getPolicy(tx, template.employmentId);
    let created = 0;
    for (const device of devices) {
      if (!this.allowedOn(policy, settings.defaultAccessMode, device.id)) continue;
      if ((await this.createJob(uow, settings, template, device.id)) !== undefined) created += 1;
    }
    return created;
  }

  /** เครื่องใหม่/เครื่องที่ขาดงาน: สร้าง job ให้ทุก template ที่ยังไม่มี — idempotent */
  async reconcileDeviceJobs(
    uow: UnitOfWorkContext,
    device: DeviceRow,
    settings: SettingsRow,
  ): Promise<number> {
    const tx = uow.tx;
    const templates = await this.repo.listActiveTemplates(tx, device.companyId);
    if (templates.length === 0) return 0;
    const policies = await this.repo.listPolicies(tx);
    let created = 0;
    for (const template of templates) {
      if (!this.allowedOn(policies.get(template.employmentId), settings.defaultAccessMode, device.id))
        continue;
      const employment = await this.repo.findEmployment(tx, template.employmentId);
      if (employment === undefined || employment.status === 'TERMINATED') continue;
      if ((await this.createJob(uow, settings, template, device.id)) !== undefined) created += 1;
    }
    if (created > 0) {
      await this.logEvent(tx, device.tenantId, {
        type: 'DEVICE_RECONCILED',
        deviceId: device.id,
        detail: { jobs_created: created },
      });
    }
    return created;
  }

  // =========================================================================
  // รับ template จากเครื่อง (ENROLL / UPLOAD_TEMPLATE) เข้า vault
  // =========================================================================

  async onCommandAck(
    uow: UnitOfWorkContext,
    device: DeviceIdentity,
    command: CommandRow,
    input: AckInput,
  ): Promise<void> {
    const tx = uow.tx;
    const settings = await this.repo.getSettings(tx, device.tenantId, device.companyId);
    const payload = command.payload as Record<string, unknown>;
    const success = input.outcome === 'SUCCESS';

    switch (command.commandType) {
      case 'ENROLL_BIOMETRIC':
      case 'UPLOAD_TEMPLATE': {
        if (!this.isActive(settings)) return;
        const enrollmentId = payload['enrollment_id'];
        if (typeof enrollmentId !== 'string') return;
        if (!success) {
          await this.logEvent(tx, device.tenantId, {
            type: command.commandType === 'UPLOAD_TEMPLATE' ? 'UPLOAD_FAILED' : 'ENROLL_FAILED',
            deviceId: device.deviceId,
            detail: { code: input.error_code ?? 'DEVICE_REPORTED_FAILURE' },
          });
          return;
        }
        if (input.template_envelope === undefined) {
          // เครื่องรุ่นเก่า/ไม่ได้แนบ template: enrollment ใช้ได้บนเครื่องนั้นเหมือนเดิม แต่ไม่เข้า vault
          await this.logEvent(tx, device.tenantId, {
            type: 'UPLOAD_MISSING',
            deviceId: device.deviceId,
            detail: { command_type: command.commandType },
          });
          return;
        }
        await this.ingestUpload(uow, device, settings, command, enrollmentId, input);
        return;
      }
      case 'SYNC_TEMPLATE':
        await this.handleSyncAck(uow, device, settings, command, input);
        return;
      case 'DELETE_BIOMETRIC': {
        const enrollmentId = payload['enrollment_id'];
        if (typeof enrollmentId !== 'string') return;
        const job = await this.repo.findJobByEnrollment(tx, enrollmentId);
        if (job === undefined) return;
        if (success) {
          await this.repo.updateJob(tx, job.id, { status: 'DELETED', commandId: null, lastError: null });
          await this.logEvent(tx, job.tenantId, {
            type: 'DELETED_ON_DEVICE',
            jobId: job.id,
            templateId: job.templateId,
            employmentId: job.employmentId,
            deviceId: job.deviceId,
          });
        } else {
          await this.repo.updateJob(tx, job.id, {
            lastError: sanitizeError(input.error_code ?? 'DELETE_FAILED', input.result['detail']),
          });
          await this.logEvent(tx, job.tenantId, {
            type: 'DELETE_FAILED',
            jobId: job.id,
            deviceId: job.deviceId,
            detail: { code: input.error_code ?? 'DELETE_FAILED' },
          });
        }
        return;
      }
      default:
        return;
    }
  }

  private async ingestUpload(
    uow: UnitOfWorkContext,
    device: DeviceIdentity,
    settings: SettingsRow,
    command: CommandRow,
    enrollmentId: string,
    input: AckInput,
  ): Promise<void> {
    const tx = uow.tx;
    const enrollment = await this.repo.findEnrollment(tx, enrollmentId);
    if (enrollment === undefined || enrollment.deviceId !== device.deviceId) return;
    const kind = command.commandType === 'UPLOAD_TEMPLATE' ? 'IMPORT' : 'ENROLL';
    const aad = `ul|${Buffer.from(command.nonce).toString('base64url')}|${device.deviceId}`;

    let plaintext: Buffer;
    try {
      plaintext = this.vault.openUpload(input.template_envelope as TransportEnvelope, aad);
    } catch {
      await this.logEvent(tx, device.tenantId, {
        type: 'UPLOAD_REJECTED',
        employmentId: enrollment.employmentId,
        deviceId: device.deviceId,
        detail: { reason: 'DECRYPT_FAILED' },
      });
      await uow.audit({
        action: 'biometric.template.store',
        resourceType: 'biometric_enrollment',
        resourceId: enrollment.id,
        outcome: 'FAILED',
        companyId: device.companyId,
        metadata: { reason: 'decrypt_failed', kind },
      });
      return;
    }

    try {
      const hash = sha256(plaintext);
      if (input.template_hash !== undefined && input.template_hash.toLowerCase() !== toHex(hash)) {
        await this.logEvent(tx, device.tenantId, {
          type: 'UPLOAD_REJECTED',
          employmentId: enrollment.employmentId,
          deviceId: device.deviceId,
          detail: { reason: 'HASH_MISMATCH' },
        });
        return;
      }
      const employment = await this.repo.findEmployment(tx, enrollment.employmentId);
      if (employment === undefined || employment.status === 'TERMINATED') return;

      const finger = enrollment.fingerPosition ?? '';
      const existing = await this.repo.findActiveTemplateForFinger(tx, enrollment.employmentId, finger);
      const templateId = uuidv7();
      const stored = this.vault.store(plaintext, templateId);

      if (existing !== undefined) await this.retireTemplate(uow, settings, existing, 're-enrolled', enrollment.id);

      const template = await this.repo.insertTemplate(tx, {
        id: templateId,
        tenantId: device.tenantId,
        companyId: device.companyId,
        employmentId: enrollment.employmentId,
        fingerPosition: finger,
        version: (existing?.version ?? 0) + 1,
        ciphertext: stored.ciphertext,
        wrappedDek: stored.wrappedDek,
        keyId: stored.keyId,
        templateHash: stored.hash,
        templateSize: stored.size,
        sourceDeviceId: device.deviceId,
        sourceKind: kind,
        status: 'ACTIVE',
      });

      await this.repo.updateEnrollment(tx, enrollment.id, {
        templateId: template.id,
        templateHash: stored.hash,
        ...(kind === 'IMPORT' ? { source: 'IMPORT' } : {}),
      });

      const now = this.clock.now();
      const sourceJob = await this.repo.insertJob(tx, {
        id: uuidv7(),
        tenantId: device.tenantId,
        templateId: template.id,
        employmentId: enrollment.employmentId,
        deviceId: device.deviceId,
        enrollmentId: enrollment.id,
        templateSlot: enrollment.templateSlot,
        status: 'SYNCED',
        isSource: true,
        attempts: 1,
        maxAttempts: settings.retryMaxAttempts,
        syncedAt: now,
        lastAttemptAt: now,
      });
      const created = await this.createJobsForTemplate(uow, settings, template);

      await this.logEvent(tx, device.tenantId, {
        type: 'TEMPLATE_STORED',
        jobId: sourceJob.id,
        templateId: template.id,
        employmentId: enrollment.employmentId,
        deviceId: device.deviceId,
        detail: { kind, version: template.version, size: template.templateSize, jobs_created: created },
      });
      await uow.audit({
        action: 'biometric.template.store',
        resourceType: 'biometric_template',
        resourceId: template.id,
        outcome: 'SUCCESS',
        companyId: device.companyId,
        // ห้ามใส่ template/hash ใน audit — เก็บแค่เมตาดาต้า
        metadata: {
          employment_id: enrollment.employmentId,
          device_id: device.deviceId,
          kind,
          version: template.version,
          sync_jobs_created: created,
        },
      });
    } finally {
      plaintext.fill(0);
    }
  }

  /** เลิกใช้ template รุ่นเก่า: ลบสำเนาบนเครื่องอื่น + ทำลายใน vault */
  private async retireTemplate(
    uow: UnitOfWorkContext,
    settings: SettingsRow,
    template: TemplateRow,
    reason: string,
    exceptEnrollmentId?: string,
  ): Promise<void> {
    const tx = uow.tx;
    const jobs = await this.repo.listJobs(tx, { templateId: template.id });
    for (const job of jobs) {
      if (job.status === 'DELETED' || job.status === 'REVOKED' || job.status === 'DELETE_PENDING') continue;
      if (job.enrollmentId === exceptEnrollmentId && exceptEnrollmentId !== undefined) {
        await this.repo.updateJob(tx, job.id, { status: 'REVOKED' });
        continue;
      }
      await this.retireJob(uow, settings, job, reason);
    }
    await this.repo.shredTemplate(tx, template.id, this.clock.now());
  }

  /** ถอนสิทธิ์ของ job: ถ้ามี template อยู่บนเครื่องแล้วต้องสั่งลบ ไม่งั้นแค่ยกเลิก */
  private async retireJob(
    uow: UnitOfWorkContext,
    settings: SettingsRow,
    job: JobRow,
    reason: string,
  ): Promise<number> {
    const tx = uow.tx;
    if (job.commandId !== null && (job.status === 'SYNCING' || job.status === 'PENDING')) {
      const command = await this.repo.findCommand(tx, job.commandId);
      if (command !== undefined && (command.status === 'PENDING' || command.status === 'DELIVERED')) {
        await this.repo.updateCommand(tx, command.id, { status: 'CANCELLED' });
      }
    }
    const enrollment = job.enrollmentId === null ? undefined : await this.repo.findEnrollment(tx, job.enrollmentId);
    // SYNCING: เซ็นเซอร์อาจเขียนไปแล้วโดยเรายังไม่รู้ → ต้องสั่งลบ slot ด้วย
    if (enrollment !== undefined && SLOT_OCCUPYING.includes(enrollment.status as never)) {
      if (enrollment.status !== 'DELETE_PENDING') {
        await this.startDeletion(uow, settings, enrollment, reason);
      }
      await this.repo.updateJob(tx, job.id, { status: 'DELETE_PENDING' });
      return 1;
    }
    await this.repo.updateJob(tx, job.id, { status: 'REVOKED', commandId: null });
    return 0;
  }

  private async startDeletion(
    uow: UnitOfWorkContext,
    settings: SettingsRow,
    enrollment: EnrollmentRow,
    reason: string,
  ): Promise<CommandRow> {
    const tx = uow.tx;
    // สั่งให้หยุด enroll ที่ค้างอยู่ก่อน ไม่งั้นพนักงานที่ถูกถอนสิทธิ์อาจไปวางนิ้วได้
    const open = await this.repo.listOpenCommands(tx, enrollment.deviceId, ['ENROLL_BIOMETRIC']);
    for (const cmd of open) {
      if ((cmd.payload as Record<string, unknown>)['enrollment_id'] === enrollment.id) {
        await this.repo.updateCommand(tx, cmd.id, { status: 'CANCELLED' });
      }
    }
    await this.repo.updateEnrollment(tx, enrollment.id, { status: 'DELETE_PENDING' });
    const command = await this.repo.insertCommand(tx, {
      id: uuidv7(),
      tenantId: enrollment.tenantId,
      deviceId: enrollment.deviceId,
      commandType: 'DELETE_BIOMETRIC',
      payload: { enrollment_id: enrollment.id, template_slot: enrollment.templateSlot },
      nonce: randomBytes(16),
      expiresAt: new Date(this.clock.now().getTime() + settings.deletionCommandTtlHours * 3_600_000),
      reason,
    });
    await this.repo.insertDeletionJob(tx, {
      id: uuidv7(),
      tenantId: enrollment.tenantId,
      employmentId: enrollment.employmentId,
      deviceId: enrollment.deviceId,
      enrollmentId: enrollment.id,
      commandId: command.id,
      reason,
      status: 'PENDING',
    });
    return command;
  }

  // =========================================================================
  // SYNC_TEMPLATE ACK + แจกซองให้เครื่อง
  // =========================================================================

  private async handleSyncAck(
    uow: UnitOfWorkContext,
    device: DeviceIdentity,
    settings: SettingsRow,
    command: CommandRow,
    input: AckInput,
  ): Promise<void> {
    const tx = uow.tx;
    const job = await this.repo.findJobByCommand(tx, command.id);
    if (job === undefined || job.status !== 'SYNCING') return; // ACK ซ้ำ/หลังถูกยกเลิก — ไม่ทำซ้ำ (idempotent)

    if (input.outcome !== 'SUCCESS') {
      await this.failJob(
        uow,
        job,
        settings,
        input.error_code ?? 'DEVICE_REPORTED_FAILURE',
        typeof input.result['detail'] === 'string' ? input.result['detail'] : '',
        input.error_code !== 'SLOT_OCCUPIED_BY_OTHER',
      );
      return;
    }

    const template = await this.repo.findTemplate(tx, job.templateId);
    // ตรวจความสมบูรณ์ก่อนยอมรับ: ต้องมี hash ที่เครื่องอ่านกลับมาจากเซ็นเซอร์และตรงกับต้นฉบับ
    if (template === undefined || input.template_hash === undefined) {
      await this.failJob(uow, job, settings, 'HASH_MISSING', 'device did not verify the stored template', true);
      return;
    }
    if (input.template_hash.toLowerCase() !== toHex(template.templateHash)) {
      await this.failJob(uow, job, settings, 'HASH_MISMATCH', 'stored template differs from source', true);
      return;
    }

    const now = this.clock.now();
    if (job.enrollmentId !== null) {
      await this.repo.updateEnrollment(tx, job.enrollmentId, {
        status: 'ACTIVE',
        enrolledAt: now,
        templateHash: template.templateHash,
        ...(input.quality === undefined ? {} : { quality: input.quality }),
      });
    }
    await this.repo.updateJob(tx, job.id, {
      status: 'SYNCED',
      syncedAt: now,
      lastError: null,
      commandId: null,
    });
    await this.logEvent(tx, job.tenantId, {
      type: 'SYNCED',
      jobId: job.id,
      templateId: job.templateId,
      employmentId: job.employmentId,
      deviceId: job.deviceId,
      detail: { slot: job.templateSlot, attempts: job.attempts },
    });
    await uow.audit({
      action: 'biometric.template.sync',
      resourceType: 'biometric_sync_job',
      resourceId: job.id,
      outcome: 'SUCCESS',
      companyId: device.companyId,
      metadata: { device_id: job.deviceId, employment_id: job.employmentId, slot: job.templateSlot },
    });
  }

  /** เครื่องขอซองเข้ารหัสของ job ที่กำลัง SYNCING — ซองใช้ได้เฉพาะเครื่องนี้และ job นี้ */
  async releaseEnvelope(
    uow: UnitOfWorkContext,
    device: DeviceIdentity,
    jobId: string,
  ): Promise<{
    job_id: string;
    template_id: string;
    template_version: number;
    template_slot: number;
    template_hash: string;
    aad: string;
    envelope: TransportEnvelope;
  }> {
    const tx = uow.tx;
    const job = await this.repo.findJob(tx, jobId);
    if (job === undefined || job.deviceId !== device.deviceId) throw AppError.notFound('sync job');
    if (job.status !== 'SYNCING' || job.templateSlot === null || job.commandId === null) {
      throw AppError.conflict('sync job is not awaiting a template');
    }
    const command = await this.repo.findCommand(tx, job.commandId);
    if (
      command === undefined ||
      !['PENDING', 'DELIVERED'].includes(command.status) ||
      command.expiresAt <= this.clock.now()
    ) {
      throw AppError.conflict('sync command is no longer valid');
    }

    const settings = await this.repo.getSettings(tx, device.tenantId, device.companyId);
    if (!this.isActive(settings)) throw AppError.conflict('central biometric storage is disabled');

    const template = await this.repo.findTemplate(tx, job.templateId);
    if (template === undefined || template.status !== 'ACTIVE') throw AppError.conflict('template is not active');
    const employment = await this.repo.findEmployment(tx, job.employmentId);
    if (employment === undefined || employment.status === 'TERMINATED') {
      throw AppError.conflict('employment is terminated');
    }
    const publicKey = await this.repo.activeCredentialPublicKey(tx, device.deviceId);
    if (publicKey === undefined) throw AppError.conflict('device has no active credential');

    const plaintext = this.vault.load({
      id: template.id,
      keyId: template.keyId,
      ciphertext: template.ciphertext,
      wrappedDek: template.wrappedDek,
    });
    try {
      const aad = `dl|${job.id}|${device.deviceId}|${template.id}|${String(template.version)}`;
      const envelope = this.vault.sealForDevice(publicKey, plaintext, aad);
      await this.logEvent(tx, device.tenantId, {
        type: 'ENVELOPE_RELEASED',
        jobId: job.id,
        templateId: template.id,
        employmentId: job.employmentId,
        deviceId: device.deviceId,
      });
      await uow.audit({
        action: 'biometric.template.release',
        resourceType: 'biometric_template',
        resourceId: template.id,
        outcome: 'SUCCESS',
        companyId: device.companyId,
        metadata: { device_id: device.deviceId, job_id: job.id, version: template.version },
      });
      return {
        job_id: job.id,
        template_id: template.id,
        template_version: template.version,
        template_slot: job.templateSlot,
        template_hash: toHex(template.templateHash),
        aad,
        envelope,
      };
    } finally {
      plaintext.fill(0);
    }
  }

  // =========================================================================
  // ลาออก / ลบ / ถอนเครื่อง / สิทธิ์
  // =========================================================================

  /**
   * ถอนลายนิ้วของพนักงานจากทุกเครื่องและ vault
   *
   * ระงับทันที: enrollment → DELETE_PENDING จึงไม่ถูก resolve เป็นเวลาทำงานตั้งแต่วินาทีนี้
   * แม้เซ็นเซอร์ยังมี template อยู่จนกว่าจะ ACK การลบ (slot ไม่ถูก reuse ก่อนหน้านั้น)
   */
  async removeEmployment(
    uow: UnitOfWorkContext,
    employmentId: string,
    reason: string,
  ): Promise<{ deletionCommands: number }> {
    const tx = uow.tx;
    const employment = await this.repo.findEmployment(tx, employmentId);
    if (employment === undefined) throw AppError.notFound('employment');
    const settings = await this.repo.getSettings(tx, employment.tenantId, employment.companyId);

    let deletionCommands = 0;
    const enrollments = await this.repo.listEnrollmentsOfEmployment(tx, employmentId, [
      'PENDING',
      'ACTIVE',
      'SUSPENDED',
    ]);
    for (const enrollment of enrollments) {
      await this.startDeletion(uow, settings, enrollment, reason);
      deletionCommands += 1;
    }

    const jobs = await this.repo.listJobs(tx, { employmentId });
    for (const job of jobs) {
      if (['DELETED', 'REVOKED', 'DELETE_PENDING'].includes(job.status)) continue;
      const enrollment = job.enrollmentId === null ? undefined : await this.repo.findEnrollment(tx, job.enrollmentId);
      if (enrollment?.status === 'DELETE_PENDING') {
        await this.repo.updateJob(tx, job.id, { status: 'DELETE_PENDING' });
      } else {
        await this.retireJob(uow, settings, job, reason);
      }
    }

    const templates = await this.repo.listTemplatesOfEmployment(tx, employmentId, ['ACTIVE']);
    const now = this.clock.now();
    for (const template of templates) {
      if (settings.retentionDaysAfterTermination === 0) {
        await this.repo.shredTemplate(tx, template.id, now);
      } else {
        await this.repo.updateTemplate(tx, template.id, {
          status: 'DELETE_PENDING',
          purgeAfter: new Date(now.getTime() + settings.retentionDaysAfterTermination * 86_400_000),
        });
      }
      await this.logEvent(tx, template.tenantId, {
        type: 'TEMPLATE_REMOVED',
        templateId: template.id,
        employmentId,
        detail: { retention_days: settings.retentionDaysAfterTermination },
      });
    }

    await uow.audit({
      action: 'biometric.employment.remove',
      resourceType: 'employment',
      resourceId: employmentId,
      outcome: 'SUCCESS',
      companyId: employment.companyId,
      reason,
      metadata: { deletion_commands: deletionCommands, templates_removed: templates.length },
    });
    return { deletionCommands };
  }

  /** R1: เรียกจาก people.terminateEmployment ใน transaction เดียวกัน */
  async onEmploymentTerminated(uow: UnitOfWorkContext, employmentId: string, reason: string): Promise<void> {
    const employment = await this.repo.findEmployment(uow.tx, employmentId);
    if (employment === undefined) return;
    const settings = await this.repo.getSettings(uow.tx, employment.tenantId, employment.companyId);
    if (!settings.autoDeleteOnTermination) return;
    await this.removeEmployment(uow, employmentId, `employment terminated: ${reason}`.slice(0, 480));
  }

  async onDeviceRevoked(uow: UnitOfWorkContext, deviceId: string, reason: string): Promise<void> {
    const tx = uow.tx;
    const cancelled = await this.repo.cancelOpenCommands(tx, deviceId);
    const jobs = await this.repo.listJobs(tx, { deviceId });
    let revoked = 0;
    for (const job of jobs) {
      if (['DELETED', 'REVOKED'].includes(job.status)) continue;
      await this.repo.updateJob(tx, job.id, { status: 'REVOKED', commandId: null });
      revoked += 1;
    }
    const device = await this.repo.findDevice(tx, deviceId);
    await this.logEvent(tx, uow.tenantId, {
      type: 'DEVICE_REVOKED',
      deviceId,
      detail: { jobs_revoked: revoked, commands_cancelled: cancelled, reason: reason.slice(0, 200) },
    });
    if (device !== undefined && (revoked > 0 || cancelled > 0)) {
      await uow.audit({
        action: 'biometric.device.revoke-sync',
        resourceType: 'device',
        resourceId: deviceId,
        outcome: 'SUCCESS',
        companyId: device.companyId,
        reason,
        metadata: { jobs_revoked: revoked, commands_cancelled: cancelled },
      });
    }
  }

  async purgeDueTemplates(uow: UnitOfWorkContext, now: Date): Promise<number> {
    const due = await this.repo.listTemplatesDuePurge(uow.tx, now);
    for (const template of due) {
      await this.repo.shredTemplate(uow.tx, template.id, now);
      await this.logEvent(uow.tx, template.tenantId, {
        type: 'TEMPLATE_PURGED',
        templateId: template.id,
        employmentId: template.employmentId,
      });
    }
    return due.length;
  }

  // =========================================================================
  // สิทธิ์รายเครื่อง
  // =========================================================================

  async getAccess(
    tx: Tx,
    employmentId: string,
  ): Promise<{
    employment_id: string;
    mode: 'ALL_DEVICES' | 'SELECTED';
    device_ids: string[];
    effective_device_ids: string[];
  }> {
    const employment = await this.repo.findEmployment(tx, employmentId);
    if (employment === undefined) throw AppError.notFound('employment');
    const settings = await this.repo.getSettings(tx, employment.tenantId, employment.companyId);
    const policy = await this.repo.getPolicy(tx, employmentId);
    const mode = (policy?.mode ?? settings.defaultAccessMode) as 'ALL_DEVICES' | 'SELECTED';
    const devices = await this.repo.listActiveDevices(tx, employment.companyId);
    const effective = devices
      .filter((d) => this.allowedOn(policy, settings.defaultAccessMode, d.id))
      .map((d) => d.id);
    return {
      employment_id: employmentId,
      mode,
      device_ids: policy?.deviceIds ?? [],
      effective_device_ids: effective,
    };
  }

  async setAccess(
    uow: UnitOfWorkContext,
    employmentId: string,
    input: { mode: 'ALL_DEVICES' | 'SELECTED'; device_ids: string[] },
  ): Promise<Awaited<ReturnType<BiometricSyncService['getAccess']>>> {
    const tx = uow.tx;
    const employment = await this.repo.findEmployment(tx, employmentId);
    if (employment === undefined) throw AppError.notFound('employment');
    const settings = await this.repo.getSettings(tx, employment.tenantId, employment.companyId);

    const companyDevices = await this.repo.listDevices(tx, employment.companyId);
    const known = new Set(companyDevices.map((d) => d.id));
    for (const id of input.device_ids) {
      if (!known.has(id)) throw AppError.validation(`device ${id} does not belong to this company`);
    }
    const principal = this.requestContext.requirePrincipal();
    await this.repo.replacePolicy(tx, {
      tenantId: employment.tenantId,
      employmentId,
      mode: input.mode,
      deviceIds: input.device_ids,
      updatedBy: principal.principalId,
    });

    let added = 0;
    let removed = 0;
    if (this.isActive(settings) && employment.status !== 'TERMINATED') {
      const policy = { mode: input.mode, deviceIds: input.device_ids };
      const templates = await this.repo.listTemplatesOfEmployment(tx, employmentId, ['ACTIVE']);
      for (const template of templates) {
        for (const device of companyDevices.filter((d) => d.status === 'ACTIVE')) {
          const allowed = this.allowedOn(policy, settings.defaultAccessMode, device.id);
          const live = await this.repo.findLiveJob(tx, template.id, device.id);
          if (allowed && live === undefined) {
            if ((await this.createJob(uow, settings, template, device.id)) !== undefined) added += 1;
          } else if (!allowed && live !== undefined && live.status !== 'DELETE_PENDING') {
            await this.retireJob(uow, settings, live, 'device access removed');
            removed += 1;
          }
        }
      }
    }

    await uow.audit({
      action: 'biometric.access.update',
      resourceType: 'employment',
      resourceId: employmentId,
      outcome: 'SUCCESS',
      companyId: employment.companyId,
      metadata: { mode: input.mode, devices: input.device_ids.length, jobs_added: added, jobs_removed: removed },
    });
    return this.getAccess(tx, employmentId);
  }

  // =========================================================================
  // heartbeat: ความจุ + bitmap → reconcile
  // =========================================================================

  async recordSensorReport(
    uow: UnitOfWorkContext,
    identity: DeviceIdentity,
    report: SensorReport,
  ): Promise<void> {
    const tx = uow.tx;
    const now = this.clock.now();
    const slots = report.slots === undefined ? undefined : Buffer.from(report.slots, 'base64');
    // เครื่องรุ่นเก่าไม่รายงานความจุ/bitmap → ไม่มีอะไรให้อัปเดต (drizzle ไม่ยอม set ว่าง)
    if (slots === undefined && report.capacity === undefined) return;
    await this.repo.updateDevice(tx, identity.deviceId, {
      ...(report.capacity === undefined ? {} : { sensorCapacity: report.capacity }),
      ...(slots === undefined ? {} : { sensorSlots: slots }),
      sensorReportedAt: now,
    });
    if (slots === undefined) return;

    const settings = await this.repo.getSettings(tx, identity.tenantId, identity.companyId);
    if (!this.isActive(settings)) return;
    await this.healMissing(uow, identity.deviceId, slots, now, settings);
  }

  /** ตัวที่ server เชื่อว่ามีบนเครื่อง (จัดการโดย vault) แต่เซ็นเซอร์ไม่มี → sync ใหม่อัตโนมัติ */
  private async healMissing(
    uow: UnitOfWorkContext,
    deviceId: string,
    slots: Buffer,
    now: Date,
    settings: SettingsRow,
  ): Promise<void> {
    const tx = uow.tx;
    const open = await this.repo.listOpenCommands(tx, deviceId);
    if (open.some((c) => ['SYNC_TEMPLATE', 'ENROLL_BIOMETRIC', 'DELETE_BIOMETRIC'].includes(c.commandType))) return;

    const enrollments = await this.repo.listEnrollmentsForDevice(tx, deviceId, ['ACTIVE']);
    for (const enrollment of enrollments) {
      if (enrollment.templateId === null || slotInBitmap(slots, enrollment.templateSlot)) continue;
      const job = await this.repo.findJobByEnrollment(tx, enrollment.id);
      if (job === undefined || job.status !== 'SYNCED') continue;
      if (job.syncedAt !== null && now.getTime() - job.syncedAt.getTime() < RECONCILE_GRACE_MS) continue;
      const template = await this.repo.findTemplate(tx, enrollment.templateId);
      if (template === undefined || template.status !== 'ACTIVE') continue;

      await this.repo.updateEnrollment(tx, enrollment.id, { status: 'DELETED', deletedAt: now });
      await this.repo.updateJob(tx, job.id, {
        status: 'PENDING',
        attempts: 0,
        maxAttempts: settings.retryMaxAttempts,
        nextAttemptAt: now,
        enrollmentId: null,
        lastError: 'RECONCILE_MISSING: template not found on sensor',
      });
      await this.logEvent(tx, job.tenantId, {
        type: 'RECONCILE_MISSING',
        jobId: job.id,
        templateId: job.templateId,
        employmentId: job.employmentId,
        deviceId,
        detail: { slot: enrollment.templateSlot },
      });
    }
  }

  // =========================================================================
  // Phase 5: นำลายนิ้วเดิมเข้า vault (ไม่ลบ ไม่แตะของเดิม)
  // =========================================================================

  async requestImport(
    uow: UnitOfWorkContext,
    deviceId: string,
    confirm: boolean,
  ): Promise<{ candidates: number; commands_created: number; dry_run: boolean }> {
    const tx = uow.tx;
    const device = await this.repo.findDevice(tx, deviceId);
    if (device === undefined) throw AppError.notFound('device');
    if (device.status !== 'ACTIVE') throw AppError.conflict('device must be active');
    const settings = await this.repo.getSettings(tx, device.tenantId, device.companyId);
    const candidates = await this.repo.listImportCandidates(tx, deviceId);

    if (!confirm) return { candidates: candidates.length, commands_created: 0, dry_run: true };
    if (!this.isActive(settings)) {
      throw AppError.conflict(
        'central biometric storage is not enabled (needs BIOMETRIC_SYNC_ENABLED and an approved company setting)',
      );
    }

    const open = await this.repo.listOpenCommands(tx, deviceId, ['UPLOAD_TEMPLATE']);
    const alreadyQueued = new Set(
      open.map((c) => (c.payload as Record<string, unknown>)['enrollment_id'] as string | undefined),
    );
    let created = 0;
    const expiresAt = new Date(this.clock.now().getTime() + settings.deletionCommandTtlHours * 3_600_000);
    for (const enrollment of candidates) {
      const employment = await this.repo.findEmployment(tx, enrollment.employmentId);
      if (employment === undefined || employment.status === 'TERMINATED') continue;
      if (alreadyQueued.has(enrollment.id)) continue;
      await this.repo.insertCommand(tx, {
        id: uuidv7(),
        tenantId: device.tenantId,
        deviceId,
        commandType: 'UPLOAD_TEMPLATE',
        payload: {
          enrollment_id: enrollment.id,
          template_slot: enrollment.templateSlot,
          finger_position: enrollment.fingerPosition,
          server_pk: this.vault.serverTransportPublicKey().toString('base64'),
          import: true,
        },
        nonce: randomBytes(16),
        expiresAt,
        reason: 'import existing fingerprint into vault',
      });
      created += 1;
    }
    await uow.audit({
      action: 'biometric.import.request',
      resourceType: 'device',
      resourceId: deviceId,
      outcome: 'SUCCESS',
      companyId: device.companyId,
      metadata: { candidates: candidates.length, commands_created: created },
    });
    return { candidates: candidates.length, commands_created: created, dry_run: false };
  }

  async clearOrphan(
    uow: UnitOfWorkContext,
    deviceId: string,
    slot: number,
    reason: string,
  ): Promise<{ command_id: string }> {
    const tx = uow.tx;
    const device = await this.repo.findDevice(tx, deviceId);
    if (device === undefined) throw AppError.notFound('device');
    const occupied = await this.repo.occupiedSlots(tx, deviceId);
    if (occupied.has(slot)) throw AppError.conflict('slot belongs to an enrollment; delete the enrollment instead');
    const settings = await this.repo.getSettings(tx, device.tenantId, device.companyId);
    const command = await this.repo.insertCommand(tx, {
      id: uuidv7(),
      tenantId: device.tenantId,
      deviceId,
      commandType: 'DELETE_BIOMETRIC',
      payload: { template_slot: slot, orphan: true },
      nonce: randomBytes(16),
      expiresAt: new Date(this.clock.now().getTime() + settings.deletionCommandTtlHours * 3_600_000),
      reason,
    });
    await uow.audit({
      action: 'biometric.orphan.clear',
      resourceType: 'device',
      resourceId: deviceId,
      outcome: 'SUCCESS',
      companyId: device.companyId,
      reason,
      metadata: { slot },
    });
    return { command_id: command.id };
  }

  // =========================================================================
  // read models / manual operations สำหรับ HR
  // =========================================================================

  private isOffline(device: DeviceRow, settings: SettingsRow, now: Date): boolean {
    if (device.lastSeenAt === null) return true;
    return now.getTime() - device.lastSeenAt.getTime() > settings.offlineAfterSeconds * 1000;
  }

  async getSettingsView(tx: Tx, tenantId: string, companyId: string): Promise<Record<string, unknown>> {
    const s = await this.repo.getSettings(tx, tenantId, companyId);
    return {
      company_id: companyId,
      server_feature_enabled: this.vault.isOperational,
      central_storage_enabled: s.centralStorageEnabled,
      pdpa_approved_at: s.pdpaApprovedAt?.toISOString() ?? null,
      pdpa_approval_note: s.pdpaApprovalNote,
      default_access_mode: s.defaultAccessMode,
      retention_days_after_termination: s.retentionDaysAfterTermination,
      auto_delete_on_termination: s.autoDeleteOnTermination,
      retry_max_attempts: s.retryMaxAttempts,
      retry_backoff_seconds: s.retryBackoffSeconds,
      offline_after_seconds: s.offlineAfterSeconds,
      sync_command_ttl_seconds: s.syncCommandTtlSeconds,
      deletion_command_ttl_hours: s.deletionCommandTtlHours,
      enroll_command_ttl_seconds: s.enrollCommandTtlSeconds,
      reconcile_interval_seconds: s.reconcileIntervalSeconds,
    };
  }

  async updateSettings(
    uow: UnitOfWorkContext,
    input: Record<string, unknown> & { company_id: string },
  ): Promise<Record<string, unknown>> {
    const tx = uow.tx;
    const companyId = input.company_id;
    const before = await this.repo.getSettings(tx, uow.tenantId, companyId);
    const principal = this.requestContext.requirePrincipal();
    const values: Record<string, unknown> = { updatedBy: principal.principalId };

    const map: Record<string, string> = {
      default_access_mode: 'defaultAccessMode',
      retention_days_after_termination: 'retentionDaysAfterTermination',
      auto_delete_on_termination: 'autoDeleteOnTermination',
      retry_max_attempts: 'retryMaxAttempts',
      retry_backoff_seconds: 'retryBackoffSeconds',
      offline_after_seconds: 'offlineAfterSeconds',
      sync_command_ttl_seconds: 'syncCommandTtlSeconds',
      deletion_command_ttl_hours: 'deletionCommandTtlHours',
      enroll_command_ttl_seconds: 'enrollCommandTtlSeconds',
      reconcile_interval_seconds: 'reconcileIntervalSeconds',
      pdpa_approval_note: 'pdpaApprovalNote',
    };
    for (const [from, to] of Object.entries(map)) {
      if (input[from] !== undefined) values[to] = input[from];
    }

    if (input['central_storage_enabled'] === true && !before.centralStorageEnabled) {
      if (input['pdpa_approved'] !== true) {
        throw AppError.validation('pdpa_approved must be true to enable central biometric storage');
      }
      if (!this.vault.isOperational) {
        throw AppError.conflict('server vault is not enabled (BIOMETRIC_SYNC_ENABLED / BIOMETRIC_VAULT_KEY)');
      }
      values['centralStorageEnabled'] = true;
      values['pdpaApprovedAt'] = this.clock.now();
      values['pdpaApprovedBy'] = principal.principalId;
    } else if (input['central_storage_enabled'] === false) {
      values['centralStorageEnabled'] = false;
    }

    const after = await this.repo.updateSettings(tx, uow.tenantId, companyId, values);
    await uow.audit({
      action: 'biometric.settings.update',
      resourceType: 'company',
      resourceId: companyId,
      outcome: 'SUCCESS',
      companyId,
      metadata: {
        enabled_before: before.centralStorageEnabled,
        enabled_after: after.centralStorageEnabled,
        changed: Object.keys(values).filter((k) => k !== 'updatedBy'),
      },
    });
    return this.getSettingsView(tx, uow.tenantId, companyId);
  }

  private jobView(job: JobRow, device: DeviceRow | undefined, settings: SettingsRow | undefined, now: Date) {
    const offline =
      device !== undefined &&
      settings !== undefined &&
      OFFLINE_ELIGIBLE.has(job.status) &&
      this.isOffline(device, settings, now);
    return {
      id: job.id,
      template_id: job.templateId,
      employment_id: job.employmentId,
      device_id: job.deviceId,
      template_slot: job.templateSlot,
      status: offline ? 'OFFLINE' : job.status,
      stored_status: job.status,
      is_source: job.isSource,
      attempts: job.attempts,
      max_attempts: job.maxAttempts,
      next_attempt_at: job.nextAttemptAt.toISOString(),
      last_error: job.lastError,
      last_attempt_at: job.lastAttemptAt?.toISOString() ?? null,
      synced_at: job.syncedAt?.toISOString() ?? null,
      updated_at: job.updatedAt.toISOString(),
    };
  }

  async listJobsView(
    tx: Tx,
    filters: { deviceId?: string; employmentId?: string; status?: string; limit: number },
  ) {
    const now = this.clock.now();
    const devices = new Map((await this.repo.listDevices(tx)).map((d) => [d.id, d]));
    const settingsCache = new Map<string, SettingsRow>();
    const jobs = await this.repo.listJobs(tx, {
      ...(filters.deviceId === undefined ? {} : { deviceId: filters.deviceId }),
      ...(filters.employmentId === undefined ? {} : { employmentId: filters.employmentId }),
      limit: filters.limit * 2,
    });
    const items = [];
    for (const job of jobs) {
      const device = devices.get(job.deviceId);
      let settings: SettingsRow | undefined;
      if (device !== undefined) {
        settings = settingsCache.get(device.companyId);
        if (settings === undefined) {
          settings = await this.repo.getSettings(tx, device.tenantId, device.companyId);
          settingsCache.set(device.companyId, settings);
        }
      }
      const view = this.jobView(job, device, settings, now);
      if (filters.status !== undefined && view.status !== filters.status) continue;
      items.push(view);
      if (items.length >= filters.limit) break;
    }
    return items;
  }

  async listEventsView(
    tx: Tx,
    filters: { jobId?: string; deviceId?: string; employmentId?: string; limit: number },
  ) {
    const rows = await this.repo.listEvents(tx, filters);
    return rows.map((e) => ({
      id: e.id,
      job_id: e.jobId,
      employment_id: e.employmentId,
      device_id: e.deviceId,
      event_type: e.eventType,
      detail: e.detail as Record<string, unknown>,
      created_at: e.createdAt.toISOString(),
    }));
  }

  async overview(tx: Tx, tenantId: string, companyId?: string) {
    const now = this.clock.now();
    const devices = await this.repo.listDevices(tx, companyId);
    const counts = await this.repo.jobStatusCounts(tx);
    const lastSynced = await this.repo.lastSyncedByDevice(tx);
    const settingsByCompany = new Map<string, SettingsRow>();
    let enabled = false;

    const out = [];
    const totals: Record<string, number> = {};
    for (const device of devices) {
      let settings = settingsByCompany.get(device.companyId);
      if (settings === undefined) {
        settings = await this.repo.getSettings(tx, tenantId, device.companyId);
        settingsByCompany.set(device.companyId, settings);
        enabled = enabled || this.isActive(settings);
      }
      const online = !this.isOffline(device, settings, now) && device.status === 'ACTIVE';
      const jobs: Record<string, number> = {};
      for (const row of counts) {
        if (row.deviceId !== device.id) continue;
        let status = row.status;
        if (!online && OFFLINE_ELIGIBLE.has(status)) status = 'OFFLINE';
        jobs[status] = (jobs[status] ?? 0) + row.count;
        totals[status] = (totals[status] ?? 0) + row.count;
      }
      const serverCount = (await this.repo.listEnrollmentsForDevice(tx, device.id, ['ACTIVE'])).length;
      const reported = device.sensorSlots === null ? null : bitmapSlots(device.sensorSlots, device.sensorCapacity ?? device.sensorSlots.length * 8).length;
      const synced = jobs['SYNCED'] ?? 0;
      const total = Object.entries(jobs)
        .filter(([k]) => !['REVOKED', 'DELETED', 'DELETE_PENDING'].includes(k))
        .reduce((a, [, v]) => a + v, 0);
      const mismatches = await this.mismatchesForDevice(tx, device);
      out.push({
        device_id: device.id,
        device_code: device.deviceCode,
        name: device.name,
        status: device.status,
        online,
        last_seen_at: device.lastSeenAt?.toISOString() ?? null,
        sensor_capacity: device.sensorCapacity,
        sensor_template_count: reported,
        free_slots:
          device.sensorCapacity === null || reported === null ? null : Math.max(0, device.sensorCapacity - reported),
        server_template_count: serverCount,
        jobs,
        last_synced_at: lastSynced.get(device.id)?.toISOString() ?? null,
        progress_percent: total === 0 ? 100 : Math.floor((synced * 100) / total),
        mismatch_count: mismatches.length,
      });
    }
    return { enabled, devices: out, totals };
  }

  private async mismatchesForDevice(tx: Tx, device: DeviceRow) {
    const result: {
      device_id: string;
      kind: 'MISSING_ON_SENSOR' | 'ORPHAN_ON_SENSOR' | 'COUNT_DIFFERS';
      template_slot: number | null;
      employment_id: string | null;
      detail: string;
    }[] = [];
    if (device.sensorSlots === null || device.sensorReportedAt === null) return result;
    const bitmap = device.sensorSlots;
    const capacity = device.sensorCapacity ?? bitmap.length * 8;

    const occupied = await this.repo.listEnrollmentsForDevice(tx, device.id, SLOT_OCCUPYING);
    const taken = new Set(occupied.map((e) => e.templateSlot));
    for (const enrollment of occupied) {
      if (enrollment.status !== 'ACTIVE') continue;
      if (slotInBitmap(bitmap, enrollment.templateSlot)) continue;
      const enrolledAt = enrollment.enrolledAt?.getTime() ?? 0;
      if (enrolledAt > device.sensorReportedAt.getTime() - RECONCILE_GRACE_MS) continue;
      result.push({
        device_id: device.id,
        kind: 'MISSING_ON_SENSOR',
        template_slot: enrollment.templateSlot,
        employment_id: enrollment.employmentId,
        detail: 'server expects a template here but the sensor reports the slot empty',
      });
    }
    for (const slot of bitmapSlots(bitmap, capacity)) {
      if (taken.has(slot)) continue;
      result.push({
        device_id: device.id,
        kind: 'ORPHAN_ON_SENSOR',
        template_slot: slot,
        employment_id: null,
        detail: 'sensor holds a template that no enrollment in the server accounts for',
      });
    }
    return result;
  }

  async mismatches(tx: Tx, deviceId?: string) {
    const devices =
      deviceId === undefined
        ? await this.repo.listDevices(tx)
        : [await this.repo.findDevice(tx, deviceId)].filter((d): d is DeviceRow => d !== undefined);
    const items = [];
    for (const device of devices) items.push(...(await this.mismatchesForDevice(tx, device)));
    return items;
  }

  /** ลอง sync ใหม่: เฉพาะที่ล้มเหลว/รอ retry/รอคิว (ไม่เขียนทับ SYNCED) */
  async resync(
    uow: UnitOfWorkContext,
    filters: { device_id?: string | undefined; employment_id?: string | undefined },
  ): Promise<{ requeued: number }> {
    const tx = uow.tx;
    const jobs = await this.repo.listJobs(tx, {
      ...(filters.device_id === undefined ? {} : { deviceId: filters.device_id }),
      ...(filters.employment_id === undefined ? {} : { employmentId: filters.employment_id }),
      statuses: ['FAILED', 'RETRYING', 'PENDING'],
      limit: 5000,
    });
    const now = this.clock.now();
    for (const job of jobs) {
      const device = await this.repo.findDevice(tx, job.deviceId);
      const settings =
        device === undefined ? undefined : await this.repo.getSettings(tx, device.tenantId, device.companyId);
      await this.repo.updateJob(tx, job.id, {
        status: 'PENDING',
        attempts: 0,
        maxAttempts: settings?.retryMaxAttempts ?? job.maxAttempts,
        nextAttemptAt: now,
        lastError: null,
      });
      await this.logEvent(tx, job.tenantId, {
        type: 'MANUAL_RESYNC',
        jobId: job.id,
        templateId: job.templateId,
        employmentId: job.employmentId,
        deviceId: job.deviceId,
      });
    }
    await uow.audit({
      action: 'biometric.sync.resync',
      resourceType: 'biometric_sync_job',
      outcome: 'SUCCESS',
      metadata: { requeued: jobs.length, device_id: filters.device_id ?? null },
    });
    return { requeued: jobs.length };
  }

  async retryJob(uow: UnitOfWorkContext, jobId: string) {
    const tx = uow.tx;
    const job = await this.repo.findJob(tx, jobId);
    if (job === undefined) throw AppError.notFound('sync job');
    if (!['FAILED', 'RETRYING', 'PENDING'].includes(job.status)) {
      throw AppError.conflict(`job in status ${job.status} cannot be retried`);
    }
    const device = await this.repo.findDevice(tx, job.deviceId);
    const settings =
      device === undefined ? undefined : await this.repo.getSettings(tx, device.tenantId, device.companyId);
    await this.repo.updateJob(tx, job.id, {
      status: 'PENDING',
      attempts: 0,
      maxAttempts: settings?.retryMaxAttempts ?? job.maxAttempts,
      nextAttemptAt: this.clock.now(),
      lastError: null,
    });
    await this.logEvent(tx, job.tenantId, {
      type: 'MANUAL_RETRY',
      jobId: job.id,
      templateId: job.templateId,
      employmentId: job.employmentId,
      deviceId: job.deviceId,
    });
    const refreshed = (await this.repo.findJob(tx, jobId)) as JobRow;
    return this.jobView(refreshed, device, settings, this.clock.now());
  }
}
