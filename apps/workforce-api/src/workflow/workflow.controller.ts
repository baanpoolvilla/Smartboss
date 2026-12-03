import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  cancelLeaveSchema,
  relabelLeaveSchema,
  closeTimesheetPeriodSchema,
  createLeaveTypeSchema,
  createTimesheetPeriodSchema,
  decideLeaveSchema,
  decideOvertimeFromAttendanceSchema,
  finalApproveOvertimeSchema,
  grantLeaveBalanceSchema,
  preApproveOvertimeSchema,
  renameLeaveTypeSchema,
  setLeaveTypeMonthlyQuotaSchema,
  archiveLeaveTypeSchema,
  setHolidayAccrualSchema,
  setYearlyEntitlementModeSchema,
  setLeaveTypeApprovalNoticeSchema,
  setForfeitSwapSchema,
  settleSwapsSchema,
  setHolidayValidMonthsSchema,
  setYearlyEntitlementSchema,
  setMonthAllowanceSchema,
  addPersonGrantSchema,
  reopenTimesheetPeriodSchema,
  submitLeaveSchema,
  submitOvertimeSchema,
  type SubmitLeaveInput,
  type SubmitOvertimeInput,
} from '@workforce/contracts';
import { AppError } from '@workforce/domain';
import type { z } from 'zod';
import { requireUuid } from '../organization/organization.controller';
import { Idempotent, RequirePermissions } from '../shared/decorators';
import { zodPipe } from '../shared/zod-validation.pipe';
import { LeaveService, type LeaveBalance } from './leave.service';
import { OvertimeService } from './overtime.service';
import { SwapForfeitService, type SettledSwap } from './swap-forfeit.service';
import { TimesheetService } from './timesheet.service';

function requireMonth(value: string | undefined, field: string): string {
  if (value === undefined || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    throw AppError.validation(`${field} must be a month in YYYY-MM format`);
  }
  return value;
}

function requireYear(value: string | undefined): number {
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2200) {
    throw AppError.validation('year must be a 4-digit year');
  }
  return year;
}

@Controller()
export class LeaveController {
  constructor(
    private readonly service: LeaveService,
    private readonly swapForfeit: SwapForfeitService,
  ) {}

  @Post('leave-types')
  @HttpCode(201)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async createType(
    @Body(zodPipe(createLeaveTypeSchema)) body: z.infer<typeof createLeaveTypeSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.createLeaveType(body);
  }

  @Post('leave-balances:grant')
  @HttpCode(201)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async grant(
    @Body(zodPipe(grantLeaveBalanceSchema)) body: z.infer<typeof grantLeaveBalanceSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.grantOpeningBalance(body);
  }

  @Get('leave-balances')
  @RequirePermissions('workforce.leave.manage')
  async balance(
    @Query('employment_id') employmentId: string,
    @Query('period_year') periodYear: string,
  ): Promise<{ items: LeaveBalance[] }> {
    return this.service.getBalance(
      requireUuid(employmentId, 'employment_id'),
      Number(periodYear),
    );
  }

  /**
   * แก้ชื่อประเภทลาที่มีอยู่แล้ว (เช่นแก้คำสะกดผิดตอนสร้าง) — ไม่มี endpoint
   * แก้ไขทั่วไปสำหรับ leave_types (ค่าอื่น ๆ ตั้งครั้งเดียวตอนสร้าง) จุดนี้
   * ต้องแก้ทีหลังได้เพราะเป็นการพิมพ์ผิด ไม่ใช่การตัดสินใจเชิงนโยบาย
   */
  @Post('leave-types/:leaveTypeId/rename')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async renameType(
    @Param('leaveTypeId') leaveTypeId: string,
    @Body(zodPipe(renameLeaveTypeSchema)) body: z.infer<typeof renameLeaveTypeSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.renameLeaveType(requireUuid(leaveTypeId, 'leaveTypeId'), body.name);
  }

