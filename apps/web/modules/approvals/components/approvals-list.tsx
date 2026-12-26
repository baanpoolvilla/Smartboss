"use client";

import { SlidersHorizontal } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import type { PendingGroup } from "../data/types";
import { filterOptions, filterPending, isFiltering, type PendingFilter } from "../lib/filter";
import { ApprovalRow } from "./approval-row";
import { TaskDueRow } from "./task-due-row";

const card = "rounded-2xl border border-(--line) bg-(--bg)";

/**
 * คิวรออนุมัติ + ตัวกรองชุดเดียว (ประเภท/คน/แผนก) ซ่อนไว้หลังปุ่มเดียว
 * ค่ากรองอยู่ใน URL (?type= ?person= ?dept=) จึงลิงก์จากภาพรวมรายแผนกมาได้ และไม่หายหลังกดอนุมัติ
 */
export function ApprovalsList({ groups }: { groups: PendingGroup[] }) {
  const tx = useOfficeUiTx();
  const params = useSearchParams();
  const filter: PendingFilter = { type: params.get("type") ?? "", person: params.get("person") ?? "", dept: params.get("dept") ?? "" };
  const [open, setOpen] = useState(false);

  // replaceState ไม่ดึงหน้าใหม่จากเซิร์ฟเวอร์ (กรองจากรายการที่มีอยู่แล้ว)
  const set = (patch: Partial<PendingFilter>) => {
    const url = new URL(window.location.href);
    for (const [k, v] of Object.entries({ ...filter, ...patch })) {
      if (v) url.searchParams.set(k, v);
      else url.searchParams.delete(k);
    }
    window.history.replaceState(null, "", url);
  };

  const shown = filterPending(groups, filter);
  const count = (list: PendingGroup[]) => list.reduce((n, g) => n + g.items.length, 0);
  const total = count(groups);
  const active = Object.values(filter).filter(Boolean).length;
  const { people, depts } = filterOptions(groups, tx.raw("filterNone"));
  const types = groups.filter((g) => !g.failed).map((g) => ({ value: g.key, label: tx.label(g.label) }));

  const select = (key: keyof PendingFilter, label: string, options: { value: string; label: string }[]) => (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-(--ink-soft)">
      {label}
      <select
        value={filter[key]}
        onChange={(e) => set({ [key]: e.target.value })}
        className="min-h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-base text-(--ink)"
      >
        <option value="">{tx.raw("filterAll")}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        {filter[key] && !options.some((o) => o.value === filter[key]) && <option value={filter[key]}>{tx.raw("filterNoItem")}</option>}
      </select>
    </label>
  );

  return (
    <div className="flex flex-col gap-6">
      {groups.length === 0 && !isFiltering(filter) && <p className={`${card} p-6 text-sm text-(--ink-soft)`}>{tx.raw("k146")}</p>}
      {(total > 0 || isFiltering(filter)) && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-(--ink-soft)">
              {isFiltering(filter) ? tx("filterShowing", { shown: String(count(shown)), total: String(total) }) : `${tx.raw("k147")}${total}${tx.raw("k148")}`}
            </p>
            <button
              type="button"
              data-testid="approvals-filter"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-(--radius) border px-4 text-sm font-medium ${active ? "border-(--brand-navy) bg-(--brand-navy) text-white" : "border-(--line) bg-(--bg) text-(--ink)"}`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              {tx.raw("filterButton")}
              {active > 0 && ` (${active})`}
            </button>
          </div>
          {open && (
            <div className={`${card} flex flex-col gap-3 p-3 sm:flex-row`}>
              {select("type", tx.raw("filterType"), types)}
              {select("person", tx.raw("filterPerson"), people)}
              {select("dept", tx.raw("filterDept"), depts)}
            </div>
          )}
          {isFiltering(filter) && (
            <button type="button" onClick={() => set({ type: "", person: "", dept: "" })} className="min-h-11 self-start text-sm font-medium text-(--brand-navy) underline">
              {tx.raw("filterClear")}
            </button>
          )}
        </div>
      )}
      {isFiltering(filter) && count(shown) === 0 && <p className={`${card} p-6 text-sm text-(--ink-soft)`}>{tx.raw("filterEmpty")}</p>}
      {shown.map((g) => (
        <section key={g.key} className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-(--ink)">
            {tx.label(g.label)}
            {!g.failed && ` (${g.items.length})`}
          </h2>
          {g.failed ? (
            <p className="rounded-2xl border border-red-200 bg-(--bg) p-4 text-sm text-red-600">{tx.raw("k149")}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {g.items.map((item) => (item.taskDue ? <TaskDueRow key={item.id} item={{ ...item, taskDue: item.taskDue }} /> : <ApprovalRow key={item.id} item={item} />))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
