"use client";

import { useMemo, useState } from "react";
import { ScrollText, X, Users, ListFilter, Building2, SlidersHorizontal } from "lucide-react";
import { AppBarLeadingNode } from "@/modules/report_task/components/shared/app-bar-leading";
import { useIsMobile } from "@/modules/report_task/hooks/use-is-mobile";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/modules/report_task/components/ui/select";
import { Button } from "@/modules/report_task/components/ui/button";
import { Avatar, AvatarFallback } from "@/modules/report_task/components/ui/avatar";
import { EmptyState } from "@/modules/report_task/components/shared/empty-state";
import { StickyFilterBar } from "@/modules/report_task/components/shared/sticky-filter-bar";
import { FilterField, filterFieldTriggerClass } from "@/modules/report_task/components/shared/filter-field";
import { DateRangeSelectField } from "@/modules/report_task/components/shared/date-range-select-field";
import { DaySeparator } from "@/modules/report_task/components/report-feed/report-day-separator";
import { useActivityLogStore } from "@/modules/report_task/store/activity-log-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";
import { useDepartmentStore } from "@/modules/report_task/store/department-store";
import { getUser, getDepartment, users, canManage, isOwner, headedDepartmentIds } from "@/modules/report_task/lib/directory";
import { relativeTime, formatDateTime, groupByDay } from "@/modules/report_task/lib/format";
import { presetRange, type DatePreset } from "@/modules/report_task/lib/date-filter";
import { activityActionMeta } from "@/modules/report_task/lib/activity-meta";
import { SYSTEM_USER_ID } from "@/modules/report_task/store/task-store";
import { ShieldAlert } from "lucide-react";
import { useReportPagesTx } from "@/lib/area-tx/report-pages";