  /** แก้ วัน/เดือน ของประเภทลา (จำนวนวันหยุดตามสิทธิ์ต่อเดือนของทั้งบริษัท · 0 = ไม่จำกัด) */
  @Post('leave-types/:leaveTypeId/monthly-quota')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async setTypeMonthlyQuota(
    @Param('leaveTypeId') leaveTypeId: string,
    @Body(zodPipe(setLeaveTypeMonthlyQuotaSchema)) body: z.infer<typeof setLeaveTypeMonthlyQuotaSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.setLeaveTypeMonthlyQuota(requireUuid(leaveTypeId, 'leaveTypeId'), body.monthly_quota_days);
  }

  /**
   * ลบประเภทลาออกจากรายการ (archive) — เลือกใช้ใหม่ไม่ได้อีก · ใบเก่าคงประเภทเดิมไว้ หรือย้ายไป
   * ประเภทอื่นด้วย merge_into (ใช้รวมประเภทที่สร้างซ้ำ เช่น "วันหยุดประจำเดือน" กับ "Day-Off")
   * ไม่ใช่ DELETE เพราะแถวไม่ได้หายไปจริง (ดู LeaveService.archiveLeaveType)
   */
  @Post('leave-types/:leaveTypeId/archive')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async archiveType(
    @Param('leaveTypeId') leaveTypeId: string,
    @Body(zodPipe(archiveLeaveTypeSchema)) body: z.infer<typeof archiveLeaveTypeSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.archiveLeaveType(requireUuid(leaveTypeId, 'leaveTypeId'), body.merge_into);
  }

  /** เปิด/ปิดให้ประเภทลานับสิทธิ์จากวันหยุดบริษัทรายเดือนและทบยอดได้ (Holiday) */
  @Post('leave-types/:leaveTypeId/holiday-accrual')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async setHolidayAccrual(
    @Param('leaveTypeId') leaveTypeId: string,
    @Body(zodPipe(setHolidayAccrualSchema)) body: z.infer<typeof setHolidayAccrualSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.setHolidayAccrual(requireUuid(leaveTypeId, 'leaveTypeId'), body.enabled);
  }

  /** Holiday แบบสะสม: สิทธิ์ของแต่ละเดือนใช้ได้กี่เดือน (1–12) */
  @Post('leave-types/:leaveTypeId/holiday-valid-months')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async setHolidayValidMonths(
    @Param('leaveTypeId') leaveTypeId: string,
    @Body(zodPipe(setHolidayValidMonthsSchema)) body: z.infer<typeof setHolidayValidMonthsSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.setHolidayValidMonths(requireUuid(leaveTypeId, 'leaveTypeId'), body.months, body.year_carry_months);
  }

  /** ลงกระชั้นชิดต้องรออนุมัติ (Day-Off ลงของวันนี้/พรุ่งนี้) — 0 = ปิด */
  @Post('leave-types/:leaveTypeId/approval-notice')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async setApprovalNotice(
    @Param('leaveTypeId') leaveTypeId: string,
    @Body(zodPipe(setLeaveTypeApprovalNoticeSchema)) body: z.infer<typeof setLeaveTypeApprovalNoticeSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.setApprovalNotice(requireUuid(leaveTypeId, 'leaveTypeId'), body.days);
  }

  /** สลับวันไม่อนุมัติแล้วไม่มาทำงาน = เสียวันหยุดเดิม — เปิด/ปิดรายประเภท */
  @Post('leave-types/:leaveTypeId/forfeit-swap')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async setForfeitSwap(
    @Param('leaveTypeId') leaveTypeId: string,
    @Body(zodPipe(setForfeitSwapSchema)) body: z.infer<typeof setForfeitSwapSchema>,
  ): Promise<Record<string, unknown>> {
    return this.swapForfeit.setEnabled(requireUuid(leaveTypeId, 'leaveTypeId'), body.enabled);
  }

  /** คำขอสลับที่วันนั้นจบแล้วและยังไม่ตัดสินผล — งานประจำวันของเว็บ */
  @Get('leave-swaps/due')
  @RequirePermissions('workforce.leave.approve')
  async dueSwaps(): Promise<{ items: { request_id: string; employment_id: string; starts_on: string }[] }> {
    return this.swapForfeit.listDue();
  }

