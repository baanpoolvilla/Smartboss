import { Injectable } from '@nestjs/common';
import { schema, type Tx } from '@workforce/db';
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { capturedOnLocalDates } from './local-date';

/**
 * ตัดการลงเวลาที่ HR กด "ไม่นับรายการนี้" (ผลตรวจ REJECTED ใน mobile_risk_assessments) ออกจากกระดาน/
 * Timeline — ตัวคิดชั่วโมงไม่นับแล้ว (attendance.service collectPunches) ถ้ากระดานยังโชว์ เวลาเข้า/สาย
 * บนหน้าการลงเวลากับกล่องเวลาของพนักงานจะไม่ตรงกับผลที่ใช้คิดเงิน/คะแนน
 */
function notRejectedByHr(): SQL {
  return sql`not exists (
    select 1 from ${schema.mobileRiskAssessments} ra
    where ra.raw_time_event_id = ${schema.rawTimeEvents.id} and ra.review_outcome = 'REJECTED'
  ) and not exists (
    select 1 from ${schema.timeEventAdjustments} adj
    where adj.target_event_id = ${schema.rawTimeEvents.id}
      and adj.adjustment_type = 'IGNORE_EVENT' and adj.status = 'APPROVED'
  )`;
  // ↑ คำขอแก้เวลาที่อนุมัติแล้วแบบ "ไม่นับรายการนี้" (IGNORE_EVENT) — ผลลงเวลาไม่นับอยู่แล้ว
  // (collectPunches) แต่กระดาน/Timeline ยังนับ ⇒ สแกนที่ไม่นับไปโผล่เป็น "ออก" (16 พ.ย. GL-023)
}

@Injectable()
export class AttendanceRepository {
  /**
   * การลงเวลาของวันหนึ่ง **ทีละครั้ง ไม่รวบ** — สำหรับหน้า Timeline
   *
   * ต่างจาก listBoardScans ที่ยุบเหลือคนละแถว (เข้าครั้งแรก/ออกครั้งสุดท้าย)
   * ตรงที่หน้านี้ต้องเห็นทุกครั้งที่แตะเครื่องจริง ๆ เรียงตามเวลา พร้อมบอกว่า
   * ครั้งนั้นเป็นเข้า/ออก/พัก และลงผ่านช่องทางไหน (เครื่องสแกน/มือถือ/เว็บ)
   * ซึ่งเป็นข้อมูลที่การรวบทำให้หายไปหมด
   */
  async listDayTimeEvents(
    tx: Tx,
    workDate: string,
  ): Promise<
    {
      id: string;
      employmentId: string;
      companyId: string;
      displayName: string;
      employeeCode: string;
      capturedAt: string;
      timeZone: string;
      eventIntent: string;
      sourceType: string;
    }[]
  > {
    const rows = await tx
      .select({
        id: schema.rawTimeEvents.id,
        employmentId: schema.rawTimeEvents.employmentId,
        companyId: schema.rawTimeEvents.companyId,
        capturedAt: schema.rawTimeEvents.capturedAt,
        timeZone: schema.rawTimeEvents.timeZone,
        eventIntent: schema.rawTimeEvents.eventIntent,
        sourceType: schema.rawTimeEvents.sourceType,
        employeeCode: schema.employments.employeeCode,
        firstName: schema.people.firstName,
        lastName: schema.people.lastName,
        preferredName: schema.people.preferredName,
      })
      .from(schema.rawTimeEvents)
      .innerJoin(
        schema.employments,
        eq(schema.employments.id, schema.rawTimeEvents.employmentId),
      )
      .innerJoin(schema.people, eq(schema.people.id, schema.employments.personId))
      .where(
        and(
          capturedOnLocalDates(workDate, workDate),
          sql`${schema.rawTimeEvents.employmentId} is not null`,
          // แถวที่ถูกกักไว้ยังไม่ผ่านการตรวจ ไม่ควรโผล่บนกระดานที่ทุกคนเห็น
          eq(schema.rawTimeEvents.status, 'ACCEPTED'),
          notRejectedByHr(),
        ),
      )
      // ใหม่สุดอยู่บน — คนเปิดดูอยากรู้ว่า "เมื่อกี้ใครเพิ่งตอก" ก่อนเรื่องเช้านี้
      .orderBy(desc(schema.rawTimeEvents.capturedAt));

    return rows.map((row) => {
      const preferred = (row.preferredName ?? '').trim();
      return {
        id: row.id,
        employmentId: row.employmentId!,
        companyId: row.companyId,
        displayName:
          preferred === '' ? `${row.firstName} ${row.lastName ?? ''}`.trim() : preferred,
        employeeCode: row.employeeCode,
        capturedAt: new Date(row.capturedAt).toISOString(),
        timeZone: row.timeZone,
        eventIntent: row.eventIntent,
        sourceType: row.sourceType,
      };
    });
  }

