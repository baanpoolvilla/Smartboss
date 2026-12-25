"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/modules/report_task/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/modules/report_task/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetFooter,
} from "@/modules/report_task/components/ui/sheet";
import { SelectGroup, SelectLabel, SelectSeparator } from "@/modules/report_task/components/ui/select";
import { getUser, getDepartment, canManage, scopedDepartments, scopedUsers } from "@/modules/report_task/lib/directory";
import { useDashboardFilterStore } from "@/modules/report_task/store/dashboard-filter-store";
import { useDirectoryReady } from "@/modules/report_task/hooks/use-directory-ready";
import { forcedPersonId } from "@/modules/report_task/lib/dashboard-person-scope";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";
import { useDepartmentStore } from "@/modules/report_task/store/department-store";
import {
  FilterField,
  FILTER_FIELD_LABEL_CLASS,
  filterFieldTriggerClass,
  mobileFieldRowTriggerClass,
  MobileFieldIcon,
  MobileFieldValue,
  QuickFilterChip,
} from "@/modules/report_task/components/shared/filter-field";
import { DateRangeSelectField } from "@/modules/report_task/components/shared/date-range-select-field";
import { DatePickerField } from "@/modules/report_task/components/shared/date-picker-field";
import { datePresetGroups, datePresetLabels } from "@/modules/report_task/lib/date-filter";
import { cn } from "@/modules/report_task/lib/utils";
import { AppBarLeadingNode } from "@/modules/report_task/components/shared/app-bar-leading";
import { useIsMobile } from "@/modules/report_task/hooks/use-is-mobile";
import { Building2, Users, User as UserIcon, CalendarDays, SlidersHorizontal, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useLabel } from "@/modules/report_task/lib/use-label";

/**
 * §7.2 — filter order is department → person → time, matching the
 * inverted-pyramid ordering used everywhere else on the Dashboard (widest
 * scope first). Department is never cleared when a person is picked (the
 * old code did that, which broke the hierarchy) — the two combine instead:
 * a department + "ทุกคนในแผนก..." reads as "everyone in that department."
 */
