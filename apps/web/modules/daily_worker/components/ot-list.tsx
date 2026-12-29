"use client";

import { useEffect, useState, Fragment } from "react";
import Link from "next/link";
import { FileText, X } from "lucide-react";

import { StatusChip } from "@/modules/requests/components/ui";
import { baht, thaiDate } from "@/modules/requests/lib/types";
import type { OtListRow } from "../lib/ot-list";
import { PlaceHeading, PlaceRow } from "./place-bar";
import { groupByPlace, NO_PLACES, type Places } from "../lib/places";
import { hoursLabel } from "../lib/types";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";

const money = (n: number | null) => (n === null ? "—" : baht(n));

/** รายการ OT ของเดือน — กดที่แถวดูรายละเอียดได้ในหน้านี้เลย ไม่ต้องมีสิทธิ์เบิกจ่าย */
export function OtList({ rows, month, canOpen, places = NO_PLACES }: { rows: OtListRow[] | null; month: string; canOpen: boolean; places?: Places }) {
  const tx = usePayUiTx();
  const [open, setOpen] = useState<OtListRow | null>(null);
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold">{tx.raw("k131")}{rows?.length ? tx("k132", { p0: String(rows.length) }) : ""}</h2>
      {!rows ? (
        <p className="text-sm text-(--tone-danger)">{tx.raw("k133")}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-(--ink-soft)">{tx.raw("k134")}</p>
      ) : (
        <>
        <ul className="flex flex-col gap-2 md:hidden">
          {groupByPlace(places, rows, (x) => x.employmentId).map((g) => (
            <Fragment key={g.id ?? "all"}>
              {g.id && (
                <li>
                  <PlaceHeading name={g.name} count={new Set(g.rows.map((x) => x.name)).size} />
                </li>
              )}
              {g.rows.map((r) => (
            <li key={r.key}>
              <button type="button" onClick={() => setOpen(r)} className="flex w-full flex-col gap-1.5 rounded-2xl border border-(--line) bg-(--bg) p-3 text-left active:bg-(--bg-soft)">
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 font-semibold">
                    {r.name}
                    {r.unlinked && <Unlinked />}
                  </span>
                  <span className="shrink-0 text-base font-bold tabular-nums">{money(r.amount)}</span>
                </span>
                <span className="text-sm text-(--ink-soft) tabular-nums">
                  {thaiDate(r.date, tx.en)} · {r.start}–{r.end} ({hoursLabel(r.minutes, tx.en)})
                </span>
                {r.work && <span className="line-clamp-2 break-words text-sm">{r.work}</span>}
                <span className="flex items-center justify-between gap-2">
                  <StatusChip info={r.status} />
                  <span className="text-xs font-semibold text-(--ink-soft)">{r.files.length ? tx("k135", { p0: String(r.files.length) }) : ""}{tx.raw("k136")}</span>
                </span>
              </button>
            </li>
              ))}
            </Fragment>
          ))}
        </ul>
        <div className="hidden overflow-x-auto rounded-2xl border border-(--line) bg-(--bg) md:block">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-(--bg-soft) text-xs text-(--ink-soft)">
              <tr>
                {[tx.raw("k137"), tx.raw("k138"), tx.raw("k139"), tx.raw("k140"), tx.raw("k141")].map((h) => (
                  <th key={h} className="px-3 py-2 text-left font-semibold">{h}</th>
                ))}
                <th className="px-3 py-2 text-right font-semibold">{tx.raw("k142")}</th>
                <th className="px-3 py-2 text-left font-semibold">{tx.raw("k143")}</th>
              </tr>
            </thead>
            <tbody>
              {groupByPlace(places, rows, (x) => x.employmentId).map((g) => (
                <Fragment key={g.id ?? "all"}>
                  {g.id && <PlaceRow name={g.name} count={new Set(g.rows.map((x) => x.name)).size} colSpan={7} />}
                  {g.rows.map((r) => (
                <tr key={r.key} onClick={() => setOpen(r)} className="cursor-pointer border-t border-(--line) align-top hover:bg-(--bg-soft)">
                  <td className="whitespace-nowrap px-3 py-2">{thaiDate(r.date, tx.en)}</td>
                  <td className="px-3 py-2 font-medium">
                    {r.name}
                    {r.unlinked && <Unlinked />}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                    {r.start}–{r.end}
                    <span className="ml-1.5 text-(--ink-soft)">({hoursLabel(r.minutes, tx.en)})</span>
                  </td>
                  <td className="max-w-md px-3 py-2">
                    <div className="line-clamp-2 break-words">{r.work || <span className="text-(--ink-soft)">{tx.raw("k144")}</span>}</div>
                    <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(r); }} className="text-xs font-semibold underline">{tx.raw("k145")}{r.files.length ? tx("k146", { p0: String(r.files.length) }) : ""}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-(--ink-soft)">{r.byName}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(r.amount)}</td>
                  <td className="whitespace-nowrap px-3 py-2"><StatusChip info={r.status} /></td>
                </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
      {open && <Detail row={open} month={month} canOpen={canOpen} onClose={() => setOpen(null)} />}
    </section>
  );
}

function Unlinked() {
  const tx = usePayUiTx();
  return <span className="ml-1.5 whitespace-nowrap rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900">{tx.raw("k147")}</span>;
}

function Detail({ row: r, month, canOpen, onClose }: { row: OtListRow; month: string; canOpen: boolean; onClose: () => void }) {
  const tx = usePayUiTx();
  // ไม่ใช้ <dialog> — จะบังหน้าดูไฟล์ (z-200) ตอนกดรูปหลักฐาน
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector('[data-testid="file-preview"]') && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [formula, ...rate] = r.formula.split("\n");
  return (
    <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={`OT ${r.name}`} className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-(--line) bg-(--bg) text-(--ink) shadow-2xl sm:max-w-[460px] sm:rounded-3xl">
        <header className="flex items-start gap-3 border-b border-(--line) px-5 py-4">
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
            <h3 className="break-words text-lg font-bold leading-snug">
              {r.name}
              {r.unlinked && <Unlinked />}
            </h3>
            <span className="flex flex-wrap items-center gap-2 text-sm text-(--ink-soft)">{tx.raw("k148")}{thaiDate(r.date, tx.en)}
              <StatusChip info={r.status} />
            </span>
          </div>
          <button type="button" onClick={onClose} aria-label={tx.raw("k149")} className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-(--bg-soft)">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex flex-col gap-5 overflow-y-auto overscroll-contain px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-3 rounded-2xl bg-(--bg-soft) p-4">
            <div>
              <div className="text-xs text-(--ink-soft)">{tx.raw("k142")}</div>
              <div className="text-3xl font-bold leading-tight tabular-nums">{money(r.amount)}</div>
              {formula && <div className="mt-0.5 text-xs text-(--ink-soft)">{formula}</div>}
              {rate.length > 0 && <div className="text-xs text-(--ink-soft)">{rate.join(" · ")}</div>}
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-(--line) pt-3">
              <div>
                <div className="text-xs text-(--ink-soft)">{tx.raw("k150")}{hoursLabel(r.minutes, tx.en)}</div>
                <div className="font-semibold tabular-nums">{r.start}–{r.end}</div>
              </div>
              {r.clock && (
                <div>
                  <div className="text-xs text-(--ink-soft)">{tx.raw("k151")}</div>
                  <div className="text-sm font-medium tabular-nums">{r.clock}</div>
                </div>
              )}
            </div>
          </div>

          <Block title={tx.raw("k140")}>
            <p className="whitespace-pre-line break-words text-base font-semibold">{r.work || tx.raw("k144")}</p>
            {r.detail && <p className="whitespace-pre-line break-words text-sm leading-relaxed text-(--ink-soft)">{r.detail}</p>}
          </Block>

          {r.files.length > 0 && (
            <Block title={tx("k152", { p0: String(r.files.length) })}>
              <div className="flex flex-wrap gap-2">
                {r.files.map((f) => (
                  <a key={f.url} href={`${f.url}?name=${encodeURIComponent(f.name)}`} target="_blank" rel="noreferrer" title={f.name} className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-xl border border-(--line) bg-(--bg-soft)">
                    {f.mime.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={f.url} alt={f.name} className="h-full w-full object-cover" />
                    ) : (
                      <FileText className="h-8 w-8 text-(--ink-soft)" aria-label={f.name} />
                    )}
                  </a>
                ))}
              </div>
            </Block>
          )}

          <Block title={tx.raw("k153")}>
            <Step label={tx.raw("k154")} value={`${r.byName} · ${r.filedAt}`} />
            {r.decided && <Step label={tx.raw("k155")} value={r.decided} />}
            {r.code && <Step label={tx.raw("k156")} value={r.code} />}
          </Block>

          {r.requestId && canOpen && (
            <Link href={`/daily-workers/pay/ot?month=${month}&id=${r.requestId}`} className="flex h-11 items-center justify-center rounded-full border border-(--line) text-sm font-semibold hover:bg-(--bg-soft)">{tx.raw("k157")}</Link>
          )}
        </div>
      </div>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className="text-xs font-semibold text-(--ink-soft)">{title}</h4>
      {children}
    </section>
  );
}

function Step({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col text-sm sm:flex-row sm:gap-3">
      <span className="shrink-0 text-(--ink-soft) sm:w-20">{label}</span>
      <span className="min-w-0 break-words">{value}</span>
    </div>
  );
}