  /** นโยบายที่มีผล ณ วันที่ระบุ — point-in-time เสมอ (ADR-0012) */
  /**
   * การสแกนของวันหนึ่ง สรุปเป็นคนละแถว — ครั้งแรก/ครั้งล่าสุด/จำนวนครั้ง
   *
   * คนหนึ่งคนสแกนหลายครั้งต่อวัน (เข้า/ออก/พัก) กระดานต้องการแถวเดียวต่อคน
   * จึงรวบที่ฐานข้อมูลแทนดึงมาทั้งหมดแล้วยุบในแอป
   *
   * เอาเฉพาะแถวที่จับคู่กับพนักงานได้ — slot ที่ยังไม่ผูกกับใครไม่มีประโยชน์
   * กับกระดานทีม (ผู้ดูแลดูได้จากรายการสแกนดิบ)
   */
  async listBoardScans(
    tx: Tx,
    workDate: string,
  ): Promise<
    {
      employmentId: string;
      companyId: string;
      timeZone: string;
      displayName: string;
      employeeCode: string;
      firstAt: string;
      lastAt: string;
      scanCount: number;
    }[]
  > {
    const rows = await tx
      .select({
        employmentId: schema.rawTimeEvents.employmentId,
        companyId: schema.rawTimeEvents.companyId,
        timeZone: schema.rawTimeEvents.timeZone,
        employeeCode: schema.employments.employeeCode,
        firstName: schema.people.firstName,
        lastName: schema.people.lastName,
        preferredName: schema.people.preferredName,
        firstAt: sql<string>`min(${schema.rawTimeEvents.capturedAt})`,
        lastAt: sql<string>`max(${schema.rawTimeEvents.capturedAt})`,
        scanCount: sql<number>`count(*)::int`,
      })
      .from(schema.rawTimeEvents)
      .innerJoin(
        schema.employments,
        eq(schema.employments.id, schema.rawTimeEvents.employmentId),
      )
      .innerJoin(schema.people, eq(schema.people.id, schema.employments.personId))
      .where(
        and(
          capturedOnLocalDates(workDate, workDate),
          sql`${schema.rawTimeEvents.employmentId} is not null`,
          notRejectedByHr(),
        ),
      )
      .groupBy(
        schema.rawTimeEvents.employmentId,
        schema.rawTimeEvents.companyId,
        schema.rawTimeEvents.timeZone,
        schema.employments.employeeCode,
        schema.people.firstName,
        schema.people.lastName,
        schema.people.preferredName,
      );

    return rows.map((row) => {
      const preferred = (row.preferredName ?? '').trim();
      return {
        employmentId: row.employmentId!,
        companyId: row.companyId,
        timeZone: row.timeZone,
        displayName:
          preferred === '' ? `${row.firstName} ${row.lastName ?? ''}`.trim() : preferred,
        employeeCode: row.employeeCode,
        firstAt: new Date(row.firstAt).toISOString(),
        lastAt: new Date(row.lastAt).toISOString(),
        scanCount: row.scanCount,
      };
    });
  }

  async resolveWorkPolicy(
    tx: Tx,
    companyId: string,
    asOf: string,
  ): Promise<typeof schema.workPolicies.$inferSelect | undefined> {
    const rows = await tx
      .select()
      .from(schema.workPolicies)
      .where(
        and(
          eq(schema.workPolicies.companyId, companyId),
          sql`${schema.workPolicies.effectiveFrom} <= ${asOf}`,
          or(
            isNull(schema.workPolicies.effectiveTo),
            sql`${schema.workPolicies.effectiveTo} >= ${asOf}`,
          ),
        ),
      )
      .orderBy(desc(schema.workPolicies.effectiveFrom))
      .limit(1);
    return rows[0];
  }

