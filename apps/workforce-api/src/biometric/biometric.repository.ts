import { Injectable } from '@nestjs/common';
import { schema, type Tx } from '@workforce/db';
import { and, asc, desc, eq, inArray, isNull, lte, ne, sql, type SQL } from 'drizzle-orm';

export type SettingsRow = typeof schema.biometricSettings.$inferSelect;
export type TemplateRow = typeof schema.biometricTemplates.$inferSelect;
export type JobRow = typeof schema.biometricSyncJobs.$inferSelect;
export type EventRow = typeof schema.biometricSyncEvents.$inferSelect;
export type DeviceRow = typeof schema.devices.$inferSelect;
export type EnrollmentRow = typeof schema.biometricEnrollments.$inferSelect;
export type CommandRow = typeof schema.deviceCommands.$inferSelect;

/** สถานะ enrollment ที่ "ครอบครอง slot" บนเซ็นเซอร์ — ตรงกับ partial unique index ใน 0027 */
export const SLOT_OCCUPYING = ['PENDING', 'ACTIVE', 'SUSPENDED', 'DELETE_PENDING'] as const;
/** job ที่ยังไม่จบ — ตรงกับ biometric_sync_jobs_live_key */
export const LIVE_JOB_STATUSES = [
  'PENDING',
  'SYNCING',
  'SYNCED',
  'FAILED',
  'RETRYING',
  'DELETE_PENDING',
] as const;

@Injectable()
export class BiometricRepository {
  // --- settings ---

  async getSettings(tx: Tx, tenantId: string, companyId: string): Promise<SettingsRow> {
    const found = await tx
      .select()
      .from(schema.biometricSettings)
      .where(
        and(
          eq(schema.biometricSettings.tenantId, tenantId),
          eq(schema.biometricSettings.companyId, companyId),
        ),
      )
      .limit(1);
    if (found[0] !== undefined) return found[0];

    // ครั้งแรกของบริษัท: สร้างแถวด้วยค่าเริ่มต้นของ DB (ปิดใช้งาน)
    await tx
      .insert(schema.biometricSettings)
      .values({ tenantId, companyId })
      .onConflictDoNothing();
    const created = await tx
      .select()
      .from(schema.biometricSettings)
      .where(
        and(
          eq(schema.biometricSettings.tenantId, tenantId),
          eq(schema.biometricSettings.companyId, companyId),
        ),
      )
      .limit(1);
    return created[0] as SettingsRow;
  }

  async updateSettings(
    tx: Tx,
    tenantId: string,
    companyId: string,
    values: Partial<typeof schema.biometricSettings.$inferInsert>,
  ): Promise<SettingsRow> {
    const rows = await tx
      .update(schema.biometricSettings)
      .set({ ...values, updatedAt: new Date() })
      .where(
        and(
          eq(schema.biometricSettings.tenantId, tenantId),
          eq(schema.biometricSettings.companyId, companyId),
        ),
      )
      .returning();
    return rows[0] as SettingsRow;
  }

  // --- devices / employments ---

  async findDevice(tx: Tx, id: string): Promise<DeviceRow | undefined> {
    const rows = await tx.select().from(schema.devices).where(eq(schema.devices.id, id)).limit(1);
    return rows[0];
  }

  /** ล็อกแถวเครื่องเพื่อจัด slot แบบ serialize ต่อเครื่อง */
  async lockDevice(tx: Tx, id: string): Promise<DeviceRow | undefined> {
    const rows = await tx
      .select()
      .from(schema.devices)
      .where(eq(schema.devices.id, id))
      .limit(1)
      .for('update');
    return rows[0];
  }

  async listActiveDevices(tx: Tx, companyId?: string): Promise<DeviceRow[]> {
    const conditions: SQL[] = [eq(schema.devices.status, 'ACTIVE')];
    if (companyId !== undefined) conditions.push(eq(schema.devices.companyId, companyId));
    return tx
      .select()
      .from(schema.devices)
      .where(and(...conditions))
      .orderBy(asc(schema.devices.deviceCode));
  }

  async listDevices(tx: Tx, companyId?: string): Promise<DeviceRow[]> {
    return tx
      .select()
      .from(schema.devices)
      .where(companyId === undefined ? undefined : eq(schema.devices.companyId, companyId))
      .orderBy(asc(schema.devices.deviceCode));
  }

