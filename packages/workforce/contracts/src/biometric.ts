import { z } from 'zod';
import { isoDateTimeSchema, uuidSchema } from './common';

/**
 * Centralized encrypted biometric sync (migration 0027)
 *
 * ไม่มี schema ไหนในไฟล์นี้ที่ส่ง template ออกไปหา client ฝั่ง HR — template เดินทางได้เฉพาะ
 * ระหว่างเครื่อง ↔ server ในรูปซองที่เข้ารหัสแล้ว (`transportEnvelopeSchema`)
 */

/** ซอง ECIES จาก `envelope-crypto.ts` — ทุกฟิลด์เป็น base64 */
export const transportEnvelopeSchema = z.object({
  v: z.literal(1),
  epk: z.string().min(40).max(64),
  iv: z.string().min(12).max(24),
  tag: z.string().min(20).max(32),
  ct: z.string().min(8).max(16_384),
});
export type TransportEnvelope = z.infer<typeof transportEnvelopeSchema>;

export const syncJobStatusSchema = z.enum([
  'PENDING',
  'SYNCING',
  'SYNCED',
  'FAILED',
  'OFFLINE',
  'RETRYING',
  'REVOKED',
  'DELETE_PENDING',
  'DELETED',
]);
export type SyncJobStatus = z.infer<typeof syncJobStatusSchema>;

export const accessModeSchema = z.enum(['ALL_DEVICES', 'SELECTED']);

// --- settings -------------------------------------------------------------

export const biometricSettingsSchema = z.object({
  company_id: uuidSchema,
  /** env BIOMETRIC_SYNC_ENABLED — ปิดอยู่แม้บริษัทเปิดก็ไม่ทำงาน */
  server_feature_enabled: z.boolean(),
  central_storage_enabled: z.boolean(),
  pdpa_approved_at: isoDateTimeSchema.nullable(),
  pdpa_approval_note: z.string(),
  default_access_mode: accessModeSchema,
  retention_days_after_termination: z.number().int(),
  auto_delete_on_termination: z.boolean(),
  retry_max_attempts: z.number().int(),
  retry_backoff_seconds: z.number().int(),
  offline_after_seconds: z.number().int(),
  sync_command_ttl_seconds: z.number().int(),
  deletion_command_ttl_hours: z.number().int(),
  enroll_command_ttl_seconds: z.number().int(),
  reconcile_interval_seconds: z.number().int(),
});

export const updateBiometricSettingsSchema = z.object({
  company_id: uuidSchema,
  central_storage_enabled: z.boolean().optional(),
  /** ต้องส่ง true ทุกครั้งที่เปิดใช้ — ยืนยันว่าผ่าน PDPA/DPIA แล้ว */
  pdpa_approved: z.boolean().optional(),
  pdpa_approval_note: z.string().trim().max(1000).optional(),
  default_access_mode: accessModeSchema.optional(),
  retention_days_after_termination: z.number().int().min(0).max(3650).optional(),
  auto_delete_on_termination: z.boolean().optional(),
  retry_max_attempts: z.number().int().min(1).max(50).optional(),
  retry_backoff_seconds: z.number().int().min(5).max(86_400).optional(),
  offline_after_seconds: z.number().int().min(30).max(86_400).optional(),
  sync_command_ttl_seconds: z.number().int().min(60).max(86_400).optional(),
  deletion_command_ttl_hours: z.number().int().min(1).max(2160).optional(),
  enroll_command_ttl_seconds: z.number().int().min(60).max(3600).optional(),
  reconcile_interval_seconds: z.number().int().min(30).max(86_400).optional(),
});

// --- overview / jobs ------------------------------------------------------

export const biometricDeviceOverviewSchema = z.object({
  device_id: uuidSchema,
  device_code: z.string(),
  name: z.string(),
  status: z.string(),
  online: z.boolean(),
  last_seen_at: isoDateTimeSchema.nullable(),
  sensor_capacity: z.number().int().nullable(),
  /** จำนวนที่เครื่องรายงานล่าสุด (heartbeat) */
  sensor_template_count: z.number().int().nullable(),
  free_slots: z.number().int().nullable(),
  /** จำนวน enrollment ที่ server เชื่อว่าอยู่บนเครื่อง */
  server_template_count: z.number().int(),
  jobs: z.record(z.string(), z.number().int()),
  last_synced_at: isoDateTimeSchema.nullable(),
  progress_percent: z.number().int().min(0).max(100),
  mismatch_count: z.number().int(),
});