  async findShiftWithBreaks(
    tx: Tx,
    shiftId: string,
  ): Promise<
    | {
        shift: typeof schema.shiftDefinitions.$inferSelect;
        breaks: (typeof schema.shiftBreakRules.$inferSelect)[];
      }
    | undefined
  > {
    const shifts = await tx
      .select()
      .from(schema.shiftDefinitions)
      .where(eq(schema.shiftDefinitions.id, shiftId))
      .limit(1);
    const shift = shifts[0];
    if (shift === undefined) return undefined;

    const breaks = await tx
      .select()
      .from(schema.shiftBreakRules)
      .where(eq(schema.shiftBreakRules.shiftId, shiftId))
      .orderBy(asc(schema.shiftBreakRules.startMinutes));

    return { shift, breaks };
  }

  /**
   * หากะของวันนั้น
   *
   * ลำดับตาม spec §7.1: roster ที่ publish แล้วชนะ recurring pattern
   * roster ที่ยังเป็น draft ต้องไม่มีผล — พนักงานยังไม่เห็นด้วยซ้ำ
   */
  async resolveShiftId(
    tx: Tx,
    employmentId: string,
    workDate: string,
  ): Promise<{ shiftId: string | null; source: 'ROSTER' | 'PATTERN' | 'NONE' }> {
    const assignments = await tx
      .select()
      .from(schema.shiftAssignments)
      .where(
        and(
          eq(schema.shiftAssignments.employmentId, employmentId),
          eq(schema.shiftAssignments.workDate, workDate),
          eq(schema.shiftAssignments.status, 'PUBLISHED'),
        ),
      )
      .limit(1);

    const assignment = assignments[0];
    if (assignment !== undefined) return { shiftId: assignment.shiftId, source: 'ROSTER' };

    const patterns = await tx
      .select()
      .from(schema.recurringWorkPatterns)
      .where(
        and(
          eq(schema.recurringWorkPatterns.employmentId, employmentId),
          sql`${schema.recurringWorkPatterns.effectiveFrom} <= ${workDate}`,
          or(
            isNull(schema.recurringWorkPatterns.effectiveTo),
            sql`${schema.recurringWorkPatterns.effectiveTo} >= ${workDate}`,
          ),
        ),
      )
      .orderBy(desc(schema.recurringWorkPatterns.effectiveFrom))
      .limit(1);

    const pattern = patterns[0];
    if (pattern === undefined) return { shiftId: null, source: 'NONE' };

    const dayOfWeek = new Date(`${workDate}T00:00:00Z`).getUTCDay();
    const byDay = [
      pattern.sundayShiftId,
      pattern.mondayShiftId,
      pattern.tuesdayShiftId,
      pattern.wednesdayShiftId,
      pattern.thursdayShiftId,
      pattern.fridayShiftId,
      pattern.saturdayShiftId,
    ];
    return { shiftId: byDay[dayOfWeek] ?? null, source: 'PATTERN' };
  }

  /**
   * วันหยุดบริษัทของวันนั้น — เฉพาะบริษัทที่ "หยุดตามวัน"
   *
   * บริษัทที่ใช้ Holiday แบบสะสม (มีประเภทลาที่ accrues_from_holidays) พนักงานเลือกวันหยุดเอง
   * วันหยุดบริษัทจึงเป็นแค่ตัวนับสิทธิ์ ไม่ใช่วันหยุดจริง: วันนั้นเป็นวันทำงานปกติ
   * ถ้ายังนับเป็นวันหยุดด้วย คนจะได้ทั้งวันหยุดตรงวัน (หรือ OT วันหยุด) และสิทธิ์ไปหยุดวันอื่นซ้ำสองต่อ
   */
  async findHoliday(
    tx: Tx,
    companyId: string,
    workDate: string,
  ): Promise<typeof schema.holidayDates.$inferSelect | undefined> {
    const floating = await tx
      .select({ id: schema.leaveTypes.id })
      .from(schema.leaveTypes)
      .where(
        and(
          eq(schema.leaveTypes.companyId, companyId),
          eq(schema.leaveTypes.accruesFromHolidays, true),
          isNull(schema.leaveTypes.archivedAt),
        ),
      )
      .limit(1);
    if (floating.length > 0) return undefined;

    const rows = await tx
      .select({ holiday: schema.holidayDates })
      .from(schema.holidayDates)
      .innerJoin(
        schema.holidayCalendars,
        eq(schema.holidayCalendars.id, schema.holidayDates.calendarId),
      )
      .where(
        and(
          eq(schema.holidayCalendars.companyId, companyId),
          eq(schema.holidayDates.holidayDate, workDate),
        ),
      )
      .limit(1);
    return rows[0]?.holiday;
  }

