"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { PenaltyEvidence } from "@/modules/report_task/lib/penalty-evidence";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import type { AreaTx } from "@/lib/area-tx/core";
import { errorText } from "@/lib/error-text";
import { enDateText } from "@/lib/en-date-text";

interface PenaltyRequestItem {
  id: string;
  userId: string;
  submittedBy: string;
  refId: string;
  category: "report_missed" | "report_late";
  points: number;
  topicId: string;
  roundId: string;
  day: string;
  type: "retroactive" | "waive";
  reason: string;
  status: "pending" | "approved" | "rejected" | "closed";
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
  /** ขอส่งย้อนหลังที่อนุมัติแล้ว รอคนนั้นส่งรีพอต (คืนคะแนนเมื่อส่ง) */
  awaitingPost?: boolean;
  fulfilledAt?: string;
  retroDeadline?: string;
  userName: string;
  evidence?: PenaltyEvidence | null;
}

const fmtShort = (en: boolean) => new Intl.DateTimeFormat(en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** สถานะหลังตัดสิน — ขอส่งย้อนหลังที่อนุมัติแล้วแยก "รอส่ง" / "ส่งแล้ว" */
function decidedLabel(tx: AreaTx, item: PenaltyRequestItem): { text: string; color: string } {
  if (item.status === "closed") return { text: tx.raw("k432"), color: "var(--ink-soft)" };
  if (item.status !== "approved") return { text: tx.raw("k81"), color: "#B42318" };
  if (!item.awaitingPost) return { text: tx.raw("k82"), color: "#15803D" };
  if (item.fulfilledAt) return { text: tx("k83", { p0: String(fmtShort(tx.en).format(new Date(item.fulfilledAt))) }), color: "#15803D" };
  const deadline = item.retroDeadline ? new Date(item.retroDeadline) : null;
  if (deadline && new Date() >= deadline) return { text: tx.raw("k84"), color: "#B42318" };
  return {
    text: tx("k86", { p0: String(deadline ? tx("k85", { p0: String(fmtShort(tx.en).format(new Date(deadline.getTime() - 60_000))) }) : "") }),
    color: "#B54708",
  };
}

const TYPE_LABEL: Record<PenaltyRequestItem["type"], string> = {
  retroactive: "ขอส่งย้อนหลัง (มีเหตุสุดวิสัย)",
  waive: "ขอให้พิจารณายกเลิกการหักคะแนน",
};

const CATEGORY_LABEL: Record<PenaltyRequestItem["category"], string> = {
  report_missed: "ไม่ส่งรายงาน",
  report_late: "ส่งรายงานสาย",
};

/** คิวจริงของ /report-task/penalty-requests — โหลด/อนุมัติ/ไม่อนุมัติผ่าน API
 * ตรง ๆ (ไม่ใช่ ServerStoreSync — ข้อมูลนี้มีการตรวจสิทธิ์เฉพาะ ต้องผ่าน route
 * ที่เขียนไว้เท่านั้น ดู lib/db/report-penalty-requests.ts) */
export function PenaltyRequestsQueue() {
  const tx = useHrUiTx();
  const [items, setItems] = useState<PenaltyRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      const res = await fetch("/api/report-task/reports/penalty-requests?all=1", { cache: "no-store" });
      const data = (await res.json()) as { items?: PenaltyRequestItem[] };
      if (!res.ok) throw new Error();
      setItems(data.items ?? []);
      setError(null);
    } catch {
      setError(tx.raw("k87"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function decide(id: string, decision: "approved" | "rejected") {
    setDecidingId(id);
    try {
      const res = await fetch(`/api/report-task/reports/penalty-requests/${id}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      if (res.ok) await load();
      else setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? tx.raw("k88"));
    } catch {
      setError(tx.raw("k88"));
    } finally {
      setDecidingId(null);
    }
  }

  if (loading) {
    return <div className="rounded-2xl border border-[var(--line)] bg-white p-6 text-sm text-[var(--ink-soft)]">{tx.raw("k89")}</div>;
  }

  const pending = items.filter((i) => i.status === "pending");
  const decided = items.filter((i) => i.status !== "pending");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="text-sm font-semibold text-[var(--ink)]">{tx.raw("k90")}</div>
        {pending.length > 0 && (
          <span className="rounded-full bg-[#FEF0E1] px-3 py-1 text-xs font-semibold text-[#B45309]">
            {pending.length}{tx.raw("k54")}</span>
        )}
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900">{errorText(error)}</p>}

      {pending.length === 0 ? (
        <div className="rounded-2xl border border-[var(--line)] bg-white p-6 text-sm text-[var(--ink-soft)]">{tx.raw("k91")}</div>
      ) : (
        <div className="flex flex-col gap-3">
          {pending.map((item) => (
            <div key={item.id} className="rounded-2xl border border-[var(--line)] bg-white p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-[var(--ink)]">{item.userName}</div>
                  <div className="text-xs text-[var(--ink-soft)]">{tx.raw("k92")}{new Date(item.createdAt).toLocaleString(tx.en ? "en-GB" : "th-TH")}{tx.raw("k93")}{item.day}
                  </div>
                </div>
                <span className="rounded-full bg-[#FEE4E2] px-2.5 py-1 text-[11px] font-semibold text-[#B42318] whitespace-nowrap">
                  {tx.label(CATEGORY_LABEL[item.category])} {item.points}
                </span>
              </div>
              {item.evidence && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-lg border border-[var(--line)] px-3 py-2 text-[13px]">
                  <dt className="text-[var(--ink-soft)]">{tx.raw("k94")}</dt>
                  <dd className="min-w-0">
                    {item.evidence.roomName}
                    {item.evidence.roundLabel ? ` · ${item.evidence.roundLabel}` : ""}
                    {item.evidence.dueText ? tx("k95", { p0: enDateText(String(item.evidence.dueText), tx.en) }) : ""}
                  </dd>
                  <dt className="text-[var(--ink-soft)]">{tx.raw("k96")}</dt>
                  <dd className="min-w-0">
                    {item.evidence.post ? (
                      <>
                        <b>{item.evidence.post.text}</b>
                        {item.evidence.post.lateText ? tx("k97", { p0: String(item.evidence.post.lateText) }) : ""}
                        {" · "}
                        <Link href={item.evidence.post.href} className="font-medium text-[var(--brand-navy)] underline">{tx.raw("k98")}</Link>
                      </>
                    ) : (
                      tx.raw("k99")
                    )}
                  </dd>
                </dl>
              )}
              <div className="rounded-lg bg-[var(--bg-soft)] p-3 text-sm text-[var(--ink)]">{item.reason}</div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[var(--ink-soft)]">{tx.label(TYPE_LABEL[item.type])}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={decidingId === item.id}
                    onClick={() => decide(item.id, "rejected")}
                    className="pointer-coarse:min-h-11 rounded-lg border border-[var(--line)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] disabled:opacity-50"
                  >{tx.raw("k65")}</button>
                  <button
                    type="button"
                    disabled={decidingId === item.id}
                    onClick={() => decide(item.id, "approved")}
                    className="pointer-coarse:min-h-11 rounded-lg bg-[#16A34A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-50"
                  >
                    {item.type === "retroactive" && item.category !== "report_late" ? tx.raw("k100") : tx.raw("k101")}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {decided.length > 0 && (
        <>
          <div className="mt-2 text-sm font-semibold text-[var(--ink)]">{tx.raw("k102")}</div>
          <div className="flex flex-col gap-2">
            {decided.map((item) => (
              <div key={item.id} className="rounded-xl border border-[var(--line)] bg-white p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[var(--ink)] truncate">{item.userName}</div>
                  <div className="text-xs text-[var(--ink-soft)] truncate">
                    {tx.label(CATEGORY_LABEL[item.category])} {item.points} · {item.reason}
                  </div>
                </div>
                <span
                  className="text-xs font-semibold whitespace-nowrap"
                  style={{ color: decidedLabel(tx, item).color }}
                >
                  {decidedLabel(tx, item).text}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
