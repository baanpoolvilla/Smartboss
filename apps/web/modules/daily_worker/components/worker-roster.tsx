"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";

import { cn } from "@smartboss/ui/cn";
import { assignShiftAction, deleteOtAction, saveOtAction, setDaysOffAction } from "../actions";
import { baht, hoursLabel, minutesToHm, monthCounts, otMinutes, shiftLabel, shiftMonth, shiftOnDate, WEEKDAY_SHORT, type DayCell, type MonthData, type WorkerMonth } from "../lib/types";
import { TimeEditFix } from "./time-edit-fix";
import { TodayBar } from "./today-bar";
import { PlaceRow } from "./place-bar";
import { groupByPlace, NO_PLACES, type Places } from "../lib/places";
import type { OtListRow } from "../lib/ot-list";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";
import type { AreaTx } from "@/lib/area-tx/core";
import { errorText } from "@/lib/error-text";

/** ช่องกะรายวันแบบพิมพ์เวลาเอง — ค่า "t:09:00-17:00" ฝั่ง server แปลงเป็นกะจริง (assignShiftAction) */
const CUSTOM_PREFIX = "t:";
const CUSTOM_OPTION = "__custom";
const WD = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

const CELL_CLASS: Record<string, string> = {
  m: "bg-(--tone-ok)/12 text-(--tone-ok)",
  s: "bg-(--tone-warn)/15 text-(--tone-warn) font-bold",
  x: "bg-(--tone-danger)/12 text-(--tone-danger) font-bold",
  n: "bg-(--bg-soft) text-(--ink-soft)",
  o: "bg-slate-200 text-slate-700 font-bold dark:bg-slate-700 dark:text-slate-100",
  l: "bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-200",
  r: "bg-(--bg-soft) text-(--ink-soft)",
  "": "text-(--ink-soft)",
};
const CELL_LABEL: Record<string, string> = { m: "มา", s: "สาย", x: "ขาด", n: "ไม่มา", o: "OFF", l: "ลา", r: "OFF", "": "" };

const otHours = (minutes: number) => Math.round((minutes / 60) * 10) / 10;

function monthLabel(tx: AreaTx, month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return `${tx.label(MONTHS[m - 1])} ${tx.en ? y : y + 543}`;
}

function describe(tx: AreaTx, c: DayCell | undefined): string {
  if (!c) return tx.raw("k326");
  const parts: string[] = [];
  if (c.s === "m") parts.push(c.override ? tx("k327", { p0: String(c.override.byName), p1: String(c.override.reason) }) : tx.raw("k328"));
  if (c.s === "s") parts.push(tx("k329", { p0: String(c.lateMin ?? 0) }));
  if (c.s === "x") parts.push(tx.raw("k330"));
  if (c.s === "n") parts.push(tx.raw("k331"));
  if (c.s === "o") parts.push(tx.raw("k332"));
  if (c.s === "l") parts.push(c.leave?.name ?? tx.raw("k333"));
  if (c.s === "r") parts.push(c.special ? tx("k334", { p0: String(c.special) }) : tx.raw("k335"));
  if (c.inAt) parts.push(tx("k337", { p0: String(c.inAt), p1: String(c.outAt ? tx("k336", { p0: String(c.outAt) }) : "") }));
  if (c.early) parts.push(tx("k339", { p0: String(c.earlyMin ? tx("k338", { p0: String(c.earlyMin) }) : "") }));
  if (c.edit) parts.push(tx("k340", { p0: String(c.edit.byName), p1: String(c.edit.reason), p2: String(c.edit.scannedIn ?? "--:--"), p3: String(c.edit.scannedOut ?? "--:--") }));
  if (c.pay) parts.push(tx("k342", { p0: String(baht(c.pay.total)), p1: String(c.pay.deduct ? tx("k341", { p0: String(baht(c.pay.deduct)) }) : ""), p2: String(c.pay.ot ? ` (OT +${baht(c.pay.ot)})` : "") }));
  if (c.leave && c.s !== "l") parts.push(`${c.leave.name}`);
  if (c.leave?.byName) parts.push(tx("k343", { p0: String(c.leave.byName) }));
  if (c.ot) parts.push(tx("k344", { p0: String(c.ot.start), p1: String(c.ot.end), p2: String(hoursLabel(c.ot.minutes, tx.en)), p3: String(c.ot.note ? ` ${c.ot.note}` : ""), p4: String(c.ot.byName) }));
  return parts.join(" · ") || tx.raw("k326");
}

