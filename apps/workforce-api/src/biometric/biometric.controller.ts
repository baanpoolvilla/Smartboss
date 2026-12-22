import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  clearOrphanSchema,
  importExistingSchema,
  listSyncEventsQuerySchema,
  listSyncJobsQuerySchema,
  resyncRequestSchema,
  updateBiometricAccessSchema,
  updateBiometricSettingsSchema,
} from '@workforce/contracts';
import { z } from 'zod';
import { UnitOfWork } from '../infrastructure/unit-of-work';
import { requireUuid } from '../organization/organization.controller';
import { Idempotent, RequirePermissions } from '../shared/decorators';
import { RequestContextService } from '../shared/request-context';
import { zodPipe } from '../shared/zod-validation.pipe';
import { BiometricSyncService } from './biometric-sync.service';

const companyQuerySchema = z.object({ company_id: z.guid() });
const optionalCompanyQuerySchema = z.object({ company_id: z.guid().optional() });
const mismatchQuerySchema = z.object({ device_id: z.guid().optional() });

/**
 * API ฝั่ง HR ของระบบ sync ลายนิ้วมือ — ไม่มี endpoint ไหนคืน template
 * (template เดินทางได้เฉพาะ device-ingestion ในรูปซองเข้ารหัสเฉพาะเครื่อง)
 */
@Controller()
export class BiometricController {
  constructor(
    private readonly sync: BiometricSyncService,
    private readonly uow: UnitOfWork,
    private readonly requestContext: RequestContextService,
  ) {}

  @Get('biometric-sync/settings')
  @RequirePermissions('workforce.devices.read')
  async getSettings(
    @Query(zodPipe(companyQuerySchema)) query: z.infer<typeof companyQuerySchema>,
  ): Promise<Record<string, unknown>> {
    return this.uow.run((uow) => this.sync.getSettingsView(uow.tx, uow.tenantId, query.company_id));
  }

  @Patch('biometric-sync/settings')
  @RequirePermissions('workforce.devices.manage')
  @Idempotent()
  async updateSettings(
    @Body(zodPipe(updateBiometricSettingsSchema)) body: z.infer<typeof updateBiometricSettingsSchema>,
  ): Promise<Record<string, unknown>> {
    return this.uow.run((uow) => this.sync.updateSettings(uow, body));
  }

  @Get('biometric-sync/overview')
  @RequirePermissions('workforce.devices.read')
  async overview(
    @Query(zodPipe(optionalCompanyQuerySchema)) query: z.infer<typeof optionalCompanyQuerySchema>,
  ) {
    return this.uow.run((uow) => this.sync.overview(uow.tx, uow.tenantId, query.company_id));
  }

  @Get('biometric-sync/jobs')
  @RequirePermissions('workforce.devices.read')
  async jobs(@Query(zodPipe(listSyncJobsQuerySchema)) query: z.infer<typeof listSyncJobsQuerySchema>) {
    const items = await this.uow.run((uow) =>
      this.sync.listJobsView(uow.tx, {
        ...(query.device_id === undefined ? {} : { deviceId: query.device_id }),
        ...(query.employment_id === undefined ? {} : { employmentId: query.employment_id }),
        ...(query.status === undefined ? {} : { status: query.status }),
        limit: query.limit,
      }),
    );
    return { items };
  }

  @Get('biometric-sync/events')
  @RequirePermissions('workforce.devices.read')
  async events(@Query(zodPipe(listSyncEventsQuerySchema)) query: z.infer<typeof listSyncEventsQuerySchema>) {
    const items = await this.uow.run((uow) =>
      this.sync.listEventsView(uow.tx, {
        ...(query.job_id === undefined ? {} : { jobId: query.job_id }),
        ...(query.device_id === undefined ? {} : { deviceId: query.device_id }),
        ...(query.employment_id === undefined ? {} : { employmentId: query.employment_id }),
        limit: query.limit,
      }),
    );
    return { items };
  }

  @Get('biometric-sync/mismatches')
  @RequirePermissions('workforce.devices.read')
  async mismatches(@Query(zodPipe(mismatchQuerySchema)) query: z.infer<typeof mismatchQuerySchema>) {
    const items = await this.uow.run((uow) => this.sync.mismatches(uow.tx, query.device_id));
    return { items };
  }

  @Post('biometric-sync/resync')
  @HttpCode(202)
  @RequirePermissions('workforce.devices.enroll-biometric')
  @Idempotent()
  async resync(@Body(zodPipe(resyncRequestSchema)) body: z.infer<typeof resyncRequestSchema>) {
    return this.uow.run((uow) => this.sync.resync(uow, body));
  }

  @Post('biometric-sync/jobs/:jobId:retry')
  @HttpCode(202)
  @RequirePermissions('workforce.devices.enroll-biometric')
  @Idempotent()
  async retry(@Param('jobId') jobId: string) {
    return this.uow.run((uow) => this.sync.retryJob(uow, requireUuid(jobId, 'jobId')));
  }

  @Get('employments/:employmentId/biometric-access')
  @RequirePermissions('workforce.devices.read')
  async getAccess(@Param('employmentId') employmentId: string) {
    return this.uow.run((uow) => this.sync.getAccess(uow.tx, requireUuid(employmentId, 'employmentId')));
  }

  @Patch('employments/:employmentId/biometric-access')
  @RequirePermissions('workforce.devices.manage')
  @Idempotent()
  async updateAccess(
    @Param('employmentId') employmentId: string,
    @Body(zodPipe(updateBiometricAccessSchema)) body: z.infer<typeof updateBiometricAccessSchema>,
  ) {
    return this.uow.run((uow) => this.sync.setAccess(uow, requireUuid(employmentId, 'employmentId'), body));
  }

  @Post('devices/:deviceId/biometric-import')
  @HttpCode(202)
  @RequirePermissions('workforce.devices.manage')
  @Idempotent()
  async importExisting(
    @Param('deviceId') deviceId: string,
    @Body(zodPipe(importExistingSchema)) body: z.infer<typeof importExistingSchema>,
  ) {
    this.requestContext.requirePrincipal();
    return this.uow.run((uow) => this.sync.requestImport(uow, requireUuid(deviceId, 'deviceId'), body.confirm));
  }

  @Post('devices/:deviceId/biometric-orphans:clear')
  @HttpCode(202)
  @RequirePermissions('workforce.devices.enroll-biometric')
  @Idempotent()
  async clearOrphan(
    @Param('deviceId') deviceId: string,
    @Body(zodPipe(clearOrphanSchema)) body: z.infer<typeof clearOrphanSchema>,
  ) {
    return this.uow.run((uow) =>
      this.sync.clearOrphan(uow, requireUuid(deviceId, 'deviceId'), body.template_slot, body.reason),
    );
  }
}
