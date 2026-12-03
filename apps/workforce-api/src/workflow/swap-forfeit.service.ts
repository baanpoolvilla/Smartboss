import { Inject, Injectable } from '@nestjs/common';
import { schema, type Tx } from '@workforce/db';
import { AppError, LocalDate, uuidv7, type Clock } from '@workforce/domain';
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { UnitOfWork, type UnitOfWorkContext } from '../infrastructure/unit-of-work';
import { RequestContextService } from '../shared/request-context';
import { CLOCK } from '../shared/tokens';

type LeaveRequestRow = typeof schema.leaveRequests.$inferSelect;
type LeaveTypeRow = typeof schema.leaveTypes.$inferSelect;

export type SwapOutcome = 'RETURNED' | 'FORFEITED' | 'REVIEW' | 'RESTORED';

/** ตัดไปแล้วย้อนดูได้กี่วัน — เท่ากับรอบคืนคะแนนลงเวลา (attendance-performance.ts) */
const LOOKBACK_DAYS = 45;
/** ทั้งบริษัทไม่มีใครสแกนเลย = เครื่องอาจยังส่งข้อมูลไม่ถึง รอกี่วันก่อนส่งให้ HR ดู */
const WAIT_FOR_SCANS_DAYS = 3;

export interface SettledSwap {
  request_id: string;
  employment_id: string;
  leave_type_name: string;
  starts_on: string;
  swap_from_date: string;
  outcome: 'RETURNED' | 'FORFEITED' | 'REVIEW';
  old_request_id: string | null;
  /** คำขอที่ระบบปิดให้ในรอบนี้ — เว็บใช้เอาแจ้งเตือนของผู้อนุมัติออก */
  closed_request_ids: string[];
  /** คืนหลังจากเคยตัดไปแล้ว (มีหลักฐานมาทำงาน/ลาเข้ามาทีหลัง) */
  was_forfeited: boolean;
  /** ยังรออนุมัติอยู่ก่อนตัดสิน */
  was_pending: boolean;
}

/**
 * คำขอสลับนี้อยู่ใต้กติกาไหม — ต้องยื่นหลังเปิดใช้ และยื่นก่อนหรือภายในวันที่ขอหยุด
 * (ยื่นย้อนหลังไม่เข้ากติกา เพราะตอนขาดยังไม่มีคำขอ)
 */
export function swapUnderRule(
  request: Pick<LeaveRequestRow, 'swapFromDate' | 'submittedAt' | 'startsOn'>,
  type: Pick<LeaveTypeRow, 'forfeitSwapSince'>,
  timeZone: string,
): boolean {
  if (request.swapFromDate === null || type.forfeitSwapSince === null || request.submittedAt === null) return false;
  const submitted = LocalDate.fromInstant(request.submittedAt, timeZone).toString();
  return submitted >= type.forfeitSwapSince && submitted <= request.startsOn;
}

/**
 * สลับวัน Day-Off ที่ไม่ได้รับอนุมัติ (ผู้ใช้ 3/12/2569)
 *   มาทำงานในวันที่ขอหยุด → วันหยุดเดิมยังอยู่
 *   ไม่มา → เสียวันหยุดเดิมที่ขอสลับออก (ต้องมาทำงานวันนั้น)
 * คะแนนขาดงาน/เบี้ยขยันเป็นของเดิม ที่นี่ไม่แตะ · ปิดเป็นค่าเริ่มต้น เปิดรายประเภทลา
 */