export function WorkerRoster({ data, canManage, canOverride, otList, places = NO_PLACES, place = "" }: { data: MonthData; canManage: boolean; canOverride: boolean; otList: OtListRow[] | null; places?: Places; place?: string }) {
  const tx = usePayUiTx();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [sel, setSel] = useState<Set<string>>(() => new Set());
  const [drag, setDrag] = useState<null | boolean>(null);
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [otForm, setOtForm] = useState<null | { day: number; employmentIds: string[]; start: string; end: string; note: string }>(null);
  const [focus, setFocus] = useState<null | { employmentId: string; day: number }>(null);
  // ผูกกะ: ทุกวันกะเดียวกัน หรือแยกรายวัน (week จันทร์ → อาทิตย์) · all = ใช้กับคนงานทุกคน
  const [shiftFor, setShiftFor] = useState<null | { employmentId: string; name: string; perDay: boolean; week: string[]; from: string; all: boolean }>(null);

  const isCurrentMonth = data.today.startsWith(data.month);
  const todayDay = isCurrentMonth ? Number(data.today.slice(8, 10)) : 0;
  const firstWd = new Date(`${data.month}-01T12:00:00+07:00`).getUTCDay();
  const wdOf = (d: number) => (firstWd + d - 1) % 7;
  // สัปดาห์ จ.–อา. ที่วันนี้อยู่ (คอลัมน์ "สัปดาห์นี้" และปุ่มคัดลอก)
  const weekStart = todayDay ? todayDay - ((wdOf(todayDay) + 6) % 7) : 0;

  // จอแคบ: เลื่อนตารางมาที่คอลัมน์วันนี้ให้เลย
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroller.current;
    const th = box?.querySelector<HTMLElement>("th[data-today]");
    if (box && th && box.scrollWidth > box.clientWidth) box.scrollLeft = th.offsetLeft - box.clientWidth + th.offsetWidth * 2;
  }, [data.month]);
  /** OT ที่ยื่นแล้วรออนุมัติ — "ทะเบียน:วันที่" → ชั่วโมง */
  const pendingOt = useMemo(
    () => new Map((otList ?? []).filter((r) => r.pending && r.employmentId).map((r) => [`${r.employmentId}:${Number(r.date.slice(8, 10))}`, r.minutes])),
    [otList],
  );

  const depts = useMemo(
    () => [...new Map(data.workers.filter((w) => w.departmentId).map((w) => [w.departmentId!, w.departmentName ?? ""])).entries()],
    [data.workers],
  );
  const visible = data.workers.filter(
    (w) => (!q.trim() || w.name.toLowerCase().includes(q.trim().toLowerCase()) || (w.employeeCode ?? "").toLowerCase().includes(q.trim().toLowerCase())) && (!dept || w.departmentId === dept),
  );
  const noShift = data.workers.filter((w) => w.employmentId && !w.leftOn && !w.shiftId).length;
  const noEmployment = data.workers.filter((w) => !w.employmentId && !w.managed).length;
  const days = Array.from({ length: data.days }, (_, i) => i + 1);

  const key = (w: WorkerMonth, d: number) => `${w.employmentId}:${d}`;
  function setCell(next: Set<string>, k: string, on: boolean) {
    if (on) next.add(k);
    else next.delete(k);
  }
  function selectedCells() {
    return [...sel].map((k) => {
      const [employmentId, day] = k.split(":") as [string, string];
      return { employmentId, day: Number(day) };
    });
  }

  function run(task: () => Promise<{ ok?: true; done?: number; skipped?: number; error?: string }>, ok: (r: { done?: number; skipped?: number }) => string) {
    startTransition(async () => {
      const r = await task();
      if (r.error) setStatus(`⚠ ${errorText(r.error)}`);
      else {
        setStatus(ok(r));
        setSel(new Set());
        router.refresh();
      }
    });
  }

  function daysOff(mode: "off" | "clear") {
    const cells = selectedCells();
    run(
      () => setDaysOffAction({ month: data.month, cells, mode }),
      (r) =>
        tx("k347", { p0: String(mode === "off" ? tx.raw("k345") : tx.raw("k346")), p1: String(r.done ?? 0) }) +
        (r.skipped ? tx("k350", { p0: String(r.skipped), p1: String(mode === "off" ? tx.raw("k348") : tx.raw("k349")) }) : "") +
        tx.raw("k351"),
    );
  }

  function openOt() {
    const cells = selectedCells();
    const dayset = new Set(cells.map((c) => c.day));
    if (dayset.size !== 1) {
      setStatus(tx.raw("k352"));
      return;
    }
    setOtForm({ day: cells[0]!.day, employmentIds: [...new Set(cells.map((c) => c.employmentId))], start: "17:00", end: "19:00", note: "" });
  }

  function copyLastWeek() {
    if (!weekStart || weekStart - 7 < 1) {
      setStatus(tx.raw("k353"));
      return;
    }
    const cells: { employmentId: string; day: number }[] = [];
    for (const w of visible) {
      if (!w.employmentId) continue;
      for (let i = 0; i < 7; i++) {
        const src = weekStart - 7 + i;
        const dst = weekStart + i;
        if (dst > data.days) continue;
        if (w.cells[src]?.s === "o" && !w.cells[dst]?.leave && !w.cells[dst]?.inAt) cells.push({ employmentId: w.employmentId, day: dst });
      }
    }
    if (cells.length === 0) {
      setStatus(tx.raw("k354"));
      return;
    }
    run(() => setDaysOffAction({ month: data.month, cells, mode: "off" }), (r) => tx("k355", { p0: String(r.done ?? 0) }));
  }

  const focusWorker = focus ? data.workers.find((w) => w.employmentId === focus.employmentId) : undefined;
  const focusCell = focus && focusWorker ? focusWorker.cells[focus.day] : undefined;
  const focusDate = focus ? `${data.month}-${String(focus.day).padStart(2, "0")}` : "";

  return (
    <div className="flex flex-col gap-4">
      {(noShift > 0 || noEmployment > 0) && (
        <div role="status" className="rounded-(--radius) border border-(--tone-warn)/40 bg-(--tone-warn)/10 px-3 py-2 text-sm text-(--ink)">
          {noShift > 0 && <b>{tx.raw("k356")}{noShift}{tx.raw("k357")}</b>}
          {noEmployment > 0 && (
            <span>
              · {noEmployment}{tx.raw("k358")}</span>
          )}
        </div>
      )}

      {isCurrentMonth && <TodayBar data={data} otList={otList} />}

      <div className="rounded-2xl border border-(--line) bg-(--bg) overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-(--line) px-4 py-3">
          <div className="flex items-center gap-1">
            <Link href={`?month=${shiftMonth(data.month, -1)}${place ? `&place=${place}` : ""}`} className="rounded-full p-1.5 hover:bg-(--bg-soft)" aria-label={tx.raw("k359")}>
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <b className="min-w-32 text-center">{monthLabel(tx, data.month)}</b>
            <Link href={`?month=${shiftMonth(data.month, 1)}${place ? `&place=${place}` : ""}`} className="rounded-full p-1.5 hover:bg-(--bg-soft)" aria-label={tx.raw("k360")}>
              <ChevronRight className="h-4 w-4" />
            </Link>
          </div>
          <span className="text-xs text-(--ink-soft)">{visible.length}{tx.raw("k239")}</span>
          <span className="flex-1" />
          <input
            id="dw-search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tx.raw("k361")}
            className="w-40 rounded-full border border-(--line) bg-(--bg) px-3 py-1.5 text-sm"
            aria-label={tx.raw("k362")}
          />
          {depts.length > 0 && (
            <select id="dw-dept" value={dept} onChange={(e) => setDept(e.target.value)} className="rounded-full border border-(--line) bg-(--bg) px-3 py-1.5 text-sm" aria-label={tx.raw("k363")}>
              <option value="">{tx.raw("k364")}</option>
              {depts.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
          {canManage && isCurrentMonth && (
            <button type="button" disabled={pending} onClick={copyLastWeek} className="rounded-full border border-(--line) px-3 py-1.5 text-sm hover:bg-(--bg-soft) disabled:opacity-50">{tx.raw("k365")}</button>
          )}
          <a href={`/daily-workers/export?month=${data.month}`} className="inline-flex items-center gap-1 rounded-full border border-(--line) px-3 py-1.5 text-sm hover:bg-(--bg-soft)">
            <Download className="h-3.5 w-3.5" /> Excel
          </a>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2 border-b border-(--line) bg-sky-50 px-4 py-2 text-sm dark:bg-sky-950/30">
            <span className="text-(--ink-soft)">
              {sel.size === 0 ? tx.raw("k366") : <b className="text-(--ink)">{tx.raw("k367")}{sel.size}{tx.raw("k368")}</b>}
            </span>
            <span className="flex-1" />
            <button type="button" disabled={pending || sel.size === 0} onClick={() => daysOff("off")} className="rounded-full bg-slate-700 px-3 py-1.5 font-semibold text-white disabled:opacity-40">{tx.raw("k369")}</button>
            <button type="button" disabled={pending || sel.size === 0} onClick={() => daysOff("clear")} className="rounded-full border border-(--line) bg-(--bg) px-3 py-1.5 disabled:opacity-40">{tx.raw("k370")}</button>
            <button type="button" disabled={pending || sel.size === 0} onClick={openOt} className="rounded-full bg-violet-600 px-3 py-1.5 font-semibold text-white disabled:opacity-40">{tx.raw("k371")}</button>
            <button type="button" disabled={pending || sel.size === 0} onClick={() => setSel(new Set())} className="rounded-full border border-(--line) bg-(--bg) px-3 py-1.5 disabled:opacity-40">{tx.raw("k372")}</button>
          </div>
        )}

        <div ref={scroller} className="overflow-x-auto" onMouseUp={() => setDrag(null)} onMouseLeave={() => setDrag(null)}>
          <table className="w-full min-w-[900px] border-separate border-spacing-0 text-xs select-none">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-28 border-b border-r border-(--line) bg-(--bg-soft) px-3 py-1.5 text-left font-semibold text-(--ink-soft)">{tx.raw("k373")}</th>
                {days.map((d) => (
                  <th
                    key={d}
                    scope="col"
                    data-today={d === todayDay ? "" : undefined}
                    onClick={() => {
                      if (!canManage) return;
                      const ws = visible.filter((w) => w.employmentId);
                      const all = ws.every((w) => sel.has(key(w, d)));
                      const next = new Set(sel);
                      ws.forEach((w) => setCell(next, key(w, d), !all));
                      setSel(next);
                    }}
                    className={cn(
                      "min-w-9 border-b border-(--line) bg-(--bg-soft) px-0 py-1 font-semibold tabular-nums",
                      canManage && "cursor-pointer",
                      d === todayDay ? "bg-amber-600 text-white" : wdOf(d) === 0 || wdOf(d) === 6 ? "text-(--tone-danger)" : "text-(--ink-soft)",
                    )}
                  >
                    {tx.label(WD[wdOf(d)])}
                    <br />
                    {d}
                  </th>
                ))}
                {isCurrentMonth && <th className="border-b border-l border-(--line) bg-(--bg-soft) px-2 font-semibold text-(--ink-soft)">{tx.raw("k374")}</th>}
                <th className="border-b border-l border-(--line) bg-(--bg-soft) px-2 font-semibold text-(--ink-soft)">{tx.raw("k224")}</th>
              </tr>
            </thead>
            <tbody>
              {groupByPlace(places, visible, (x) => x.employmentId).map((g) => (
                <Fragment key={g.id ?? "all"}>
                  {g.id && g.rows.length > 0 && <PlaceRow name={g.name} count={g.rows.length} colSpan={data.days + 3} />}
                  {g.rows.map((w) => {
                const offWeek = weekStart ? days.filter((d) => d >= weekStart && d < weekStart + 7 && w.cells[d]?.s === "o").length : 0;
                return (
                  <tr key={w.userId}>
                    <td className="sticky left-0 z-10 border-b border-r border-(--line) bg-(--bg) px-2 py-1.5 sm:px-3">
                      <button
                        type="button"
                        disabled={!canManage || !w.employmentId}
                        onClick={() => {
                          const all = days.every((d) => sel.has(key(w, d)));
                          const next = new Set(sel);
                          days.forEach((d) => setCell(next, key(w, d), !all));
                          setSel(next);
                        }}
                        className="block text-left font-semibold text-(--ink) disabled:cursor-default"
                      >
                        {w.name}
                      </button>
                      <span className="block text-[11px] text-(--ink-soft)">
                        {w.employeeCode ?? tx.raw("k375")} ·{" "}
                        {w.shiftId ? (
                          <>
                            {shiftLabel(w)}
                            {w.shiftFrom && <span className="text-(--tone-warn)">{tx.raw("k376")}{Number(w.shiftFrom.slice(8))}/{Number(w.shiftFrom.slice(5, 7))})</span>}
                          </>
                        ) : (
                          <span className="text-(--tone-warn)">{tx.raw("k377")}</span>
                        )}
                        {w.leftOn && <span className="block">{tx.raw("k378")}</span>}
                        {canManage && w.employmentId && !w.leftOn && (
                          <button
                            type="button"
                            onClick={() => {
                              const fallback = w.shiftId ?? data.shifts[0]?.id ?? "";
                              const week = w.week ? w.week.map((s) => s?.id ?? fallback) : Array<string>(7).fill(fallback);
                              setShiftFor({ employmentId: w.employmentId!, name: w.name, perDay: new Set(week).size > 1, week, from: data.today, all: false });
                            }}
                            className="ml-1 underline"
                          >
                            {w.shiftId ? tx.raw("k379") : tx.raw("k380")}
                          </button>
                        )}
                      </span>
                    </td>
                    {days.map((d) => {
                      const c = w.cells[d];
                      const k = key(w, d);
                      const on = sel.has(k);
                      return (
                        <td key={d} className="border-b border-(--line) p-0 text-center">
                          <button
                            type="button"
                            disabled={!w.employmentId}
                            title={describe(tx, c)}
                            aria-label={`${w.name} ${d} · ${describe(tx, c)}`}
                            aria-pressed={on}
                            onMouseDown={(e) => {
                              if (!canManage) return;
                              e.preventDefault();
                              const next = new Set(sel);
                              setCell(next, k, !on);
                              setSel(next);
                              setDrag(!on);
                            }}
                            onMouseEnter={() => {
                              if (drag === null) return;
                              const next = new Set(sel);
                              setCell(next, k, drag);
                              setSel(next);
                            }}
                            onClick={(e) => {
                              // คีย์บอร์ด (Enter/Space) — เมาส์จัดการใน onMouseDown แล้ว
                              if (e.detail === 0 && canManage) {
                                const next = new Set(sel);
                                setCell(next, k, !on);
                                setSel(next);
                              }
                              setFocus({ employmentId: w.employmentId!, day: d });
                            }}
                            className={cn(
                              "relative h-11 w-full min-w-9 text-[10.5px] font-semibold hover:brightness-95 disabled:cursor-default",
                              CELL_CLASS[c?.s ?? ""],
                              c?.early && "shadow-[inset_0_-3px_0_var(--tone-warn)]",
                              c?.edit && "underline decoration-dotted",
                              on && "bg-sky-100 text-sky-700 shadow-[inset_0_0_0_2px_#2563eb] dark:bg-sky-900/50 dark:text-sky-100",
                            )}
                          >
                            <span className="block leading-tight">{c?.s === "m" && c.override ? tx.raw("k381") : c?.special ? tx.raw("k382") : tx.label(CELL_LABEL[c?.s ?? ""])}</span>
                            {c?.ot ? (
                              <span className="inline-block whitespace-nowrap rounded px-1 bg-violet-600 text-[9.5px] font-bold leading-4 text-white">OT {otHours(c.ot.minutes)}</span>
                            ) : pendingOt.has(k) ? (
                              <span className="inline-block whitespace-nowrap rounded px-1 border border-dashed border-violet-500 text-[9.5px] font-bold leading-[14px] text-violet-600 dark:text-violet-300">OT {otHours(pendingOt.get(k)!)}</span>
                            ) : null}
                          </button>
                        </td>
                      );
                    })}
                    {isCurrentMonth && (
                      <td className={cn("whitespace-nowrap border-b border-l border-(--line) px-2 tabular-nums", offWeek === 0 ? "text-(--tone-warn)" : "text-(--ink-soft)")}>
                        {offWeek === 0 ? tx.raw("k383") : tx("k384", { p0: String(offWeek) })}
                      </td>
                    )}
                    {(() => {
                      const m = monthCounts(w.cells);
                      return (
                        <td className="whitespace-nowrap border-b border-l border-(--line) px-2 text-[11px] leading-tight tabular-nums text-(--ink-soft)">
                          <span className="font-semibold text-(--ink)">{tx.raw("k385")}{m.worked}</span>{tx.raw("k386")}{m.off}
                          {m.leave > 0 && tx("k387", { p0: String(m.leave) })}
                          {m.absent > 0 && <span className="text-(--tone-danger)">{tx.raw("k388")}{m.absent}</span>}
                          <br />
                          <span className={m.otDays ? "text-violet-700 dark:text-violet-300" : undefined}>OT {m.otDays}{tx.raw("k241")}{m.otMinutes ? ` · ${hoursLabel(m.otMinutes, tx.en)}` : ""}</span>
                        </td>
                      );
                    })()}
                  </tr>
                );
                  })}
                </Fragment>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={data.days + 3} className="px-4 py-8 text-center text-sm text-(--ink-soft)">
                    {data.workers.length === 0 ? (canManage ? tx.raw("k389") : tx.raw("k390")) : tx.raw("k391")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap gap-3 border-t border-(--line) px-4 py-2 text-xs text-(--ink-soft)">
          <span className="text-(--tone-ok)">{tx.raw("k392")}</span>
          <span className="text-(--tone-warn)">{tx.raw("k393")}</span>
          <span className="text-(--tone-danger)">{tx.raw("k394")}</span>
          <span>{tx.raw("k395")}</span>
          <span>{tx.raw("k396")}</span>
          <span>{tx.raw("k397")}</span>
          <span>{tx.raw("k398")}</span>
          <span className="text-violet-700 dark:text-violet-300">{tx.raw("k399")}</span>
          <span>{tx.raw("k400")}</span>
        </div>
        {status && (
          <div role="status" className="mx-4 mb-3 rounded-lg border border-(--line) bg-(--bg-soft) px-3 py-2 text-sm">
            {status}
          </div>
        )}
      </div>

      {focus && focusWorker && (
        <div className="rounded-2xl border border-(--line) bg-(--bg) p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <b>
              {focusWorker.name} · {Number(focusDate.slice(8))} {monthLabel(tx, data.month)}
            </b>
            <span className="text-(--ink-soft)">{describe(tx, focusCell)}</span>
            <span className="flex-1" />
            <button type="button" onClick={() => setFocus(null)} className="text-xs underline">{tx.raw("k149")}</button>
          </div>
          {canOverride && focusDate <= data.today && !["o", "l", "r"].includes(focusCell?.s ?? "") && (
            <div className="mt-3">
              <TimeEditFix
                key={`${focus.employmentId}:${focusDate}`}
                employmentId={focus.employmentId}
                date={focusDate}
                inAt={focusCell?.inAt ?? null}
                outAt={focusCell?.outAt ?? null}
                shiftStart={focusWorker.shiftId ? minutesToHm(focusCell?.shift?.start ?? shiftOnDate(focusWorker, focusDate).start) : null}
                shiftEnd={focusWorker.shiftId ? minutesToHm(focusCell?.shift?.end ?? shiftOnDate(focusWorker, focusDate).end) : null}
                cell={focusCell ?? null}
              />
            </div>
          )}
          {canManage && focusCell?.ot && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => deleteOtAction({ employmentId: focus.employmentId, date: focusDate }), () => tx.raw("k401"))}
              className="ml-2 mt-3 rounded-full border border-(--line) px-3 py-1.5"
            >{tx.raw("k402")}</button>
          )}
        </div>
      )}

      {otForm && (
        <div className="rounded-2xl border border-violet-300 bg-(--bg) p-4 text-sm">
          <b>{tx.raw("k403")}{otForm.day} {monthLabel(tx, data.month)} · {otForm.employmentIds.length}{tx.raw("k239")}</b>
          <p className="mt-1 text-xs text-(--ink-soft)">
            {otForm.employmentIds.map((id) => data.workers.find((w) => w.employmentId === id)?.name).filter(Boolean).join(", ")}
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">{tx.raw("k404")}<input id="dw-ot-start" type="time" value={otForm.start} onChange={(e) => setOtForm({ ...otForm, start: e.target.value })} className="rounded-lg border border-(--line) bg-(--bg) px-2 py-1" />
            </label>
            <label className="flex flex-col gap-1">{tx.raw("k405")}<input id="dw-ot-end" type="time" value={otForm.end} onChange={(e) => setOtForm({ ...otForm, end: e.target.value })} className="rounded-lg border border-(--line) bg-(--bg) px-2 py-1" />
            </label>
            <span className="pb-1.5 font-bold text-violet-700">{tx.raw("k406")}{otForm.start && otForm.end ? hoursLabel(otMinutes(otForm.start, otForm.end), tx.en) : "—"}{tx.raw("k407")}</span>
            <label className="flex min-w-48 flex-1 flex-col gap-1">{tx.raw("k166")}<input id="dw-ot-note" value={otForm.note} onChange={(e) => setOtForm({ ...otForm, note: e.target.value })} className="rounded-lg border border-(--line) bg-(--bg) px-2 py-1" />
            </label>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                const f = otForm;
                run(
                  () => saveOtAction({ employmentIds: f.employmentIds, date: `${data.month}-${String(f.day).padStart(2, "0")}`, start: f.start, end: f.end, note: f.note }),
                  (r) => tx("k408", { p0: String(f.start), p1: String(f.end), p2: String(r.done ?? 0) }),
                );
                setOtForm(null);
              }}
              className="rounded-full bg-violet-600 px-4 py-1.5 font-semibold text-white disabled:opacity-40"
            >{tx.raw("k409")}</button>
            <button type="button" onClick={() => setOtForm(null)} className="rounded-full border border-(--line) px-4 py-1.5">{tx.raw("k171")}</button>
          </div>
        </div>
      )}

      {shiftFor && (() => {
        const withEmployment = data.workers.filter((w) => w.employmentId && !w.leftOn);
        const shiftSelect = (value: string, onChange: (v: string) => void, id: string, label?: string, allowCustom = false) => (
          <select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="rounded-lg border border-(--line) bg-(--bg) px-2 py-1">
            {!data.shifts.some((s) => s.id === value) && value !== CUSTOM_OPTION && <option value="">{tx.raw("k410")}</option>}
            {data.shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {minutesToHm(s.start)}–{minutesToHm(s.end)}
              </option>
            ))}
            {allowCustom && <option value={CUSTOM_OPTION}>{tx.raw("k411")}</option>}
          </select>
        );
        const customInvalid = shiftFor.week.some((v) => {
          if (!v.startsWith(CUSTOM_PREFIX)) return false;
          const [a = "", b = ""] = v.slice(CUSTOM_PREFIX.length).split("-");
          return !a || !b || b <= a;
        });
        return (
          <div className="rounded-2xl border border-(--line) bg-(--bg) p-4 text-sm">
            <b>{tx.raw("k412")}{shiftFor.all ? tx("k413", { p0: String(withEmployment.length) }) : shiftFor.name}</b>
            {data.shifts.length === 0 ? (
              <p className="mt-2 text-(--ink-soft)">{tx.raw("k414")}</p>
            ) : (
              <div className="mt-3 flex flex-col gap-3">
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={tx.raw("k415")}>
                  {[
                    { v: false, label: tx.raw("k416") },
                    { v: true, label: tx.raw("k417") },
                  ].map((o) => (
                    <button
                      key={o.label}
                      type="button"
                      role="radio"
                      aria-checked={shiftFor.perDay === o.v}
                      onClick={() => setShiftFor({ ...shiftFor, perDay: o.v, week: o.v ? shiftFor.week : Array<string>(7).fill(shiftFor.week.find((v) => !v.startsWith(CUSTOM_PREFIX)) ?? "") })}
                      className={cn(
                        "rounded-full border px-3 py-1",
                        shiftFor.perDay === o.v ? "border-(--brand-navy) bg-(--brand-navy)/10 font-semibold text-(--brand-navy)" : "border-(--line) text-(--ink-soft)",
                      )}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                {shiftFor.perDay ? (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {WEEKDAY_SHORT.map((d, i) => {
                      const value = shiftFor.week[i] ?? "";
                      const setDay = (v: string) => setShiftFor({ ...shiftFor, week: shiftFor.week.map((x, j) => (j === i ? v : x)) });
                      const custom = value.startsWith(CUSTOM_PREFIX) ? value.slice(CUSTOM_PREFIX.length).split("-") : null;
                      return (
                        <div key={d} className="flex flex-wrap items-center gap-2">
                          <span className="w-6 shrink-0 font-semibold">{tx.label(d)}</span>
                          {shiftSelect(
                            custom ? CUSTOM_OPTION : value,
                            (v) => {
                              if (v !== CUSTOM_OPTION) return setDay(v);
                              // เริ่มจากเวลาของกะที่เลือกอยู่ แก้เฉพาะส่วนที่ต่าง
                              const cur = data.shifts.find((s) => s.id === value) ?? data.shifts.find((s) => shiftFor.week.includes(s.id));
                              setDay(`${CUSTOM_PREFIX}${minutesToHm(cur?.start ?? 480)}-${minutesToHm(cur?.end ?? 1020)}`);
                            },
                            `dw-shift-${i}`,
                            tx("k418", { p0: String(tx.label(d)) }),
                            true,
                          )}
                          {custom && (
                            <span className="flex items-center gap-1">
                              <input type="time" aria-label={tx("k419", { p0: String(tx.label(d)) })} value={custom[0] ?? ""} onChange={(e) => setDay(`${CUSTOM_PREFIX}${e.target.value}-${custom[1] ?? ""}`)} className="rounded-lg border border-(--line) bg-(--bg) px-2 py-1" />
                              –
                              <input type="time" aria-label={tx("k420", { p0: String(tx.label(d)) })} value={custom[1] ?? ""} onChange={(e) => setDay(`${CUSTOM_PREFIX}${custom[0] ?? ""}-${e.target.value}`)} className="rounded-lg border border-(--line) bg-(--bg) px-2 py-1" />
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <label className="flex flex-col gap-1">{tx.raw("k421")}{shiftSelect(shiftFor.week[0] ?? "", (v) => setShiftFor({ ...shiftFor, week: Array<string>(7).fill(v) }), "dw-shift")}
                  </label>
                )}
                <p className="text-xs text-(--ink-soft)">
                  {shiftFor.perDay
                    ? tx.raw("k422")
                    : tx.raw("k423")}
                </p>
                {customInvalid && <p className="text-xs text-(--tone-warn)">{tx.raw("k424")}</p>}
                <div className="flex flex-wrap items-end gap-3">
                  <label className="flex flex-col gap-1">{tx.raw("k425")}<input id="dw-shift-from" type="date" value={shiftFor.from} onChange={(e) => setShiftFor({ ...shiftFor, from: e.target.value })} className="rounded-lg border border-(--line) bg-(--bg) px-2 py-1" />
                  </label>
                  {withEmployment.length > 1 && (
                    <label className="flex items-center gap-2 py-1">
                      <input type="checkbox" checked={shiftFor.all} onChange={(e) => setShiftFor({ ...shiftFor, all: e.target.checked })} />{tx.raw("k426")}{withEmployment.length}{tx.raw("k427")}</label>
                  )}
                </div>
                {shiftFor.from < data.today && <p className="text-xs text-(--tone-warn)">{tx.raw("k428")}</p>}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={pending || shiftFor.week.some((id) => !id) || customInvalid}
                    onClick={() => {
                      const f = shiftFor;
                      const employmentIds = f.all ? withEmployment.map((w) => w.employmentId!) : [f.employmentId];
                      run(() => assignShiftAction({ employmentIds, week: f.week, from: f.from }), () => tx("k430", { p0: String(f.all ? tx("k429", { p0: String(employmentIds.length) }) : f.name) }));
                      setShiftFor(null);
                    }}
                    className="rounded-full bg-(--ink) px-4 py-1.5 font-semibold text-(--bg) disabled:opacity-40"
                  >{tx.raw("k431")}</button>
                  <button type="button" onClick={() => setShiftFor(null)} className="rounded-full border border-(--line) px-4 py-1.5">{tx.raw("k171")}</button>
                </div>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