export function DashboardFilters() {
  const tl = useLabel();
  const tx = useTranslations("rt");
  const isMobile = useIsMobile();
  const personId = useDashboardFilterStore((s) => s.personId);
  const departmentId = useDashboardFilterStore((s) => s.departmentId);
  const preset = useDashboardFilterStore((s) => s.preset);
  const customFrom = useDashboardFilterStore((s) => s.customFrom);
  const customTo = useDashboardFilterStore((s) => s.customTo);
  const setPersonId = useDashboardFilterStore((s) => s.setPersonId);
  const setDepartmentId = useDashboardFilterStore((s) => s.setDepartmentId);
  const setPreset = useDashboardFilterStore((s) => s.setPreset);
  const setCustomRange = useDashboardFilterStore((s) => s.setCustomRange);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  // canManage/scopedDepartments/scopedUsers all read `users`/`departments`
  // (lib/directory.ts) through a plain JS Proxy over these two stores, not a
  // reactive selector — subscribing here is what actually makes this
  // component re-render (and canManage/the memos below recompute) once the
  // real employee/department list lands async right after mount, instead of
  // being stuck on whatever the placeholder-record first render saw (same
  // fix as task-filters.tsx's own copy of this exact bug).
  const employeesForFilters = useEmployeeStore((s) => s.employees);
  const departmentsForFilters = useDepartmentStore((s) => s.departments);
  // Org-wide performance data (everyone's tasks/scores) is manager-eyes-only,
  // especially now the score ties to real bonuses — a regular employee can
  // only ever look at their own dashboard, not switch to "everyone" or a
  // specific coworker.
  const canPickPerson = canManage(viewingAsUserId);
  // ก่อนรายชื่อ/แผนกโหลดเสร็จ canManage ตอบ false กับทุกคน — ห้ามตัดสินสิทธิ์จากค่านั้น
  const directoryReady = useDirectoryReady();

  // Offer every real person/department the viewer has rights to, not just
  // whoever already happens to have a task — a freshly-added department with
  // no tasks yet still needs to show its people so a head can start
  // assigning to them. Owner sees the whole company; a department head sees
  // only the department(s) they head (report_task's own headId, separate
  // from core's DepartmentHead — see Phase 0.2 decision in
  // PLAN_role_only_department_heads_2.md, report_task stays on its own
  // identity system for now) — everyone else never reaches this branch at
  // all (gated by canPickPerson below).
  // employeesForFilters/departmentsForFilters aren't read directly in either
  // body — they're read internally by scopedDepartments/scopedUsers via the
  // module-level `users`/`departments` proxy (see the comment above). The
  // lint rule can't see through that, but the deps are real: dropping them
  // reintroduces the department-filter staleness bug.
  const availableDepartments = useMemo(
    () => scopedDepartments(viewingAsUserId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewingAsUserId, employeesForFilters, departmentsForFilters]
  );
  const pickablePeople = useMemo(
    () => scopedUsers(viewingAsUserId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewingAsUserId, employeesForFilters, departmentsForFilters]
  );

  // §7.2 — once a department is picked, the person list narrows to just that
  // department's people, and the "everyone" option's label says how many.
  const peopleInScope = useMemo(
    () => (departmentId === "all" ? pickablePeople : pickablePeople.filter((u) => u.departmentId === departmentId)),
    [pickablePeople, departmentId]
  );
  const allInDeptLabel =
    departmentId === "all" ? tx.raw("k37") : tx("k38", { p0: String(getDepartment(departmentId)?.name ?? ""), p1: String(peopleInScope.length) });

  // The store is global and outlives the identity switcher, so whatever was
  // last picked (a specific coworker, "all") would otherwise carry over to
  // the next identity untouched — a manager seeing a stale "all" is harmless,
  // but a non-head seeing a stale "all"/coworker would leak org-wide data.
  const lastIdentity = useRef(viewingAsUserId);
  useEffect(() => {
    if (!directoryReady) return;
    if (lastIdentity.current !== viewingAsUserId) {
      lastIdentity.current = viewingAsUserId;
      setPersonId(canPickPerson ? "all" : viewingAsUserId);
      setDepartmentId("all");
    }
  }, [directoryReady, viewingAsUserId, canPickPerson, setPersonId, setDepartmentId]);
  // The effect above only catches a *switch* — `lastIdentity` is seeded from
  // `viewingAsUserId` itself, so on the very first mount its guard is always
  // false and never runs. A non-privileged viewer's very first page load
  // therefore left `personId` sitting at the store's own "all" default while
  // this same component's read-only branch below displayed their own name
  // as if it were already locked in — the widget looked scoped, but every
  // dashboard card underneath was still querying company-wide
  // ("user ทั่วไปก็เห็นของทุกคนหมด...ต้องเห็นของใครของมันสิ"). Runs on every
  // render where a restricted viewer's personId isn't already their own id —
  // covers first mount and a stale value left over from before this viewer
  // lost pick rights, without needing a second ref to track "have I forced
  // it yet".
  useEffect(() => {
    const forced = forcedPersonId({ directoryReady, canPickPerson, personId, viewerId: viewingAsUserId });
    if (forced !== null) setPersonId(forced);
  }, [directoryReady, canPickPerson, personId, viewingAsUserId, setPersonId]);

  // §7.2 — switching department while a specific person is selected: if that
  // person isn't in the newly-picked department, fall back to "everyone in
  // this department" instead of silently keeping a now-mismatched person.
  // Department itself is never cleared here — only this effect's job.
  useEffect(() => {
    if (departmentId === "all" || personId === "all") return;
    if (getUser(personId)?.departmentId !== departmentId) setPersonId("all");
  }, [departmentId, personId, setPersonId]);

  const deptActive = departmentId !== "all";
  const personActive = personId !== "all";
  const presetActive = preset !== "all";
  const isFiltered = (canPickPerson && (deptActive || personActive)) || presetActive;
  const activeFilterCount = [canPickPerson && deptActive, canPickPerson && personActive, presetActive].filter(Boolean).length;

  // One-tap shortcuts in the mobile sheet — same real fields as the rows
  // below, just the two most common picks ahead of opening a whole dropdown.
  const quickMineActive = canPickPerson && personId === viewingAsUserId;
  const quickTodayActive = preset === "today";
  const clearFilters = () => {
    if (canPickPerson) {
      setPersonId("all");
      setDepartmentId("all");
    }
    setPreset("all");
  };

  // <640px only — the 3 fields collapse into one button that opens a bottom
  // sheet (same pattern as the Kanban board's TaskFilters), instead of the
  // desktop row's pills wrapping awkwardly onto their own uneven lines.
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  return (
    <>
    <div className="hidden sm:flex flex-wrap items-end gap-2">
      {canPickPerson && (
        <>
          <FilterField label={tx.raw("k39")}>
            <Select value={departmentId} onValueChange={(v) => v && setDepartmentId(v)}>
              <SelectTrigger className={filterFieldTriggerClass(deptActive, "min-w-[130px]")}>
                <Building2 className="h-4 w-4 shrink-0" />
                {/* max-w + truncate — SelectTrigger sizes to its content
                    (w-fit) with no width cap of its own, so a long
                    department name would otherwise stretch the whole pill
                    wide instead of clipping with "…". */}
                <SelectValue placeholder={tx.raw("k40")} className="max-w-[140px] truncate">
                  {departmentId === "all" ? tx.raw("k41") : (getDepartment(departmentId)?.name ?? tx.raw("k42"))}
                </SelectValue>
              </SelectTrigger>
              {/* alignItemWithTrigger off — that mode floats the selected
                  row exactly over the trigger using the trigger's position
                  *at open time*; this bar's height changes (the "ปรับแต่ง"
                  button, active-filter chips) shift the trigger afterward
                  without the floated clone following, leaving it stuck
                  overlapping whatever's now above it. Plain bottom-anchored
                  positioning re-measures every time instead. */}
              <SelectContent alignItemWithTrigger={false}>
                <SelectItem value="all">{tx.raw("k43")}</SelectItem>
                {availableDepartments.map((d) => (
                  <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FilterField>

          <FilterField label={tx.raw("k44")}>
            <Select value={personId} onValueChange={(v) => v && setPersonId(v)}>
              <SelectTrigger className={filterFieldTriggerClass(personActive, "min-w-[150px]")}>
                <Users className="h-4 w-4 shrink-0" />
                {/* max-w + truncate — allInDeptLabel ("ทุกคนในแผนก...(N คน)")
                    can run long once a department has a real name + count,
                    and SelectTrigger's own w-fit sizing has no cap that
                    would otherwise clip it. */}
                <SelectValue placeholder={tx.raw("k45")} className="max-w-[160px] truncate">
                  {personId === "all" ? allInDeptLabel : (getUser(personId)?.name ?? tx.raw("k46"))}
                </SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectItem value="all">{allInDeptLabel}</SelectItem>
                {peopleInScope.map((u) => (
                  <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FilterField>
        </>
      )}
      {!canPickPerson && (
        <div className="flex flex-col gap-1">
          <span className={FILTER_FIELD_LABEL_CLASS}>{tx.raw("k47")}</span>
          <div
            className={filterFieldTriggerClass(false, "min-w-[130px] cursor-default")}
            title={tx.raw("k48")}
          >
            <Users className="h-4 w-4 shrink-0" />
            <span className="max-w-[160px] truncate">{getUser(viewingAsUserId)?.name}</span>
          </div>
        </div>
      )}

      <DateRangeSelectField
        preset={preset}
        customFrom={customFrom}
        customTo={customTo}
        onPresetChange={setPreset}
        onCustomRangeChange={setCustomRange}
      />

      {isFiltered && (
        <Button variant="ghost" size="sm" className="ml-auto h-8 px-2 gap-1 text-[var(--ink-soft)]" onClick={clearFilters} aria-label={tx.raw("k49")}>
          <X className="h-3.5 w-3.5" />{tx.raw("k50")}</Button>
      )}
    </div>

    {/* Plain toolbar, not a card — this used to be a full-width bordered
        block on its own row, which read as a content section in its own
        right (complete with empty space around it) rather than what it
        actually is: a utility control for the KPIs underneath. "ภาพรวม"
        labels that section now that the filter isn't visually claiming the
        space instead; the pill button stays a quiet secondary action next
        to it (no card, no border-radius-2xl frame, no shadow, no chevron —
        it's a button, not a row that opens somewhere). */}
    {isMobile && <AppBarLeadingNode node={(
      <button
        type="button"
        onClick={() => setMobileSheetOpen(true)}
        className={cn(
          "flex items-center gap-1.5 h-9 px-3 rounded-lg border text-sm font-medium transition-colors",
          activeFilterCount > 0
            ? "border-[var(--brand-green-dark)]/30 bg-[color-mix(in_srgb,var(--brand-green)_8%,var(--mix-paper,white))] text-[var(--brand-green-dark)]"
            : "border-[var(--line)] bg-white text-[var(--ink)] hover:bg-[var(--bg-soft)]"
        )}
      >
        <SlidersHorizontal className="h-4 w-4 shrink-0" />
        {activeFilterCount > 0 ? tx("k51", { p0: String(activeFilterCount) }) : tx.raw("k52")}
      </button>
    )} />}

    {/* Chips only for a filter that's actually narrowed something — "all
        departments"/"everyone"/"all time" is the default, not a choice
        worth a chip, so activeFilterCount (which already excludes those)
        is what decides whether this row renders at all. */}
    {activeFilterCount > 0 && (
      <div className="flex sm:hidden flex-wrap items-center gap-2 px-4 -mt-1.5 mb-3">
        {canPickPerson && deptActive && (
          <MobileFilterChip label={getDepartment(departmentId)?.name ?? tx.raw("k53")} onRemove={() => setDepartmentId("all")} />
        )}
        {canPickPerson && personActive && (
          <MobileFilterChip label={getUser(personId)?.name ?? tx.raw("k54")} onRemove={() => setPersonId("all")} />
        )}
        {presetActive && <MobileFilterChip label={tl(datePresetLabels[preset])} onRemove={() => setPreset("all")} />}
      </div>
    )}

    <Sheet open={mobileSheetOpen} onOpenChange={setMobileSheetOpen}>
      <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl">
        {/* pr-11 — clears the Sheet's own absolute close button (top-3
            right-3, size-7), which otherwise sits right on top of
            "ล้างตัวกรอง" since both are right-aligned in this row. */}
        <SheetHeader className="flex-row items-center justify-between gap-2 pb-2 pr-11">
          <SheetTitle>{tx.raw("k55")}</SheetTitle>
          {isFiltered && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-sm font-medium text-[var(--brand-green-dark)] underline-offset-2 hover:underline"
            >{tx.raw("k56")}</button>
          )}
        </SheetHeader>

        {canPickPerson && (
          <div className="px-4">
            <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-faint)]">{tx.raw("k57")}</p>
            <div className="flex gap-2.5 overflow-x-auto pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <QuickFilterChip icon={UserIcon} label={tx.raw("k58")} active={quickMineActive} onClick={() => setPersonId(quickMineActive ? "all" : viewingAsUserId)} />
              <QuickFilterChip icon={CalendarDays} label={tx.raw("k59")} active={quickTodayActive} onClick={() => setPreset(quickTodayActive ? "all" : "today")} />
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2 px-4 pt-4">
          {canPickPerson ? (
            <>
              <Select value={departmentId} onValueChange={(v) => v && setDepartmentId(v)}>
                <SelectTrigger className={mobileFieldRowTriggerClass(deptActive)}>
                  <MobileFieldIcon icon={Building2} active={deptActive} />
                  <span className="text-[13.5px] font-medium text-[var(--ink)]">{tx.raw("k60")}</span>
                  <MobileFieldValue active={deptActive}>
                    {departmentId === "all" ? tx.raw("k61") : (getDepartment(departmentId)?.name ?? tx.raw("k62"))}
                  </MobileFieldValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectItem value="all">{tx.raw("k63")}</SelectItem>
                  {availableDepartments.map((d) => (
                    <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={personId} onValueChange={(v) => v && setPersonId(v)}>
                <SelectTrigger className={mobileFieldRowTriggerClass(personActive)}>
                  <MobileFieldIcon icon={Users} active={personActive} />
                  <span className="text-[13.5px] font-medium text-[var(--ink)]">{tx.raw("k64")}</span>
                  <MobileFieldValue active={personActive}>
                    {personId === "all" ? allInDeptLabel : (getUser(personId)?.name ?? tx.raw("k65"))}
                  </MobileFieldValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectItem value="all">{allInDeptLabel}</SelectItem>
                  {peopleInScope.map((u) => (
                    <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          ) : (
            <div className={cn(mobileFieldRowTriggerClass(false), "cursor-default")}>
              <MobileFieldIcon icon={Users} active={false} />
              <span className="text-[13.5px] font-medium text-[var(--ink)]">{tx.raw("k66")}</span>
              <MobileFieldValue active={false}>{getUser(viewingAsUserId)?.name}</MobileFieldValue>
            </div>
          )}

          <Select value={preset} onValueChange={(v) => v && setPreset(v as typeof preset)}>
            <SelectTrigger className={mobileFieldRowTriggerClass(presetActive)}>
              <MobileFieldIcon icon={CalendarDays} active={presetActive} />
              <span className="text-[13.5px] font-medium text-[var(--ink)]">{tx.raw("k67")}</span>
              <MobileFieldValue active={presetActive}>{tl(datePresetLabels[preset])}</MobileFieldValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {datePresetGroups.map((group, i) => (
                <SelectGroup key={i}>
                  {group.label && <SelectLabel>{tl(group.label)}</SelectLabel>}
                  {group.presets.map((p) => (
                    <SelectItem key={p} value={p}>{tl(datePresetLabels[p])}</SelectItem>
                  ))}
                  {i < datePresetGroups.length - 1 && <SelectSeparator />}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
          {preset === "custom" && (
            <div className="flex items-center gap-2 px-0.5">
              <DatePickerField value={customFrom} onChange={(v) => setCustomRange(v, customTo)} className="h-11 flex-1" />
              <span className="text-[var(--ink-soft)] text-sm">{tx.raw("k68")}</span>
              <DatePickerField value={customTo} onChange={(v) => setCustomRange(customFrom, v)} minDate={customFrom} className="h-11 flex-1" />
            </div>
          )}
        </div>
        <SheetFooter>
          <Button
            className="h-[46px] w-full bg-[var(--brand-green)] hover:bg-[var(--brand-green-dark)] text-[var(--ink)] hover:text-white"
            onClick={() => setMobileSheetOpen(false)}
          >{tx.raw("k69")}</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
    </>
  );
}

/** "ฝ่ายขาย ×" — a picked (non-default) filter value, removable without
 * reopening the sheet. Only ever rendered for a value that's actually
 * narrowed something (see activeFilterCount above each call site). */
function MobileFilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  const tx = useTranslations("rt");
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-white pl-2.5 pr-1.5 py-1 text-xs font-medium text-[var(--ink)]">
      {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={tx("k70", { p0: String(label) })}
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] hover:text-[var(--ink)]"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}
