import { readData } from "@/lib/data-api/read";
import { Fragment } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { requireOrg, hasPermission } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { WorkerTabs } from "@/modules/daily_worker/components/worker-tabs";
import { DW_PERMS } from "@/modules/daily_worker/permissions";
import { bangkokToday } from "@/modules/daily_worker/lib/data";
import { baht, hoursLabel, monthCounts, owedOn, shiftMonth, type WorkerMonth } from "@/modules/daily_worker/lib/types";
import { MoneySource } from "@/modules/daily_worker/components/money-source";
import { METHOD_LABEL } from "@/modules/requests/lib/types";
import { PayForm, VoidPayment } from "@/modules/daily_worker/components/pay-form";
import { PayTabs } from "@/modules/daily_worker/components/pay-tabs";
import { canSeeWorkerOt } from "@/modules/daily_worker/lib/ot-access";
import { type UnlinkedWorker } from "@/modules/daily_worker/lib/unlinked-pay";
import type { AreaTx } from "@/lib/area-tx/core";
import { getAreaTx } from "@/lib/area-tx/server";
import { PlaceBar, PlaceHeading, PlaceRow } from "@/modules/daily_worker/components/place-bar";
import { groupByPlace, inPlace, pickPlace } from "@/modules/daily_worker/lib/places";
import { PlacePanel } from "@/modules/daily_worker/components/place-panel";
import type { Places } from "@/modules/daily_worker/lib/places";

export const dynamic = "force-dynamic";

const WD = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัส", "ศุกร์", "เสาร์"];
const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

