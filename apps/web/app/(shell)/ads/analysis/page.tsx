import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";
import { readData } from "@/lib/data-api/read";
import { hasPermission } from "@smartboss/auth";
import { ADS_PERMS } from "@/modules/ads/permissions";
import { parsePeriodQuery, recordParams } from "@/modules/ads/lib/query";
import { formatPeriod } from "@/modules/ads/lib/periods";
import { fmtDateTime } from "@/modules/ads/lib/format";
import { FilterBar } from "@/modules/ads/components/filter-bar";
import { RunAnalysisButton } from "@/modules/ads/components/ai-controls";
import { ReportView } from "@/modules/ads/components/report-view";
import { AdsPage, NoAccounts } from "@/modules/ads/components/page-shell";
import { Section } from "@/modules/ads/components/ui";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

/** หน้า 3 — AI วิเคราะห์ผลโฆษณา (spec §7) */
export default async function AdsAnalysisPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tx = await getAreaTx("ads-page");
  const session = await requireOrg();
  const spRaw = await searchParams;
  const sp = recordParams(spRaw);
  const data = await readData("ads.analysisData", Object.fromEntries(Object.entries(spRaw).flatMap(([k, v]) => (typeof v === "string" ? [[k, v] as const] : []))));
  if ("redirect" in data) redirect(data.redirect);
  const { accounts, account, report, history } = data;
  if (!account) {
    return (
      <AdsPage title={tx.raw("k1")} lastSynced={null}>
        <NoAccounts canConfigure={hasPermission(session, ADS_PERMS.admin)} />
      </AdsPage>
    );
  }

  const { period } = parsePeriodQuery(sp);
  const compareParam = sp.get("compare") ?? "previous";
  return (
    <AdsPage
      title={tx.raw("k1")}
      lastSynced={account.lastSyncedAt}
      actions={<RunAnalysisButton customerId={account.customerId} from={period.from} to={period.to} compare={compareParam} />}
    >
      <FilterBar accounts={accounts} customerId={account.customerId} from={period.from} to={period.to} compare={compareParam} />

      <div className="grid gap-4 lg:grid-cols-[1fr_240px]">
        <div className="min-w-0">
          {report ? (
            <ReportView report={report} interactive />
          ) : (
            <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-10 text-center text-sm text-(--ink-soft)">{tx.raw("k2")}</div>
          )}
        </div>
        <Section title={tx.raw("k3")}>
          {history.length === 0 ? (
            <p className="text-sm text-(--ink-soft)">{tx.raw("k4")}</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {history.map((h) => (
                <li key={h.id}>
                  <Link
                    href={`/ads/analysis?customer_id=${account.customerId}&report=${h.id}`}
                    className={`block rounded-(--radius) px-2 py-1.5 hover:bg-(--bg-soft) ${h.id === report?.id ? "bg-[#EEF4FE] font-medium text-[#1A73E8]" : "text-(--ink)"}`}
                  >
                    <div>{formatPeriod(h.period, tx.en)}</div>
                    <div className="text-xs text-(--ink-soft)">
                      {fmtDateTime(h.createdAt, tx.en)}
                      {h.createdBy === "schedule" ? tx.raw("k5") : ""}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </AdsPage>
  );
}