  /**
   * วัน outing ทั้งบริษัท (workforce.outing_days) ที่ครอบคลุมคนนี้ในวันนั้น — คิดเหมือนวันหยุดได้ค่าจ้าง
   *
   * ต่างจาก findHoliday: ใช้ได้ทั้งบริษัทที่หยุดตามวันและบริษัทที่ใช้ Holiday สะสม (outing = หยุดจริงทุกคน
   * ไม่ใช่ตัวนับสิทธิ์) · employment_ids NULL = ทุกคน · ไม่มีแถว = undefined (ผลเหมือนเดิมทุกอย่าง)
   */
  async findOuting(
    tx: Tx,
    employmentId: string,
    workDate: string,
  ): Promise<{ name: string; paid: boolean } | undefined> {
    const rows = await tx
      .select({ name: schema.outingDays.name })
      .from(schema.outingDays)
      .where(
        and(
          sql`${schema.outingDays.startsOn} <= ${workDate}::date`,
          sql`${schema.outingDays.endsOn} >= ${workDate}::date`,
          sql`(${schema.outingDays.employmentIds} IS NULL OR ${employmentId}::uuid = ANY(${schema.outingDays.employmentIds}))`,
        ),
      )
      .limit(1);
    const row = rows[0];
    return row === undefined ? undefined : { name: row.name, paid: true };
  }

  /**
   * raw event ของวันทำงานหนึ่ง
   *
   * ใช้หน้าต่างกว้างกว่าหนึ่งวันเพราะกะข้ามคืน: punch ตอนตี 6 ของวันถัดไป
   * ยังเป็นของ work_date เดิม (spec §7.1)
   */
  async listEventsForWindow(
    tx: Tx,
    employmentId: string,
    from: Date,
    to: Date,
  ): Promise<(typeof schema.rawTimeEvents.$inferSelect)[]> {
    return tx
      .select()
      .from(schema.rawTimeEvents)
      .where(
        and(
          eq(schema.rawTimeEvents.employmentId, employmentId),
          eq(schema.rawTimeEvents.status, 'ACCEPTED'),
          gte(schema.rawTimeEvents.capturedAt, from),
          lte(schema.rawTimeEvents.capturedAt, to),
        ),
      )
      .orderBy(asc(schema.rawTimeEvents.capturedAt));
  }

  /**
   * ผลตรวจหลักฐานลงเวลาจากมือถือของ event เหล่านี้ — raw_time_event_id → APPROVED / REJECTED
   * (ยังไม่ตรวจ = ไม่อยู่ใน map) · ใช้ตัดสินว่า event ที่ "รอตรวจ" นับเป็นเวลาทำงานแล้วหรือยัง
   */
  async listReviewOutcomesForEvents(
    tx: Tx,
    eventIds: readonly string[],
  ): Promise<Map<string, string>> {
    if (eventIds.length === 0) return new Map();
    const rows = await tx
      .select({
        rawTimeEventId: schema.mobileRiskAssessments.rawTimeEventId,
        reviewOutcome: schema.mobileRiskAssessments.reviewOutcome,
      })
      .from(schema.mobileRiskAssessments)
      .where(inArray(schema.mobileRiskAssessments.rawTimeEventId, [...eventIds]));
    const out = new Map<string, string>();
    for (const row of rows) {
      if (row.rawTimeEventId !== null && row.reviewOutcome !== null) {
        out.set(row.rawTimeEventId, row.reviewOutcome);
      }
    }
    return out;
  }

