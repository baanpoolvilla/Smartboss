import { BiometricSyncService } from '../biometric/biometric-sync.service';
import { Inject, Injectable } from '@nestjs/common';
import type {
  Assignment,
  CreateAssignmentInput,
  CreateEmploymentInput,
  CreatePersonInput,
  Employment,
  Person,
} from '@workforce/contracts';
import type { AppConfig } from '@workforce/config';
import type { schema, Tx } from '@workforce/db';
import {
  AppError,
  composeDisplayName,
  DEFAULT_DISPLAY_NAME_FORMAT,
  EffectivePeriod,
  isDisplayNameFormat,
  LocalDate,
  uuidv7,
  type Clock,
  type DataScope,
  type DisplayNameFormat,
} from '@workforce/domain';
import { FieldEncryptionService } from '../infrastructure/crypto/field-encryption';
import { UnitOfWork, type UnitOfWorkContext } from '../infrastructure/unit-of-work';
import { buildPage, fetchLimit, type PageResult } from '../shared/pagination';
import { RequestContextService } from '../shared/request-context';
import { APP_CONFIG, CLOCK } from '../shared/tokens';
import { PeopleRepository, type EmploymentWithPerson } from './people.repository';

type PersonRow = typeof schema.people.$inferSelect;
type EmploymentRow = EmploymentWithPerson;
type AssignmentRow = typeof schema.employmentAssignments.$inferSelect;

