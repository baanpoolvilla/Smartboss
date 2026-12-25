"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@smartboss/ui/components/button";

import { decideScoreRequestAction } from "@/app/(shell)/hr/my-score/score-request-actions";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import { errorText } from "@/lib/error-text";
import { enDateText } from "@/lib/en-date-text";
/**
 * คิวคำขอแก้คะแนน งาน/ใบงาน/PM เลยกำหนด (lib/score-requests.ts)
 * เจ้าของเรื่องเห็นเฉพาะใบที่ตัวเองอนุมัติ · CEO เห็นทุกใบ (อนุมัติแทนได้) — ใบที่ใกล้ตัดรอบขึ้นก่อน
 */

export interface ScoreQueueItem {
  id: string;
  userName: string;
  submitterName: string | null;
  label: string;
  title: string;
  points: number;
  dayText: string;
  reasonTag: string;
  reason: string;
  createdText: string;
  approverText: string;
  /** คนดูคือคนอนุมัติหลัก (เจ้าของเรื่อง) — ไม่ใช่ = CEO อนุมัติแทน */
  primary: boolean;
  /** ใบนี้แจ้งเตือน CEO ด้วยไหม (ไม่มีเจ้าของเรื่องที่อนุมัติได้) */
  notifiesCeo: boolean;
  deadlineText: string;
  urgent: boolean;
  open: boolean;
  href: string | null;
  status: "pending" | "approved" | "rejected" | "closed";
  statusText?: string;
}

export function ScoreRequestsQueue({ pending, decided, isCeo }: { pending: ScoreQueueItem[]; decided: ScoreQueueItem[]; isCeo: boolean }) {
  const tx = useHrUiTx();
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-semibold text-(--ink)">{tx.raw("k103")}</h2>
        <p className="text-xs text-(--ink-soft)">
          {isCeo
            ? tx.raw("k104")
            : tx.raw("k105")}
          {tx.raw("k106")}
        </p>
      </div>
      {pending.length === 0 ? (
        <div className="rounded-2xl border border-(--line) bg-white p-6 text-center text-sm text-(--ink-soft)">{tx.raw("k107")}</div>
      ) : (
        pending.map((item) => <ScoreRequestCard key={item.id} item={item} />)
      )}
      {decided.length > 0 && (
        <details className="rounded-2xl border border-(--line) bg-white">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-(--ink)">{tx.raw("k108")}{decided.length})</summary>
          <ul className="divide-y divide-(--line) border-t border-(--line)">
            {decided.map((item) => (
              <li key={item.id} className="px-4 py-2.5 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-(--ink)">
                    <b>{item.userName}</b> · {tx.label(item.label)} {enDateText(item.dayText, tx.en)} · {item.title}
                  </span>
                  <span className="text-xs font-semibold" style={{ color: item.status === "approved" ? "var(--tone-ok)" : item.status === "rejected" ? "var(--danger)" : "var(--ink-soft)" }}>
                    {item.statusText}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** การ์ดคำขอรอพิจารณา + ปุ่มอนุมัติ/ไม่อนุมัติ — ใช้ทั้งหน้าคิวและหน้าใบงาน */
export function ScoreRequestCard({ item }: { item: ScoreQueueItem }) {
  const tx = useHrUiTx();
  const ceo = useCeoTitle();
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "reject" | "approve">("idle");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function decide(decision: "approved" | "rejected") {
    setError(null);
    start(async () => {
      const r = await decideScoreRequestAction({ id: item.id, decision, note });
      // ไม่ผ่าน (มีคนตัดสินไปแล้ว / ปิดรอบ) ⇒ ค้างการ์ดไว้ให้อ่านข้อความก่อน — รีเฟรชทันทีการ์ดจะหายไปพร้อมข้อความ
      if (r.error) setError(r.error);
      else router.refresh();
    });
  }

  return (
    <div
      className={`flex flex-col gap-2 rounded-2xl border bg-white p-4 ${item.urgent && item.open ? "border-amber-400 shadow-[0_0_0_3px_#fef3c7]" : "border-(--line)"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm text-(--ink)">
            <b>{item.userName}</b>
            {item.submitterName && <span className="text-(--ink-soft)">{tx.raw("k109")}{item.submitterName}</span>}
            <span className="text-(--ink-soft)">{tx.raw("k110")}{enDateText(item.createdText, tx.en)}</span>
          </div>
          <div className="mt-0.5 text-sm text-(--ink)">
            {tx.label(item.label)} {enDateText(item.dayText, tx.en)} ·{" "}
            {item.href ? (
              <Link href={item.href} className="font-medium hover:underline">
                {item.title}
              </Link>
            ) : (
              item.title
            )}{" "}
            <span className="font-semibold tabular-nums" style={{ color: "var(--danger)" }}>
              {item.points}
            </span>
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
            !item.open ? "bg-slate-100 text-slate-600 ring-slate-200" : item.urgent ? "bg-red-50 text-red-700 ring-red-200" : "bg-amber-50 text-amber-800 ring-amber-200"
          }`}
        >
          {!item.open ? tx.raw("k111") : item.urgent ? tx.raw("k112") : enDateText(item.deadlineText, tx.en)}
        </span>
      </div>
      <div className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">
        <span className="font-semibold">{item.reasonTag}</span> — {item.reason}
      </div>
      {!item.primary && (
        <p className="text-xs text-(--ink-soft)">{tx.raw("k113")}{item.approverText}
          {item.notifiesCeo ? tx("k114", { p0: String(ceo) }) : tx("k115", { p0: String(ceo) })}
        </p>
      )}
      {mode !== "idle" && (
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={300}
          autoFocus
          placeholder={mode === "reject" ? tx.raw("k116") : tx.raw("k117")}
          className="rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm"
        />
      )}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-(--radius) bg-red-50 px-3 py-2">
          <p className="text-sm" style={{ color: "var(--danger)" }}>
            {errorText(error)}
          </p>
          <button type="button" onClick={() => router.refresh()} className="text-xs font-semibold text-(--brand-navy) underline">{tx.raw("k118")}</button>
        </div>
      )}
      <div className="flex gap-2">
        {mode === "idle" ? (
          <>
            <Button variant="outline" className="flex-1" disabled={busy} onClick={() => setMode("reject")}>{tx.raw("k65")}</Button>
            <Button className="flex-1" disabled={busy || !item.open} onClick={() => setMode("approve")}>
              {item.primary ? tx.raw("k119") : tx.raw("k120")}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" className="flex-1" disabled={busy} onClick={() => setMode("idle")}>{tx.raw("k121")}</Button>
            <Button
              className="flex-1"
              disabled={busy || (mode === "reject" && note.trim().length < 2)}
              onClick={() => decide(mode === "reject" ? "rejected" : "approved")}
            >
              {busy ? tx.raw("k122") : mode === "reject" ? tx.raw("k80") : tx("k123", { p0: String(Math.abs(item.points)) })}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
