import { inPlace, pickPlace } from "@/modules/daily_worker/lib/places";
import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { redirect } from "next/navigation";

import { bangkokToday, summarize, type WorkerMoney } from "@/modules/daily_worker/lib/data";
import { baht, shiftLabel } from "@/modules/daily_worker/lib/types";
import { PrintButton } from "@/modules/daily_worker/components/print-button";
import { getAreaTx } from "@/lib/area-tx/server";
import type { AreaTx } from "@/lib/area-tx/core";

export const dynamic = "force-dynamic";
export const metadata = { title: "เอกสารค่าแรงคนงาน · Smartboss" };

const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const WD = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const STATUS: Record<string, string> = { m: "มา", s: "สาย", x: "ขาด", n: "ไม่มา", o: "หยุด", l: "ลา", r: "หยุดกะ" };
const thDay = (tx: AreaTx, date: string) => `${Number(date.slice(8))} ${tx.label(MONTHS[Number(date.slice(5, 7)) - 1])} ${Number(date.slice(0, 4)) + (tx.en ? 0 : 543)}`;
const thMonth = (tx: AreaTx, m: string) => `${tx.label(MONTHS[Number(m.slice(5, 7)) - 1])} ${Number(m.slice(0, 4)) + (tx.en ? 0 : 543)}`;

/**
 * เอกสารค่าแรงคนงาน (PDF) — ผู้ใช้ขอ 19/10/2569 "วันนี้ได้เท่าไหร่ เดือนนั้นได้เท่าไหร่ ยอดจ่ายไปเท่าไหร่ทั้งเดือน"
 *   ?date=   ใบจ่ายเงินประจำวัน: ทุกคน ยกมา/ได้วันนี้ (แยกค่าแรง หัก OT)/จ่าย/คงเหลือ + ช่องเซ็นรับเงิน
 *   ?month=  สรุปทั้งเดือนทุกคน + รายวันของแต่ละคนหน้าละคน (&employment= เฉพาะคนเดียว)
 * อยู่นอกกลุ่ม (shell) ให้ไม่มีเมนูแอปติดตอนพิมพ์ · ตัวเลขทั้งหมดมาจาก loadMoney ตัวเดียวกับหน้าจ่ายเงิน
 */