@Injectable()
export class PeopleService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repository: PeopleRepository,
    private readonly encryption: FieldEncryptionService,
    private readonly biometric: BiometricSyncService,
    private readonly requestContext: RequestContextService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * รูปแบบชื่อที่แสดงที่บริษัทเลือกไว้ — อ่านครั้งเดียวต่อหนึ่งคำขอ แล้วส่งต่อให้ mapper
   *
   * ค่าในฐานข้อมูลเพี้ยนหรือเป็นค่าที่โค้ดรุ่นนี้ยังไม่รู้จัก → ใช้ค่าตั้งต้น
   * แทนที่จะโยน error กลางคำขอที่แค่ขอดูรายชื่อพนักงาน
   */
  private async nameFormat(tx: Tx): Promise<DisplayNameFormat> {
    const stored = await this.repository.findDisplayNameFormat(tx);
    return isDisplayNameFormat(stored) ? stored : DEFAULT_DISPLAY_NAME_FORMAT;
  }

  // --- people ---

  async createPerson(input: CreatePersonInput): Promise<Person> {
    return this.uow.run(async (uow) => {
      let nationalIdEncrypted: Buffer | null = null;
      let nationalIdHash: Buffer | null = null;

      if (input.national_id !== null) {
        nationalIdHash = this.encryption.blindIndex(input.national_id);
        const duplicate = await this.repository.findPersonByNationalIdHash(uow.tx, nationalIdHash);
        if (duplicate !== undefined) {
          // ไม่บอกว่าซ้ำกับใคร — นั่นคือการเปิดเผยข้อมูลของบุคคลที่สาม
          throw AppError.conflict('a person with this national ID already exists');
        }
        nationalIdEncrypted = this.encryption.encrypt(input.national_id);
      }

      const row = await this.repository.insertPerson(uow.tx, {
        id: uuidv7(),
        tenantId: uow.tenantId,
        firstName: input.first_name,
        lastName: input.last_name,
        preferredName: input.preferred_name,
        email: input.email,
        phone: input.phone,
        dateOfBirth: input.date_of_birth,
        nationalIdEncrypted,
        nationalIdHash,
      });

      await uow.audit({
        action: 'people.person.create',
        resourceType: 'person',
        resourceId: row.id,
        resourceVersion: row.version,
        outcome: 'SUCCESS',
        after: toPersonAudit(row),
      });

      return toPerson(row, await this.nameFormat(uow.tx));
    });
  }

  async getPerson(id: string): Promise<Person> {
    return this.uow.run(async (uow) => {
      const row = await this.repository.findPersonById(uow.tx, id);
      if (row === undefined) throw AppError.notFound('person');
      return toPerson(row, await this.nameFormat(uow.tx));
    });
  }

  async listPeople(query: {
    cursor: string | null;
    limit: number;
    search?: string;
  }): Promise<PageResult<Person>> {
    return this.uow.run(async (uow) => {
      const rows = await this.repository.listPeople(uow.tx, {
        cursor: query.cursor,
        limit: fetchLimit(query.limit),
        ...(query.search === undefined ? {} : { search: query.search }),
      });
      const page = buildPage(rows, query.limit);
      const format = await this.nameFormat(uow.tx);
      return {
        items: page.items.map((row) => toPerson(row, format)),
        next_cursor: page.next_cursor,
      };
    });
  }

  async updatePerson(id: string, input: Partial<CreatePersonInput>): Promise<Person> {
    return this.uow.run(async (uow) => {
      const before = await this.repository.findPersonById(uow.tx, id);
      if (before === undefined) throw AppError.notFound('person');

      const patch: Partial<typeof schema.people.$inferInsert> = {};
      if (input.first_name !== undefined) patch.firstName = input.first_name;
      if (input.last_name !== undefined) patch.lastName = input.last_name;
      if (input.preferred_name !== undefined) patch.preferredName = input.preferred_name;
      if (input.email !== undefined) patch.email = input.email;
      if (input.phone !== undefined) patch.phone = input.phone;
      if (input.date_of_birth !== undefined) patch.dateOfBirth = input.date_of_birth;
      if (input.national_id !== undefined) {
        if (input.national_id === null) {
          patch.nationalIdEncrypted = null;
          patch.nationalIdHash = null;
        } else {
          patch.nationalIdEncrypted = this.encryption.encrypt(input.national_id);
          patch.nationalIdHash = this.encryption.blindIndex(input.national_id);
        }
      }

      if (Object.keys(patch).length === 0) {
        return toPerson(before, await this.nameFormat(uow.tx));
      }

      const after = await this.repository.updatePerson(uow.tx, id, patch);
      if (after === undefined) throw AppError.notFound('person');

      await uow.audit({
        action: 'people.person.update',
        resourceType: 'person',
        resourceId: id,
        resourceVersion: after.version,
        outcome: 'SUCCESS',
        before: toPersonAudit(before),
        after: toPersonAudit(after),
      });

      return toPerson(after, await this.nameFormat(uow.tx));
    });
  }

  /**
   * แก้ชื่อของตัวเอง — หา person จาก employment ของคนที่ล็อกอินอยู่ (ไม่รับ id จาก client)
   * แล้วแก้ผ่าน updatePerson ตัวเดิม (ได้ audit people.person.update เหมือน HR แก้)
   */
  async updateMyName(input: { first_name: string; last_name: string; preferred_name: string }): Promise<Person> {
    const principal = this.requestContext.requirePrincipal();
    if (principal.employmentId === null) throw AppError.notFound('employment');
    const personId = await this.uow.run(async (uow) => {
      const employment = await this.repository.findEmploymentById(uow.tx, principal.employmentId!);
      if (employment === undefined) throw AppError.notFound('employment');
      return employment.person.id;
    });
    return this.updatePerson(personId, {
      first_name: input.first_name,
      last_name: input.last_name,
      preferred_name: input.preferred_name,
    });
  }

  // --- employments ---

  async createEmployment(input: CreateEmploymentInput): Promise<Employment> {
    return this.uow.run(async (uow) => {
      const person = await this.repository.findPersonById(uow.tx, input.person_id);
      if (person === undefined) throw AppError.notFound('person');

      const row = await this.repository.insertEmployment(uow.tx, {
        id: uuidv7(),
        tenantId: uow.tenantId,
        companyId: input.company_id,
        personId: input.person_id,
        employeeCode: input.employee_code,
        employmentType: input.employment_type,
        hiredOn: input.hired_on,
        status: 'ACTIVE',
        primarySiteId: input.primary_site_id,
        timeZone: input.time_zone,
      });

      await uow.audit({
        action: 'people.employment.create',
        resourceType: 'employment',
        resourceId: row.id,
        resourceVersion: row.version,
        outcome: 'SUCCESS',
        companyId: row.companyId,
        after: toEmploymentAudit(row),
      });

      await uow.publish({
        aggregateType: 'employment',
        aggregateId: row.id,
        eventType: 'people.employment.created',
        payload: { employment_id: row.id, company_id: row.companyId, hired_on: row.hiredOn },
      });

      return toEmployment({ ...row, person }, await this.nameFormat(uow.tx));
    });
  }

  async getEmployment(id: string): Promise<Employment> {
    return this.uow.run(async (uow) => {
      const row = await this.loadEmploymentInScope(uow, id);
      return toEmployment(row, await this.nameFormat(uow.tx));
    });
  }

  async listEmployments(query: {
    cursor: string | null;
    limit: number;
    companyId?: string;
    status?: string;
    personId?: string;
    asOf?: string;
  }): Promise<PageResult<Employment>> {
    return this.uow.run(async (uow) => {
      const scopeFilter = await this.resolveScopeFilter(uow, query.asOf);

      const rows = await this.repository.listEmployments(uow.tx, {
        cursor: query.cursor,
        limit: fetchLimit(query.limit),
        ...(query.companyId === undefined ? {} : { companyId: query.companyId }),
        ...(query.status === undefined ? {} : { status: query.status }),
        ...(query.personId === undefined ? {} : { personId: query.personId }),
        ...(query.asOf === undefined ? {} : { activeOn: query.asOf }),
        ...(scopeFilter.employmentIds === null ? {} : { employmentIds: scopeFilter.employmentIds }),
        ...(scopeFilter.companyIds === undefined ? {} : { companyIds: scopeFilter.companyIds }),
      });

      const page = buildPage(rows, query.limit);
      const format = await this.nameFormat(uow.tx);
      return {
        items: page.items.map((row) => toEmployment(row, format)),
        next_cursor: page.next_cursor,
      };
    });
  }

  /** แก้ประเภทการจ้าง/วันเริ่มงาน — ไม่แตะอัตราค่าจ้าง (compensation มี pay_basis ของตัวเอง) */
  async updateEmployment(
    id: string,
    input: { employment_type?: string | undefined; hired_on?: string | undefined },
  ): Promise<Employment> {
    return this.uow.run(async (uow) => {
      const before = await this.loadEmploymentInScope(uow, id);
      const employmentType = input.employment_type ?? before.employmentType;
      const hiredOn = input.hired_on ?? before.hiredOn;
      if (before.employmentType === employmentType && before.hiredOn === hiredOn) {
        return toEmployment(before, await this.nameFormat(uow.tx));
      }
      if (
        before.terminatedOn !== null &&
        LocalDate.parse(before.terminatedOn).isBefore(LocalDate.parse(hiredOn))
      ) {
        throw AppError.validation('hired_on must not be after terminated_on');
      }
      const after = await this.repository.updateEmployment(uow.tx, id, { employmentType, hiredOn });
      if (after === undefined) throw AppError.notFound('employment');

      await uow.audit({
        action: 'people.employment.update',
        resourceType: 'employment',
        resourceId: id,
        resourceVersion: after.version,
        outcome: 'SUCCESS',
        companyId: after.companyId,
        before: toEmploymentAudit(before),
        after: toEmploymentAudit(after),
      });

      const withPerson = await this.repository.findEmploymentById(uow.tx, id);
      if (withPerson === undefined) throw AppError.notFound('employment');
      return toEmployment(withPerson, await this.nameFormat(uow.tx));
    });
  }

  async terminateEmployment(
    id: string,
    input: { terminated_on: string; reason: string },
  ): Promise<Employment> {
    return this.uow.run(async (uow) => {
      const before = await this.repository.lockEmployment(uow.tx, id);
      if (before === undefined) throw AppError.notFound('employment');

      if (before.status === 'TERMINATED') {
        throw AppError.conflict('employment is already terminated');
      }

      const terminatedOn = LocalDate.parse(input.terminated_on);
      if (terminatedOn.isBefore(LocalDate.parse(before.hiredOn))) {
        throw AppError.validation('terminated_on must not be before hired_on');
      }

      const after = await this.repository.updateEmployment(uow.tx, id, {
        status: 'TERMINATED',
        terminatedOn: input.terminated_on,
      });
      if (after === undefined) throw AppError.notFound('employment');

      await uow.audit({
        action: 'people.employment.terminate',
        resourceType: 'employment',
        resourceId: id,
        resourceVersion: after.version,
        outcome: 'SUCCESS',
        companyId: after.companyId,
        reason: input.reason,
        before: toEmploymentAudit(before),
        after: toEmploymentAudit(after),
      });

      // R1: ระงับสแกนทันที + สั่งลบลายนิ้วมือทุกเครื่อง (ถ้าบริษัทตั้ง auto_delete_on_termination)
      await this.biometric.onEmploymentTerminated(uow, id, input.reason);

      await uow.publish({
        aggregateType: 'employment',
        aggregateId: id,
        eventType: 'people.employment.terminated',
        payload: { employment_id: id, terminated_on: input.terminated_on },
      });

      // อ่านกลับเพื่อเอาข้อมูลบุคคลมาด้วย — lockEmployment คืนเฉพาะแถว employment
      const withPerson = await this.repository.findEmploymentById(uow.tx, id);
      if (withPerson === undefined) throw AppError.notFound('employment');
      return toEmployment(withPerson, await this.nameFormat(uow.tx));
    });
  }

  // --- assignments (effective-dated) ---

  async listAssignments(employmentId: string): Promise<PageResult<Assignment>> {
    return this.uow.run(async (uow) => {
      await this.loadEmploymentInScope(uow, employmentId);
      const rows = await this.repository.listAssignments(uow.tx, employmentId);
      return { items: rows.map(toAssignment), next_cursor: null };
    });
  }

  async createAssignment(
    employmentId: string,
    input: CreateAssignmentInput,
  ): Promise<Assignment> {
    return this.uow.run(async (uow) => {
      // ล็อกก่อนอ่าน/เขียนช่วงเวลา เพื่อให้การตรวจ overlap ไม่โดนแซง (ADR-0012)
      const employment = await this.repository.lockEmployment(uow.tx, employmentId);
      if (employment === undefined) throw AppError.notFound('employment');

      const period = EffectivePeriod.parse(input.effective_from, input.effective_to);
      if (period.from.isBefore(LocalDate.parse(employment.hiredOn))) {
        throw AppError.validation('effective_from must not be before the hire date');
      }

      if (input.supersede_current) {
        const open = await this.repository.findOpenAssignment(uow.tx, employmentId);
        if (open !== undefined) {
          const openPeriod = EffectivePeriod.parse(open.effectiveFrom, null);
          if (!openPeriod.from.isBefore(period.from)) {
            throw AppError.validation(
              'cannot supersede an assignment that starts on or after the new effective_from',
            );
          }
          await this.repository.closeAssignment(
            uow.tx,
            open.id,
            openPeriod.closeBefore(period.from).to?.toString() as string,
          );
        }
      }

      const row = await this.repository.insertAssignment(uow.tx, {
        id: uuidv7(),
        tenantId: uow.tenantId,
        employmentId,
        orgUnitId: input.org_unit_id,
        positionId: input.position_id,
        managerEmploymentId: input.manager_employment_id,
        siteId: input.site_id,
        effectiveFrom: input.effective_from,
        effectiveTo: input.effective_to,
      });

      await uow.audit({
        action: 'people.assignment.create',
        resourceType: 'employment_assignment',
        resourceId: row.id,
        resourceVersion: row.version,
        outcome: 'SUCCESS',
        companyId: employment.companyId,
        after: toAssignmentAudit(row),
      });

      return toAssignment(row);
    });
  }

  // --- scope helpers ---

  /**
   * แปลง permission scope เป็นขอบเขตของ employment ที่ผู้เรียกเห็นได้
   * `employmentIds: null` = ไม่จำกัดตามรายชื่อ (อาจยังถูกจำกัดด้วย companyIds ต่อ)
   */
  private async resolveScopeFilter(
    uow: UnitOfWorkContext,
    asOf: string | undefined,
  ): Promise<{ employmentIds: string[] | null; companyIds?: string[] }> {
    const principal = this.requestContext.requirePrincipal();
    const scope: DataScope | undefined = principal.scopes['workforce.attendance.read'];

    // ผู้ที่มีสิทธิ์จัดการบุคคลเห็นได้ทั้ง tenant อยู่แล้ว
    if (principal.permissions.has('workforce.people.manage')) return { employmentIds: null };
    if (scope === undefined || scope === 'TENANT' || scope === 'COMPANY') {
      return { employmentIds: null };
    }

    const asOfDate = asOf ?? this.clock.today(this.config.DEFAULT_TIME_ZONE).toString();
    const self = principal.employmentId;
    if (self === null) {
      // บัญชีนี้ไม่มี employment ผูกตัวเอง (เช่นผู้จัดการที่ไม่เคยถูกบันทึกเป็น
      // พนักงานในระบบ) จึงคำนวณ "ทีมของตัวเอง" จากลำดับชั้นพนักงานไม่ได้เลย
      // ใช้ขอบเขตบริษัทที่บทบาทนี้ถูกมอบหมาย (principalRoleAssignments) แทน
      // การคืนว่างเปล่า ไม่งั้นคนที่ถือสิทธิ์ระดับทีม/บริษัทอยู่แล้วจะมองไม่เห็น
      // พนักงานทั้งบริษัทเลยทั้งที่สิทธิ์ไม่ได้ห้าม
      return principal.companyIds.length > 0
        ? { employmentIds: null, companyIds: [...principal.companyIds] }
        : { employmentIds: [] };
    }

    if (scope === 'SELF') return { employmentIds: [self] };

    const managed = await this.repository.listManagedEmploymentIds(uow.tx, self, asOfDate);
    return { employmentIds: [...new Set([self, ...managed])] };
  }

  private async loadEmploymentInScope(
    uow: UnitOfWorkContext,
    id: string,
  ): Promise<EmploymentRow> {
    const row = await this.repository.findEmploymentById(uow.tx, id);
    if (row === undefined) throw AppError.notFound('employment');

    const allowed = await this.resolveScopeFilter(uow, undefined);
    const inScope =
      allowed.employmentIds !== null
        ? allowed.employmentIds.includes(id)
        : (allowed.companyIds?.includes(row.companyId) ?? true);
    // นอก scope ตอบ 404 เหมือนของที่ไม่มี — ไม่ยืนยันว่ามีพนักงานคนนี้อยู่
    if (!inScope) throw AppError.notFound('employment');
    return row;
  }
}