  @Post('leave-swaps/settle')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.approve')
  @Idempotent()
  async settleSwaps(
    @Body(zodPipe(settleSwapsSchema)) body: z.infer<typeof settleSwapsSchema>,
  ): Promise<{ items: SettledSwap[]; waiting: number }> {
    return this.swapForfeit.settle(body.request_ids);
  }

  /** HR คืนวันหยุดที่ถูกตัด */
  @Post('leave-requests/:requestId/restore-forfeited')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.approve')
  @Idempotent()
  async restoreForfeited(
    @Param('requestId') requestId: string,
    @Body(zodPipe(cancelLeaveSchema)) body: z.infer<typeof cancelLeaveSchema>,
  ): Promise<Record<string, unknown>> {
    return this.swapForfeit.restore(requireUuid(requestId, 'requestId'), body.reason);
  }

  /** เปิด/ปิดสิทธิ์รายคนรายปีของประเภทลา (ลาพักร้อน) — เปิดแล้วลงเกินจำนวนวันที่ HR ตั้งไม่ได้ */
  @Post('leave-types/:leaveTypeId/yearly-entitlement-mode')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async setYearlyEntitlementMode(
    @Param('leaveTypeId') leaveTypeId: string,
    @Body(zodPipe(setYearlyEntitlementModeSchema)) body: z.infer<typeof setYearlyEntitlementModeSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.setYearlyEntitlementMode(requireUuid(leaveTypeId, 'leaveTypeId'), body.enabled);
  }