export const biometricOverviewSchema = z.object({
  enabled: z.boolean(),
  devices: z.array(biometricDeviceOverviewSchema),
  totals: z.record(z.string(), z.number().int()),
});

export const syncJobSchema = z.object({
  id: uuidSchema,
  template_id: uuidSchema,
  employment_id: uuidSchema,
  device_id: uuidSchema,
  template_slot: z.number().int().nullable(),
  status: syncJobStatusSchema,
  /** สถานะที่เก็บจริงใน DB (OFFLINE เป็น derived จึงไม่อยู่ตรงนี้) */
  stored_status: z.string(),
  is_source: z.boolean(),
  attempts: z.number().int(),
  max_attempts: z.number().int(),
  next_attempt_at: isoDateTimeSchema,
  last_error: z.string().nullable(),
  last_attempt_at: isoDateTimeSchema.nullable(),
  synced_at: isoDateTimeSchema.nullable(),
  updated_at: isoDateTimeSchema,
});

export const listSyncJobsQuerySchema = z.object({
  device_id: uuidSchema.optional(),
  employment_id: uuidSchema.optional(),
  status: syncJobStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export const syncEventSchema = z.object({
  id: uuidSchema,
  job_id: uuidSchema.nullable(),
  employment_id: uuidSchema.nullable(),
  device_id: uuidSchema.nullable(),
  event_type: z.string(),
  detail: z.record(z.string(), z.unknown()),
  created_at: isoDateTimeSchema,
});

export const listSyncEventsQuerySchema = z.object({
  job_id: uuidSchema.optional(),
  device_id: uuidSchema.optional(),
  employment_id: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export const resyncRequestSchema = z.object({
  /** ไม่ระบุ = ทุกเครื่องของบริษัทที่ล้มเหลว/ค้าง */
  device_id: uuidSchema.optional(),
  employment_id: uuidSchema.optional(),
});

export const resyncResultSchema = z.object({ requeued: z.number().int() });

// --- mismatch (reconciliation) -------------------------------------------

export const biometricMismatchSchema = z.object({
  device_id: uuidSchema,
  kind: z.enum(['MISSING_ON_SENSOR', 'ORPHAN_ON_SENSOR', 'COUNT_DIFFERS']),
  template_slot: z.number().int().nullable(),
  employment_id: uuidSchema.nullable(),
  detail: z.string(),
});

// --- access policy --------------------------------------------------------

export const biometricAccessSchema = z.object({
  employment_id: uuidSchema,
  mode: accessModeSchema,
  /** ว่างเมื่อ mode = ALL_DEVICES */
  device_ids: z.array(uuidSchema),
  /** เครื่องที่ resolve ได้จริงตอนนี้ */
  effective_device_ids: z.array(uuidSchema),
});

export const updateBiometricAccessSchema = z.object({
  mode: accessModeSchema,
  device_ids: z.array(uuidSchema).max(200).default([]),
});

// --- import ---------------------------------------------------------------

export const importExistingSchema = z.object({
  /** ไม่ส่ง = แค่นับว่าจะนำเข้ากี่รายการ (dry run) */
  confirm: z.boolean().default(false),
});

export const importExistingResultSchema = z.object({
  candidates: z.number().int(),
  commands_created: z.number().int(),
  dry_run: z.boolean(),
});

export const clearOrphanSchema = z.object({
  template_slot: z.number().int().min(0).max(65_535),
  reason: z.string().trim().min(1).max(500),
});

export type BiometricSettings = z.infer<typeof biometricSettingsSchema>;
export type SyncJob = z.infer<typeof syncJobSchema>;

/** ตอบ `GET /device-ingestion/template-envelopes/{jobId}` — ซองเข้ารหัสเฉพาะเครื่องที่ขอ */
export const deviceTemplateEnvelopeSchema = z.object({
  job_id: uuidSchema,
  template_id: uuidSchema,
  template_version: z.number().int(),
  template_slot: z.number().int(),
  /** sha256 hex ของ template ต้นฉบับ — เครื่องตรวจก่อนเขียนและส่งกลับตอน ACK */
  template_hash: z.string(),
  /** AAD ที่ใช้ผูกซอง — เครื่องต้องใช้ค่านี้ตอนถอด */
  aad: z.string(),
  envelope: transportEnvelopeSchema,
});
