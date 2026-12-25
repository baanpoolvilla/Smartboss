import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Wallet } from "lucide-react";
import { AppBarBack, AppBarMonthNav } from "@/modules/maintenance/components/app-bar-month-nav";
import { requireOrg } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import {
  formatBaht,
  categoryLabel,
  THAI_MONTHS,
} from "@/modules/maintenance/lib/expense";
import { fmtThaiDate, fmtThaiDateTime } from "@/modules/maintenance/lib/format";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { getTx } from "@/lib/i18n-server";
import { labelIn } from "@/modules/maintenance/lib/label-en";

const EN_MONTHS = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** รายงานค่าใช้จ่ายรายเดือน — port จาก expense_report_screen.dart */
export default async function ExpenseReportPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; month?: string }>;
}) {
  const tx = await getTx("maint");
  const en = tx.raw("lang") === "en";
  const session = await requireOrg();


  const sp = await searchParams;
  const now = new Date();
  const year = Number(sp.year) || now.getFullYear();
  const month = Number(sp.month) || now.getMonth() + 1;
  let grand = 0;

  const prev = month === 1 ? { y: year - 1, m: 12 } : { y: year, m: month - 1 };
  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };  const _data = await readData("maintenance.expenseReport", { ...sp });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { expenses, properties } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const orgId = session.orgId;
  const propNames: Record<string, string> = Object.fromEntries(
    properties.map((p) => [p.id, p.name])
  );

  const byProp = new Map<string, typeof expenses>();
  for (const e of expenses) {
    const pid = e.propertyId ?? "unknown";
    if (!byProp.has(pid)) byProp.set(pid, []);
    byProp.get(pid)!.push(e);
    grand += Number(e.amount);
  }

  return (
    <AppScaffold
      title={tx.raw("m903")}
      width="max-w-none"
      hideTitle
      leading={
        <div className="flex min-w-0 items-center gap-1">
          <AppBarBack href="/maintenance/expenses" />
          <AppBarMonthNav
            prevHref={`/maintenance/expenses/report?year=${prev.y}&month=${prev.m}`}
            nextHref={`/maintenance/expenses/report?year=${next.y}&month=${next.m}`}
            label={tx.en ? `${EN_MONTHS[month]} ${year}` : `${THAI_MONTHS[month]} ${year}`}
            month={month}
            year={year}
          />
        </div>
      }
    >

      <Card
        className="mb-4 flex items-center gap-3 p-5"
        style={{ backgroundColor: "#ECFDF7", borderColor: "#0D948833" }}
      >
        <Wallet className="h-8 w-8" style={{ color: "#0D9488" }} />
        <div className="flex-1">
          <p className="text-xs text-(--ink-soft)">{tx.raw("m876")}</p>
          <p className="text-2xl font-bold" style={{ color: "#0F766E" }}>
            {formatBaht(grand)}
          </p>
        </div>
        <div className="text-right text-xs text-(--ink-soft)">
          <p>{byProp.size}{tx.raw("m877")}</p>
          <p>{expenses.length}{tx.raw("m130")}</p>
        </div>
      </Card>

      <Card className="mb-4 p-4">
          <p className="mb-2 text-sm font-semibold text-(--ink)">{tx.raw("m904")}</p>
          <form method="get" action="/maintenance/expenses/export" className="flex flex-wrap items-end gap-3 text-sm">
            <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("m905")}<input type="date" name="from" className="h-9 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm text-(--ink)" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("m906")}<input type="date" name="to" className="h-9 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm text-(--ink)" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("m907")}<select name="property" multiple size={6} className="min-w-52 rounded-(--radius) border border-(--line) bg-(--bg) px-2 py-1 text-sm text-(--ink)">
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <input type="hidden" name="all" value="1" />
            <Button type="submit">{tx.raw("m890")}</Button>
          </form>
        </Card>

      {byProp.size === 0 ? (
        <Card className="p-10 text-center text-sm text-(--ink-soft)">{tx.raw("m878")}</Card>
      ) : (
        <div className="flex flex-col gap-3">
          {Array.from(byProp.entries()).map(([pid, items]) => {
            const total = items.reduce((s, e) => s + Number(e.amount), 0);
            const name =
              pid === "unknown" ? tx.raw("m879") : (propNames[pid] ?? tx.raw("m170"));
            const catTotals = new Map<string, number>();
            for (const e of items) {
              if (e.isNoExpense) continue;
              const k = e.category ?? "other";
              catTotals.set(k, (catTotals.get(k) ?? 0) + Number(e.amount));
            }
            return (
              <Card key={pid} className="overflow-hidden">
                <details>
                  <summary className="flex cursor-pointer items-center gap-3 p-4">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#ECFDF7] text-sm">
                      🏠
                    </span>
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-(--ink)">
                        {name}
                      </p>
                      <p className="text-xs text-(--ink-soft)">
                        {items.length}{tx.raw("m880")}{formatBaht(total)}
                      </p>
                    </div>
                  </summary>
                  <div className="border-t border-(--line)">
                    {catTotals.size > 0 && (
                      <div className="border-b border-(--line) px-4 py-2">
                        {Array.from(catTotals.entries()).map(([k, v]) => (
                          <div
                            key={k}
                            className="flex items-center justify-between py-0.5 text-xs text-(--ink-soft)"
                          >
                            <span>{labelIn(en, categoryLabel(k))}</span>
                            <span className="font-semibold text-(--ink)">
                              {formatBaht(v)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {items.map((e) => (
                      <div
                        key={e.id}
                        className="flex items-center gap-2 border-b border-(--line) px-4 py-2.5 last:border-b-0"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-(--ink)">
                            {e.isNoExpense
                              ? tx.raw("m90")
                              : (e.description ?? labelIn(en, categoryLabel(e.category)))}
                          </p>
                          <p className="truncate text-xs text-(--ink-soft)">
                            {fmtThaiDate(e.expenseDate, tx.en)}{tx.raw("m908")}{" "}
                            {fmtThaiDateTime(e.createdAt, tx.en)}
                          </p>
                        </div>
                        <p
                          className="text-sm font-bold"
                          style={{ color: e.isNoExpense ? "#16A34A" : "var(--ink)" }}
                        >
                          {e.isNoExpense
                            ? tx.raw("m90")
                            : formatBaht(Number(e.amount))}
                        </p>
                      </div>
                    ))}
                  </div>
                </details>
              </Card>
            );
          })}
        </div>
      )}
    </AppScaffold>
  );
}