  /** สิทธิ์รายปีของพนักงานทุกคน (ได้/ใช้/เหลือ) — สำหรับ HR */
  @Get('leave-types/:leaveTypeId/yearly-entitlements')
  @RequirePermissions('workforce.leave.manage')
  async listYearlyEntitlements(
    @Param('leaveTypeId') leaveTypeId: string,
    @Query('year') year: string,
  ): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.listYearlyEntitlements(requireUuid(leaveTypeId, 'leaveTypeId'), requireYear(year));
  }

  /** HR ตั้งจำนวนวันของคนหนึ่งในปีหนึ่ง (ตั้งเป็นยอด ระบบบันทึกส่วนต่างลง ledger) */
  @Post('leave-types/:leaveTypeId/yearly-entitlements')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async setYearlyEntitlement(
    @Param('leaveTypeId') leaveTypeId: string,
    @Body(zodPipe(setYearlyEntitlementSchema)) body: z.infer<typeof setYearlyEntitlementSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.setYearlyEntitlement(requireUuid(leaveTypeId, 'leaveTypeId'), body);
  }

  /** สิทธิ์รายปีของตัวเอง — เห็นแค่ของตัวเอง */
  @Get('me/yearly-leave-balances')
  @RequirePermissions('workforce.leave.request')
  async myYearlyLeaveBalances(@Query('year') year: string): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.myYearlyBalances(requireYear(year));
  }

  /** ตารางสิทธิ์ Holiday รายเดือนของปีหนึ่ง — วันหยุดบริษัทของแต่ละเดือน และจำนวนที่ HR กำหนดทับ */
  @Get('leave-types/:leaveTypeId/month-allowances')
  @RequirePermissions('workforce.leave.manage')
  async listMonthAllowances(
    @Param('leaveTypeId') leaveTypeId: string,
    @Query('year') year: string,
  ): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.listMonthAllowances(requireUuid(leaveTypeId, 'leaveTypeId'), requireYear(year));
  }

  /** ยอด Holiday คงเหลือของพนักงานทุกคน ณ เดือนหนึ่ง (month เป็น YYYY-MM) — สำหรับ HR */
  @Get('leave-types/:leaveTypeId/holiday-balances')
  @RequirePermissions('workforce.leave.manage')
  async listHolidayBalances(
    @Param('leaveTypeId') leaveTypeId: string,
    @Query('month') month: string,
  ): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.listHolidayBalances(requireUuid(leaveTypeId, 'leaveTypeId'), requireMonth(month, 'month'));
  }

  /** HR เพิ่มวัน Holiday ให้คนหนึ่ง เป็นสิทธิ์ของเดือนหนึ่ง (เช่นวันหยุดก่อนเริ่มนับที่ยังไม่ได้ใช้) */
  @Post('leave-types/:leaveTypeId/person-grants')
  @HttpCode(201)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async addPersonGrant(
    @Param('leaveTypeId') leaveTypeId: string,
    @Body(zodPipe(addPersonGrantSchema)) body: z.infer<typeof addPersonGrantSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.addPersonGrant(requireUuid(leaveTypeId, 'leaveTypeId'), body);
  }

  /** HR กำหนดจำนวนวัน Holiday ของเดือนหนึ่งทับ (days = null กลับไปนับจากวันหยุดบริษัท) */
  @Post('leave-types/:leaveTypeId/month-allowances')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.manage')
  @Idempotent()
  async setMonthAllowance(
    @Param('leaveTypeId') leaveTypeId: string,
    @Body(zodPipe(setMonthAllowanceSchema)) body: z.infer<typeof setMonthAllowanceSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.setMonthAllowance(requireUuid(leaveTypeId, 'leaveTypeId'), body.month, body.days);
  }

  /**
   * ยอด Holiday ที่ตัวเองยังลงได้ในแต่ละเดือน (from/to เป็น YYYY-MM) — เห็นแค่ของตัวเอง
   * หน้าลงวันหยุดใช้ซ่อนประเภทที่สิทธิ์หมดแล้ว
   */
  @Get('me/holiday-allowances')
  @RequirePermissions('workforce.leave.request')
  async myHolidayAllowances(
    @Query('from') from: string,
    @Query('to') to: string,
  ): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.myHolidayAllowances(requireMonth(from, 'from'), requireMonth(to, 'to'));
  }

  /**
   * ประเภทการลา — ทุกคนต้องอ่านได้เพื่อเลือกตอนขอลา
   * ไม่มีอะไรเป็นความลับในนี้ (ชื่อ/รหัส/ได้ค่าจ้างหรือไม่)
   */
  @Get('leave-types')
  @RequirePermissions()
  async listLeaveTypes(
    @Query('company_id') companyId?: string,
    // include_archived=true — หน้าตั้งค่าใช้ดูประเภทที่ลบแล้วแต่ยังมีใบค้าง (ย้ายใบทีหลังได้)
    @Query('include_archived') includeArchived?: string,
  ): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.listTypes(
      companyId === undefined ? undefined : requireUuid(companyId, 'company_id'),
      includeArchived === 'true',
    );
  }

  /**
   * ปฏิทินวันหยุดรวมของทีม — เปิดให้ทุกคนที่เข้าระบบได้
   *
   * @RequirePermissions() เปล่า = ขอแค่เป็น principal ที่ยืนยันตัวตนแล้ว
   * เพราะทั้งทีมต้องเห็นว่าใครหยุดวันไหนถึงจะวางแผนงานได้ ส่วนเหตุผล
   * และประเภทการลาไม่ถูกส่งออกมา (ดู leave.service listCalendar)
   */
  @Get('leave-calendar')
  @RequirePermissions()
  async leaveCalendar(
    @Query('from') from: string,
    @Query('to') to: string,
  ): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.listCalendar({ from, to });
  }

  /**
   * ใบลาของตัวเอง — ใช้ตอนพนักงานอยากดู/ยกเลิกใบที่ตัวเองยื่นไว้ ไม่ต้องมี
   * workforce.leave.manage (ตัวนั้นเห็นของทุกคนในบริษัท เกินความจำเป็น)
   */
  @Get('me/leave-requests')
  @RequirePermissions('workforce.leave.request')
  async myLeaveRequests(
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.listMyRequests({
      ...(status === undefined ? {} : { status }),
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
    });
  }

  @Get('leave-requests')
  @RequirePermissions('workforce.leave.manage')
  async listLeaveRequests(
    @Query('company_id') companyId?: string,
    @Query('employment_id') employmentId?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.listRequests({
      ...(companyId === undefined ? {} : { companyId }),
      ...(employmentId === undefined ? {} : { employmentId }),
      ...(status === undefined ? {} : { status }),
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
    });
  }

  @Post('leave-requests')
  @HttpCode(201)
  @RequirePermissions('workforce.leave.request')
  @Idempotent()
  async submit(
    @Body(zodPipe(submitLeaveSchema)) body: SubmitLeaveInput,
  ): Promise<Record<string, unknown>> {
    return this.service.submitRequest(body);
  }

  @Post('leave-requests/:requestId/decide')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.approve')
  @Idempotent()
  async decide(
    @Param('requestId') requestId: string,
    @Body(zodPipe(decideLeaveSchema)) body: z.infer<typeof decideLeaveSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.decideRequest(requireUuid(requestId, 'requestId'), body);
  }

  /** ยกเลิกใบลาของตัวเอง — สิทธิ์เดียวกับที่ใช้ยื่น */
  @Post('leave-requests/:requestId/cancel')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.request')
  @Idempotent()
  async cancel(
    @Param('requestId') requestId: string,
    @Body(zodPipe(cancelLeaveSchema)) body: z.infer<typeof cancelLeaveSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.cancelRequest(requireUuid(requestId, 'requestId'), body.reason);
  }

  /**
   * เปลี่ยนชื่อที่ขึ้นบนปฏิทินของใบลา — ของตัวเองแก้ได้ด้วยสิทธิ์ขอลาพื้นฐาน
   * (service ตรวจความเป็นเจ้าของเอง และยอมให้คนที่อนุมัติได้แก้ของคนอื่น)
   */
  @Post('leave-requests/:requestId/relabel')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.request')
  @Idempotent()
  async relabel(
    @Param('requestId') requestId: string,
    @Body(zodPipe(relabelLeaveSchema)) body: z.infer<typeof relabelLeaveSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.relabelRequest(requireUuid(requestId, 'requestId'), body.display_label);
  }

  /**
   * ยกเลิกใบลาแทนคนอื่น — ฝ่ายบุคคล/หัวหน้าที่มีสิทธิ์อนุมัติ
   *
   * แยก endpoint ไม่ใช่ทำ guard ให้รับแบบ OR ตามข้อตกลงใน shared/decorators.ts
   * ("ถ้าต้องการ OR ให้แยกเป็นคนละ endpoint") — และแยกแล้วดีกว่าจริงตรงที่
   * audit log บอกได้ทันทีว่าเป็นการยกเลิกของตัวเองหรือยกเลิกแทนคนอื่น
   *
   * ต้องมีเส้นทางนี้เพราะบทบาทฝ่ายบุคคล (HR_OFFICER) จงใจไม่มีสิทธิ์ประเภท
   * self-service เลย — คนคนหนึ่งถือสองบทบาท: EMPLOYEE สำหรับเรื่องของตัวเอง
   * และ HR_OFFICER สำหรับงานบริหาร ฝ่ายบุคคลจึงยิงเส้นทาง /cancel ไม่ได้
   */
  @Post('leave-requests/:requestId/cancel-for')
  @HttpCode(200)
  @RequirePermissions('workforce.leave.approve')
  @Idempotent()
  async cancelFor(
    @Param('requestId') requestId: string,
    @Body(zodPipe(cancelLeaveSchema)) body: z.infer<typeof cancelLeaveSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.cancelRequest(requireUuid(requestId, 'requestId'), body.reason);
  }
}

