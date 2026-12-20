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
import { getTx } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

/** ค่าแรงเด็กฝึกงาน — คนจ่ายเลือกเองว่าจ่ายถึงวันไหน (ปกติรายสัปดาห์) · วันที่จ่ายแล้วไม่ถูกนับซ้ำ */
export default async function InternPayPage({ searchParams }: { searchParams: Promise<{ to?: string; period?: string }> }) {
  const tx = await getTx("req");
  const { session } = await requestsPage(REQ_PERMS.pay);
  const sp = await searchParams;
  const today = bangkokToday();
  const upTo = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) && sp.to <= today ? sp.to : today;
  const [{ rows, defaultRate }, sheet] = await Promise.all([loadInterns(session.orgId, upTo), loadInternPeriod(session.orgId, sp.period ?? null)]);
  const card = "rounded-(--radius) border border-(--line) bg-(--bg) p-4";

  return (
    <AppScaffold title={tx.raw("k1094")} backHref="/requests" width="max-w-3xl">
      <div className="flex flex-col gap-4">
        <section className={`${card} flex flex-col gap-3`}>
          <div className="flex items-center justify-between gap-2">
            <Link href={`?period=${shiftPeriod(sheet.period, -1)}`} scroll={false} className="rounded-(--radius) border border-(--line) px-3 py-1 text-sm text-(--ink) print:hidden" aria-label={tx.raw("k1095")}>◀</Link>
            <p className="text-center text-sm text-(--ink-soft)">{tx.raw("k1096")}{periodLabel(sheet.period)} ({thaiDate(sheet.startsOn, tx.raw("lang") === "en")} – {thaiDate(sheet.endsOn, tx.raw("lang") === "en")})
            </p>
            <Link href={`?period=${shiftPeriod(sheet.period, 1)}`} scroll={false} className="rounded-(--radius) border border-(--line) px-3 py-1 text-sm text-(--ink) print:hidden" aria-label={tx.raw("k1097")}>▶</Link>
          </div>
          <div className="text-center">
            <p className="text-xs text-(--ink-soft)">{tx.raw("k1098")}</p>
            <p className="text-3xl font-bold tabular-nums text-(--ink)">{baht(sheet.total)}</p>
          </div>
          {sheet.people.map((p) => (
            <div key={p.name} className="border-t border-(--line) pt-2 text-sm text-(--ink)">
              <p className="flex justify-between gap-2 font-bold">
                <span>{p.name}{tx.raw("k1099")}{p.rounds.length}{tx.raw("k1100")}</span>
                <span className="tabular-nums">{baht(p.total)}</span>
              </p>
              <ol className="mt-1 flex flex-col gap-1">
                {p.rounds.map((r, i) => (
                  <li key={i} className="flex justify-between gap-2 pl-3">
                    <span>{tx.raw("k1101")}{i + 1}{tx.raw("k1102")}{thaiDate(r.paidOn, tx.raw("lang") === "en")}{tx.raw("k1103")}{r.days.length}{tx.raw("k1104")}{thaiDate(r.days[0]!.date, tx.raw("lang") === "en")} – {thaiDate(r.days[r.days.length - 1]!.date, tx.raw("lang") === "en")}{tx.raw("k1105")}{r.paidByName}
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

        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k1106")}</h2>
        <form className="flex flex-wrap items-end gap-2 print:hidden" method="get">
          <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k1107")}<input type="date" name="to" defaultValue={upTo} max={today} className="h-10 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)" />
          </label>
          <button type="submit" className="h-10 rounded-(--radius) border border-(--line) bg-(--bg) px-4 text-sm font-semibold text-(--ink)">{tx.raw("k1108")}</button>
          <p className="w-full text-xs text-(--ink-soft)">{tx.raw("k1109")}</p>
        </form>

        {rows.length === 0 && <p className={`${card} text-sm text-(--ink-soft)`}>{tx.raw("k1110")}</p>}

        {rows.map((r) => (
          <section key={r.employmentId} className={`${card} flex flex-col gap-3`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-bold text-(--ink)">
                {r.name} <span className="text-xs font-normal text-(--ink-soft)">{r.code}</span>
              </h2>
              <p className="text-lg font-bold tabular-nums text-(--ink)">{tx.raw("k1111")}{baht(r.total)}</p>
            </div>
            {r.monthly ? (
              <p className="text-sm text-(--ink-soft)">{tx.raw("k1112")}</p>
            ) : r.unpaid.length === 0 ? (
              <p className="text-sm text-(--ink-soft)">{tx.raw("k1113")}</p>
            ) : (
              <>
                <p className="text-sm text-(--ink-soft)">{tx.raw("k1114")}{r.unpaid.length}{tx.raw("k1115")}{r.unpaid.map((d) => `${thaiDate(d.date, tx.raw("lang") === "en")} (${d.rate})`).join(", ")}
                </p>
                <InternPayForm key={`${upTo}:${r.total}`} employmentId={r.employmentId} name={r.name} upTo={upTo} total={r.total} />
              </>
            )}
            {r.payments.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-(--ink-soft)">{tx.raw("k1116")}{r.payments.length})</summary>
                <ul className="mt-2 flex flex-col gap-2">
                  {r.payments.map((p) => (
                    <li key={p.id} className={`border-t border-(--line) pt-2 ${p.voidedAt ? "text-(--ink-soft) line-through" : "text-(--ink)"}`}>
                      <strong className="tabular-nums">{baht(p.amount)}</strong> · {p.days.length}{tx.raw("k1117")}{thaiDate(p.days[0]!.date, tx.raw("lang") === "en")} – {thaiDate(p.days[p.days.length - 1]!.date, tx.raw("lang") === "en")}{tx.raw("k1118")}{p.paidByName} {thaiDate(p.createdAt.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }), tx.raw("lang") === "en")}
                      {p.note ? ` · ${p.note}` : ""}{" "}
                      {p.voidedAt ? tx("k1119", { p0: String(p.voidedByName) }) : <VoidInternPayment id={p.id} />}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        ))}

        {hasPermission(session, REQ_PERMS.settings) && (
          <section className={`${card} flex flex-col gap-2`}>
            <h2 className="text-base font-bold text-(--ink)">{tx.raw("k1120")}</h2>
            <p className="text-xs text-(--ink-soft)">{tx.raw("k1121")}</p>
            <InternRate initial={defaultRate} />
          </section>
        )}
      </div>
    </AppScaffold>
  );
}