@Injectable()
export class SwapForfeitService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly requestContext: RequestContextService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async setEnabled(leaveTypeId: string, enabled: boolean): Promise<Record<string, unknown>> {
    return this.uow.run(async (uow) => {
      const type = (await uow.tx.select().from(schema.leaveTypes).where(eq(schema.leaveTypes.id, leaveTypeId)).limit(1))[0];
      if (type === undefined) throw AppError.notFound('leave type');
      if (enabled && (!type.autoApprove || type.requiresReports || type.accruesFromHolidays || type.archivedAt !== null)) {
        throw AppError.validation('swap forfeiture is only for day-off types');
      }
      // เปิดอยู่แล้วกดเปิดซ้ำ = คงวันเริ่มเดิม
      const since = enabled ? (type.forfeitSwapSince ?? LocalDate.fromInstant(this.clock.now(), 'Asia/Bangkok').toString()) : null;
      await uow.tx.update(schema.leaveTypes).set({ forfeitSwapSince: since }).where(eq(schema.leaveTypes.id, leaveTypeId));
      await uow.audit({
        action: 'leave.type.forfeit_swap',
        resourceType: 'leave_type',
        resourceId: leaveTypeId,
        outcome: 'SUCCESS',
        companyId: type.companyId,
        before: { forfeit_swap_since: type.forfeitSwapSince },
        after: { forfeit_swap_since: since },
      });
      return { id: leaveTypeId, forfeit_swap_since: since };
    });
  }

  private async candidates(tx: Tx, requestIds?: string[]) {
    const rows = await tx
      .select({ request: schema.leaveRequests, type: schema.leaveTypes, timeZone: schema.employments.timeZone })
      .from(schema.leaveRequests)
      .innerJoin(schema.leaveTypes, eq(schema.leaveTypes.id, schema.leaveRequests.leaveTypeId))
      .innerJoin(schema.employments, eq(schema.employments.id, schema.leaveRequests.employmentId))
      .where(
        and(
          isNotNull(schema.leaveTypes.forfeitSwapSince),
          isNotNull(schema.leaveRequests.swapFromDate),
          inArray(schema.leaveRequests.status, ['SUBMITTED', 'REJECTED']),
          or(isNull(schema.leaveRequests.swapOutcome), eq(schema.leaveRequests.swapOutcome, 'FORFEITED')),
          ...(requestIds === undefined ? [] : [inArray(schema.leaveRequests.id, requestIds)]),
        ),
      )
      .orderBy(schema.leaveRequests.submittedAt)
      .limit(500);
    const now = this.clock.now();
    return rows.filter(({ request, type, timeZone }) => {
      const today = LocalDate.fromInstant(now, timeZone);
      if (!(request.endsOn < today.toString()) || !swapUnderRule(request, type, timeZone)) return false;
      return request.swapOutcome === null || request.startsOn >= today.minusDays(LOOKBACK_DAYS).toString();
    });
  }

  /** ใบที่วันนั้นจบแล้วและต้องตัดสิน — ผู้เรียกคำนวณผลลงเวลาของวันเหล่านี้ใหม่ก่อน แล้วค่อยสั่ง settle */
  async listDue(): Promise<{ items: { request_id: string; employment_id: string; starts_on: string }[] }> {
    return this.uow.run(async (uow) => ({
      items: (await this.candidates(uow.tx)).map(({ request }) => ({
        request_id: request.id,
        employment_id: request.employmentId,
        starts_on: request.startsOn,
      })),
    }));
  }

  async settle(requestIds: string[]): Promise<{ items: SettledSwap[]; waiting: number }> {
    if (requestIds.length === 0) return { items: [], waiting: 0 };
    const tenantId = this.requestContext.requirePrincipal().tenantId;
    // ระบบเป็นผู้ทำ ไม่ใช่คนที่ยืม token มา — log ต้องไม่ขึ้นชื่อคนที่ไม่ได้กด
    return this.uow.runAs({ type: 'SYSTEM', component: 'swap-forfeit' }, tenantId, async (uow) => {
      const items: SettledSwap[] = [];
      let waiting = 0;
      for (const candidate of await this.candidates(uow.tx, requestIds)) {
        // ล็อกแถวก่อน — กันงานซ้อนกัน หรือชนกับผู้อนุมัติที่กดพอดี
        const request = (
          await uow.tx.select().from(schema.leaveRequests).where(eq(schema.leaveRequests.id, candidate.request.id)).for('update').limit(1)
        )[0];
        if (request === undefined || request.status !== candidate.request.status || request.swapOutcome !== candidate.request.swapOutcome) continue;
        const closed: string[] = [];
        const old = await this.findOld(uow.tx, request, request.swapOutcome === 'FORFEITED' ? ['FORFEITED'] : ['APPROVED']);
        const outcome = await this.settleOne(uow, request, old, candidate.timeZone, closed);
        if (outcome === 'WAIT') waiting += 1;
        else if (outcome !== 'SAME') {
          items.push({
            request_id: request.id,
            employment_id: request.employmentId,
            leave_type_name: candidate.type.name,
            starts_on: request.startsOn,
            swap_from_date: request.swapFromDate ?? '',
            outcome,
            old_request_id: old?.id ?? null,
            closed_request_ids: closed,
            was_forfeited: request.swapOutcome === 'FORFEITED',
            was_pending: request.status === 'SUBMITTED',
          });
        }
      }
      return { items, waiting };
    });
  }

  private async settleOne(
    uow: UnitOfWorkContext,
    request: LeaveRequestRow,
    old: LeaveRequestRow | undefined,
    timeZone: string,
    closed: string[],
  ): Promise<'WAIT' | 'SAME' | 'RETURNED' | 'FORFEITED' | 'REVIEW'> {
    const now = this.clock.now();
    const today = LocalDate.fromInstant(now, timeZone);
    const forfeited = request.swapOutcome === 'FORFEITED';
    const presence = await this.presence(uow.tx, request, today, now);
    if (presence === 'WAIT') return forfeited ? 'SAME' : 'WAIT';

    const partial =
      request.startsOn !== request.endsOn || request.halfDayStart || request.halfDayEnd || request.totalMinutes < 480;

    if (forfeited) {
      if (presence === 'ABSENT' || presence === 'UNKNOWN') return 'SAME';
      // มีหลักฐานมาทีหลัง — คืนวันเดิมถ้ายังมาไม่ถึง ถ้าผ่านไปแล้วให้ HR ดู
      if (old === undefined || old.startsOn <= today.toString() || (await this.hasOtherLeave(uow.tx, old))) {
        await this.mark(uow, request, 'REVIEW', now);
        return 'REVIEW';
      }
      await this.setStatus(uow, old, 'APPROVED', 'leave.request.swap_returned', request.startsOn);
      await this.mark(uow, request, 'RETURNED', now);
      return 'RETURNED';
    }

    // ครึ่งวัน/หลายวัน ระบบไม่ตัดสินแทน
    if (partial || presence === 'UNKNOWN') {
      await this.mark(uow, request, 'REVIEW', now);
      return 'REVIEW';
    }
    if (presence === 'CAME' || presence === 'OFF') {
      if (presence === 'CAME' && request.status === 'SUBMITTED') {
        await this.closePending(uow, request, 'came to work on the requested day', now);
        closed.push(request.id);
      }
      await this.mark(uow, request, 'RETURNED', now);
      return 'RETURNED';
    }

    // ไม่มา — วันเดียวกันตัดได้ครั้งเดียว
    const already = await uow.tx
      .select({ id: schema.leaveRequests.id })
      .from(schema.leaveRequests)
      .where(
        and(
          eq(schema.leaveRequests.employmentId, request.employmentId),
          eq(schema.leaveRequests.startsOn, request.startsOn),
          eq(schema.leaveRequests.swapOutcome, 'FORFEITED'),
        ),
      )
      .limit(1);
    if (already.length > 0) {
      await this.mark(uow, request, 'RETURNED', now);
      return 'RETURNED';
    }
    const multiDayOld = old !== undefined && old.startsOn !== old.endsOn;
    if (old === undefined || multiDayOld || old.startsOn <= today.toString()) {
      await this.mark(uow, request, 'REVIEW', now);
      return 'REVIEW';
    }

    // ใบเดิมไม่ใช่วันหยุดแล้ว แต่ยังนับว่าใช้โควตา — ไม่แตะบัญชีวันลา (ตัดไปตั้งแต่ตอนลง)
    await this.setStatus(uow, old, 'FORFEITED', 'leave.request.swap_forfeited', request.startsOn);
    await this.mark(uow, request, 'FORFEITED', now);

    // คำขอสลับอื่นที่อิงวันเดิมเดียวกันไม่มีอะไรให้สลับแล้ว
    const others = await uow.tx
      .select()
      .from(schema.leaveRequests)
      .where(
        and(
          eq(schema.leaveRequests.employmentId, request.employmentId),
          eq(schema.leaveRequests.leaveTypeId, request.leaveTypeId),
          eq(schema.leaveRequests.swapFromDate, old.startsOn),
          eq(schema.leaveRequests.status, 'SUBMITTED'),
          ne(schema.leaveRequests.id, request.id),
        ),
      );
    for (const other of others) {
      await this.closePending(uow, other, 'the day off to swap from was forfeited', now);
      closed.push(other.id);
    }
    return 'FORFEITED';
  }

  /** CAME มาทำงาน · OFF ไม่ต้องมา (วันหยุด/ลาที่อนุมัติ) · ABSENT ขาด · WAIT ยังไม่รู้ · UNKNOWN ให้ HR ดู */
  private async presence(
    tx: Tx,
    request: LeaveRequestRow,
    today: LocalDate,
    now: Date,
  ): Promise<'CAME' | 'OFF' | 'ABSENT' | 'WAIT' | 'UNKNOWN'> {
    const result = (
      await tx
        .select()
        .from(schema.attendanceResults)
        .where(
          and(
            eq(schema.attendanceResults.employmentId, request.employmentId),
            eq(schema.attendanceResults.workDate, request.startsOn),
            eq(schema.attendanceResults.isCurrent, true),
          ),
        )
        .limit(1)
    )[0];
    const waitedTooLong = LocalDate.parse(request.endsOn).daysUntil(today) > WAIT_FOR_SCANS_DAYS;
    if (result === undefined) return waitedTooLong ? 'UNKNOWN' : 'WAIT';
    if (result.actualInAt !== null || result.actualOutAt !== null || result.workedMinutes > 0) return 'CAME';
    if (result.isRestDay || result.isHoliday || result.isOnLeave) return 'OFF';
    if (result.scheduledOutAt !== null && result.scheduledOutAt > now) return 'WAIT';

    const corrections = await tx
      .select({ id: schema.timeEventAdjustments.id })
      .from(schema.timeEventAdjustments)
      .where(
        and(
          eq(schema.timeEventAdjustments.employmentId, request.employmentId),
          eq(schema.timeEventAdjustments.workDate, request.startsOn),
          eq(schema.timeEventAdjustments.status, 'PENDING'),
        ),
      )
      .limit(1);
    if (corrections.length > 0) return 'WAIT';

    // ใบลาอื่นของวันนั้นยังรออนุมัติ (เช่นลาป่วย) — รอผลก่อน
    const otherLeave = await tx
      .select({ id: schema.leaveRequests.id })
      .from(schema.leaveRequests)
      .where(
        and(
          eq(schema.leaveRequests.employmentId, request.employmentId),
          eq(schema.leaveRequests.status, 'SUBMITTED'),
          isNull(schema.leaveRequests.swapFromDate),
          sql`${schema.leaveRequests.startsOn} <= ${request.startsOn}`,
          sql`${schema.leaveRequests.endsOn} >= ${request.startsOn}`,
        ),
      )
      .limit(1);
    if (otherLeave.length > 0) return 'WAIT';

    if (result.absenceMinutes <= 0) return waitedTooLong ? 'UNKNOWN' : 'WAIT';

    const anyone = await tx
      .select({ id: schema.attendanceResults.id })
      .from(schema.attendanceResults)
      .where(
        and(
          eq(schema.attendanceResults.companyId, request.companyId),
          eq(schema.attendanceResults.workDate, request.startsOn),
          eq(schema.attendanceResults.isCurrent, true),
          isNotNull(schema.attendanceResults.actualInAt),
        ),
      )
      .limit(1);
    if (anyone.length === 0) return waitedTooLong ? 'UNKNOWN' : 'WAIT';
    return 'ABSENT';
  }

  private async findOld(tx: Tx, request: LeaveRequestRow, statuses: string[]): Promise<LeaveRequestRow | undefined> {
    if (request.swapFromDate === null) return undefined;
    return (
      await tx
        .select()
        .from(schema.leaveRequests)
        .where(
          and(
            eq(schema.leaveRequests.employmentId, request.employmentId),
            eq(schema.leaveRequests.leaveTypeId, request.leaveTypeId),
            eq(schema.leaveRequests.startsOn, request.swapFromDate),
            inArray(schema.leaveRequests.status, statuses),
          ),
        )
        .for('update')
        .limit(1)
    )[0];
  }

  private async hasOtherLeave(tx: Tx, old: LeaveRequestRow): Promise<boolean> {
    const rows = await tx
      .select({ id: schema.leaveRequests.id })
      .from(schema.leaveRequests)
      .where(
        and(
          eq(schema.leaveRequests.employmentId, old.employmentId),
          ne(schema.leaveRequests.id, old.id),
          inArray(schema.leaveRequests.status, ['SUBMITTED', 'APPROVED']),
          sql`${schema.leaveRequests.startsOn} <= ${old.endsOn}`,
          sql`${schema.leaveRequests.endsOn} >= ${old.startsOn}`,
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  private async mark(uow: UnitOfWorkContext, request: LeaveRequestRow, outcome: SwapOutcome, now: Date): Promise<void> {
    await uow.tx
      .update(schema.leaveRequests)
      .set({ swapOutcome: outcome, swapSettledAt: now })
      .where(eq(schema.leaveRequests.id, request.id));
    await uow.audit({
      action: 'leave.request.swap_settled',
      resourceType: 'leave_request',
      resourceId: request.id,
      outcome: 'SUCCESS',
      companyId: request.companyId,
      before: { swap_outcome: request.swapOutcome },
      after: { swap_outcome: outcome },
    });
  }

  private async setStatus(
    uow: UnitOfWorkContext,
    row: LeaveRequestRow,
    status: 'APPROVED' | 'FORFEITED',
    action: string,
    swapDay: string,
    reason?: string,
  ): Promise<void> {
    await uow.tx.update(schema.leaveRequests).set({ status }).where(eq(schema.leaveRequests.id, row.id));
    await uow.audit({
      action,
      resourceType: 'leave_request',
      resourceId: row.id,
      outcome: 'SUCCESS',
      companyId: row.companyId,
      ...(reason === undefined ? {} : { reason }),
      before: { status: row.status },
      after: { status, starts_on: row.startsOn, swap_day: swapDay },
    });
  }

  /** ปิดคำขอที่ยังรออนุมัติ — ปลดจองเหมือนกดไม่อนุมัติ */
  private async closePending(uow: UnitOfWorkContext, request: LeaveRequestRow, reason: string, now: Date): Promise<void> {
    const closed = await uow.tx
      .update(schema.leaveRequests)
      .set({ status: 'REJECTED', decidedAt: now, decisionReason: reason })
      .where(and(eq(schema.leaveRequests.id, request.id), eq(schema.leaveRequests.status, 'SUBMITTED')))
      .returning({ id: schema.leaveRequests.id });
    if (closed.length === 0) return;
    await uow.tx.insert(schema.leaveBalanceLedger).values({
      id: uuidv7(),
      tenantId: uow.tenantId,
      employmentId: request.employmentId,
      leaveTypeId: request.leaveTypeId,
      entryType: 'RELEASE',
      minutes: request.totalMinutes,
      effectiveOn: request.startsOn,
      periodYear: LocalDate.parse(request.startsOn).year,
      leaveRequestId: request.id,
      reason,
    });
    await uow.audit({
      action: 'leave.request.decide',
      resourceType: 'leave_request',
      resourceId: request.id,
      outcome: 'SUCCESS',
      companyId: request.companyId,
      reason,
      before: { status: 'SUBMITTED' },
      after: { status: 'REJECTED' },
    });
  }

  /** HR คืนวันหยุดที่ถูกตัด */
  async restore(requestId: string, reason: string): Promise<Record<string, unknown>> {
    return this.uow.run(async (uow) => {
      const old = (
        await uow.tx.select().from(schema.leaveRequests).where(eq(schema.leaveRequests.id, requestId)).for('update').limit(1)
      )[0];
      if (old === undefined) throw AppError.notFound('leave request');
      if (old.status !== 'FORFEITED') throw AppError.conflict('leave request is not forfeited');
      const principal = this.requestContext.requirePrincipal();
      if (principal.employmentId !== null && principal.employmentId === old.employmentId) {
        throw AppError.forbidden('cannot restore your own forfeited day off');
      }
      if (await this.hasOtherLeave(uow.tx, old)) throw AppError.conflict('another leave already covers this day');
      const swaps = await uow.tx
        .select()
        .from(schema.leaveRequests)
        .where(
          and(
            eq(schema.leaveRequests.employmentId, old.employmentId),
            eq(schema.leaveRequests.leaveTypeId, old.leaveTypeId),
            eq(schema.leaveRequests.swapFromDate, old.startsOn),
            eq(schema.leaveRequests.swapOutcome, 'FORFEITED'),
          ),
        );
      await this.setStatus(uow, old, 'APPROVED', 'leave.request.swap_restored', swaps[0]?.startsOn ?? '', reason);
      for (const swap of swaps) await this.mark(uow, swap, 'RESTORED', this.clock.now());
      return { id: requestId, status: 'APPROVED', employment_id: old.employmentId, starts_on: old.startsOn };
    });
  }

  /**
   * กันเลี่ยงกติกาด้วยการยกเลิกเอง: คำขอสลับที่ถึงวันแล้ว (หรือถูกไม่อนุมัติ) และวันเดิมที่กำลังรอผล
   * เฉพาะเจ้าของใบ และเฉพาะประเภทที่เปิดกติกานี้ — คนอื่น/ประเภทอื่นไม่เปลี่ยนอะไร
   */
  async assertOwnerMayCancel(tx: Tx, request: LeaveRequestRow): Promise<void> {
    const type = (await tx.select().from(schema.leaveTypes).where(eq(schema.leaveTypes.id, request.leaveTypeId)).limit(1))[0];
    if (type === undefined || type.forfeitSwapSince === null) return;
    const employment = (
      await tx.select({ timeZone: schema.employments.timeZone }).from(schema.employments).where(eq(schema.employments.id, request.employmentId)).limit(1)
    )[0];
    const timeZone = employment?.timeZone ?? 'Asia/Bangkok';
    const today = LocalDate.fromInstant(this.clock.now(), timeZone).toString();

    if (swapUnderRule(request, type, timeZone)) {
      if (request.status === 'REJECTED' || (request.status === 'SUBMITTED' && request.startsOn <= today)) {
        throw AppError.conflict('this swap can no longer be cancelled');
      }
      return;
    }
    if (request.status !== 'APPROVED') return;
    const swaps = await tx
      .select()
      .from(schema.leaveRequests)
      .where(
        and(
          eq(schema.leaveRequests.employmentId, request.employmentId),
          eq(schema.leaveRequests.leaveTypeId, request.leaveTypeId),
          eq(schema.leaveRequests.swapFromDate, request.startsOn),
          inArray(schema.leaveRequests.status, ['SUBMITTED', 'REJECTED']),
          isNull(schema.leaveRequests.swapOutcome),
          sql`${schema.leaveRequests.startsOn} <= ${today}`,
        ),
      );
    if (swaps.some((swap) => swapUnderRule(swap, type, timeZone))) {
      throw AppError.conflict('this day off is waiting for its swap result');
    }
  }
}
