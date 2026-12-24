import { readData } from "@/lib/data-api/read";
import { requireOrg } from "@smartboss/auth";
import { CheckCircle2, XCircle } from "lucide-react";
import { isSyncing, SYNC_LOOKBACK_DAYS } from "@/modules/ads/data/sync";
import { maskedConfig } from "@/modules/ads/lib/google-ads-client";
import { AccountsPanel } from "@/modules/ads/components/connection-controls";
import { lastSyncedAt } from "@/modules/ads/data/accounts";
import { botChannelId } from "@/modules/ads/data/bot";
import { CHAT_PAGE_PATH } from "@/modules/chat/constants";
import { AGENT_OFFLINE_AFTER_MINUTES, agentOnline } from "@/modules/ads/data/agent-settings";
import { JOB_TYPE_LABEL, SYNC_STATUS_LABEL } from "@/modules/ads/constants";
import { fmtDateTime, fmtNum } from "@/modules/ads/lib/format";
import { formatPeriod, fromDbDate } from "@/modules/ads/lib/periods";
import { TokensPanel, WebhookAndPolicyForm } from "@/modules/ads/components/agent-connection";
import { AdsPage } from "@/modules/ads/components/page-shell";
import { Section } from "@/modules/ads/components/ui";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

const AUTH_LABEL = { service_account: "Service Account", oauth: "OAuth (refresh token)", none: "ยังไม่ได้ตั้งค่า" } as const;

