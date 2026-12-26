"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/modules/report_task/components/ui/alert-dialog";
import { Button } from "@/modules/report_task/components/ui/button";
import { Input } from "@/modules/report_task/components/ui/input";
import { Checkbox } from "@/modules/report_task/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/modules/report_task/components/ui/select";
import { useDepartmentStore } from "@/modules/report_task/store/department-store";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useActivityLogStore } from "@/modules/report_task/store/activity-log-store";
import { colorPalette } from "@/modules/report_task/store/event-color-store";
import type { Department, User } from "@/modules/report_task/types";
import { Building2, Check, Crown, Save, Search, Trash2, Users } from "lucide-react";
import { toast } from "sonner";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useReportSharedTx } from "@/lib/area-tx/report-shared";
/**
 * Owner-only: manage the company's real org structure (departments +
 * employees) — company-wide config, lives on the settings page
 * (src/app/settings/page.tsx, "permissions" tab, same owner-only gate as
 * SettingsAccessPanel). This is the data every other page's department
 * dropdowns/pickers, task assignment, and Report-room visibility already
 * read through `@/data/mock`'s `departments`/`users` (a live view over
 * these two stores — see mock.ts) — so an edit here takes effect
 * everywhere else in the app, not just in this panel.
 */
export function DepartmentSettingsPanel() {
  const tx = useReportSharedTx();
  const stored = useDepartmentStore((s) => s.departments);
  const setDepartments = useDepartmentStore((s) => s.setDepartments);
  const employees = useEmployeeStore((s) => s.employees);
  const [draft, setDraft] = useState<Department[]>(stored);
  const [search, setSearch] = useState("");
  const filtered = draft.filter((dep) => dep.name.toLowerCase().includes(search.trim().toLowerCase()));

  function update(id: string, patch: Partial<Omit<Department, "id">>) {
    setDraft((d) => d.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }

  function save() {
    setDepartments(draft);
    toast.success(tx.raw("k200"));
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold flex items-center gap-2">
          <Building2 className="h-4 w-4 text-[var(--ink-soft)]" />{tx.raw("k201")}</h2>
        <p className="text-sm text-[var(--ink-soft)] mt-0.5">{tx.raw("k202")}{" "}
          <Link href="/admin/departments" className="underline">{tx.raw("k203")}</Link>{" "}{tx.raw("k204")}</p>
      </div>

      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--ink-soft)]" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tx.raw("k205")}
          className="pl-8"
        />
      </div>

      <div className="space-y-2">
        {draft.length === 0 && (
          <p className="text-sm text-[var(--ink-soft)] text-center py-4">{tx.raw("k206")}{" "}
            <Link href="/admin/departments" className="underline">{tx.raw("k203")}</Link>
          </p>
        )}
        {draft.length > 0 && filtered.length === 0 && (
          <p className="text-sm text-[var(--ink-soft)] text-center py-4">{tx.raw("k207")}</p>
        )}
        {filtered.map((dep) => {
          const deptEmployees = employees.filter((u) => u.departmentId === dep.id);
          return (
            <div key={dep.id} className="rounded-lg border border-[var(--line)] p-2 space-y-2">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 shrink-0">
                  {colorPalette.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => update(dep.id, { color: c.value })}
                      title={tx.label(c.name)}
                      aria-label={tx("k208", { p0: String(tx.label(c.name)) })}
                      className="h-5 w-5 rounded-full flex items-center justify-center ring-1 ring-black/5 shrink-0"
                      style={{ backgroundColor: c.value }}
                    >
                      {dep.color === c.value && <Check className="h-3 w-3 text-white" />}
                    </button>
                  ))}
                </div>
                <span className="flex-1 text-sm font-medium">{dep.name}</span>
              </div>
              <div className="flex items-center gap-2 pl-1">
                <span className="flex items-center gap-1 text-xs text-[var(--ink-soft)] shrink-0 w-24">
                  <Crown className="h-3 w-3" />{tx.raw("k209")}</span>
                <Select value={dep.headId || undefined} onValueChange={(v) => v && update(dep.id, { headId: v })}>
                  <SelectTrigger className="w-56">
                    <SelectValue>{deptEmployees.find((u) => u.id === dep.headId)?.name ?? tx.raw("k210")}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {deptEmployees.length === 0 ? (
                      <SelectItem value="_none" disabled>{tx.raw("k211")}</SelectItem>
                    ) : (
                      deptEmployees.map((u) => (
                        <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
                <span className="flex items-center gap-1 text-[11px] text-[var(--ink-soft)]">
                  <Users className="h-3 w-3" /> {deptEmployees.length}{tx.raw("k212")}</span>
              </div>
            </div>
          );
        })}
      </div>

      <Button onClick={save}>
        <Save className="h-4 w-4" />{tx.raw("k144")}</Button>
    </div>
  );
}

