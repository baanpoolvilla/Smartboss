import "server-only";
import { resolveAccount } from "@/modules/ads/data/accounts";
import type { ProposalView } from "@/modules/ads/lib/proposal-types";
import { parsePeriodQuery, recordParams } from "@/modules/ads/lib/query";
import { latestSummary } from "@/modules/ads/data/summaries";
import { buildReport } from "@/modules/ads/data/report";
import { getAiReport, latestAiReport, listAiReports } from "@/modules/ads/data/ai";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { maskedConfig, testConnection } from "@/modules/ads/lib/google-ads-client";
import { listSyncLogs } from "@/modules/ads/data/accounts";
import { listAgentTokens } from "@/modules/ads/data/agent-auth";
import { approverIds } from "@/modules/ads/data/bot";
import { loadAgentSettings } from "@/modules/ads/data/agent-settings";
import { listAccounts } from "@/modules/ads/data/accounts";
import { loadAnalysisSettings, loadBenchmarks } from "@/modules/ads/data/settings";
import { lastSyncedAt } from "@/modules/ads/data/accounts";
import { proposalViewer } from "@/modules/ads/data/proposal-view";
import { expireStale, listProposalIds, proposalCounts } from "@/modules/ads/data/proposals";
import { ADS_PERMS } from "@/modules/ads/permissions";
import { adsGate } from "@/modules/ads/data/access";

/**
 * ข้อมูลของหน้าเว็บ — หน้าเรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)
 * ทุกฟังก์ชันตรวจสิทธิ์เอง และคืน redirect/notFound ให้หน้าเว็บจัดการ
 */
type Params = Record<string, string | undefined>;


const TABS = [
  { key: "open", label: "ค้างอยู่" },
  { key: "done", label: "จบแล้ว" },
  { key: "all", label: "ทั้งหมด" },
] as const;
async function ads_proposals(session: OrgSession, params: Params) {
  const _gate = await adsGate(session, ADS_PERMS.access);
  if ("redirect" in _gate) return _gate;
  const sp = params;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "open";
  await expireStale(session.orgId);
  const [ids, counts, synced] = await Promise.all([
    listProposalIds(session.orgId, { status: tab, take: 60 }),
    proposalCounts(session.orgId),
    lastSyncedAt(session.orgId),
  ]);
  const view = await proposalViewer(session.orgId, ids);
  const proposals = ids.map((id) => view(id, session.userId)).filter((p): p is ProposalView => !!p);
  return { proposals, counts, synced };
}

async function ads_benchmarks(session: OrgSession, params: Params) {
  const _gate = await adsGate(session, ADS_PERMS.settingManage);
  if ("redirect" in _gate) return _gate;
  const customer_id = params.customer_id;
  const accounts = await listAccounts(session.orgId);
  const account = accounts.find((a) => a.customerId === customer_id) ?? null;
  const customerId = account?.customerId ?? null;

  const [bm, settings, lastSync] = await Promise.all([
    loadBenchmarks(session.orgId, customerId),
    customerId ? loadAnalysisSettings(session.orgId, customerId) : Promise.resolve(null),
    lastSyncedAt(session.orgId, customerId),
  ]);
  return { accounts, bm, settings, lastSync };
}

async function ads_connection(session: OrgSession, params: Params) {
  const _gate = await adsGate(session, ADS_PERMS.admin);
  if ("redirect" in _gate) return _gate;
  const cfg = maskedConfig();
  const [status, accounts, logs, lastSync, tokens, agent, approvers] = await Promise.all([
    cfg.missing.length === 0 ? testConnection() : Promise.resolve({ ok: false as const, error: "ตั้งค่ายังไม่ครบ" }),
    listAccounts(session.orgId),
    listSyncLogs(session.orgId),
    lastSyncedAt(session.orgId),
    listAgentTokens(session.orgId),
    loadAgentSettings(session.orgId),
    approverIds(session.orgId),
  ]);
  const approverNames = approvers.length
    ? (await prisma.user.findMany({ where: { orgId: session.orgId, id: { in: approvers } }, select: { name: true }, orderBy: { name: "asc" } })).map((u) => u.name)
    : [];
  return { status, accounts, logs, lastSync, tokens, agent, approverNames };
}

async function ads_homeBase(session: OrgSession, params: Params) {
  const _gate = await adsGate(session, ADS_PERMS.access);
  if ("redirect" in _gate) return _gate;
  const sp = recordParams(params);
  await expireStale(session.orgId);
  const [accounts, account, agent, tokens] = await Promise.all([
    listAccounts(session.orgId),
    resolveAccount(session.orgId, sp.get("customer_id")),
    loadAgentSettings(session.orgId),
    listAgentTokens(session.orgId),
  ]);
  const customerId = account?.customerId ?? null;
  const [counts, openIds, summary] = await Promise.all([
    proposalCounts(session.orgId, customerId),
    listProposalIds(session.orgId, { status: "open", customerId, take: 12 }),
    latestSummary(session.orgId, customerId),
  ]);
  const view = await proposalViewer(session.orgId, openIds);
  const openProposals = openIds.map((id) => view(id, session.userId)).filter((p): p is ProposalView => !!p);
  return { accounts, account, agent, tokens, counts, summary, openProposals, canConfigure: hasPermission(session, ADS_PERMS.admin) };
}

async function ads_homeReport(session: OrgSession, params: Params) {
  const _gate = await adsGate(session, ADS_PERMS.access);
  if ("redirect" in _gate) return _gate;
  const sp = recordParams(params);
  const account = await resolveAccount(session.orgId, sp.get("customer_id"));
  if (!account) return { r: null, latest: null };
  const { period, compare } = parsePeriodQuery(sp);
  const [r, latest] = await Promise.all([
    buildReport(session.orgId, account.customerId, period, compare),
    latestAiReport(session.orgId, account.customerId),
  ]);
  return { r, latest };
}

async function ads_analysisData(session: OrgSession, params: Params) {
  const _gate = await adsGate(session, ADS_PERMS.access);
  if ("redirect" in _gate) return _gate;
  const sp = recordParams(params);
  const accounts = await listAccounts(session.orgId);
  const account = await resolveAccount(session.orgId, sp.get("customer_id"));
  if (!account) return { accounts, account: null, report: null, history: [] };
  const reportId = sp.get("report");
  const [picked, history] = await Promise.all([
    reportId ? getAiReport(session.orgId, reportId) : latestAiReport(session.orgId, account.customerId),
    listAiReports(session.orgId, account.customerId),
  ]);
  // รายงานต้องเป็นของบัญชีที่เลือกอยู่ — ลิงก์เก่าที่ชี้ข้ามบัญชีต้องไม่โชว์
  const report = picked && picked.customerId === account.customerId ? picked : null;
  return { accounts, account, report, history };
}

export const adsLoaders = {
  "ads.homeBase": ads_homeBase,
  "ads.homeReport": ads_homeReport,
  "ads.analysisData": ads_analysisData,
  "ads.connection": ads_connection,
  "ads.benchmarks": ads_benchmarks,
  "ads.proposals": ads_proposals,
};
