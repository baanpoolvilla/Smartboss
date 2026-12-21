import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";
import { readData } from "@/lib/data-api/read";
import { agentOnline } from "@/modules/ads/data/agent-settings";
import { parsePeriodQuery, recordParams } from "@/modules/ads/lib/query";
import { formatPeriod } from "@/modules/ads/lib/periods";
import { fmtDateTime } from "@/modules/ads/lib/format";
import { FilterBar } from "@/modules/ads/components/filter-bar";
import { DailyCharts } from "@/modules/ads/components/daily-chart";
import { AdsPage, NoAccounts } from "@/modules/ads/components/page-shell";
import { PullButton } from "@/modules/ads/components/pull-button";
import { AgentStatusBar, ProposalGrid, SummaryPanel } from "@/modules/ads/components/agent-panels";
import { CampaignTable, FindingList, KpiCard, Section, WastedTermsTable } from "@/modules/ads/components/ui";

export const dynamic = "force-dynamic";

/**
 * แดชบอร์ด Google Ads — ตัวเลขโฆษณา (Rule Engine) + สรุปล่าสุดจาก AI ในระบบ
 * ส่วนของ n8n (สถานะ · คำขอปรับ · บทสรุปจาก n8n) แสดงเมื่อบริษัทออก token ให้ n8n แล้วเท่านั้น
 */