export default function ActivityLogPage() {
  const tx = useReportPagesTx();
  const entries = useActivityLogStore((s) => s.entries);
  const isMobile = useIsMobile();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [userId, setUserId] = useState<string>("all");
  const [departmentId, setDepartmentId] = useState<string>("all");
  const [action, setAction] = useState<string>("all");
  const [preset, setPreset] = useState<DatePreset>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  // directory อ่านรายชื่อจาก store ตรง ๆ — ต้องสมัครรับไว้ ไม่งั้นรายชื่อมาทีหลังแล้วหน้าค้างที่ "เฉพาะหัวหน้าและผู้บริหาร"
  const employees = useEmployeeStore((s) => s.employees);
  const departmentList = useDepartmentStore((s) => s.departments);
  const allowed = canManage(viewingAsUserId);

  // A lead only ever audits "what did my department's people do" — same
  // scope as every other view in the app (dashboard/board/calendar), not
  // company-wide like the owner gets. System (auto-penalty) entries have no
  // actor department to check, so a head never sees those here — safer to
  // hide than to guess which department they belong to.
  const headedDeptIds = useMemo(() => headedDepartmentIds(viewingAsUserId), [viewingAsUserId, departmentList]);
  const scopedEntries = useMemo(() => {
    if (isOwner(viewingAsUserId)) return entries;
    return entries.filter((e) => {
      if (e.userId === SYSTEM_USER_ID) return false;
      // งานส่วนตัว — หัวหน้าแผนกไม่เห็นบรรทัดของงานส่วนตัวที่ตัวเองไม่ได้อยู่ในงาน (Boss เห็นทุกบรรทัดข้างบน)
      if (e.privateTo && !e.privateTo.includes(viewingAsUserId)) return false;
      const dept = getUser(e.userId)?.departmentId;
      return !!dept && headedDeptIds.has(dept);
    });
  }, [entries, viewingAsUserId, headedDeptIds, employees]);

  // Only actions that have actually happened, not every possible one — an
  // empty log shouldn't show a dropdown full of options that filter to nothing.
  const actionOptions = useMemo(() => Array.from(new Set(scopedEntries.map((e) => e.action))), [scopedEntries]);
  const actorOptions = useMemo(() => {
    const ids = new Set(scopedEntries.map((e) => e.userId));
    return users.filter((u) => ids.has(u.id));
  }, [scopedEntries, employees]);

  // A row's department is whoever *did* the thing (their departmentId) —
  // not the task's own department — matches the scope above.
  const departmentOptions = useMemo(() => {
    const ids = new Set(
      scopedEntries
        .map((e) => (e.userId === SYSTEM_USER_ID ? undefined : getUser(e.userId)?.departmentId))
        .filter((id): id is string => !!id)
    );
    return [...ids].map((id) => getDepartment(id)).filter((d): d is NonNullable<typeof d> => !!d);
  }, [scopedEntries, employees, departmentList]);

  const filtered = useMemo(() => {
    const range = presetRange(preset, customFrom, customTo);
    return scopedEntries.filter((e) => {
      if (departmentId !== "all") {
        if (e.userId === SYSTEM_USER_ID) return false;
        if (getUser(e.userId)?.departmentId !== departmentId) return false;
      }
      if (userId !== "all" && e.userId !== userId) return false;
      if (action !== "all" && e.action !== action) return false;
      if (range) {
        const t = new Date(e.createdAt).getTime();
        if (t < range.from.getTime() || t > range.to.getTime()) return false;
      }
      return true;
    });
  }, [scopedEntries, departmentId, userId, action, preset, customFrom, customTo]);

  const hasFilters = departmentId !== "all" || userId !== "all" || action !== "all" || preset !== "all";

  function clearFilters() {
    setDepartmentId("all");
    setUserId("all");
    setAction("all");
    setPreset("all");
    setCustomFrom("");
    setCustomTo("");
  }

  // เรียงใหม่ล่าสุดก่อนเสมอก่อนแบ่งตามวัน — รายการที่รวมเข้ามาจากเครื่องอื่นตอนบันทึกชนกัน (store-merge) ไปต่อท้าย/หัว
  // ของอาร์เรย์ ไม่ตรงลำดับเวลา แล้วกลายเป็นกลุ่มวันเก่าค้างอยู่บนสุด (ผู้ใช้ 8/11/2569: 22/10 อยู่เหนือ "วันนี้")
  const grouped = useMemo(
    () => groupByDay([...filtered].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), (e) => e.createdAt, tx.en),
    [filtered],
  );

  return (
    <div className="flex flex-col gap-4 lg:gap-6 pb-6">
      {/* มือถือ: ปุ่มกรองอยู่บนแถบหัวแทนชื่อหน้า กดแล้วค่อยกางช่องกรอง (ผู้ใช้ 4/11/2569) */}
      {isMobile && allowed && (
        <AppBarLeadingNode
          node={
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                data-testid="activity-filter-toggle"
                onClick={() => setFiltersOpen((v) => !v)}
                className={filterFieldTriggerClass(hasFilters, "!h-9 !w-auto shrink-0")}
              >
                <SlidersHorizontal className="h-4 w-4 shrink-0" />{tx.raw("k1")}</button>
              <span className="truncate text-xs text-[var(--ink-soft)]">{filtered.length}{tx.raw("k2")}</span>
            </div>
          }
        />
      )}
      <div className={isMobile && !filtersOpen ? "hidden" : "contents"}>
      <StickyFilterBar>
        {allowed && (
          <div className="flex flex-wrap items-end gap-2">
            {/* Ordered broadest → narrowest, same inverted-pyramid convention
                as every other filter bar (see date-filter.ts): "เมื่อไหร่"
                narrows the whole list the most, "แผนก" narrows within that,
                "ใคร" narrows within that, "ทำอะไร" narrows within that again. */}
            <DateRangeSelectField
              preset={preset}
              customFrom={customFrom}
              customTo={customTo}
              onPresetChange={setPreset}
              onCustomRangeChange={(from, to) => {
                setCustomFrom(from);
                setCustomTo(to);
              }}
            />

            {/* Same "hide the picker, show a plain label" fallback as the
                Task Board's own department field (task-filters.tsx) when
                there's nothing to actually pick between. */}
            {departmentOptions.length > 1 ? (
              <FilterField label={tx.raw("k3")}>
                <Select value={departmentId} onValueChange={(v) => v && setDepartmentId(v)}>
                  <SelectTrigger className={filterFieldTriggerClass(departmentId !== "all", "min-w-[140px]")}>
                    <Building2 className="h-4 w-4 shrink-0" />
                    <SelectValue>{departmentId === "all" ? tx.raw("k4") : getDepartment(departmentId)?.name ?? tx.raw("k4")}</SelectValue>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <SelectItem value="all">{tx.raw("k4")}</SelectItem>
                    {departmentOptions.map((d) => (
                      <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FilterField>
            ) : departmentOptions.length === 1 ? (
              <FilterField label={tx.raw("k3")}>
                <span className={filterFieldTriggerClass(false, "min-w-[140px] cursor-default")}>
                  <Building2 className="h-4 w-4 shrink-0" />
                  {departmentOptions[0]?.name ?? tx.raw("k5")}
                </span>
              </FilterField>
            ) : null}

            <FilterField label={tx.raw("k6")}>
              <Select value={userId} onValueChange={(v) => v && setUserId(v)}>
                <SelectTrigger className={filterFieldTriggerClass(userId !== "all", "min-w-[150px]")}>
                  <Users className="h-4 w-4 shrink-0" />
                  <SelectValue>{userId === "all" ? tx.raw("k7") : getUser(userId)?.name ?? tx.raw("k7")}</SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectItem value="all">{tx.raw("k7")}</SelectItem>
                  {actorOptions.map((u) => (
                    <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                  ))}
                  {scopedEntries.some((e) => e.userId === SYSTEM_USER_ID) && (
                    <SelectItem value={SYSTEM_USER_ID}>{tx.raw("k8")}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </FilterField>

            <FilterField label={tx.raw("k9")}>
              <Select value={action} onValueChange={(v) => v && setAction(v)}>
                <SelectTrigger className={filterFieldTriggerClass(action !== "all", "min-w-[170px]")}>
                  <ListFilter className="h-4 w-4 shrink-0" />
                  <SelectValue>{action === "all" ? tx.raw("k10") : tx.label(action)}</SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectItem value="all">{tx.raw("k10")}</SelectItem>
                  {actionOptions.map((a) => (
                    <SelectItem key={a} value={a}>{tx.label(a)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FilterField>

            <div className="ml-auto flex items-end gap-2">
              {hasFilters && (
                <Button data-tour="activity-clear-filters" variant="ghost" size="sm" onClick={clearFilters}>
                  <X className="h-3.5 w-3.5" />{tx.raw("k11")}</Button>
              )}
              <span className="text-xs text-[var(--ink-soft)] shrink-0 pb-2">{filtered.length}{tx.raw("k2")}</span>
            </div>
          </div>
        )}
      </StickyFilterBar>
      </div>

      {!allowed ? (
        <EmptyState
          icon={ShieldAlert}
          title={tx.raw("k12")}
          description={tx.raw("k13")}
        />
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-[var(--line)] bg-white overflow-hidden">
          <EmptyState
            icon={ScrollText}
            title={scopedEntries.length === 0 ? tx.raw("k14") : tx.raw("k15")}
            description={scopedEntries.length === 0 ? tx.raw("k16") : undefined}
            className="border-0"
          />
        </div>
      ) : (
        <div className="space-y-5 max-h-[75vh] overflow-y-auto pr-0.5">
          {grouped.map((group) => (
            <div key={group.key} className="space-y-2">
              <DaySeparator label={tx.label(group.label)} />
              <div className="rounded-xl border border-[var(--line)] bg-white divide-y divide-[var(--line)] overflow-hidden">
                {group.items.map((e) => {
                  const isSystem = e.userId === SYSTEM_USER_ID;
                  const user = isSystem ? null : getUser(e.userId);
                  const meta = activityActionMeta(e.action);
                  const Icon = meta.icon;
                  return (
                    <div key={e.id} className="flex items-start gap-3 px-4 py-3 hover:bg-[var(--bg-soft)] transition-colors">
                      {/* Action-type chip first — lets the eye sort rows by
                          "what kind of thing happened" before reading any
                          text, since a long run of same-shaped grey rows is
                          what made this feed hard to scan. */}
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${meta.bgClass} ${meta.colorClass}`}>
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <Avatar className="h-7 w-7 shrink-0 mt-0.5">
                        <AvatarFallback className="text-[9px] bg-[var(--accent)] text-[var(--brand-green-dark)]">
                          {isSystem ? "SYS" : user?.avatar ?? "?"}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">
                          <span className="font-medium">{isSystem ? tx.raw("k8") : user?.name ?? tx.raw("k17")}</span>{" "}
                          <span className="text-[var(--ink-soft)]">{tx.label(e.action)}</span>{" "}
                          <span className="font-medium">{e.target}</span>
                        </p>
                        {e.detail && <p className="text-xs text-[var(--ink-soft)] mt-0.5 truncate" title={e.detail}>{e.detail}</p>}
                      </div>
                      <span className="text-xs text-[var(--ink-soft)] shrink-0 text-right" title={relativeTime(e.createdAt, tx.en)}>
                        {formatDateTime(e.createdAt)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