  async updateDevice(
    tx: Tx,
    id: string,
    values: Partial<typeof schema.devices.$inferInsert>,
  ): Promise<void> {
    await tx.update(schema.devices).set(values).where(eq(schema.devices.id, id));
  }

  async findEmployment(
    tx: Tx,
    id: string,
  ): Promise<typeof schema.employments.$inferSelect | undefined> {
    const rows = await tx
      .select()
      .from(schema.employments)
      .where(eq(schema.employments.id, id))
      .limit(1);
    return rows[0];
  }

  async activeCredentialPublicKey(tx: Tx, deviceId: string): Promise<Buffer | undefined> {
    const rows = await tx
      .select({ publicKey: schema.deviceCredentials.publicKey })
      .from(schema.deviceCredentials)
      .where(
        and(
          eq(schema.deviceCredentials.deviceId, deviceId),
          eq(schema.deviceCredentials.status, 'ACTIVE'),
        ),
      )
      .orderBy(desc(schema.deviceCredentials.activatedAt))
      .limit(1);
    const key = rows[0]?.publicKey;
    return key === undefined ? undefined : Buffer.from(key);
  }

  // --- access policy ---

  async getPolicy(
    tx: Tx,
    employmentId: string,
  ): Promise<{ mode: string; deviceIds: string[] } | undefined> {
    const policy = await tx
      .select()
      .from(schema.biometricAccessPolicies)
      .where(eq(schema.biometricAccessPolicies.employmentId, employmentId))
      .limit(1);
    if (policy[0] === undefined) return undefined;
    const grants = await tx
      .select({ deviceId: schema.biometricDeviceGrants.deviceId })
      .from(schema.biometricDeviceGrants)
      .where(eq(schema.biometricDeviceGrants.employmentId, employmentId));
    return { mode: policy[0].mode, deviceIds: grants.map((g) => g.deviceId) };
  }

  async listPolicies(
    tx: Tx,
  ): Promise<Map<string, { mode: string; deviceIds: Set<string> }>> {
    const policies = await tx.select().from(schema.biometricAccessPolicies);
    const grants = await tx.select().from(schema.biometricDeviceGrants);
    const result = new Map<string, { mode: string; deviceIds: Set<string> }>();
    for (const p of policies) result.set(p.employmentId, { mode: p.mode, deviceIds: new Set() });
    for (const g of grants) result.get(g.employmentId)?.deviceIds.add(g.deviceId);
    return result;
  }

  async replacePolicy(
    tx: Tx,
    input: {
      tenantId: string;
      employmentId: string;
      mode: string;
      deviceIds: string[];
      updatedBy: string | null;
    },
  ): Promise<void> {
    await tx
      .insert(schema.biometricAccessPolicies)
      .values({
        tenantId: input.tenantId,
        employmentId: input.employmentId,
        mode: input.mode,
        updatedBy: input.updatedBy,
      })
      .onConflictDoUpdate({
        target: [schema.biometricAccessPolicies.tenantId, schema.biometricAccessPolicies.employmentId],
        set: { mode: input.mode, updatedAt: new Date(), updatedBy: input.updatedBy },
      });
    await tx
      .delete(schema.biometricDeviceGrants)
      .where(eq(schema.biometricDeviceGrants.employmentId, input.employmentId));
    if (input.mode === 'SELECTED' && input.deviceIds.length > 0) {
      await tx.insert(schema.biometricDeviceGrants).values(
        input.deviceIds.map((deviceId) => ({
          tenantId: input.tenantId,
          employmentId: input.employmentId,
          deviceId,
          grantedBy: input.updatedBy,
        })),
      );
    }
  }

  // --- templates ---

  async insertTemplate(
    tx: Tx,
    values: typeof schema.biometricTemplates.$inferInsert,
  ): Promise<TemplateRow> {
    const rows = await tx.insert(schema.biometricTemplates).values(values).returning();
    return rows[0] as TemplateRow;
  }

  async findTemplate(tx: Tx, id: string): Promise<TemplateRow | undefined> {
    const rows = await tx
      .select()
      .from(schema.biometricTemplates)
      .where(eq(schema.biometricTemplates.id, id))
      .limit(1);
    return rows[0];
  }

  async listActiveTemplates(tx: Tx, companyId: string): Promise<TemplateRow[]> {
    return tx
      .select()
      .from(schema.biometricTemplates)
      .where(
        and(
          eq(schema.biometricTemplates.companyId, companyId),
          eq(schema.biometricTemplates.status, 'ACTIVE'),
        ),
      );
  }