export default async function AdsDashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireOrg();
  const spRaw = await searchParams;
  const sp = recordParams(spRaw);
  const flat = Object.fromEntries(Object.entries(spRaw).flatMap(([k, v]) => (typeof v === "string" ? [[k, v] as const] : [])));
  const base = await readData("ads.homeBase", flat);
  if ("redirect" in base) redirect(base.redirect);
  const { accounts, account, agent, tokens, counts, summary, openProposals, canConfigure } = base;
  void accounts;
  const hasAgent = tokens.some((t) => !t.revokedAt);
  const online = agentOnline(agent.lastSeenAt);

  const statusBar = hasAgent && (
    <AgentStatusBar
      online={online}
      lastSeenAt={agent.lastSeenAt}
      lastSyncedAt={account?.lastSyncedAt ?? null}
      pending={counts.pending ?? 0}
      waitingExecution={(counts.approved ?? 0) + (counts.executing ?? 0)}
      canConfigure={canConfigure}
    />
  );

  if (!account) {
    return (
      <AdsPage title="Google Ads" lastSynced={null}>
        {statusBar}
        <NoAccounts canConfigure={canConfigure} />
      </AdsPage>
    );
  }

  const { period, compare } = parsePeriodQuery(sp);
  const compareParam = sp.get("compare") ?? "previous";
  const rep = await readData("ads.homeReport", flat);
  if ("redirect" in rep) redirect(rep.redirect);
  const { r, latest } = rep;
  if (!r) return null;
  const cur = account.currencyCode;
  const t = r.totals;
  const adGroupName = new Map(r.adGroups.map((a) => [a.id, a.name]));
  const campaignName = new Map(r.campaigns.map((c) => [c.id, c.name]));

  return (
    <AdsPage
      title="Google Ads"
      lastSynced={account.lastSyncedAt}
      actions={canConfigure && <PullButton customerId={account.customerId} />}
    >
      {statusBar}

      {(hasAgent || openProposals.length > 0) && (
      <Section
        title="คำขอปรับจาก AI"
        description="รออนุมัติ / อนุมัติแล้วรอ n8n ปรับ — กดในการ์ดได้เลย หรือกดในแชท 🤖 Ads Agent"
        action={
          <a href="/ads/proposals" className="text-sm text-[#1A73E8] underline">
            ดูทั้งหมด
          </a>
        }
      >
        <ProposalGrid proposals={openProposals} empty="ไม่มีคำขอที่ค้างอยู่" />
      </Section>
      )}

      {summary && (
        <Section title="สรุปจาก AI (n8n)">
          <SummaryPanel summary={summary} />
        </Section>
      )}

      <FilterBar accounts={accounts} customerId={account.customerId} from={period.from} to={period.to} compare={compareParam} />
      <div className="text-xs text-(--ink-soft)">
        {formatPeriod(period)} ({r.period.days} วัน){compare ? ` เทียบ ${formatPeriod(compare)}` : ""}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard label="ค่าใช้จ่าย" metric="cost" value={t.cost} change={t.change.cost} currency={cur} />
        <KpiCard label="Conversions" metric="conversions" value={t.conversions} change={t.change.conversions} />
        <KpiCard label="CPA" metric="cpa" value={t.cpa} status={t.cpa_status} change={t.change.cpa} currency={cur} />
        <KpiCard label="CTR" metric="ctr" value={t.ctr} status={t.ctr_status} change={t.change.ctr} />
        <KpiCard label="CPC" metric="cpc" value={t.cpc} status={t.cpc_status} change={t.change.cpc} currency={cur} />
        <KpiCard label="Conversion Rate" metric="conv_rate" value={t.conv_rate} status={t.conv_rate_status} change={t.change.conv_rate} />
        <KpiCard label="Impr. (Top) %" metric="top_impr_pct" value={t.top_impr_pct} status={t.top_impr_pct_status} />
        <KpiCard label="Impr. (Abs. Top) %" metric="abs_top_impr_pct" value={t.abs_top_impr_pct} status={t.abs_top_impr_pct_status} />
        {/* ROAS แสดงเฉพาะเมื่อมี conversion value — 0.00x ไม่ช่วยตัดสินใจ */}
        {t.roas != null && t.roas > 0 && <KpiCard label="ROAS" metric="roas" value={t.roas} change={t.change.roas} />}
      </div>

      <Section title="แคมเปญ">
        <CampaignTable rows={r.campaigns} currency={cur} />
      </Section>

      <Section title="ผลรายวัน">
        <DailyCharts data={r.daily} currency={cur} />
      </Section>

      <Section
        title="สรุปจาก AI"
        description={latest ? `รายงานล่าสุด ${formatPeriod(latest.period)} · ${fmtDateTime(latest.createdAt)}` : undefined}
        action={
          <Link
            href={`/ads/analysis?customer_id=${account.customerId}&from=${period.from}&to=${period.to}&compare=${compareParam}${latest ? `&report=${latest.id}` : ""}`}
            className="text-sm text-[#1A73E8] underline"
          >
            {latest ? "เปิดรายงานเต็ม" : "ให้ AI วิเคราะห์"}
          </Link>
        }
      >
        {latest ? (
          <p className="text-sm leading-7 text-(--ink)">
            {latest.output.executive_summary || "บทสรุปถูกซ่อนเพราะไม่ผ่านการตรวจ — เปิดรายงานเต็มเพื่อดูส่วนอื่น"}
          </p>
        ) : (
          <p className="text-sm text-(--ink-soft)">ยังไม่มีรายงาน AI ของบัญชีนี้</p>
        )}
      </Section>

      <Section title="การแจ้งเตือน" description="ข้อสังเกตจากกฎตรวจสอบ ตามช่วงเวลาที่เลือก">
        <FindingList
          findings={r.findings}
          entityName={(type, id) => (type === "campaign" ? campaignName.get(id) : adGroupName.get(id)) ?? null}
        />
      </Section>

      <Section
        title="คำค้นหาที่เสียเงิน"
        description={`คลิกตั้งแต่ ${r.settings.wastedTermMinClicks} ครั้งขึ้นไปแต่ไม่มี conversion — เสนอเป็น Negative keyword`}
      >
        <WastedTermsTable rows={r.wastedTerms} adGroupName={(id) => adGroupName.get(id) ?? null} currency={cur} />
      </Section>
    </AdsPage>
  );
}