  /**
   * เวลาที่เพิ่มผ่านคำขอแก้เวลาที่อนุมัติแล้ว (ADD_PUNCH) ของวันหนึ่ง ทั้งบริษัท — ให้กระดานลงเวลาเห็นด้วย
   * เดิมกระดานอ่านแค่สแกนดิบ ⇒ คนที่ลืมสแกนออกแล้วแก้เวลาเรียบร้อย ยังขึ้น "ออก --:--"
   * และคนที่ไม่มีสแกนเลยแต่แก้เวลาครบ ยังขึ้น "ขาดงาน" ทั้งที่ผลลงเวลาถูกแล้ว
   */
  async listBoardAdjustmentPunches(
    tx: Tx,
    workDate: string,
  ): Promise<
    {
      employmentId: string;
      companyId: string;
      timeZone: string;
      displayName: string;
      employeeCode: string;
      punchAt: string;
      eventIntent: string | null;
    }[]
  > {
    const rows = await tx
      .select({
        employmentId: schema.timeEventAdjustments.employmentId,
        companyId: schema.timeEventAdjustments.companyId,
        timeZone: schema.employments.timeZone,
        employeeCode: schema.employments.employeeCode,
        firstName: schema.people.firstName,
        lastName: schema.people.lastName,
        preferredName: schema.people.preferredName,
        punchAt: schema.timeEventAdjustments.punchAt,
        eventIntent: schema.timeEventAdjustments.eventIntent,
      })
      .from(schema.timeEventAdjustments)
      .innerJoin(schema.employments, eq(schema.employments.id, schema.timeEventAdjustments.employmentId))
      .innerJoin(schema.people, eq(schema.people.id, schema.employments.personId))
      .where(
        and(
          eq(schema.timeEventAdjustments.workDate, workDate),
          eq(schema.timeEventAdjustments.status, 'APPROVED'),
          eq(schema.timeEventAdjustments.adjustmentType, 'ADD_PUNCH'),
          sql`${schema.timeEventAdjustments.punchAt} is not null`,
        ),
      );

    return rows.map((row) => {
      const preferred = (row.preferredName ?? '').trim();
      return {
        employmentId: row.employmentId,
        companyId: row.companyId,
        timeZone: row.timeZone,
        displayName: preferred === '' ? `${row.firstName} ${row.lastName ?? ''}`.trim() : preferred,
        employeeCode: row.employeeCode,
        punchAt: new Date(row.punchAt!).toISOString(),
        eventIntent: row.eventIntent,
      };
    });
  }

  async listApprovedAdjustments(
    tx: Tx,
    employmentId: string,
    workDate: string,
  ): Promise<(typeof schema.timeEventAdjustments.$inferSelect)[]> {
    return tx
      .select()
      .from(schema.timeEventAdjustments)
      .where(
        and(
          eq(schema.timeEventAdjustments.employmentId, employmentId),
          eq(schema.timeEventAdjustments.workDate, workDate),
          eq(schema.timeEventAdjustments.status, 'APPROVED'),
        ),
      );
  }

  /** ปิด version เดิมก่อนเขียน version ใหม่ — ของเดิมยังอ่านได้ (ADR-0012) */
  async supersedeCurrentResult(
    tx: Tx,
    employmentId: string,
    workDate: string,
  ): Promise<number> {
    const rows = await tx
      .update(schema.attendanceResults)
      .set({ isCurrent: false })
      .where(
        and(
          eq(schema.attendanceResults.employmentId, employmentId),
          eq(schema.attendanceResults.workDate, workDate),
          eq(schema.attendanceResults.isCurrent, true),
        ),
      )
      .returning({ version: schema.attendanceResults.resultVersion });
    return rows[0]?.version ?? 0;
  }

  async insertResult(
    tx: Tx,
    values: typeof schema.attendanceResults.$inferInsert,
  ): Promise<typeof schema.attendanceResults.$inferSelect> {
    const rows = await tx.insert(schema.attendanceResults).values(values).returning();
    return rows[0] as typeof schema.attendanceResults.$inferSelect;
  }

  async insertPunches(
    tx: Tx,
    values: (typeof schema.attendanceResultPunches.$inferInsert)[],
  ): Promise<void> {
    if (values.length === 0) return;
    await tx.insert(schema.attendanceResultPunches).values(values);
  }

  async insertExceptions(
    tx: Tx,
    values: (typeof schema.attendanceExceptions.$inferInsert)[],
  ): Promise<void> {
    if (values.length === 0) return;
    await tx.insert(schema.attendanceExceptions).values(values);
  }

