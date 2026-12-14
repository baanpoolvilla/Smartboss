import Link from "next/link";
import { hasPermission } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { PrintButton } from "@/modules/daily_worker/components/print-button";
import { periodLabel, shiftPeriod } from "@/modules/salary/lib/types";
import { InternPayForm, InternRate, VoidInternPayment } from "@/modules/requests/components/intern-pay";
import { loadInternPeriod, loadInterns } from "@/modules/requests/lib/intern-pay";
import { requestsPage } from "@/modules/requests/lib/page";
import { bangkokToday, baht, thaiDate } from "@/modules/requests/lib/types";
import { REQ_PERMS } from "@/modules/requests/permissions";

export const dynamic = "force-dynamic";

/** ค่าแรงเด็กฝึกงาน — คนจ่ายเลือกเองว่าจ่ายถึงวันไหน (ปกติรายสัปดาห์) · วันที่จ่ายแล้วไม่ถูกนับซ้ำ */
export default async function InternPayPage({ searchParams }: { searchParams: Promise<{ to?: string; period?: string }> }) {
  const { session } = await requestsPage(REQ_PERMS.pay);
  const sp = await searchParams;
  const today = bangkokToday();
  const upTo = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) && sp.to <= today ? sp.to : today;
  const [{ rows, defaultRate }, sheet] = await Promise.all([loadInterns(session.orgId, upTo), loadInternPeriod(session.orgId, sp.period ?? null)]);
  const card = "rounded-(--radius) border border-(--line) bg-(--bg) p-4";

  return (
    <AppScaffold title="ค่าแรงเด็กฝึกงาน" backHref="/requests" width="max-w-3xl">
      <div className="flex flex-col gap-4">
        <section className={`${card} flex flex-col gap-3`}>
          <div className="flex items-center justify-between gap-2">
            <Link href={`?period=${shiftPeriod(sheet.period, -1)}`} scroll={false} className="rounded-(--radius) border border-(--line) px-3 py-1 text-sm text-(--ink) print:hidden" aria-label="รอบก่อนหน้า">◀</Link>
            <p className="text-center text-sm text-(--ink-soft)">
              รอบ {periodLabel(sheet.period)} ({thaiDate(sheet.startsOn)} – {thaiDate(sheet.endsOn)})
            </p>
            <Link href={`?period=${shiftPeriod(sheet.period, 1)}`} scroll={false} className="rounded-(--radius) border border-(--line) px-3 py-1 text-sm text-(--ink) print:hidden" aria-label="รอบถัดไป">▶</Link>
          </div>
          <div className="text-center">
            <p className="text-xs text-(--ink-soft)">จ่ายค่าแรงเด็กฝึกงานรวม</p>
            <p className="text-3xl font-bold tabular-nums text-(--ink)">{baht(sheet.total)}</p>
          </div>
          {sheet.people.map((p) => (
            <div key={p.name} className="border-t border-(--line) pt-2 text-sm text-(--ink)">
              <p className="flex justify-between gap-2 font-bold">
                <span>{p.name} · จ่าย {p.rounds.length} รอบ</span>
                <span className="tabular-nums">{baht(p.total)}</span>
              </p>
              <ol className="mt-1 flex flex-col gap-1">
                {p.rounds.map((r, i) => (
                  <li key={i} className="flex justify-between gap-2 pl-3">
                    <span>
                      รอบที่ {i + 1} · จ่าย {thaiDate(r.paidOn)} · มา {r.days.length} วัน ({thaiDate(r.days[0]!.date)} – {thaiDate(r.days[r.days.length - 1]!.date)}) · โดย {r.paidByName}
                      {r.note ? ` · ${r.note}` : ""}
                    </span>
                    <span className="tabular-nums">{baht(r.amount)}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {sheet.people.length > 0 && (
            <div className="self-center print:hidden">
              <PrintButton />
            </div>
          )}
        </section>

        <h2 className="text-base font-bold text-(--ink)">ยังไม่ได้จ่าย</h2>
        <form className="flex flex-wrap items-end gap-2 print:hidden" method="get">
          <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">
            คิดถึงวันที่
            <input type="date" name="to" defaultValue={upTo} max={today} className="h-10 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)" />
          </label>
          <button type="submit" className="h-10 rounded-(--radius) border border-(--line) bg-(--bg) px-4 text-sm font-semibold text-(--ink)">ดูยอด</button>
          <p className="w-full text-xs text-(--ink-soft)">ยอดค้างจ่าย = วันที่มาทำงานซึ่งยังไม่เคยบันทึกจ่าย × ค่าแรงรายวัน · ไม่หักมาสาย วันหยุดไม่ได้เงิน</p>
        </form>

        {rows.length === 0 && <p className={`${card} text-sm text-(--ink-soft)`}>ยังไม่มีเด็กฝึกงาน — ติ๊ก “เด็กฝึกงาน” ที่หน้าพนักงาน แท็บกะและวันหยุด</p>}

        {rows.map((r) => (
          <section key={r.employmentId} className={`${card} flex flex-col gap-3`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-bold text-(--ink)">
                {r.name} <span className="text-xs font-normal text-(--ink-soft)">{r.code}</span>
              </h2>
              <p className="text-lg font-bold tabular-nums text-(--ink)">ค้างจ่าย {baht(r.total)}</p>
            </div>
            {r.monthly ? (
              <p className="text-sm text-(--ink-soft)">คนนี้ตั้งเงินเดือนแบบรายเดือนไว้ จ่ายในรอบเงินเดือนแล้ว จึงไม่คิดที่นี่</p>
            ) : r.unpaid.length === 0 ? (
              <p className="text-sm text-(--ink-soft)">ไม่มีวันค้างจ่าย</p>
            ) : (
              <>
                <p className="text-sm text-(--ink-soft)">
                  มาทำงาน {r.unpaid.length} วัน: {r.unpaid.map((d) => `${thaiDate(d.date)} (${d.rate})`).join(", ")}
                </p>
                <InternPayForm key={`${upTo}:${r.total}`} employmentId={r.employmentId} name={r.name} upTo={upTo} total={r.total} />
              </>
            )}
            {r.payments.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-(--ink-soft)">ประวัติการจ่าย ({r.payments.length})</summary>
                <ul className="mt-2 flex flex-col gap-2">
                  {r.payments.map((p) => (
                    <li key={p.id} className={`border-t border-(--line) pt-2 ${p.voidedAt ? "text-(--ink-soft) line-through" : "text-(--ink)"}`}>
                      <strong className="tabular-nums">{baht(p.amount)}</strong> · {p.days.length} วัน ({thaiDate(p.days[0]!.date)} – {thaiDate(p.days[p.days.length - 1]!.date)}) · จ่ายโดย {p.paidByName} {thaiDate(p.createdAt.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }))}
                      {p.note ? ` · ${p.note}` : ""}{" "}
                      {p.voidedAt ? `(ยกเลิกโดย ${p.voidedByName})` : <VoidInternPayment id={p.id} />}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        ))}

        {hasPermission(session, REQ_PERMS.settings) && (
          <section className={`${card} flex flex-col gap-2`}>
            <h2 className="text-base font-bold text-(--ink)">ค่าแรงเด็กฝึกงาน</h2>
            <p className="text-xs text-(--ink-soft)">ใช้กับทุกคน · บางคนได้ไม่เท่ากัน ตั้งค่าแรงรายวันที่หน้าพนักงาน › เงินเดือน ของคนนั้น</p>
            <InternRate initial={defaultRate} />
          </section>
        )}
      </div>
    </AppScaffold>
  );
}