function toPerson(row: PersonRow, format: DisplayNameFormat): Person {
  const displayName = composeDisplayName(row, format);

  return {
    id: row.id,
    first_name: row.firstName,
    last_name: row.lastName,
    preferred_name: row.preferredName,
    display_name: displayName,
    email: row.email,
    phone: row.phone,
    date_of_birth: row.dateOfBirth,
    // เลขบัตรประชาชนไม่เคยออกจาก API ไม่ว่าผู้เรียกจะมีสิทธิ์อะไร (spec §16)
    has_national_id: row.nationalIdEncrypted !== null,
    status: row.status as Person['status'],
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    version: row.version,
  };
}

function toPersonAudit(row: PersonRow): Record<string, unknown> {
  return {
    first_name: row.firstName,
    last_name: row.lastName,
    preferred_name: row.preferredName,
    email: row.email,
    phone: row.phone,
    date_of_birth: row.dateOfBirth,
    national_id_present: row.nationalIdEncrypted !== null,
    status: row.status,
  };
}

function toEmployment(row: EmploymentRow, format: DisplayNameFormat): Employment {
  return {
    id: row.id,
    company_id: row.companyId,
    person_id: row.personId,
    employee_code: row.employeeCode,
    // รูปแบบชื่อเป็นค่าตั้งของบริษัท (migration 0016) — ประกอบที่เดียวกับ person
    display_name: composeDisplayName(row.person, format),
    full_name: `${row.person.firstName} ${row.person.lastName}`.trim(),
    employment_type: row.employmentType as Employment['employment_type'],
    hired_on: row.hiredOn,
    terminated_on: row.terminatedOn,
    status: row.status as Employment['status'],
    primary_site_id: row.primarySiteId,
    time_zone: row.timeZone,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    version: row.version,
  };
}

function toEmploymentAudit(row: typeof schema.employments.$inferSelect): Record<string, unknown> {
  return {
    employee_code: row.employeeCode,
    employment_type: row.employmentType,
    hired_on: row.hiredOn,
    terminated_on: row.terminatedOn,
    status: row.status,
    primary_site_id: row.primarySiteId,
  };
}

function toAssignment(row: AssignmentRow): Assignment {
  return {
    id: row.id,
    employment_id: row.employmentId,
    org_unit_id: row.orgUnitId,
    position_id: row.positionId,
    manager_employment_id: row.managerEmploymentId,
    site_id: row.siteId,
    effective_from: row.effectiveFrom,
    effective_to: row.effectiveTo,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    version: row.version,
  };
}

function toAssignmentAudit(row: AssignmentRow): Record<string, unknown> {
  return {
    org_unit_id: row.orgUnitId,
    position_id: row.positionId,
    manager_employment_id: row.managerEmploymentId,
    site_id: row.siteId,
    effective_from: row.effectiveFrom,
    effective_to: row.effectiveTo,
  };
}