  /** exception ของ version เก่าไม่ควรค้างในคิวหลังคำนวณใหม่ */
  async closeSupersededExceptions(
    tx: Tx,
    employmentId: string,
    workDate: string,
  ): Promise<void> {
    await tx
      .delete(schema.attendanceExceptions)
      .where(
        and(
          eq(schema.attendanceExceptions.employmentId, employmentId),
          eq(schema.attendanceExceptions.workDate, workDate),
          eq(schema.attendanceExceptions.status, 'OPEN'),
        ),
      );
  }

  /** exception ทุกสถานะที่ผูกกับผลลงเวลาหนึ่ง version — ใช้เทียบว่าคำนวณใหม่แล้วมีอะไรเปลี่ยนไหม */
  async listExceptionsOfResult(
    tx: Tx,
    resultId: string,
  ): Promise<{ code: string; blocking: boolean; detail: string }[]> {
    return tx
      .select({
        code: schema.attendanceExceptions.code,
        blocking: schema.attendanceExceptions.blocking,
        detail: schema.attendanceExceptions.detail,
      })
      .from(schema.attendanceExceptions)
      .where(eq(schema.attendanceExceptions.resultId, resultId));
  }

  async findCurrentResult(
    tx: Tx,
    employmentId: string,
    workDate: string,
  ): Promise<typeof schema.attendanceResults.$inferSelect | undefined> {
    const rows = await tx
      .select()
      .from(schema.attendanceResults)
      .where(
        and(
          eq(schema.attendanceResults.employmentId, employmentId),
          eq(schema.attendanceResults.workDate, workDate),
          eq(schema.attendanceResults.isCurrent, true),
        ),
      )
      .limit(1);
    return rows[0];
  }

  async listResults(
    tx: Tx,
    options: { employmentId?: string; companyId?: string; from: string; to: string },
  ): Promise<(typeof schema.attendanceResults.$inferSelect)[]> {
    const conditions: SQL[] = [
      eq(schema.attendanceResults.isCurrent, true),
      sql`${schema.attendanceResults.workDate} >= ${options.from}`,
      sql`${schema.attendanceResults.workDate} <= ${options.to}`,
    ];
    if (options.employmentId !== undefined)
      conditions.push(eq(schema.attendanceResults.employmentId, options.employmentId));
    if (options.companyId !== undefined)
      conditions.push(eq(schema.attendanceResults.companyId, options.companyId));

    return tx
      .select()
      .from(schema.attendanceResults)
      .where(and(...conditions))
      .orderBy(asc(schema.attendanceResults.workDate));
  }