/** การเชื่อมต่อ (ผู้ดูแลระบบ) — Google Ads API + บัญชีที่ดึง · n8n (token · webhook · นโยบาย) · ประวัติ */
export default async function AdsConnectionPage() {
  const tx = await getAreaTx("ads-page");
  const session = await requireOrg();

  const cfg = maskedConfig();

  const row = (label: string, value: React.ReactNode) => (
    <>
      <dt className="text-(--ink-soft)">{tx.label(label)}</dt>
      <dd className="break-all text-(--ink)">{value ?? <span className="text-(--ink-soft)">-</span>}</dd>
    </>
  );  const _data = await readData("ads.connection", {  });
  const { status, accounts, logs, lastSync, tokens, agent, approverNames } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const accountName = new Map(accounts.map((a) => [a.customerId, a.name]));
  const online = agentOnline(agent.lastSeenAt);

  return (
    <AdsPage title={tx.raw("k37")} lastSynced={lastSync}>
      <Section
        title="Google Ads API"
        description={tx.raw("k38")}
      >
        {status.ok ? (
          <div className="flex items-center gap-2 text-sm text-[#14532D]">
            <CheckCircle2 className="h-5 w-5" />{tx.raw("k39")}{status.name ? ` — MCC: ${status.name}` : ""}
          </div>
        ) : (
          <div className="flex items-start gap-2 text-sm text-[#8F1414]">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>{tx.raw("k40")}{status.error}
              {cfg.missing.length > 0 && <div className="mt-1 text-xs">{tx.raw("k41")}{cfg.missing.join(", ")}</div>}
            </div>
          </div>
        )}
        <dl className="mt-3 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[220px_1fr]">
          {row(tx.raw("k42"), tx.label(AUTH_LABEL[cfg.authMode]))}
          {cfg.authMode === "service_account" && row(tx.raw("k43"), cfg.serviceAccountEmail)}
          {cfg.authMode === "oauth" && row("OAuth Client ID", cfg.oauthClientId)}
          {row("MCC (login-customer-id)", cfg.loginCustomerId)}
          {row(tx.raw("k44"), cfg.apiVersion)}
        </dl>
      </Section>

      <Section title={tx.raw("k45")} description={tx("k46", { p0: String(SYNC_LOOKBACK_DAYS) })}>
        <AccountsPanel
          accounts={accounts.map((a) => ({
            ...a,
            lastSyncedAt: a.lastSyncedAt?.toISOString() ?? null,
            syncing: isSyncing(a.customerId),
          }))}
        />
      </Section>

      <Section title="n8n">
        <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[220px_1fr]">
          {row(
            "n8n",
            <span className={online ? "font-semibold text-[#137333]" : "font-semibold text-[#B3261E]"}>
              {online ? tx.raw("k47") : agent.lastSeenAt ? tx("k48", { p0: String(AGENT_OFFLINE_AFTER_MINUTES) }) : tx.raw("k49")}
            </span>
          )}
          {row(tx.raw("k50"), agent.lastSeenAt ? fmtDateTime(agent.lastSeenAt, tx.en) : null)}
          {row(
            tx.raw("k51"),
            agent.lastSeenInfo ? (
              <code className="text-xs">{JSON.stringify(agent.lastSeenInfo)}</code>
            ) : null
          )}
          {row(tx.raw("k52"), accounts.length ? accounts.map((a) => `${a.name ?? "-"} (${a.customerId})`).join(" · ") : tx.raw("k53"))}
        </dl>
      </Section>

      <Section
        title={tx.raw("k54")}
        description={tx.raw("k55")}
        action={
          <a href={`${CHAT_PAGE_PATH}?c=${encodeURIComponent(botChannelId(session.orgId))}`} className="text-sm text-[#1A73E8] underline">{tx.raw("k56")}</a>
        }
      >
        {approverNames.length === 0 ? (
          <p className="text-sm text-[#B3261E]">{tx.raw("k57")}</p>
        ) : (
          <p className="text-sm text-(--ink)">
            {approverNames.length}{tx.raw("k58")}{approverNames.join(", ")}
          </p>
        )}
      </Section>

      <Section title={tx.raw("k59")} description={tx.raw("k60")}>
        <TokensPanel
          tokens={tokens.map((t) => ({
            ...t,
            createdAt: t.createdAt.toISOString(),
            lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
            revokedAt: t.revokedAt?.toISOString() ?? null,
          }))}
        />
      </Section>

      <Section title={tx.raw("k61")}>
        <WebhookAndPolicyForm
          initial={{
            webhookUrl: agent.webhookUrl ?? "",
            hasWebhookSecret: agent.hasWebhookSecret,
            allowedTypes: agent.allowedTypes,
            maxBudgetChangePct: agent.maxBudgetChangePct,
            proposalExpiryHours: agent.proposalExpiryHours,
            selfApprove: agent.selfApprove,
          }}
        />
      </Section>

      <Section title={tx.raw("k62")} description={tx.raw("k63")}>
        <ul className="grid gap-1 font-mono text-[12.5px] text-(--ink) sm:grid-cols-2">
          <li>POST /api/agent/ads/heartbeat</li>
          <li>POST /api/agent/ads/accounts</li>
          <li>POST /api/agent/ads/ingest/campaigns</li>
          <li>POST /api/agent/ads/ingest/ad-groups</li>
          <li>POST /api/agent/ads/ingest/keywords</li>
          <li>POST /api/agent/ads/ingest/search-terms</li>
          <li>POST /api/agent/ads/ingest/complete</li>
          <li>GET  /api/agent/ads/report</li>
          <li>GET  /api/agent/ads/search-terms</li>
          <li>GET  /api/agent/ads/settings</li>
          <li>POST /api/agent/ads/summaries</li>
          <li>GET|POST /api/agent/ads/proposals</li>
          <li>GET  /api/agent/ads/proposals/:id</li>
          <li>POST /api/agent/ads/proposals/:id/claim</li>
          <li>POST /api/agent/ads/proposals/:id/result</li>
          <li>POST /api/agent/ads/proposals/:id/measurement</li>
          <li>POST /api/agent/ads/messages</li>
          <li>POST /api/agent/ads/typing</li>
          <li>GET  /api/agent/ads/group</li>
        </ul>
      </Section>

      <Section title={tx.raw("k64")} description={tx.raw("k65")}>
        {logs.length === 0 ? (
          <p className="text-sm text-(--ink-soft)">{tx.raw("k4")}</p>
        ) : (
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead className="border-b border-(--line) text-xs text-(--ink-soft)">
                <tr>
                  <th className="px-2 py-2 text-left font-medium">{tx.raw("k66")}</th>
                  <th className="px-2 py-2 text-left font-medium">{tx.raw("k67")}</th>
                  <th className="px-2 py-2 text-left font-medium">{tx.raw("k68")}</th>
                  <th className="px-2 py-2 text-left font-medium">{tx.raw("k69")}</th>
                  <th className="px-2 py-2 text-right font-medium">{tx.raw("k70")}</th>
                  <th className="px-2 py-2 text-right font-medium">{tx.raw("k71")}</th>
                  <th className="px-2 py-2 text-left font-medium">{tx.raw("k72")}</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={String(l.id)} className="border-b border-(--line) align-top last:border-0">
                    <td className="px-2 py-2 whitespace-nowrap">{fmtDateTime(l.startedAt, tx.en)}</td>
                    <td className="px-2 py-2">{(l.customerId && accountName.get(l.customerId)) ?? l.customerId}</td>
                    <td className="px-2 py-2">{tx.label(JOB_TYPE_LABEL[l.jobType ?? ""] ?? l.jobType)}</td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      {l.rangeFrom && l.rangeTo ? formatPeriod({ from: fromDbDate(l.rangeFrom), to: fromDbDate(l.rangeTo) }, tx.en) : "-"}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmtNum(l.rowsUpserted)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{l.durationMs != null ? tx("k73", { p0: String(fmtNum(l.durationMs / 1000, 1)) }) : "-"}</td>
                    <td className="px-2 py-2">
                      <span className={l.status === "failed" ? "font-medium text-[#8F1414]" : "text-[#14532D]"}>{tx.label(SYNC_STATUS_LABEL[l.status ?? ""] ?? l.status)}</span>
                      {l.errorMessage && <div className="mt-0.5 max-w-md text-xs text-(--ink-soft)">{l.errorMessage}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </AdsPage>
  );
}