function shiftDate(date: string, delta: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
const monthTitle = (tx: AreaTx, m: string) => `${tx.label(MONTHS[Number(m.slice(5, 7)) - 1])} ${Number(m.slice(0, 4)) + (tx.en ? 0 : 543)}`;

/**
 * จ่ายเงินคนงาน (บัญชีค้างจ่าย — ผู้ใช้ตกลง 19/10/2569)
 *   วัน: ทุกคนในวันนั้น ยกมา / ได้วันนี้ / ค้างรวม / จ่ายวันนี้ / คงเหลือ + ที่มาของตัวเลขทุกตัว
 *   เดือน: ยกมา / ได้ทั้งเดือน / จ่ายทั้งเดือน / คงเหลือสิ้นเดือน
 * เงินอยู่หน้านี้กับหน้ารายคนเท่านั้น (หน้าลงเวลาวันนี้ไม่มีตัวเงิน — "ไม่งั้นจะซ้ำซ้อน")
 */
export default async function DailyWorkerPayPage({ searchParams }: { searchParams: Promise<{ date?: string; month?: string; place?: string; manage?: string }> }) {
  const tx = await getAreaTx("pay-page");
  const session = await requireOrg();


  const sp = await searchParams;
  const today = bangkokToday();
  const monthView = !!sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month);
  const date = !monthView && sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today ? sp.date : today;
  const month = monthView ? sp.month! : date.slice(0, 7);
  const d = new Date(`${date}T12:00:00+07:00`);
  const dayTitle = `${tx.label(WD[d.getUTCDay()])} ${Number(date.slice(8))} ${tx.label(MONTHS[Number(date.slice(5, 7)) - 1])} ${Number(date.slice(0, 4)) + (tx.en ? 0 : 543)}`;  const _data = await readData("dw.pay", { ...sp });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { res, unlinked, places } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const canPay = hasPermission(session, DW_PERMS.manage) || hasPermission(session, DW_PERMS.pay);
  const canAdvance = hasPermission(session, DW_PERMS.pay);

  const allRows = res ? [...res.money.values()] : [];
  const picked = pickPlace(places, sp.place);
  const empOf = (r: (typeof allRows)[number]) => r.worker.employmentId;
  const rows = inPlace(places, allRows, empOf, picked);
  const placeQuery = picked ? `&place=${picked}` : "";
  const dayOf = (r: (typeof rows)[number]) => r.days.find((x) => x.date === date);
  const sum = (f: (r: (typeof rows)[number]) => number) => Math.round(rows.reduce((s, r) => s + f(r), 0) * 100) / 100;


  return (
    <AppScaffold title={tx.raw("k92")} width="max-w-none">
      <WorkerTabs active="pay" />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <PayTabs active={monthView ? "month" : "day"} month={month} date={monthView ? undefined : date} canSetPay={canAdvance} canSeeOt={canSeeWorkerOt(session)} place={picked} />
          <span className="flex-1" />
          <Link
            href={`/daily-workers/pay-report?${monthView ? `month=${month}` : `date=${date}`}${placeQuery}`}
            className="inline-flex items-center gap-1 rounded-full border border-(--line) px-3 py-1.5 text-sm hover:bg-(--bg-soft)"
          >
            <FileText className="h-4 w-4" /> PDF {monthView ? tx.raw("k128") : tx.raw("k129")}
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href={`?${monthView ? `month=${shiftMonth(month, -1)}` : `date=${shiftDate(date, -1)}`}${placeQuery}`}
            className="rounded-full border border-(--line) bg-(--bg) p-2 hover:bg-(--bg-soft)"
            aria-label={tx.raw("k130")}
          >
            <ChevronLeft className="h-4 w-4" />
          </Link>
          <div className="flex flex-1 items-center justify-center rounded-full border border-(--line) bg-(--bg) py-2 text-sm font-semibold">
            {monthView ? monthTitle(tx, month) : dayTitle}
          </div>
          {(monthView ? month < today.slice(0, 7) : date < today) ? (
            <Link
              href={`?${monthView ? `month=${shiftMonth(month, 1)}` : `date=${shiftDate(date, 1)}`}${placeQuery}`}
              className="rounded-full border border-(--line) bg-(--bg) p-2 hover:bg-(--bg-soft)"
              aria-label={tx.raw("k131")}
            >
              <ChevronRight className="h-4 w-4" />
            </Link>
          ) : (
            <span className="rounded-full border border-(--line) p-2 opacity-30" aria-hidden>
              <ChevronRight className="h-4 w-4" />
            </span>
          )}
        </div>

        {res && (
          <PlaceBar places={places} rows={allRows} empOf={empOf} selected={picked} href={(p) => `?${monthView ? `month=${month}` : `date=${date}`}${p ? `&place=${p}` : ""}`} canManage={hasPermission(session, DW_PERMS.manage)} manageHref={`?${monthView ? `month=${month}` : `date=${date}`}${placeQuery}${sp.manage ? "" : "&manage=1"}`} panel={sp.manage && hasPermission(session, DW_PERMS.manage) ? <PlacePanel /> : undefined} />
        )}

        {!res ? (
          <div className="rounded-2xl border border-(--line) bg-(--bg) p-6 text-sm text-(--ink-soft)">{tx.raw("k132")}</div>
        ) : monthView ? (
          <>
            <MonthTable rows={rows} month={month} places={places} />
            {picked && picked !== "none" ? null : unlinked === "error" ? (
              <p className="text-sm text-(--tone-danger)">{tx.raw("k133")}</p>
            ) : (
              unlinked && unlinked.length > 0 && <UnlinkedTable people={unlinked} month={month} />
            )}
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Stat label={tx("k134", { p0: String(rows.length) })} value={baht(sum((r) => dayOf(r)?.earned ?? 0))} />
              <Stat label={tx.raw("k135")} value={baht(sum((r) => Math.max(0, (dayOf(r)?.carried ?? r.opening) + (dayOf(r)?.earned ?? 0))))} tone="warn" />
              <Stat label={tx.raw("k136")} value={baht(sum((r) => dayOf(r)?.paid ?? 0))} tone="ok" />
              <Stat label={tx.raw("k137")} value={baht(sum((r) => Math.max(0, dayOf(r)?.balance ?? r.opening)))} />
              <Stat label={tx.raw("k138")} value={baht(sum((r) => Math.max(0, -(dayOf(r)?.balance ?? r.opening))))} tone="bad" />
            </div>

            <ul className="flex flex-col gap-2">
              {groupByPlace(places, rows, empOf).map((g) => (
                <Fragment key={g.id ?? "all"}>
                  {g.id && (
                    <li>
                      <PlaceHeading name={g.name} count={g.rows.length} />
                    </li>
                  )}
                  {g.rows.map((r) => {
                const day = dayOf(r);
                const w = r.worker;
                const cell = w.cells[Number(date.slice(8))];
                const owed = day ? owedOn(r.days, date) : 0;
                const allPay = res.payments.filter((p) => p.employmentId === w.employmentId);
                return (
                  <li key={w.employmentId} className="rounded-2xl border border-(--line) bg-(--bg)">
                    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <Link href={`/daily-workers/w/${w.employmentId}?month=${month}`} className="min-w-0 flex-1 basis-40">
                        <b className="block truncate text-sm hover:underline">{w.name}</b>
                        <span className="block text-xs text-(--ink-soft)">
                          {w.employeeCode ?? ""} · {w.dailyWage === null ? <span className="text-(--tone-warn)">{tx.raw("k139")}{canAdvance && tx.raw("k140")}</span> : tx("k141", { p0: String(baht(w.dailyWage)) })}
                        </span>
                      </Link>
                      <dl className="grid grid-cols-4 gap-x-3 text-right text-xs tabular-nums sm:gap-x-5">
                        <Cell k={tx.raw("k9")} v={baht(day?.carried ?? r.opening)} />
                        <Cell k={tx.raw("k28")} v={day?.earned ? `+${baht(day.earned)}` : "0"} />
                        <Cell k={tx.raw("k142")} v={day?.paid ? `−${baht(day.paid)}` : "—"} />
                        <Cell k={tx.raw("k12")} v={baht(day?.balance ?? r.opening)} tone={(day?.balance ?? 0) < 0 ? "bad" : (day?.balance ?? 0) > 0 ? "warn" : "ok"} />
                      </dl>
                      {canPay && day && (
                        <PayForm employmentId={w.employmentId!} name={w.name} date={date} owed={owed} earnedToday={day.earned} canAdvance={canAdvance} />
                      )}
                    </div>
                    {day && (
                      <details className="border-t border-(--line) px-4 py-2">
                        <summary className="cursor-pointer text-xs font-semibold text-sky-700 dark:text-sky-300">{tx.raw("k143")}</summary>
                        <div className="mt-2">
                          <MoneySource day={day} cell={cell} employmentId={w.employmentId!} allPayments={allPay} />
                          {day.payments.length > 0 && (canAdvance || canPay) && (
                            <div className="mt-2 flex flex-wrap gap-3">
                              {day.payments.map((p) => (
                                <span key={p.id} className="text-xs text-(--ink-soft)">{tx.raw("k144")}{baht(p.amount)} · <VoidPayment id={p.id} />
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </details>
                    )}
                  </li>
                );
                  })}
                </Fragment>
              ))}
              {rows.length === 0 && <li className="rounded-2xl border border-(--line) bg-(--bg) p-6 text-center text-sm text-(--ink-soft)">{tx.raw("k145")}</li>}
            </ul>
            <p className="text-xs text-(--ink-soft)">{tx.raw("k146")}</p>
          </>
        )}
      </div>
    </AppScaffold>
  );
}

async function MonthTable({
  rows,
  month,
  places,
}: {
  places: Places;
  rows: { worker: { employmentId: string | null; name: string; employeeCode: string | null; shiftId: string | null; cells: WorkerMonth["cells"] }; opening: number; earned: number; paid: number; closing: number; days: { payments: { id: string; date: string; amount: number; kind: string }[] }[] }[];
  month: string;
}) {
  const tx = await getAreaTx("pay-page");
  const s = (f: (r: (typeof rows)[number]) => number) => Math.round(rows.reduce((t, r) => t + f(r), 0) * 100) / 100;
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={tx.raw("k147")} value={baht(s((r) => r.opening))} />
        <Stat label={tx.raw("k10")} value={baht(s((r) => r.earned))} />
        <Stat label={tx.raw("k11")} value={baht(s((r) => r.paid))} tone="ok" />
        <Stat label={tx.raw("k148")} value={baht(s((r) => r.closing))} tone="warn" />
      </div>
      <div className="overflow-x-auto rounded-2xl border border-(--line) bg-(--bg)">
        <table className="w-full min-w-[880px] text-sm">
          <thead className="bg-(--bg-soft) text-xs text-(--ink-soft)">
            <tr>
              <th className="px-3 py-2 text-left font-semibold">{tx.raw("k92")}</th>
              <th className="px-3 py-2 text-left font-semibold">{tx.raw("k149")}</th>
              <th className="px-3 py-2 text-right font-semibold">{tx.raw("k9")}</th>
              <th className="px-3 py-2 text-right font-semibold">{tx.raw("k10")}</th>
              <th className="px-3 py-2 text-right font-semibold">{tx.raw("k11")}</th>
              <th className="px-3 py-2 text-left font-semibold">{tx.raw("k150")}</th>
              <th className="px-3 py-2 text-right font-semibold">{tx.raw("k12")}</th>
            </tr>
          </thead>
          <tbody>
            {groupByPlace(places, rows, (x) => x.worker.employmentId).map((g) => (
              <Fragment key={g.id ?? "all"}>
                {g.id && <PlaceRow name={g.name} count={g.rows.length} colSpan={7} />}
                {g.rows.map((r) => (
              <tr key={r.worker.employmentId} className="border-t border-(--line) tabular-nums">
                <td className="px-3 py-2">
                  <Link href={`/daily-workers/w/${r.worker.employmentId}?month=${month}`} className="font-medium hover:underline">
                    {r.worker.name}
                  </Link>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs text-(--ink-soft)">
                  {(() => {
                    const m = monthCounts(r.worker.cells);
                    // วันที่มาแต่ไม่ได้ค่าแรง (ยังไม่ผูกกะ / ยังไม่ตั้งค่าแรง) — เดิม "ได้ทั้งเดือน 0" เฉย ๆ ไม่บอกเหตุผล
                    const unpaid = Object.values(r.worker.cells).filter((c) => c.s === "m" && !c.pay).length;
                    return (
                      <>{tx.raw("k151")}<b className="text-(--ink)">{m.worked}</b>{tx.raw("k152")}{m.off + m.leave}
                        {m.absent > 0 && <span className="text-(--tone-danger)">{tx.raw("k153")}{m.absent}</span>} · OT {m.otDays}{tx.raw("k89")}{m.otMinutes ? ` (${hoursLabel(m.otMinutes, tx.en)})` : ""}
                        {unpaid > 0 && (
                          <span className="block font-medium text-(--tone-danger)">
                            {unpaid}{tx.raw("k154")}{r.worker.shiftId === null ? tx.raw("k155") : tx.raw("k156")}
                          </span>
                        )}
                      </>
                    );
                  })()}
                </td>
                <td className="px-3 py-2 text-right">{baht(r.opening)}</td>
                <td className="px-3 py-2 text-right">+{baht(r.earned)}</td>
                <td className="px-3 py-2 text-right text-(--tone-ok)">−{baht(r.paid)}</td>
                <td className="px-3 py-2"><PayDates list={r.days.flatMap((d) => d.payments).map((p) => ({ id: p.id, date: p.date, amount: p.amount, tag: p.kind === "advance" ? tx.raw("k157") : "" }))} /></td>
                <td className={`px-3 py-2 text-right font-semibold ${r.closing < 0 ? "text-(--tone-danger)" : ""}`}>{baht(r.closing)}</td>
              </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-(--ink-soft)">{tx.raw("k158")}</p>
    </>
  );
}

const shortDay = (tx: AreaTx, ymd: string) => `${Number(ymd.slice(8, 10))} ${tx.label(MONTHS[Number(ymd.slice(5, 7)) - 1])}`;

/** วันที่จ่าย ทีละก้อน — มีเกิน 3 ก้อนพับไว้ ไม่ให้แถวสูงเกิน */
async function PayDates({ list }: { list: { id: string; date: string; amount: number; tag: string }[] }) {
  const tx = await getAreaTx("pay-page");
  if (list.length === 0) return <span className="text-xs text-(--ink-soft)">{tx.raw("k159")}</span>;
  const line = (p: (typeof list)[number]) => (
    <li key={p.id} className="whitespace-nowrap">
      {shortDay(tx, p.date)} <b className="text-(--ink)">{baht(p.amount)}</b>
      {p.tag && <> · {p.tag}</>}
    </li>
  );
  if (list.length <= 3) return <ul className="text-xs text-(--ink-soft)">{list.map(line)}</ul>;
  return (
    <details className="text-xs text-(--ink-soft)">
      <summary className="cursor-pointer whitespace-nowrap">{tx.raw("k144")}{list.length}{tx.raw("k160")}{shortDay(tx, list.at(-1)!.date)}</summary>
      <ul className="mt-1">{list.map(line)}</ul>
    </details>
  );
}

/** คนงานที่พิมพ์ชื่อไว้ — จ่ายเงินสด/โอนนอกบัญชีค่าแรง แยกตารางไม่รวมยอดข้างบน */
async function UnlinkedTable({ people, month }: { people: UnlinkedWorker[]; month: string }) {
  const tx = await getAreaTx("pay-page");
  const s = (f: (p: UnlinkedWorker) => number) => Math.round(people.reduce((t, p) => t + f(p), 0) * 100) / 100;
  return (
    <section className="flex flex-col gap-2" data-testid="unlinked-workers">
      <div>
        <h2 className="text-sm font-bold">{tx.raw("k161")}{people.length}{tx.raw("k162")}</h2>
        <p className="text-xs text-(--ink-soft)">{tx.raw("k163")}{" "}
          <Link href={`/requests/people?month=${month}&who=worker`} className="text-(--app-strong) hover:underline">{tx.raw("k164")}</Link>
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {people.map((p) => (
          <li key={p.key} className="rounded-2xl border border-(--line) bg-(--bg) px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
              <b>{p.name}</b>
              <span className="text-xs tabular-nums text-(--ink-soft)">{tx.raw("k165")}<b className="text-(--ink)">{baht(p.earned)}</b>{tx.raw("k166")}<b className="text-(--tone-ok)">{baht(p.paid)}</b>{tx.raw("k167")}<b className={p.owed > 0 ? "text-(--tone-warn)" : "text-(--ink)"}>{baht(p.owed)}</b>
                {p.pending > 0 && <>{tx.raw("k168")}{p.pending}{tx.raw("k115")}</>}
              </span>
            </div>
            <ul className="mt-2 flex flex-col divide-y divide-(--line) text-xs tabular-nums">
              {p.items.map((r) => {
                const pays = r.payments.filter((x) => !x.voided);
                return (
                  <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-1.5">
                    <Link href={`/daily-workers/pay/ot?month=${month}&id=${r.id}`} className="min-w-0 hover:underline">{tx.raw("k169")}{shortDay(tx, r.workDate)} · {r.title}
                    </Link>
                    <b className="text-right">{r.netAmount > 0 ? baht(r.netAmount) : tx.raw("k113")}</b>
                    <span className="col-span-2 text-(--ink-soft)">
                      {r.status === "pending"
                        ? tx.raw("k170")
                        : pays.length > 0
                          ? pays.map((x) => tx("k171", { p0: String(shortDay(tx, x.paidOn)), p1: String(baht(x.amount)), p2: String(tx.label(METHOD_LABEL[x.method])) })).join(" · ")
                          : tx.raw("k159")}
                    </span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
      <p className="text-right text-sm font-semibold tabular-nums">{tx.raw("k172")}{baht(s((p) => p.earned))}{tx.raw("k166")}{baht(s((p) => p.paid))}{tx.raw("k167")}{baht(s((p) => p.owed))}</p>
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" | "bad" }) {
  const color = tone === "ok" ? "text-(--tone-ok)" : tone === "warn" ? "text-(--tone-warn)" : tone === "bad" ? "text-(--tone-danger)" : "";
  return (
    <div className="rounded-2xl border border-(--line) bg-(--bg) p-3 text-center">
      <p className="text-xs text-(--ink-soft)">{label}</p>
      <p className={`text-lg font-bold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

function Cell({ k, v, tone }: { k: string; v: string; tone?: "ok" | "warn" | "bad" }) {
  const color = tone === "bad" ? "text-(--tone-danger)" : tone === "warn" ? "text-(--tone-warn)" : "";
  return (
    <div>
      <dt className="text-[11px] text-(--ink-soft)">{k}</dt>
      <dd className={`m-0 font-semibold ${color}`}>{v}</dd>
    </div>
  );
}