@Controller()
export class OvertimeController {
  constructor(private readonly service: OvertimeService) {}

  @Post('overtime-requests')
  @HttpCode(201)
  @RequirePermissions('workforce.overtime.request')
  @Idempotent()
  async submit(
    @Body(zodPipe(submitOvertimeSchema)) body: SubmitOvertimeInput,
  ): Promise<Record<string, unknown>> {
    return this.service.submit(body);
  }

  @Post('overtime-requests/:requestId/pre-approve')
  @HttpCode(200)
  @RequirePermissions('workforce.overtime.approve')
  @Idempotent()
  async preApprove(
    @Param('requestId') requestId: string,
    @Body(zodPipe(preApproveOvertimeSchema)) body: z.infer<typeof preApproveOvertimeSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.preApprove(requireUuid(requestId, 'requestId'), body.reason);
  }

  @Post('overtime-requests/:requestId/final-approve')
  @HttpCode(200)
  @RequirePermissions('workforce.overtime.approve')
  @Idempotent()
  async finalApprove(
    @Param('requestId') requestId: string,
    @Body(zodPipe(finalApproveOvertimeSchema)) body: z.infer<typeof finalApproveOvertimeSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.finalApprove(requireUuid(requestId, 'requestId'), body);
  }

  @Post('overtime-requests:decide')
  @HttpCode(201)
  @RequirePermissions('workforce.overtime.approve')
  @Idempotent()
  async decideFromAttendance(
    @Body(zodPipe(decideOvertimeFromAttendanceSchema))
    body: z.infer<typeof decideOvertimeFromAttendanceSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.decideFromAttendance(body);
  }

