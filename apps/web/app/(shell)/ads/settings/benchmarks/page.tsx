import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { AdsPage } from "@/modules/ads/components/page-shell";
import { Section } from "@/modules/ads/components/ui";
import { AnalysisSettingsForm, BenchmarksForm } from "@/modules/ads/components/settings-forms";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

/**
 * หน้า 5 — เกณฑ์ KPI และกฎการวิเคราะห์ (spec §7) — ผู้ดูแลระบบ + หัวหน้าการตลาด
 * ?customer_id= ว่าง = ค่าเริ่มต้นทุกบัญชี (ads_kpi_benchmarks.customer_id = NULL)
 */
export default async function AdsBenchmarksPage({
  searchParams,
}: {
  searchParams: Promise<{ customer_id?: string }>;
}) {
  const tx = await getAreaTx("ads-page");

  const { customer_id } = await searchParams;

  const tab = (href: string, label: string, active: boolean) => (
    <Link
      key={href}
      href={href}
      className={`rounded-(--radius) border px-3 py-1.5 text-sm ${active ? "border-[#1A73E8] bg-[#EEF4FE] font-medium text-[#1A73E8]" : "border-(--line) text-(--ink)"}`}
    >
      {tx.label(label)}
    </Link>
  );  const _data = await readData("ads.benchmarks", {  });
  const { accounts, bm, settings, lastSync } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const account = accounts.find((a) => a.customerId === customer_id) ?? null;
  const customerId = account?.customerId ?? null;

  return (
    <AdsPage title={tx.raw("k29")} lastSynced={lastSync}>
      <div className="flex flex-wrap gap-2">
        {tab("/ads/settings/benchmarks", tx.raw("k30"), customerId == null)}
        {accounts.map((a) => tab(`/ads/settings/benchmarks?customer_id=${a.customerId}`, a.name ?? a.customerId, a.customerId === customerId))}
      </div>

      <Section
        title={tx.raw("k31")}
        description={tx.raw("k32")}
      >
        {/* key: ฟอร์มเริ่มใหม่เมื่อสลับบัญชี ไม่ค้างค่าของบัญชีก่อน */}
        <BenchmarksForm key={customerId ?? "default"} customerId={customerId} initial={bm.map} source={bm.source} />
      </Section>

      <Section title={tx.raw("k33")} description={tx.raw("k34")}>
        {customerId && settings ? (
          <AnalysisSettingsForm key={customerId} customerId={customerId} initial={settings} />
        ) : (
          <p className="text-sm text-(--ink-soft)">
            {accounts.length ? tx.raw("k35") : tx.raw("k36")}
          </p>
        )}
      </Section>
    </AdsPage>
  );
}
