import { HrPage } from "@/modules/hr/components/hr-page";
import { requireOrg } from "@smartboss/auth";
import { callData } from "@/lib/data-api/call";
import { SettingsSubnav } from "@/modules/hr/components/design-kit";
import { HR_PERMS } from "@/modules/hr/permissions";
import {
  wfFetch,
  wfTry,
  type Company,
  type Employment,
  type HolidayBalanceRow,
  type LeaveType,
  type Me,
  type MonthAllowance,
  type Paged,
  type YearlyLeaveBalance,
} from "@/modules/hr/lib/api";
import { Field, NotProvisioned, Pill, SectionCard, inputClass } from "@/modules/hr/components/ui";
import {
  createLeaveTypeAction,
  renameLeaveTypeAction,
  seedLeaveTypesAction,
  setHolidayModeAction,
  setHolidayValidMonthsAction,
  setLeaveTypeMonthlyQuotaAction,
  setYearlyEntitlementModeAction,
  setLeaveTypeApprovalNoticeAction,
  setForfeitSwapAction,
} from "../../actions";
import { HolidayAllowances } from "./holiday-allowances";
import { YearlyEntitlements } from "./yearly-entitlements";
import { canSeeYearlyEntitlements } from "@/modules/hr/lib/yearly-entitlement-access";
import { HolidayModeForm } from "./holiday-mode-form";
import { HolidayBalances } from "./holiday-balances";
import { Button } from "@smartboss/ui/components/button";
import { DeleteLeaveTypeButton, MoveLeftoverEntries } from "./delete-leave-type-button";
import { getAreaTx } from "@/lib/area-tx/server";
import type { AreaTx } from "@/lib/area-tx/core";

const MONTH_NAMES = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

/** "2026-10-01" → "ตุลาคม 2569" */
function monthLabel(tx: AreaTx, iso: string | null | undefined): string | null {
  if (!iso) return null;
  return tx.label(MONTH_NAMES[Number(iso.slice(5, 7)) - 1]) + " " + String(Number(iso.slice(0, 4)) + (tx.en ? 0 : 543));
}

