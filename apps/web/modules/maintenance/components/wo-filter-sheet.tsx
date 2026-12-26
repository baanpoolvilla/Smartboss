"use client";

import { useEffect } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { SlidersHorizontal, X } from "lucide-react";
import { DUE_OPTIONS, KIND_OPTIONS, type DueFilter, type KindFilter } from "@/modules/maintenance/lib/board-filters";
import { ASSIGNED_BY_ME, ASSIGNED_TO_ME, UNASSIGNED } from "./person-filter";
import { useLocale, useTranslations } from "next-intl";
import { labelIn } from "@/lib/area-tx/labels";

/**
 * ตัวกรองบอร์ดใบงานรวมไว้ปุ่มเดียว (มือถือ 13/11/2569 · จอคอมด้วย 15/12/2569 "กินพื้นที่เยอะเกินไป")
 * มือถือ = แผ่นจากด้านล่าง · จอใหญ่ = หน้าต่างกลางจอ
 */

export function FilterButton({ count, onClick }: { count: number; onClick: () => void }) {
  const tx = useTranslations("maint");
  const active = count > 0;
  return (
    <button
      type="button"
      data-testid="wo-board-filter-open"
      aria-label={active ? tx("m178", { p0: String(count) }) : tx.raw("m179")}
      onClick={onClick}
      className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-(--radius) border px-2.5 text-[13px] ${
        active ? "border-(--brand-navy) font-semibold text-(--brand-navy)" : "border-(--line) bg-(--bg) text-(--ink-soft)"
      }`}
    >
      <SlidersHorizontal className="h-4 w-4" />{tx.raw("m180")}{active && (
        <span className="rounded-full bg-(--brand-navy) px-1.5 text-[10px] font-bold leading-4 text-white">{count}</span>
      )}
    </button>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-[13px] ${
        on ? "border-(--brand-navy) bg-(--brand-navy) font-semibold text-white" : "border-(--line) bg-(--bg) text-(--ink)"
      }`}
    >
      {children}
    </button>
  );
}