export default async function PayReportPage({ searchParams }: { searchParams: Promise<{ date?: string; month?: string; employment?: string; place?: string }> }) {
  const tx = await getAreaTx("pay-page");

  const sp = await searchParams;
  const today = bangkokToday();
  const monthMode = !!sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month);
  const date = !monthMode && sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today ? sp.date : today;
  const month = monthMode ? sp.month! : date.slice(0, 7);
  const generatedAt = new Intl.DateTimeFormat(tx.en ? "en-GB" : "th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date());
  const r2 = (n: number) => Math.round(n * 100) / 100;  const _data = await readData("dw.payReport", { ...sp });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { res, unlinked: allUnlinked, places } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  let rows = [...res.money.values()];
  // เลือกสถานที่มาจากหน้าจ่ายเงิน = เอกสารมีเฉพาะคนของที่นั้น และบอกชื่อที่หัวเอกสาร
  const picked = sp.employment ? "" : pickPlace(places, sp.place);
  rows = inPlace(places, rows, (r) => r.worker.employmentId, picked);
  const unlinked = picked && picked !== "none" ? [] : allUnlinked;
  const placeName = picked === "none" ? tx.raw("k251") : places.places.find((p) => p.id === picked)?.name;
  if (sp.employment) rows = rows.filter((r) => r.worker.employmentId === sp.employment);

  return (
    <div className="min-h-screen bg-(--bg-soft) text-(--ink) print:bg-white">
      <style>{`
        @page { size: A4; margin: 12mm; }
        @media print { html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
        .doc table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
        .doc th, .doc td { border: 1px solid #d4dbd7; padding: 4px 6px; }
        .doc th { background: #eef3f0; font-weight: 600; }
        .doc td.n, .doc th.n { text-align: right; font-variant-numeric: tabular-nums; }
        @media screen and (max-width: 640px) { .doc table { display: block; overflow-x: auto; white-space: nowrap; } }
      `}</style>
      <div className="border-b border-(--line) bg-(--bg) print:hidden">
        <div className="mx-auto flex max-w-[210mm] flex-wrap items-center gap-3 px-4 py-3">
          <Link href={`/daily-workers/pay?${monthMode ? `month=${month}` : `date=${date}`}${picked ? `&place=${picked}` : ""}`} className="text-sm text-(--ink-soft) hover:text-(--ink)">{tx.raw("k1")}</Link>
          <span className="ml-auto" />
          <PrintButton />
        </div>
      </div>

      <main data-paper className="doc mx-auto my-6 max-w-[210mm] bg-white px-6 py-8 text-black shadow print:m-0 print:max-w-none print:p-0 print:shadow-none sm:px-10">
        {monthMode ? (
          <>
            <h1 className="text-lg font-bold">{tx.raw("k2")}{thMonth(tx, month)}{placeName ? ` · ${placeName}` : ""}</h1>
            <p className="mb-4 text-xs text-neutral-600">{tx.raw("k3")}{generatedAt}{tx.raw("k4")}{thDay(tx, res.data.today.startsWith(month) ? res.data.today : `${month}-${String(res.data.days).padStart(2, "0")}`)}
            </p>
            <table>
              <thead>
                <tr>
                  <th>{tx.raw("k5")}</th>
                  <th className="n">{tx.raw("k6")}</th>
                  <th className="n">{tx.raw("k7")}</th>
                  <th className="n">{tx.raw("k8")}</th>
                  <th className="n">{tx.raw("k9")}</th>
                  <th className="n">{tx.raw("k10")}</th>
                  <th className="n">{tx.raw("k11")}</th>
                  <th className="n">{tx.raw("k12")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const s = summarize(r.worker);
                  return (
                    <tr key={r.worker.employmentId}>
                      <td>{r.worker.name} {r.worker.employeeCode && <span className="text-neutral-500">({r.worker.employeeCode})</span>}</td>
                      <td className="n">{s.present}</td>
                      <td className="n">{s.lateMin + s.earlyMin}</td>
                      <td className="n">{s.absent}</td>
                      <td className="n">{baht(r.opening)}</td>
                      <td className="n">{baht(r.earned)}</td>
                      <td className="n">{baht(r.paid)}</td>
                      <td className="n">{baht(r.closing)}</td>
                    </tr>
                  );
                })}
                <tr>
                  <th>{tx.raw("k13")}</th>
                  <th className="n" colSpan={3}></th>
                  <th className="n">{baht(r2(rows.reduce((t, r) => t + r.opening, 0)))}</th>
                  <th className="n">{baht(r2(rows.reduce((t, r) => t + r.earned, 0)))}</th>
                  <th className="n">{baht(r2(rows.reduce((t, r) => t + r.paid, 0)))}</th>
                  <th className="n">{baht(r2(rows.reduce((t, r) => t + r.closing, 0)))}</th>
                </tr>
              </tbody>
            </table>
            <p className="mt-1 text-[10.5px] text-neutral-600">{tx.raw("k14")}</p>

            {unlinked.length > 0 && (
              <>
                <h2 className="mt-6 text-sm font-bold">{tx.raw("k15")}</h2>
                <p className="mb-1 text-[10.5px] text-neutral-600">{tx.raw("k16")}</p>
                <table>
                  <thead>
                    <tr>
                      <th>{tx.raw("k17")}</th>
                      <th className="n">{tx.raw("k18")}</th>
                      <th className="n">{tx.raw("k19")}</th>
                      <th className="n">{tx.raw("k20")}</th>
                      <th>{tx.raw("k21")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unlinked.map((p) => {
                      const pays = p.items.flatMap((x) => x.payments.filter((y) => !y.voided));
                      return (
                        <tr key={p.key}>
                          <td>{p.name}{p.pending > 0 && tx("k22", { p0: String(p.pending) })}</td>
                          <td className="n">{baht(p.earned)}</td>
                          <td className="n">{baht(p.paid)}</td>
                          <td className="n">{baht(p.owed)}</td>
                          <td>{pays.length > 0 ? pays.map((x) => `${thDay(tx, x.paidOn)} ${baht(x.amount)}`).join(" · ") : tx.raw("k23")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}

            {rows.map((r) => (
              <WorkerDays key={r.worker.employmentId} r={r} month={month} />
            ))}
          </>
        ) : (
          <>
            <h1 className="text-lg font-bold">{tx.raw("k24")}{thDay(tx, date)}{placeName ? ` · ${placeName}` : ""}</h1>
            <p className="mb-4 text-xs text-neutral-600">{tx.raw("k3")}{generatedAt}</p>
            <table>
              <thead>
                <tr>
                  <th>{tx.raw("k5")}</th>
                  <th>{tx.raw("k25")}</th>
                  <th className="n">{tx.raw("k9")}</th>
                  <th className="n">{tx.raw("k26")}</th>
                  <th className="n">{tx.raw("k27")}</th>
                  <th className="n">OT</th>
                  <th className="n">{tx.raw("k28")}</th>
                  <th className="n">{tx.raw("k29")}</th>
                  <th className="n">{tx.raw("k12")}</th>
                  <th style={{ width: "22%" }}>{tx.raw("k30")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const d = r.days.find((x) => x.date === date);
                  const c = r.worker.cells[Number(date.slice(8))];
                  return (
                    <tr key={r.worker.employmentId}>
                      <td>{r.worker.name}</td>
                      <td>
                        {c?.s ? tx.label(STATUS[c.s]) : "—"}
                        {c?.inAt && ` ${c.inAt}–${c.outAt ?? "?"}`}
                        {c?.lateMin ? tx("k31", { p0: String(c.lateMin) }) : ""}
                        {c?.earlyMin ? tx("k32", { p0: String(c.earlyMin) }) : ""}
                        {c?.edit ? tx("k33", { p0: String(c.edit.byName) }) : ""}
                      </td>
                      <td className="n">{baht(d?.carried ?? r.opening)}</td>
                      <td className="n">{c?.pay ? baht(c.pay.wage) : "—"}</td>
                      <td className="n">{c?.pay?.deduct ? `−${baht(c.pay.deduct)}` : ""}</td>
                      <td className="n">{c?.pay?.ot ? `+${baht(c.pay.ot)}` : ""}</td>
                      <td className="n">{baht(d?.earned ?? 0)}</td>
                      <td className="n">{d?.paid ? baht(d.paid) : ""}</td>
                      <td className="n">{baht(d?.balance ?? r.opening)}</td>
                      <td></td>
                    </tr>
                  );
                })}
                <tr>
                  <th colSpan={6}>{tx.raw("k13")}</th>
                  <th className="n">{baht(r2(rows.reduce((t, r) => t + (r.days.find((x) => x.date === date)?.earned ?? 0), 0)))}</th>
                  <th className="n">{baht(r2(rows.reduce((t, r) => t + (r.days.find((x) => x.date === date)?.paid ?? 0), 0)))}</th>
                  <th className="n">{baht(r2(rows.reduce((t, r) => t + (r.days.find((x) => x.date === date)?.balance ?? r.opening), 0)))}</th>
                  <th></th>
                </tr>
              </tbody>
            </table>
            <p className="mt-1 text-[10.5px] text-neutral-600">{tx.raw("k34")}</p>
            {rows.some((r) => r.days.find((x) => x.date === date)?.payments.some((p) => p.kind === "advance")) && (
              <p className="mt-2 text-[11px]">
                <b>{tx.raw("k35")}</b>{" "}
                {rows
                  .flatMap((r) => (r.days.find((x) => x.date === date)?.payments ?? []).filter((p) => p.kind === "advance").map((p) => tx("k36", { p0: String(r.worker.name), p1: String(baht(p.amount)), p2: String(p.note), p3: String(p.byName) })))
                  .join(" · ")}
              </p>
            )}
            <div className="mt-10 grid grid-cols-2 gap-10 text-xs">
              <div className="border-t border-neutral-400 pt-1 text-center">{tx.raw("k37")}</div>
              <div className="border-t border-neutral-400 pt-1 text-center">{tx.raw("k38")}</div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

async function WorkerDays({ r, month }: { r: WorkerMoney; month: string }) {
  const tx = await getAreaTx("pay-page");
  const w = r.worker;
  return (
    <section className="mt-8 print:break-before-page">
      <h2 className="text-base font-bold">
        {w.name} {w.employeeCode && <span className="font-normal text-neutral-500">({w.employeeCode})</span>} · {thMonth(tx, month)}
      </h2>
      <p className="mb-2 text-xs text-neutral-600">{tx.raw("k39")}{shiftLabel(w) ?? "-"}{tx.raw("k40")}{w.dailyWage === null ? tx.raw("k41") : tx("k42", { p0: String(baht(w.dailyWage)) })}{tx.raw("k43")}{baht(r.opening)}
      </p>
      <table>
        <thead>
          <tr>
            <th>{tx.raw("k44")}</th>
            <th>{tx.raw("k45")}</th>
            <th>{tx.raw("k46")}</th>
            <th className="n">{tx.raw("k47")}</th>
            <th className="n">{tx.raw("k26")}</th>
            <th className="n">{tx.raw("k27")}</th>
            <th className="n">OT</th>
            <th className="n">{tx.raw("k18")}</th>
            <th className="n">{tx.raw("k29")}</th>
            <th className="n">{tx.raw("k12")}</th>
          </tr>
        </thead>
        <tbody>
          {r.days.map((d) => {
            const c = w.cells[Number(d.date.slice(8))];
            return (
              <tr key={d.date}>
                <td>
                  {tx.label(WD[new Date(`${d.date}T12:00:00Z`).getUTCDay()])} {Number(d.date.slice(8))}
                </td>
                <td>
                  {c?.s ? tx.label(STATUS[c.s]) : "—"}
                  {c?.edit ? " *" : ""}
                </td>
                <td>{c?.inAt ? `${c.inAt}–${c.outAt ?? "?"}` : ""}</td>
                <td className="n">{(c?.lateMin ?? 0) + (c?.earlyMin ?? 0) || ""}</td>
                <td className="n">{c?.pay ? baht(c.pay.wage) : ""}</td>
                <td className="n">{c?.pay?.deduct ? `−${baht(c.pay.deduct)}` : ""}</td>
                <td className="n">{c?.pay?.ot ? `+${baht(c.pay.ot)}` : ""}</td>
                <td className="n">{d.earned ? baht(d.earned) : ""}</td>
                <td className="n">
                  {d.paid ? baht(d.paid) : ""}
                  {d.payments.some((p) => p.kind === "advance") ? tx.raw("k48") : ""}
                </td>
                <td className="n">{baht(d.balance)}</td>
              </tr>
            );
          })}
          <tr>
            <th colSpan={7}>{tx.raw("k49")}</th>
            <th className="n">{baht(r.earned)}</th>
            <th className="n">{baht(r.paid)}</th>
            <th className="n">{baht(r.closing)}</th>
          </tr>
        </tbody>
      </table>
      <p className="mt-1 text-[10.5px] text-neutral-600">{tx.raw("k50")}</p>
    </section>
  );
}