export default async function LeaveTypesSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; month?: string }>;
}) {
  const tx = await getAreaTx("hr-page");
  const sp = await searchParams;
  const year = /^\d{4}$/.test(sp.year ?? "") ? Number(sp.year) : new Date().getFullYear();
  // เดือนของตารางยอดคงเหลือรายคน — ค่าเริ่มต้นคือเดือนนี้ตามเวลาไทย
  const thisMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date()).slice(0, 7);
  const balanceMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? "") ? sp.month! : thisMonth;
  return (
    <HrPage
      title={tx.raw("k171")}
      backHref="/hr/settings"
      permission={HR_PERMS.settingManage}
      load={async () => {
        const companies = await wfFetch<Paged<Company>>("/companies");
        const companyId = companies.items[0]?.id;
        if (companyId === undefined) {
          return <NotProvisioned what={tx.raw("k172")} />;
        }

        const [me, allTypes] = await Promise.all([
          wfFetch<Me>("/me"),
          // รวมประเภทที่ลบแล้ว — ใช้หาตัวที่ยังมีใบค้างอยู่ (ย้ายทีหลังได้ที่ท้ายหน้า)
          wfTry<Paged<LeaveType>>("/leave-types?include_archived=true"),
        ]);
        const leaveTypes = allTypes ? { ...allTypes, items: allTypes.items.filter((t) => !t.archived) } : null;
        // ลบแล้วแต่ยังมีใบเป็นประเภทนี้ = ยังขึ้นเป็นชิปในปฏิทินทีม จนกว่าจะย้ายใบไปประเภทอื่น
        const leftovers = (allTypes?.items ?? []).filter((t) => t.archived && (t.request_count ?? 0) > 0);
        // ประเภทที่นับสิทธิ์จากวันหยุดบริษัท (Holiday) — แต่ละอันมีตารางสิทธิ์รายเดือนให้ HR แก้
        const accruing = (leaveTypes?.items ?? []).filter((t) => t.accrues_from_holidays);
        // ยอดคงเหลือรายคนของประเภทที่สะสม — ชื่อพนักงานจับคู่จากทะเบียน (API คืนแค่ employment_id)
        const session = await requireOrg();
        const workerIds = await callData("workerEmploymentIds");
        const [balances, employments] = accruing[0]
          ? await Promise.all([
              wfTry<{ items: HolidayBalanceRow[] }>(`/leave-types/${accruing[0].id}/holiday-balances?month=${balanceMonth}`),
              wfTry<Paged<Employment>>("/employments"),
            ])
          : [null, null];
        const personOf = new Map((employments?.items ?? []).map((e) => [e.id, e]));
        const allowanceTables = await Promise.all(
          accruing.map(async (t) => ({
            type: t,
            months: (await wfTry<{ items: MonthAllowance[] }>(`/leave-types/${t.id}/month-allowances?year=${year}`))?.items ?? [],
          })),
        );
        const activeChoices = (leaveTypes?.items ?? []).map((o) => ({ id: o.id, name: o.name }));
        // สิทธิ์ลารายคนรายปี (ลาพักร้อน) — จำนวนวันของแต่ละคนเห็นเฉพาะฝ่ายบุคคลและ CEO แม้จะเข้าหน้านี้ได้
        const canSeeYearly = canSeeYearlyEntitlements(session);
        const yearlyTypes = canSeeYearly ? (leaveTypes?.items ?? []).filter((t) => t.yearly_entitlement) : [];
        const yearlyPeople = yearlyTypes.length > 0 ? (employments ?? (await wfTry<Paged<Employment>>("/employments"))) : null;
        const yearlyPersonOf = new Map((yearlyPeople?.items ?? []).map((e) => [e.id, e]));
        const yearlyTables = await Promise.all(
          yearlyTypes.map(async (t) => ({
            type: t,
            rows: (await wfTry<{ items: YearlyLeaveBalance[] }>(`/leave-types/${t.id}/yearly-entitlements?year=${year}`))?.items ?? [],
          })),
        );

        /*
         * สิทธิ์ของ workforce ไม่ใช่ชุดเดียวกับของ Smartboss — คนที่เข้าหน้านี้ได้
         * อาจยังแก้ประเภทการลาไม่ได้ ซ่อนฟอร์มดีกว่าปล่อยให้กดแล้วโดน 403
         */
        const canManage = me.permissions.includes("workforce.scheduling.manage");

        return (
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <SettingsSubnav active="/hr/settings/leave-types" />
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              {!canManage ? (
                <SectionCard title={tx.raw("k171")}>
                  <p className="text-sm text-(--ink-soft)">{tx.raw("k173")}</p>
                </SectionCard>
              ) : (
                <SectionCard
                  title={tx.raw("k171")}
                  description={tx.raw("k174")}
                  action={
                    <form action={seedLeaveTypesAction}>
                      <input type="hidden" name="company_id" value={companyId} />
                      <Button type="submit" size="sm" variant="outline">{tx.raw("k175")}</Button>
                    </form>
                  }
                >
                  {(leaveTypes?.items ?? []).length === 0 ? (
                    <p className="mb-3 text-sm text-(--ink-soft)">{tx.raw("k176")}</p>
                  ) : (
                    <div className="mb-3 flex flex-col gap-1.5">
                      {(leaveTypes?.items ?? []).map((t) => (
                        <div key={t.id} className="flex flex-wrap items-center gap-1.5">
                          {/* ป้ายบอก "แบบ" ของประเภทเป็นคำเดียวกับตัวเลือกตอนสร้าง — คนอ่านไม่ต้องแปลเองจากคำว่า
                              สิทธิ์/อนุมัติ/ส่งรายงาน ว่ามันคือวันหยุดหรือการลา */}
                          <Pill tone={t.auto_approve ? "var(--app-strong)" : "var(--tone-ok)"}>
                            {t.name}
                            {t.accrues_from_holidays
                              ? tx("k177", { p0: String(t.holiday_valid_months ?? 3) })
                              : !t.auto_approve
                                ? t.yearly_entitlement
                                  ? tx.raw("k178")
                                  : tx.raw("k179")
                                : t.requires_reports
                                  ? tx.raw("k180")
                                  : tx("k183", { p0: String(t.monthly_quota_days > 0 ? tx("k181", { p0: String(t.monthly_quota_days) }) : tx.raw("k182")) })}
                          </Pill>
                          {/* แก้คำสะกดผิดในชื่อจริงได้ตรงนี้ — ค่าอื่น ๆ (โควตา,
                              ต้องอนุมัติหรือไม่) ยังตั้งได้ครั้งเดียวตอนสร้างเท่านั้น */}
                          <form action={renameLeaveTypeAction} className="flex items-center gap-1">
                            <input type="hidden" name="leave_type_id" value={t.id} />
                            <input
                              name="name"
                              defaultValue={t.name}
                              className={`${inputClass} h-7 w-40 text-xs`}
                              aria-label={tx("k184", { p0: String(t.name) })}
                            />
                            <Button type="submit" size="sm" variant="outline" className="h-7 px-2 text-xs">{tx.raw("k185")}</Button>
                          </form>
                          {/* วัน/เดือน ของประเภท — จำนวนที่ทุกคนได้ในเดือนที่ไม่ได้แก้รายคน (แก้รายคนที่หน้าพนักงาน)
                              Holiday แบบสะสมไม่ใช้ช่องนี้ (นับจากวันหยุดบริษัท) */}
                          {!t.accrues_from_holidays && (
                            <form action={setLeaveTypeMonthlyQuotaAction} className="flex items-center gap-1">
                              <input type="hidden" name="leave_type_id" value={t.id} />
                              <input
                                type="number"
                                name="monthly_quota_days"
                                min={0}
                                max={31}
                                step={1}
                                required
                                defaultValue={t.monthly_quota_days}
                                className={`${inputClass} h-7 w-16 text-xs`}
                                aria-label={tx("k186", { p0: String(t.name) })}
                                title={tx.raw("k187")}
                              />
                              <Button type="submit" size="sm" variant="outline" className="h-7 px-2 text-xs">{tx.raw("k188")}</Button>
                            </form>
                          )}
                          {/* ลงกระชั้นชิดต้องรออนุมัติ — เฉพาะวันหยุดตามสิทธิ์ (อนุมัติอัตโนมัติ) · ผู้ใช้ 8/11/2569
                              ลงล่วงหน้าตามปกติยังอนุมัติทันที · ผู้อนุมัติได้แจ้งเตือนแบบเดียวกับคำขอสลับวัน */}
                          {t.auto_approve && (
                            <form action={setLeaveTypeApprovalNoticeAction} className="flex items-center gap-1">
                              <input type="hidden" name="leave_type_id" value={t.id} />
                              <select
                                name="days"
                                defaultValue={String(t.approval_notice_days ?? 0)}
                                className={`${inputClass} h-7 w-auto text-xs`}
                                aria-label={tx("k189", { p0: String(t.name) })}
                                title={tx.raw("k190")}
                              >
                                <option value="0">{tx.raw("k191")}</option>
                                <option value="1">{tx.raw("k192")}</option>
                                <option value="2">{tx.raw("k193")}</option>
                                <option value="3">{tx.raw("k194")}</option>
                              </select>
                              <Button type="submit" size="sm" variant="outline" className="h-7 px-2 text-xs">{tx.raw("k153")}</Button>
                            </form>
                          )}
                          {/* สลับวันไม่อนุมัติแล้วไม่มาทำงาน = เสียวันเดิม — เฉพาะ Day-Off ปิดเป็นค่าเริ่มต้น (ผู้ใช้ 3/12/2569) */}
                          {t.auto_approve && !t.requires_reports && !t.accrues_from_holidays && (
                            <form action={setForfeitSwapAction}>
                              <input type="hidden" name="leave_type_id" value={t.id} />
                              <input type="hidden" name="enabled" value={t.forfeit_swap_since ? "0" : "1"} />
                              <Button
                                type="submit"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                data-testid="forfeit-swap-toggle"
                                title={tx.raw("k195")}
                              >
                                {t.forfeit_swap_since ? tx.raw("k196") : tx.raw("k197")}
                              </Button>
                            </form>
                          )}
                          {/* สิทธิ์รายคนรายปี — เฉพาะการลาที่ต้องอนุมัติ (Day-Off/Holiday มีตัวคุมของมันเอง) */}
                          {canSeeYearly && !t.auto_approve && !t.accrues_from_holidays && (
                            <form action={setYearlyEntitlementModeAction}>
                              <input type="hidden" name="leave_type_id" value={t.id} />
                              <input type="hidden" name="enabled" value={t.yearly_entitlement ? "0" : "1"} />
                              <Button
                                type="submit"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                title={t.yearly_entitlement ? tx.raw("k198") : tx.raw("k199")}
                              >
                                {t.yearly_entitlement ? tx.raw("k200") : tx.raw("k201")}
                              </Button>
                            </form>
                          )}
                          <DeleteLeaveTypeButton
                            id={t.id}
                            name={t.name}
                            others={(leaveTypes?.items ?? []).filter((o) => o.id !== t.id).map((o) => ({ id: o.id, name: o.name }))}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                  {leftovers.length > 0 && activeChoices.length > 0 && (
                    <div className="mb-3 flex flex-col gap-1.5 rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 py-2">
                      <p className="text-xs font-semibold text-(--ink)">{tx.raw("k202")}</p>
                      <p className="text-xs text-(--ink-soft)">{tx.raw("k203")}</p>
                      {leftovers.map((t) => (
                        <MoveLeftoverEntries key={t.id} id={t.id} name={t.name} count={t.request_count ?? 0} others={activeChoices} />
                      ))}
                    </div>
                  )}
                  <form
                    action={createLeaveTypeAction}
                    className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                  >
                    <input type="hidden" name="company_id" value={companyId} />
                    <Field label={tx.raw("k204")}>
                      <input
                        name="name"
                        required
                        maxLength={120}
                        placeholder={tx.raw("k205")}
                        className={inputClass}
                      />
                    </Field>
                    <Field label={tx.raw("k206")} hint={tx.raw("k207")}>
                      <input
                        type="number"
                        name="monthly_quota_days"
                        min={0}
                        max={31}
                        defaultValue={0}
                        className={inputClass}
                      />
                    </Field>
                    {/*
                      เลือก "แบบ" เป็นคำที่คนใช้จริง แทนช่องติ๊กสองช่อง (เป็นสิทธิ์ / ยังต้องส่งรายงาน) ที่ต้องรู้เองว่า
                      ติ๊กแบบไหนถึงได้วันหยุดที่แก้จำนวนวันรายคนได้ — บริษัทที่เพิ่งเริ่มใช้อ่านแล้วเลือกถูกเลย
                    */}
                    <fieldset className="flex flex-col gap-1.5 text-sm sm:col-span-3">
                      <legend className="mb-1 text-xs font-medium text-(--ink-soft)">{tx.raw("k208")}</legend>
                      <label className="flex items-start gap-2 rounded-(--radius) border border-(--line) px-3 py-2">
                        <input type="radio" name="kind" value="dayoff" defaultChecked className="mt-0.5 h-4 w-4" />
                        <span>
                          <span className="font-semibold text-(--ink)">{tx.raw("k209")}</span>{" "}
                          <span className="text-(--ink-soft)">{tx.raw("k210")}</span>
                          <span className="block text-xs text-(--ink-soft)">{tx.raw("k211")}</span>
                        </span>
                      </label>
                      <label className="flex items-start gap-2 rounded-(--radius) border border-(--line) px-3 py-2">
                        <input type="radio" name="kind" value="leave" className="mt-0.5 h-4 w-4" />
                        <span>
                          <span className="font-semibold text-(--ink)">{tx.raw("k212")}</span>{" "}
                          <span className="text-(--ink-soft)">{tx.raw("k213")}</span>
                          <span className="block text-xs text-(--ink-soft)">{tx.raw("k214")}</span>
                        </span>
                      </label>
                      <label className="flex items-start gap-2 rounded-(--radius) border border-(--line) px-3 py-2">
                        <input type="radio" name="kind" value="remote" className="mt-0.5 h-4 w-4" />
                        <span>
                          <span className="font-semibold text-(--ink)">{tx.raw("k215")}</span>{" "}
                          <span className="text-(--ink-soft)">{tx.raw("k216")}</span>
                          <span className="block text-xs text-(--ink-soft)">{tx.raw("k217")}</span>
                        </span>
                      </label>
                    </fieldset>
                    <div className="flex items-end gap-2">
                      <select name="paid" defaultValue="1" className={inputClass}>
                        <option value="1">{tx.raw("k218")}</option>
                        <option value="0">{tx.raw("k219")}</option>
                      </select>
                      <Button type="submit">{tx.raw("k220")}</Button>
                    </div>
                  </form>
                  <div className="mt-3 rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 py-2 text-xs text-(--ink-soft)">
                    <p className="font-semibold text-(--ink)">{tx.raw("k221")}</p>
                    <p>
                      1. <strong>{tx.raw("k222")}</strong>{tx.raw("k223")}</p>
                    <p>
                      2. <strong>{tx.raw("k224")}</strong>{tx.raw("k225")}</p>
                  </div>
                </SectionCard>
              )}
              {yearlyTables.map(({ type, rows }) => (
                <YearlyEntitlements
                  key={type.id}
                  leaveTypeId={type.id}
                  leaveTypeName={type.name}
                  year={year}
                  // คนงานรายวัน (WORKER) ไม่มีวันลาพักร้อน — ผู้ดูแลลงวันหยุดให้ที่โมดูลคนงานรายวัน
                  rows={rows
                    .filter((r) => r.employment_id && !workerIds.has(r.employment_id) && yearlyPersonOf.has(r.employment_id))
                    .map((r) => {
                      const person = yearlyPersonOf.get(r.employment_id!);
                      return {
                        employmentId: r.employment_id!,
                        name: person?.display_name || person?.full_name || tx.raw("k226"),
                        code: person?.employee_code ?? "",
                        entitled: r.entitled_days,
                        used: r.used_days,
                        pending: r.pending_days,
                        available: r.available_days,
                      };
                    })}
                />
              ))}
              {canManage && activeChoices.length > 0 && (
                <HolidayModeForm
                  action={setHolidayModeAction}
                  types={activeChoices}
                  currentId={accruing[0]?.id ?? null}
                  startsLabel={monthLabel(tx, accruing[0]?.accrual_starts_on)}
                  validMonths={accruing[0]?.holiday_valid_months ?? 3}
                  yearCarryMonths={accruing[0]?.holiday_year_carry_months ?? null}
                  validMonthsAction={setHolidayValidMonthsAction}
                />
              )}
              {canManage &&
                allowanceTables.map(({ type, months }) => (
                  <HolidayAllowances key={type.id} companyId={companyId} leaveTypeId={type.id} leaveTypeName={type.name} year={year} months={months} validMonths={type.holiday_valid_months ?? 3} yearCarryMonths={type.holiday_year_carry_months ?? null} />
                ))}
              {canManage && accruing[0] && balances && (
                <HolidayBalances
                  leaveTypeId={accruing[0].id}
                  leaveTypeName={accruing[0].name}
                  month={balanceMonth}
                  year={year}
                  // คนงานรายวัน (WORKER) ไม่มีวัน Holiday — ไม่แสดงในตารางนี้ (วันหยุดคนงานผู้ดูแลลงให้ที่โมดูลคนงานรายวัน)
                  rows={balances.items.filter((b) => !workerIds.has(b.employment_id)).map((b) => ({
                    ...b,
                    name: personOf.get(b.employment_id)?.display_name || personOf.get(b.employment_id)?.full_name || tx.raw("k226"),
                    code: personOf.get(b.employment_id)?.employee_code ?? "",
                  }))}
                />
              )}
            </div>
          </div>
        );
      }}
    />
  );
}