  @Get('overtime-requests')
  @RequirePermissions('workforce.overtime.manage')
  async list(
    @Query('employment_id') employmentId: string | undefined,
    @Query('status') status: string | undefined,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
  ): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.list({
      ...(employmentId === undefined ? {} : { employmentId: requireUuid(employmentId, 'employment_id') }),
      ...(status === undefined ? {} : { status }),
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
    });
  }
}

@Controller()
export class TimesheetController {
  constructor(private readonly service: TimesheetService) {}

  @Post('timesheet-periods')
  @HttpCode(201)
  @RequirePermissions('workforce.timesheet.review')
  @Idempotent()
  async createPeriod(
    @Body(zodPipe(createTimesheetPeriodSchema)) body: z.infer<typeof createTimesheetPeriodSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.createPeriod(body);
  }

  /** สร้าง snapshot จาก attendance result ฝั่ง server — ไม่รับตัวเลขจาก client */
  @Post('timesheet-periods/:periodId/generate')
  @HttpCode(200)
  @RequirePermissions('workforce.timesheet.review')
  @Idempotent()
  async generate(@Param('periodId') periodId: string): Promise<{ employments: number }> {
    return this.service.generate(requireUuid(periodId, 'periodId'));
  }

  @Get('timesheet-periods')
  @RequirePermissions('workforce.timesheet.review')
  async listPeriods(@Query('company_id') companyId?: string): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.listPeriods(
      companyId === undefined ? undefined : requireUuid(companyId, 'company_id'),
    );
  }

  @Get('timesheet-periods/:periodId/timesheets')
  @RequirePermissions('workforce.timesheet.review')
  async list(@Param('periodId') periodId: string): Promise<{ items: Record<string, unknown>[] }> {
    return this.service.listTimesheets(requireUuid(periodId, 'periodId'));
  }

  @Post('timesheet-periods/:periodId/close')
  @HttpCode(200)
  @RequirePermissions('workforce.timesheet.close')
  @Idempotent()
  async close(
    @Param('periodId') periodId: string,
    @Body(zodPipe(closeTimesheetPeriodSchema)) body: z.infer<typeof closeTimesheetPeriodSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.close(requireUuid(periodId, 'periodId'), body);
  }

  @Post('timesheet-periods/:periodId/reopen')
  @HttpCode(200)
  @RequirePermissions('workforce.timesheet.reopen')
  @Idempotent()
  async reopen(
    @Param('periodId') periodId: string,
    @Body(zodPipe(reopenTimesheetPeriodSchema)) body: z.infer<typeof reopenTimesheetPeriodSchema>,
  ): Promise<Record<string, unknown>> {
    return this.service.reopen(requireUuid(periodId, 'periodId'), body.reason);
  }
}
