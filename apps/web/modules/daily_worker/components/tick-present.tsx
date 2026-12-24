"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { tickPresentAction } from "../worker-actions";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";

/** บริษัทที่ยังไม่มีเครื่องสแกน: หัวหน้าติ๊กคนที่มาทีเดียวหลายคน (23/12/2569) */
export function TickPresent({ date, people }: { date: string; people: { employmentId: string; name: string; note: string }[] }) {
  const tx = usePayUiTx();
  const router = useRouter();
  const [on, setOn] = useState<Set<string>>(() => new Set());
  const [status, setStatus] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (people.length === 0) return status ? <p role="status" className="m-0 text-sm">{status}</p> : null;
  const picked = people.filter((p) => on.has(p.employmentId));
  const all = picked.length === people.length;
  return (
    <section data-testid="tick-present" className="flex flex-col gap-3 rounded-2xl border border-(--line) bg-(--bg) p-4 text-sm">
      <div>
        <b>{tx.raw("k268")}</b>
        <p className="m-0 text-(--ink-soft)">{tx.raw("k269")}</p>
      </div>
      <label className="flex min-h-10 items-center gap-3 font-semibold">
        <input type="checkbox" checked={all} onChange={() => setOn(all ? new Set() : new Set(people.map((p) => p.employmentId)))} className="h-5 w-5" />{tx.raw("k270")}</label>
      <ul className="m-0 grid list-none grid-cols-1 gap-1 p-0 sm:grid-cols-2">
        {people.map((p) => (
          <li key={p.employmentId}>
            <label className="flex min-h-11 items-center gap-3 rounded-xl border border-(--line) px-3 py-1.5">
              <input
                type="checkbox"
                checked={on.has(p.employmentId)}
                onChange={() => {
                  const next = new Set(on);
                  if (!next.delete(p.employmentId)) next.add(p.employmentId);
                  setOn(next);
                }}
                className="h-5 w-5"
              />
              <span className="min-w-0">
                <span className="block truncate">{p.name}</span>
                <span className="block text-xs text-(--ink-soft)">{p.note}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {status && <p role="status" className="m-0">{status}</p>}
      <button
        type="button"
        data-testid="tick-save"
        disabled={pending || picked.length === 0}
        className="min-h-11 self-start rounded-full bg-(--brand-navy) px-5 font-semibold text-white disabled:opacity-50"
        onClick={() =>
          start(async () => {
            const r = await tickPresentAction({ date, employmentIds: picked.map((p) => p.employmentId) });
            setStatus(!r.ok ? r.error : tx("k272", { p0: String(r.done), p1: String(r.skipped ? tx("k271", { p0: String(r.skipped) }) : "") }));
            if (r.ok) setOn(new Set());
            router.refresh();
          })
        }
      >
        {pending ? tx.raw("k273") : tx("k274", { p0: String(picked.length) })}
      </button>
    </section>
  );
}
