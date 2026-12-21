import { loadInternPeriod, loadInterns } from "@/lib/data-api/remote";
import Link from "next/link";

import { fmtBaht } from "@/modules/salary/lib/types";
import { bangkokToday, thaiDate } from "../lib/types";
import { InternPayForm } from "./intern-pay";
import { getTx } from "@/lib/i18n-server";

/**
 * กล่องเด็กฝึกงานในหน้ารอบเงินเดือน — จ่ายรายสัปดาห์ จึงไม่เป็นแถวในตารางเงินเดือน (ไม่เข้ายอด/อนุมัติ/สลิป)
 * บริษัทที่ไม่มีเด็กฝึกงาน = ไม่แสดงอะไร
 */
export async function InternRunBox({ orgId, period, salaryNet, canPay }: { orgId: string; period: string; salaryNet: number; canPay: boolean }) {
  const tx = await getTx("req");
  const sheet = await loadInternPeriod(orgId, period);
  const today = bangkokToday();
  const upTo = sheet.endsOn < today ? sheet.endsOn : today;
  const unpaid = (await loadInterns(orgId, upTo)).rows.filter((r) => r.unpaid.length > 0);
  if (sheet.people.length === 0 && unpaid.length === 0) return null;
  return (
    <section className="flex flex-col gap-3 rounded-(--radius) border border-(--line) bg-(--bg) p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-(--ink)">{tx.raw("k1292")}</h2>
          <p className="text-xs text-(--ink-soft)">{tx.raw("k1293")}</p>
        </div>
        <div className="flex gap-6 text-right">
          <div>
            <p className="text-xs text-(--ink-soft)">{tx.raw("k1294")}</p>
            <p className="text-lg font-bold tabular-nums text-(--ink)">{fmtBaht(sheet.total)}</p>
          </div>
          <div>
            <p className="text-xs text-(--ink-soft)">{tx.raw("k1295")}</p>
            <p className="text-2xl font-bold tabular-nums text-(--ink)">{fmtBaht(Math.round((salaryNet + sheet.total) * 100) / 100)}</p>
          </div>
        </div>
      </div>

      {unpaid.map((r) => (
        <div key={r.employmentId} className="flex flex-col gap-2 border-t border-(--line) pt-3">
          <p className="flex flex-wrap justify-between gap-2 text-sm text-(--ink)">
            <span>
              <strong>{r.name}</strong>{tx.raw("k1296")}{r.unpaid.length}{tx.raw("k1297")}{r.unpaid.map((d) => thaiDate(d.date, tx.raw("lang") === "en")).join(", ")})
            </span>
            <strong className="tabular-nums">{fmtBaht(r.total)}</strong>
          </p>
          {canPay && <InternPayForm key={`${upTo}:${r.total}`} employmentId={r.employmentId} name={r.name} upTo={upTo} total={r.total} />}
        </div>
      ))}

      {sheet.people.map((p) => (
        <div key={p.name} className="border-t border-(--line) pt-3 text-sm text-(--ink)">
          <p className="flex justify-between gap-2 font-bold">
            <span>{p.name}{tx.raw("k1298")}{p.rounds.length}{tx.raw("k1299")}</span>
            <span className="tabular-nums">{fmtBaht(p.total)}</span>
          </p>
          <ol className="mt-1 flex flex-col gap-1">
            {p.rounds.map((r, i) => (
              <li key={i} className="flex justify-between gap-2 pl-3 text-(--ink-soft)">
                <span>{tx.raw("k1300")}{i + 1}{tx.raw("k1301")}{thaiDate(r.paidOn, tx.raw("lang") === "en")}{tx.raw("k1302")}{r.days.length}{tx.raw("k1303")}{r.paidByName}
                  {r.note ? ` · ${r.note}` : ""}
                </span>
                <span className="tabular-nums">{fmtBaht(r.amount)}</span>
              </li>
            ))}
          </ol>
        </div>
      ))}

      {canPay && (
        <Link href={`/requests/interns?period=${period}`} className="self-start text-sm text-(--app-strong) hover:underline">{tx.raw("k1304")}</Link>
      )}
    </section>
  );
}