export function FilterSheet({
  open,
  onClose,
  assignee,
  onAssignee,
  people,
  showMine,
  showPeople,
  showUnassigned,
  houseSelect,
  sort,
  onSort,
  kind,
  onKind,
  due,
  onDue,
  review,
  onReview,
  reviewWaiting,
  resultCount,
  onClearAll,
}: {
  open: boolean;
  onClose: () => void;
  assignee: string | null;
  onAssignee: (v: string | null) => void;
  people: { id: string; name: string }[];
  showMine: boolean;
  showPeople: boolean;
  showUnassigned: boolean;
  /** ช่องเลือกบ้านของบอร์ด (ทุกบ้าน / ทั้งหมวด / รายหลัง) — null = มีบ้านหมวดเดียว ไม่ต้องกรอง */
  houseSelect: ReactNode;
  sort: "due" | "latest" | "closed";
  onSort: (v: "due" | "latest" | "closed") => void;
  kind: KindFilter;
  onKind: (v: KindFilter) => void;
  due: DueFilter;
  onDue: (v: DueFilter) => void;
  /** เห็นเฉพาะใบที่รอฉันกดตรวจ */
  review: boolean;
  onReview: (v: boolean) => void;
  reviewWaiting: number;
  resultCount: number;
  onClearAll: () => void;
}) {
  const en = useLocale() === "en";
  const tx = useTranslations("maint");
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;
  const quick = [ASSIGNED_TO_ME, ASSIGNED_BY_ME, UNASSIGNED];
  const pickedPerson = assignee && !quick.includes(assignee) ? assignee : "";

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end bg-black/40 sm:items-center sm:justify-center sm:p-4" onClick={onClose} data-testid="wo-board-filter-sheet">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tx.raw("m181")}
        onClick={(e) => e.stopPropagation()}
        className="grid max-h-[85vh] w-full gap-4 overflow-y-auto rounded-t-2xl bg-(--bg) px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom))] sm:max-w-md sm:rounded-2xl sm:pt-4"
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-(--line) sm:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-(--ink)">{tx.raw("m179")}</h2>
          <div className="flex items-center gap-1">
            <button type="button" onClick={onClearAll} className="rounded px-2 py-1 text-sm text-(--ink-soft) hover:text-(--ink)">{tx.raw("m182")}</button>
            <button type="button" aria-label={tx.raw("m183")} onClick={onClose} className="rounded p-1 text-(--ink-soft) hover:text-(--ink)">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <section className="grid gap-2">
          <h3 className="text-xs font-semibold text-(--ink-soft)">{tx.raw("m184")}</h3>
          <div className="flex flex-wrap gap-2">
            {KIND_OPTIONS.map((o) => (
              <Chip key={o.key} on={kind === o.key} onClick={() => onKind(o.key)}>{labelIn(o.label, en)}</Chip>
            ))}
          </div>
        </section>

        <section className="grid gap-2">
          <h3 className="text-xs font-semibold text-(--ink-soft)">{tx.raw("m72")}</h3>
          <div className="flex flex-wrap gap-2">
            {DUE_OPTIONS.map((o) => (
              <Chip key={o.key} on={due === o.key} onClick={() => onDue(o.key)}>{labelIn(o.label, en)}</Chip>
            ))}
          </div>
        </section>

        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-(--ink)">
          <input type="checkbox" checked={review} onChange={(e) => onReview(e.target.checked)} className="h-4 w-4" />{tx.raw("m185")}<span className="text-(--ink-soft)">({reviewWaiting}{tx.raw("m186")}</span>
        </label>

        {(showMine || showPeople) && (
        <section className="grid gap-2">
          <h3 className="text-xs font-semibold text-(--ink-soft)">{tx.raw("m71")}</h3>
          <div className="flex flex-wrap gap-2">
            <Chip on={assignee === null} onClick={() => onAssignee(null)}>{tx.raw("m187")}</Chip>
            {showMine && (
              <>
                <Chip on={assignee === ASSIGNED_TO_ME} onClick={() => onAssignee(ASSIGNED_TO_ME)}>{tx.raw("m188")}</Chip>
                <Chip on={assignee === ASSIGNED_BY_ME} onClick={() => onAssignee(ASSIGNED_BY_ME)}>{tx.raw("m189")}</Chip>
              </>
            )}
            {showPeople && showUnassigned && (
              <Chip on={assignee === UNASSIGNED} onClick={() => onAssignee(UNASSIGNED)}>{tx.raw("m190")}</Chip>
            )}
          </div>
          {showPeople && people.length > 0 && (
            <label className="relative flex h-10 items-center rounded-(--radius) border border-(--line) bg-(--bg) pl-3 pr-8 text-sm">
              <select
                aria-label={tx.raw("m33")}
                value={pickedPerson}
                onChange={(e) => onAssignee(e.target.value || null)}
                className={`w-full appearance-none bg-transparent outline-none ${pickedPerson ? "font-semibold text-(--brand-navy)" : "text-(--ink-soft)"}`}
              >
                <option value="">{tx.raw("m191")}</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <span className="pointer-events-none absolute right-3 text-(--ink-soft)" aria-hidden="true">▾</span>
            </label>
          )}
        </section>
        )}

        {houseSelect && (
          <section className="grid gap-2">
            <h3 className="text-xs font-semibold text-(--ink-soft)">{tx.raw("m192")}</h3>
            {houseSelect}
          </section>
        )}

        <section className="grid gap-2">
          <h3 className="text-xs font-semibold text-(--ink-soft)">{tx.raw("m193")}</h3>
          <div className="flex flex-wrap gap-2">
            <Chip on={sort === "due"} onClick={() => onSort("due")}>{tx.raw("m194")}</Chip>
            <Chip on={sort === "latest"} onClick={() => onSort("latest")}>{tx.raw("m195")}</Chip>
            <Chip on={sort === "closed"} onClick={() => onSort("closed")}>{tx.raw("m196")}</Chip>
          </div>
        </section>

        <button
          type="button"
          onClick={onClose}
          data-testid="wo-board-filter-apply"
          className="h-11 rounded-(--radius) bg-(--brand-navy) text-sm font-semibold text-white"
        >{tx.raw("m197")}{resultCount}{tx.raw("m198")}</button>
      </div>
    </div>,
    document.body,
  );
}