  async listExceptions(
    tx: Tx,
    options: { companyId?: string; employmentId?: string; status?: string; from?: string; to?: string },
  ): Promise<(typeof schema.attendanceExceptions.$inferSelect)[]> {
    const conditions: SQL[] = [];
    if (options.companyId !== undefined)
      conditions.push(eq(schema.attendanceExceptions.companyId, options.companyId));
    if (options.employmentId !== undefined)
      conditions.push(eq(schema.attendanceExceptions.employmentId, options.employmentId));
    if (options.status !== undefined)
      conditions.push(eq(schema.attendanceExceptions.status, options.status));
    if (options.from !== undefined)
      conditions.push(sql`${schema.attendanceExceptions.workDate} >= ${options.from}`);
    if (options.to !== undefined)
      conditions.push(sql`${schema.attendanceExceptions.workDate} <= ${options.to}`);

    return tx
      .select()
      .from(schema.attendanceExceptions)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(schema.attendanceExceptions.workDate))
      .limit(200);
  }

  async findExceptionById(
    tx: Tx,
    id: string,
  ): Promise<typeof schema.attendanceExceptions.$inferSelect | undefined> {
    const rows = await tx
      .select()
      .from(schema.attendanceExceptions)
      .where(eq(schema.attendanceExceptions.id, id))
      .limit(1);
    return rows[0];
  }

  async updateException(
    tx: Tx,
    id: string,
    values: Partial<typeof schema.attendanceExceptions.$inferInsert>,
  ): Promise<void> {
    await tx
      .update(schema.attendanceExceptions)
      .set(values)
      .where(eq(schema.attendanceExceptions.id, id));
  }

  async insertAdjustment(
    tx: Tx,
    values: typeof schema.timeEventAdjustments.$inferInsert,
  ): Promise<typeof schema.timeEventAdjustments.$inferSelect> {
    const rows = await tx.insert(schema.timeEventAdjustments).values(values).returning();
    return rows[0] as typeof schema.timeEventAdjustments.$inferSelect;
  }

  async findAdjustmentById(
    tx: Tx,
    id: string,
  ): Promise<typeof schema.timeEventAdjustments.$inferSelect | undefined> {
    const rows = await tx
      .select()
      .from(schema.timeEventAdjustments)
      .where(eq(schema.timeEventAdjustments.id, id))
      .limit(1);
    return rows[0];
  }

  async updateAdjustment(
    tx: Tx,
    id: string,
    values: Partial<typeof schema.timeEventAdjustments.$inferInsert>,
  ): Promise<typeof schema.timeEventAdjustments.$inferSelect> {
    const rows = await tx
      .update(schema.timeEventAdjustments)
      .set(values)
      .where(eq(schema.timeEventAdjustments.id, id))
      .returning();
    return rows[0] as typeof schema.timeEventAdjustments.$inferSelect;
  }

  /** คำขอแก้เวลาของบริษัทนี้ต้องมีผู้อนุมัติกี่คน (ตั้งรายนิติบุคคล, ดู migration 0015) */
  async findCorrectionApprovalsRequired(tx: Tx, companyId: string): Promise<number> {
    const rows = await tx
      .select({ required: schema.companies.attendanceCorrectionApprovals })
      .from(schema.companies)
      .where(eq(schema.companies.id, companyId))
      .limit(1);
    return rows[0]?.required ?? 1;
  }

  /**
   * รายการคำขอแก้ไขเวลา พร้อมชื่อพนักงานเจ้าของเวลา (join employments+people)
   *
   * ไม่ join principals ที่นี่เพราะ requested_by/approved_by/second_approved_by/
   * rejected_by ชี้ไปคนละคอลัมน์กัน — join 4 รอบในคิวรีเดียวอ่านยากและช้ากว่า
   * ปล่อยให้ service ไล่ resolve ชื่อจาก `findPrincipalDisplayNames` แทน
   */
  async listAdjustments(
    tx: Tx,
    options: {
      companyId?: string;
      employmentId?: string;
      status?: string;
      from?: string;
      to?: string;
    },
  ): Promise<
    (typeof schema.timeEventAdjustments.$inferSelect & {
      employeeCode: string;
      firstName: string;
      lastName: string;
      preferredName: string;
    })[]
  > {
    const conditions: SQL[] = [];
    if (options.companyId !== undefined)
      conditions.push(eq(schema.timeEventAdjustments.companyId, options.companyId));
    if (options.employmentId !== undefined)
      conditions.push(eq(schema.timeEventAdjustments.employmentId, options.employmentId));
    if (options.status !== undefined)
      conditions.push(eq(schema.timeEventAdjustments.status, options.status));
    if (options.from !== undefined)
      conditions.push(sql`${schema.timeEventAdjustments.workDate} >= ${options.from}`);
    if (options.to !== undefined)
      conditions.push(sql`${schema.timeEventAdjustments.workDate} <= ${options.to}`);

    const rows = await tx
      .select({
        adjustment: schema.timeEventAdjustments,
        employeeCode: schema.employments.employeeCode,
        firstName: schema.people.firstName,
        lastName: schema.people.lastName,
        preferredName: schema.people.preferredName,
      })
      .from(schema.timeEventAdjustments)
      .innerJoin(
        schema.employments,
        eq(schema.employments.id, schema.timeEventAdjustments.employmentId),
      )
      .innerJoin(schema.people, eq(schema.people.id, schema.employments.personId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(schema.timeEventAdjustments.createdAt))
      .limit(200);

    return rows.map((row) => ({
      ...row.adjustment,
      employeeCode: row.employeeCode,
      firstName: row.firstName,
      lastName: row.lastName,
      preferredName: row.preferredName,
    }));
  }

  /** ชื่อที่แสดงของ principal หลายคนพร้อมกัน — ใช้แปะชื่อผู้ขอ/ผู้อนุมัติในรายการข้างบน */
  async findPrincipalDisplayNames(
    tx: Tx,
    ids: readonly string[],
  ): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();

    const rows = await tx
      .select({ id: schema.principals.id, displayName: schema.principals.displayName })
      .from(schema.principals)
      .where(inArray(schema.principals.id, unique));

    return new Map(rows.map((row) => [row.id, row.displayName]));
  }
}