/** Sibling panel to DepartmentSettingsPanel — same file, same owner-only Settings section. */
export function EmployeeSettingsPanel() {
  const tx = useReportSharedTx();
  const ceo = useCeoTitle();
  const stored = useEmployeeStore((s) => s.employees);
  const setEmployees = useEmployeeStore((s) => s.setEmployees);
  const departments = useDepartmentStore((s) => s.departments);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const [draft, setDraft] = useState<User[]>(stored);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [search, setSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState<string>("all");
  const filtered = draft.filter(
    (u) =>
      (departmentFilter === "all" || u.departmentId === departmentFilter) &&
      u.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  function update(id: string, patch: Partial<Omit<User, "id">>) {
    setDraft((d) => d.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }

  // Checked against committed departments — an employee currently set as a
  // department's head can't be removed until someone else takes over, and
  // the last remaining owner can't be removed at all (the company always
  // needs at least one).
  function blockReason(u: User): string | null {
    if (departments.some((d) => d.headId === u.id)) return tx("k213", { p0: String(u.name) });
    if (u.isOwner && draft.filter((x) => x.isOwner).length <= 1) return tx.raw("k214");
    return null;
  }

  function requestRemove(u: User) {
    const reason = blockReason(u);
    if (reason) {
      toast.error(reason);
      return;
    }
    setDeleteTarget(u);
  }

  function confirmRemove() {
    if (!deleteTarget) return;
    setDraft((d) => d.filter((x) => x.id !== deleteTarget.id));
    setDeleteTarget(null);
  }

  function save() {
    // เทียบก่อนเซฟว่ามีใครเปลี่ยนสถานะ "เจ้าของบริษัท" บ้าง — ค่าอื่น (สี/รูปย่อ)
    // ไม่ log เพราะไม่กระทบสิทธิ์อะไร ส่วนนี้เป็นข้อยกเว้นเดียวที่ควรมีร่องรอย
    for (const u of draft) {
      const before = stored.find((s) => s.id === u.id);
      if (!before || (before.isOwner ?? false) === (u.isOwner ?? false)) continue;
      useActivityLogStore.getState().log({
        userId: viewingAsUserId,
        action: u.isOwner ? "ตั้งเป็นเจ้าของบริษัท" : "ถอดสถานะเจ้าของบริษัท",
        target: u.name,
      });
    }
    setEmployees(draft);
    toast.success(tx.raw("k215"));
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold flex items-center gap-2">
          <Users className="h-4 w-4 text-[var(--ink-soft)]" />{tx.raw("k216")}</h2>
        <p className="text-sm text-[var(--ink-soft)] mt-0.5">{tx.raw("k217")}{" "}
          <Link href="/admin/users" className="underline">{tx.raw("k218")}</Link>
          {" "}{tx.raw("k219")}{ceo}{tx.raw("k220")}</p>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--ink-soft)]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tx.raw("k221")}
            className="pl-8"
          />
        </div>
        <Select value={departmentFilter} onValueChange={(v) => v && setDepartmentFilter(v)}>
          <SelectTrigger className="w-44 shrink-0">
            <SelectValue>{departmentFilter === "all" ? tx.raw("k222") : departments.find((d) => d.id === departmentFilter)?.name ?? tx.raw("k222")}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tx.raw("k222")}</SelectItem>
            {departments.map((d) => (
              <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        {filtered.length === 0 && (
          <p className="text-sm text-[var(--ink-soft)] text-center py-4">{tx.raw("k223")}</p>
        )}
        {filtered.map((u) => (
          <div key={u.id} className="rounded-lg border border-[var(--line)] p-2 space-y-2">
            <div className="flex items-center gap-2">
              <Input
                value={u.avatar}
                onChange={(e) => update(u.id, { avatar: e.target.value.slice(0, 2) })}
                className="w-12 text-center shrink-0"
                title={tx.raw("k224")}
                maxLength={2}
              />
              <Input value={u.name} onChange={(e) => update(u.id, { name: e.target.value })} placeholder={tx.raw("k225")} className="flex-1 min-w-0" />
              <Button variant="ghost" size="icon" onClick={() => requestRemove(u)} aria-label={tx("k226", { p0: String(u.name) })}>
                <Trash2 className="h-4 w-4 text-[var(--ink-soft)]" />
              </Button>
            </div>
            <div className="flex items-center gap-2 pl-1 flex-wrap">
              <Input
                value={u.email}
                onChange={(e) => update(u.id, { email: e.target.value })}
                placeholder={tx.raw("k227")}
                className="w-52"
              />
              <span className="inline-flex items-center rounded-md border border-[var(--line)] bg-[var(--bg-soft)] px-2.5 py-1.5 text-xs text-[var(--ink-soft)]">
                {u.role || tx.raw("k228")}
              </span>
              <span className="inline-flex items-center rounded-md border border-[var(--line)] bg-[var(--bg-soft)] px-2.5 py-1.5 text-xs text-[var(--ink-soft)]">
                {departments.find((d) => d.id === u.departmentId)?.name ?? tx.raw("k229")}
              </span>
              <label className="flex items-center gap-1.5 text-xs text-[var(--ink-soft)] cursor-pointer">
                <Checkbox checked={u.isOwner ?? false} onCheckedChange={(v) => update(u.id, { isOwner: v === true })} />{tx.raw("k230")}</label>
            </div>
          </div>
        ))}
      </div>

      <Button onClick={save}>
        <Save className="h-4 w-4" />{tx.raw("k144")}</Button>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx.raw("k231")}{deleteTarget?.name}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>{tx.raw("k232")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx.raw("k117")}</AlertDialogCancel>
            <AlertDialogAction className="bg-[var(--chart-red)] hover:bg-red-700 text-white" onClick={confirmRemove}>{tx.raw("k233")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