  async listTemplatesOfEmployment(
    tx: Tx,
    employmentId: string,
    statuses: string[],
  ): Promise<TemplateRow[]> {
    return tx
      .select()
      .from(schema.biometricTemplates)
      .where(
        and(
          eq(schema.biometricTemplates.employmentId, employmentId),
          inArray(schema.biometricTemplates.status, statuses),
        ),
      );
  }

  async findActiveTemplateForFinger(
    tx: Tx,
    employmentId: string,
    fingerPosition: string,
  ): Promise<TemplateRow | undefined> {
    const rows = await tx
      .select()
      .from(schema.biometricTemplates)
      .where(
        and(
          eq(schema.biometricTemplates.employmentId, employmentId),
          eq(schema.biometricTemplates.fingerPosition, fingerPosition),
          eq(schema.biometricTemplates.status, 'ACTIVE'),
        ),
      )
      .limit(1);
    return rows[0];
  }

  async updateTemplate(
    tx: Tx,
    id: string,
    values: Partial<typeof schema.biometricTemplates.$inferInsert>,
  ): Promise<void> {
    await tx.update(schema.biometricTemplates).set(values).where(eq(schema.biometricTemplates.id, id));
  }

  /** Secure deletion: ทำลาย ciphertext และ wrapped DEK (crypto-shredding) */
  async shredTemplate(tx: Tx, id: string, now: Date): Promise<void> {
    await tx
      .update(schema.biometricTemplates)
      .set({ status: 'DELETED', ciphertext: null, wrappedDek: null, deletedAt: now, purgeAfter: null })
      .where(eq(schema.biometricTemplates.id, id));
  }

  async listTemplatesDuePurge(tx: Tx, now: Date): Promise<TemplateRow[]> {
    return tx
      .select()
      .from(schema.biometricTemplates)
      .where(
        and(
          eq(schema.biometricTemplates.status, 'DELETE_PENDING'),
          lte(schema.biometricTemplates.purgeAfter, now),
        ),
      );
  }

  // --- jobs ---

  async insertJob(tx: Tx, values: typeof schema.biometricSyncJobs.$inferInsert): Promise<JobRow> {
    const rows = await tx.insert(schema.biometricSyncJobs).values(values).returning();
    return rows[0] as JobRow;
  }

  async findJob(tx: Tx, id: string): Promise<JobRow | undefined> {
    const rows = await tx
      .select()
      .from(schema.biometricSyncJobs)
      .where(eq(schema.biometricSyncJobs.id, id))
      .limit(1);
    return rows[0];
  }

  async findLiveJob(tx: Tx, templateId: string, deviceId: string): Promise<JobRow | undefined> {
    const rows = await tx
      .select()
      .from(schema.biometricSyncJobs)
      .where(
        and(
          eq(schema.biometricSyncJobs.templateId, templateId),
          eq(schema.biometricSyncJobs.deviceId, deviceId),
          inArray(schema.biometricSyncJobs.status, [...LIVE_JOB_STATUSES]),
        ),
      )
      .limit(1);
    return rows[0];
  }

  async findJobByCommand(tx: Tx, commandId: string): Promise<JobRow | undefined> {
    const rows = await tx
      .select()
      .from(schema.biometricSyncJobs)
      .where(eq(schema.biometricSyncJobs.commandId, commandId))
      .limit(1);
    return rows[0];
  }

  async findJobByEnrollment(tx: Tx, enrollmentId: string): Promise<JobRow | undefined> {
    const rows = await tx
      .select()
      .from(schema.biometricSyncJobs)
      .where(
        and(
          eq(schema.biometricSyncJobs.enrollmentId, enrollmentId),
          inArray(schema.biometricSyncJobs.status, [...LIVE_JOB_STATUSES]),
        ),
      )
      .limit(1);
    return rows[0];
  }

