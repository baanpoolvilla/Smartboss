import {
  boolean,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { bytea, workforce } from './base';

/**
 * Centralized encrypted biometric template storage (migration 0027)
 *
 * ไม่มีคอลัมน์ plaintext template — `ciphertext` + `wrappedDek` เท่านั้น และเป็น NULL หลังลบ
 */

export const biometricSettings = workforce.table('biometric_settings', {
  tenantId: uuid('tenant_id').notNull(),
  companyId: uuid('company_id').notNull(),
  centralStorageEnabled: boolean('central_storage_enabled').notNull().default(false),
  pdpaApprovedAt: timestamp('pdpa_approved_at', { withTimezone: true }),
  pdpaApprovedBy: uuid('pdpa_approved_by'),
  pdpaApprovalNote: text('pdpa_approval_note').notNull().default(''),
  defaultAccessMode: text('default_access_mode').notNull().default('ALL_DEVICES'),
  retentionDaysAfterTermination: integer('retention_days_after_termination').notNull().default(0),
  autoDeleteOnTermination: boolean('auto_delete_on_termination').notNull().default(true),
  retryMaxAttempts: integer('retry_max_attempts').notNull().default(5),
  retryBackoffSeconds: integer('retry_backoff_seconds').notNull().default(60),
  offlineAfterSeconds: integer('offline_after_seconds').notNull().default(180),
  syncCommandTtlSeconds: integer('sync_command_ttl_seconds').notNull().default(600),
  deletionCommandTtlHours: integer('deletion_command_ttl_hours').notNull().default(168),
  enrollCommandTtlSeconds: integer('enroll_command_ttl_seconds').notNull().default(600),
  reconcileIntervalSeconds: integer('reconcile_interval_seconds').notNull().default(300),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
});

export const biometricTemplates = workforce.table(
  'biometric_templates',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull(),
    companyId: uuid('company_id').notNull(),
    employmentId: uuid('employment_id').notNull(),
    fingerPosition: text('finger_position').notNull().default(''),
    version: integer('version').notNull().default(1),
    ciphertext: bytea('ciphertext'),
    wrappedDek: bytea('wrapped_dek'),
    keyId: text('key_id').notNull(),
    templateHash: bytea('template_hash').notNull(),
    templateSize: integer('template_size').notNull(),
    sourceDeviceId: uuid('source_device_id'),
    sourceKind: text('source_kind').notNull().default('ENROLL'),
    status: text('status').notNull().default('ACTIVE'),
    purgeAfter: timestamp('purge_after', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('biometric_templates_employment_idx').on(table.tenantId, table.employmentId, table.status),
  ],
);

export const biometricAccessPolicies = workforce.table('biometric_access_policies', {
  tenantId: uuid('tenant_id').notNull(),
  employmentId: uuid('employment_id').notNull(),
  mode: text('mode').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
});

export const biometricDeviceGrants = workforce.table('biometric_device_grants', {
  tenantId: uuid('tenant_id').notNull(),
  employmentId: uuid('employment_id').notNull(),
  deviceId: uuid('device_id').notNull(),
  grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
  grantedBy: uuid('granted_by'),
});

export const biometricSyncJobs = workforce.table(
  'biometric_sync_jobs',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull(),
    templateId: uuid('template_id').notNull(),
    employmentId: uuid('employment_id').notNull(),
    deviceId: uuid('device_id').notNull(),
    enrollmentId: uuid('enrollment_id'),
    templateSlot: integer('template_slot'),
    status: text('status').notNull().default('PENDING'),
    isSource: boolean('is_source').notNull().default(false),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    commandId: uuid('command_id'),
    lastError: text('last_error'),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('biometric_sync_jobs_device_idx').on(
      table.tenantId,
      table.deviceId,
      table.status,
      table.nextAttemptAt,
    ),
    index('biometric_sync_jobs_employment_idx').on(table.tenantId, table.employmentId),
  ],
);

export const biometricSyncEvents = workforce.table(
  'biometric_sync_events',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull(),
    jobId: uuid('job_id'),
    templateId: uuid('template_id'),
    employmentId: uuid('employment_id'),
    deviceId: uuid('device_id'),
    eventType: text('event_type').notNull(),
    detail: jsonb('detail').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('biometric_sync_events_time_idx').on(table.tenantId, table.createdAt)],
);

export const biometricTables = {
  biometricSettings,
  biometricTemplates,
  biometricAccessPolicies,
  biometricDeviceGrants,
  biometricSyncJobs,
  biometricSyncEvents,
};
