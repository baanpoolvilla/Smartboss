import Link from "next/link";
import { cn } from "@smartboss/ui/cn";
import { fmtDateTime } from "../lib/format";
import { formatPeriod } from "../lib/periods";
import type { ProposalView } from "../lib/proposal-types";
import type { SummaryView } from "../data/summaries";
import { AdsProposalCard } from "./proposal-card";
import { useAdsUiTx } from "@/lib/area-tx/ads-ui";

/** แถบสถานะ n8n บนแดชบอร์ด — ออนไลน์ไหม · ส่งข้อมูลล่าสุดเมื่อไหร่ · คำขอที่รออยู่ */
export function AgentStatusBar({
  online,
  lastSeenAt,
  lastSyncedAt,
  pending,
  waitingExecution,
  canConfigure,
}: {
  online: boolean;
  lastSeenAt: Date | null;
  lastSyncedAt: Date | null;
  pending: number;
  waitingExecution: number;
  canConfigure: boolean;
}) {
  const tx = useAdsUiTx();
  const cell = "flex min-w-0 flex-col gap-0.5 rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2";
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
      <div className={cell}>
        <span className="text-xs text-(--ink-soft)">n8n</span>
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <span className={cn("h-2.5 w-2.5 rounded-full", online ? "bg-[#1e8e3e]" : "bg-[#d93025]")} aria-hidden />
          {online ? tx.raw("k42") : lastSeenAt ? tx.raw("k43") : tx.raw("k44")}
        </span>
        <span className="truncate text-[11px] text-(--ink-soft)">
          {lastSeenAt ? tx("k45", { p0: String(fmtDateTime(lastSeenAt, tx.en)) }) : canConfigure ? <Link href="/ads/settings/connection" className="underline">{tx.raw("k46")}</Link> : tx.raw("k47")}
        </span>
      </div>
      <div className={cell}>
        <span className="text-xs text-(--ink-soft)">{tx.raw("k48")}</span>
        <span className="text-sm font-semibold">{lastSyncedAt ? fmtDateTime(lastSyncedAt, tx.en) : tx.raw("k49")}</span>
        <span className="text-[11px] text-(--ink-soft)">{tx.raw("k50")}</span>
      </div>
      <Link href="/ads/proposals" className={cn(cell, "hover:bg-(--bg-soft)")}>
        <span className="text-xs text-(--ink-soft)">{tx.raw("k51")}</span>
        <span className={cn("text-sm font-semibold tabular-nums", pending > 0 && "text-[#8a5a00]")}>{pending}{tx.raw("k52")}</span>
        <span className="text-[11px] text-(--ink-soft)">{tx.raw("k53")}</span>
      </Link>
      <div className={cell}>
        <span className="text-xs text-(--ink-soft)">{tx.raw("k54")}</span>
        <span className={cn("text-sm font-semibold tabular-nums", waitingExecution > 0 && !online && "text-[#B3261E]")}>{waitingExecution}{tx.raw("k52")}</span>
        <span className="text-[11px] text-(--ink-soft)">{waitingExecution > 0 && !online ? tx.raw("k55") : tx.raw("k56")}</span>
      </div>
    </div>
  );
}

/** บทสรุปล่าสุดที่ AI บน n8n ส่งเข้ามา */
export function SummaryPanel({ summary }: { summary: SummaryView | null }) {
  const tx = useAdsUiTx();
  if (!summary) {
    return <p className="text-sm text-(--ink-soft)">{tx.raw("k57")}</p>;
  }
  const tone = { good: "text-[#137333]", bad: "text-[#B3261E]", neutral: "text-(--ink)" } as const;
  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="text-base font-semibold text-(--ink)">{summary.title}</div>
        <div className="text-xs text-(--ink-soft)">
          {summary.period ? `${formatPeriod(summary.period, tx.en)} · ` : ""}{tx.raw("k58")}{fmtDateTime(summary.createdAt, tx.en)}
        </div>
      </div>
      {summary.highlights.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {summary.highlights.map((h) => (
            <div key={h.label} className="rounded-(--radius) border border-(--line) px-3 py-1.5">
              <div className="text-[11px] text-(--ink-soft)">{tx.label(h.label)}</div>
              <div className={cn("text-sm font-semibold tabular-nums", tone[h.tone])}>{h.value}</div>
            </div>
          ))}
        </div>
      )}
      <p className="max-w-[80ch] whitespace-pre-wrap text-sm leading-7 text-(--ink) [overflow-wrap:anywhere]">{summary.body}</p>
    </div>
  );
}

/** รายการการ์ดคำขอปรับ — ใช้ทั้งแดชบอร์ด (ที่ค้างอยู่) และหน้าคำขอปรับ */
export function ProposalGrid({ proposals, empty }: { proposals: ProposalView[]; empty: string }) {
  if (proposals.length === 0) return <p className="text-sm text-(--ink-soft)">{empty}</p>;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3 [&>*>div]:w-full">
      {proposals.map((p) => (
        <div key={p.id} className="min-w-0">
          <AdsProposalCard proposal={p} refreshOnDone />
        </div>
      ))}
    </div>
  );
}