  async updateJob(
    tx: Tx,
    id: string,
    values: Partial<typeof schema.biometricSyncJobs.$inferInsert>,
  ): Promise<void> {
    await tx
      .update(schema.biometricSyncJobs)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(schema.biometricSyncJobs.id, id));
  }

  async listJobs(
    tx: Tx,
    filters: {
      deviceId?: string;
      employmentId?: string;
      templateId?: string;
      statuses?: string[];
      companyDeviceIds?: string[];
      limit?: number;
    },
  ): Promise<JobRow[]> {
    const conditions: SQL[] = [];
    if (filters.deviceId !== undefined)
      conditions.push(eq(schema.biometricSyncJobs.deviceId, filters.deviceId));
    if (filters.employmentId !== undefined)
      conditions.push(eq(schema.biometricSyncJobs.employmentId, filters.employmentId));
    if (filters.templateId !== undefined)
      conditions.push(eq(schema.biometricSyncJobs.templateId, filters.templateId));
    if (filters.statuses !== undefined)
      conditions.push(inArray(schema.biometricSyncJobs.status, filters.statuses));
    if (filters.companyDeviceIds !== undefined) {
      if (filters.companyDeviceIds.length === 0) return [];
      conditions.push(inArray(schema.biometricSyncJobs.deviceId, filters.companyDeviceIds));
    }
    return tx
      .select()
      .from(schema.biometricSyncJobs)
      .where(conditions.length === 0 ? undefined : and(...conditions))
      .orderBy(desc(schema.biometricSyncJobs.updatedAt))
      .limit(filters.limit ?? 500);
  }

  async listDueJobs(tx: Tx, deviceId: string, now: Date, limit: number): Promise<JobRow[]> {
    return tx
      .select()
      .from(schema.biometricSyncJobs)
      .where(
        and(
          eq(schema.biometricSyncJobs.deviceId, deviceId),
          inArray(schema.biometricSyncJobs.status, ['PENDING', 'RETRYING']),
          lte(schema.biometricSyncJobs.nextAttemptAt, now),
        ),
      )
      .orderBy(asc(schema.biometricSyncJobs.createdAt))
      .limit(limit);
  }

  async jobStatusCounts(tx: Tx): Promise<{ deviceId: string; status: string; count: number }[]> {
    const rows = await tx
      .select({
        deviceId: schema.biometricSyncJobs.deviceId,
        status: schema.biometricSyncJobs.status,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.biometricSyncJobs)
      .where(ne(schema.biometricSyncJobs.status, 'DELETED'))
      .groupBy(schema.biometricSyncJobs.deviceId, schema.biometricSyncJobs.status);
    return rows;
  }

  async lastSyncedByDevice(tx: Tx): Promise<Map<string, Date>> {
    const rows = await tx
      .select({
        deviceId: schema.biometricSyncJobs.deviceId,
        last: sql<Date | null>`max(${schema.biometricSyncJobs.syncedAt})`,
      })
      .from(schema.biometricSyncJobs)
      .groupBy(schema.biometricSyncJobs.deviceId);
    const result = new Map<string, Date>();
    for (const row of rows) if (row.last !== null) result.set(row.deviceId, new Date(row.last));
    return result;
  }

  // --- events ---

  async insertEvent(tx: Tx, values: typeof schema.biometricSyncEvents.$inferInsert): Promise<void> {
    await tx.insert(schema.biometricSyncEvents).values(values);
  }

  async listEvents(
    tx: Tx,
    filters: { jobId?: string; deviceId?: string; employmentId?: string; limit: number },
  ): Promise<EventRow[]> {
    const conditions: SQL[] = [];
    if (filters.jobId !== undefined) conditions.push(eq(schema.biometricSyncEvents.jobId, filters.jobId));
    if (filters.deviceId !== undefined)
      conditions.push(eq(schema.biometricSyncEvents.deviceId, filters.deviceId));
    if (filters.employmentId !== undefined)
      conditions.push(eq(schema.biometricSyncEvents.employmentId, filters.employmentId));
    return tx
      .select()
      .from(schema.biometricSyncEvents)
      .where(conditions.length === 0 ? undefined : and(...conditions))
      .orderBy(desc(schema.biometricSyncEvents.createdAt))
      .limit(filters.limit);
  }

  // --- enrollments (slot mapping เดิม) ---

  async insertEnrollment(
    tx: Tx,
    values: typeof schema.biometricEnrollments.$inferInsert,
  ): Promise<EnrollmentRow> {
    const rows = await tx.insert(schema.biometricEnrollments).values(values).returning();
    return rows[0] as EnrollmentRow;
  }

  async findEnrollment(tx: Tx, id: string): Promise<EnrollmentRow | undefined> {
    const rows = await tx
      .select()
      .from(schema.biometricEnrollments)
      .where(eq(schema.biometricEnrollments.id, id))
      .limit(1);
    return rows[0];
  }

  async updateEnrollment(
    tx: Tx,
    id: string,
    values: Partial<typeof schema.biometricEnrollments.$inferInsert>,
  ): Promise<void> {
    await tx
      .update(schema.biometricEnrollments)
      .set(values)
      .where(eq(schema.biometricEnrollments.id, id));
  }

  async listEnrollmentsForDevice(
    tx: Tx,
    deviceId: string,
    statuses: readonly string[],
  ): Promise<EnrollmentRow[]> {
    return tx
      .select()
      .from(schema.biometricEnrollments)
      .where(
        and(
          eq(schema.biometricEnrollments.deviceId, deviceId),
          inArray(schema.biometricEnrollments.status, [...statuses]),
        ),
      );
  }

  async listEnrollmentsOfEmployment(
    tx: Tx,
    employmentId: string,
    statuses: readonly string[],
  ): Promise<EnrollmentRow[]> {
    return tx
      .select()
      .from(schema.biometricEnrollments)
      .where(
        and(
          eq(schema.biometricEnrollments.employmentId, employmentId),
          inArray(schema.biometricEnrollments.status, [...statuses]),
        ),
      );
  }

  async occupiedSlots(tx: Tx, deviceId: string): Promise<Set<number>> {
    const rows = await tx
      .select({ slot: schema.biometricEnrollments.templateSlot })
      .from(schema.biometricEnrollments)
      .where(
        and(
          eq(schema.biometricEnrollments.deviceId, deviceId),
          inArray(schema.biometricEnrollments.status, [...SLOT_OCCUPYING]),
        ),
      );
    return new Set(rows.map((r) => r.slot));
  }

  async listImportCandidates(tx: Tx, deviceId: string): Promise<EnrollmentRow[]> {
    return tx
      .select()
      .from(schema.biometricEnrollments)
      .where(
        and(
          eq(schema.biometricEnrollments.deviceId, deviceId),
          eq(schema.biometricEnrollments.status, 'ACTIVE'),
          isNull(schema.biometricEnrollments.templateId),
        ),
      );
  }

  // --- commands ---

  async insertCommand(
    tx: Tx,
    values: typeof schema.deviceCommands.$inferInsert,
  ): Promise<CommandRow> {
    const rows = await tx.insert(schema.deviceCommands).values(values).returning();
    return rows[0] as CommandRow;
  }

  async findCommand(tx: Tx, id: string): Promise<CommandRow | undefined> {
    const rows = await tx
      .select()
      .from(schema.deviceCommands)
      .where(eq(schema.deviceCommands.id, id))
      .limit(1);
    return rows[0];
  }

  async updateCommand(
    tx: Tx,
    id: string,
    values: Partial<typeof schema.deviceCommands.$inferInsert>,
  ): Promise<void> {
    await tx.update(schema.deviceCommands).set(values).where(eq(schema.deviceCommands.id, id));
  }

  async listOpenCommands(
    tx: Tx,
    deviceId: string,
    types?: string[],
  ): Promise<CommandRow[]> {
    const conditions: SQL[] = [
      eq(schema.deviceCommands.deviceId, deviceId),
      inArray(schema.deviceCommands.status, ['PENDING', 'DELIVERED']),
    ];
    if (types !== undefined) conditions.push(inArray(schema.deviceCommands.commandType, types));
    return tx
      .select()
      .from(schema.deviceCommands)
      .where(and(...conditions));
  }

  async cancelOpenCommands(tx: Tx, deviceId: string): Promise<number> {
    const rows = await tx
      .update(schema.deviceCommands)
      .set({ status: 'CANCELLED' })
      .where(
        and(
          eq(schema.deviceCommands.deviceId, deviceId),
          inArray(schema.deviceCommands.status, ['PENDING', 'DELIVERED']),
        ),
      )
      .returning({ id: schema.deviceCommands.id });
    return rows.length;
  }

  // --- deletion jobs (ตารางเดิม) ---

  async insertDeletionJob(
    tx: Tx,
    values: typeof schema.biometricDeletionJobs.$inferInsert,
  ): Promise<void> {
    await tx.insert(schema.biometricDeletionJobs).values(values);
  }

  async updateDeletionJobsByCommand(
    tx: Tx,
    commandId: string,
    values: Partial<typeof schema.biometricDeletionJobs.$inferInsert>,
  ): Promise<void> {
    await tx
      .update(schema.biometricDeletionJobs)
      .set(values)
      .where(eq(schema.biometricDeletionJobs.commandId, commandId));
  }
}
