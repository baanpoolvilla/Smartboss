"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { decideAction } from "@/app/(shell)/approvals/actions";
import type { PendingItem } from "../data/types";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";
import { enApprovalDetail, enApprovalTitle } from "../lib/en-item";

const btn = "inline-flex min-h-11 items-center justify-center rounded-(--radius) px-4 text-sm font-medium disabled:opacity-50";
const fmt = (en: boolean) => new Intl.DateTimeFormat(en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short" });

export function ApprovalRow({ item }: { item: PendingItem }) {
  const tx = useOfficeUiTx();
  const router = useRouter();
  const [busy, start] = useTransition();
  const [asking, setAsking] = useState<boolean | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const a = item.action;

  const send = (approve: boolean) =>
    start(async () => {
      setError("");
      const r = await decideAction({ kind: a!.kind, id: item.id, approve, note, version: a!.version }).catch(() => ({ error: tx.raw("k573") }));
      if (r.error) setError(r.error);
      else {
        setAsking(null);
        router.refresh();
      }
    });

  // มีช่องเหตุผล = เปิดช่องก่อนแล้วกดยืนยัน · ไม่ผ่าน/ไม่อนุมัติ ถามยืนยันเสมอ
  const press = (approve: boolean) => {
    if (approve && a!.approve === "none") return send(true);
    setNote("");
    setError("");
    setAsking(approve);
  };
  const rule = asking === null || !a ? "none" : asking ? a.approve : a.reject;

  return (
    <li className="rounded-2xl border border-(--line) bg-(--bg) p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold break-words text-(--ink)">{enApprovalTitle(item.title, tx.en)}</p>
          <p className="text-sm text-(--ink-soft)">
            {tx.en && item.who === "พนักงาน" ? "Staff" : item.who}
            {item.department && ` · ${item.department}`} · {fmt(tx.en).format(new Date(item.at))}
          </p>
          {item.detail && <p className="text-sm break-words text-(--ink-soft)">{enApprovalDetail(item.detail, tx.en)}</p>}
        </div>
        {item.amount !== undefined && <p className="text-sm font-semibold text-(--ink)">{item.amount.toLocaleString("th-TH")}{tx.raw("k574")}</p>}
      </div>

      {asking !== null && (
        <div className="mt-3 flex flex-col gap-2">
          {rule !== "none" && (
            <label className="flex flex-col gap-1 text-sm text-(--ink-soft)">
              {rule === "required" ? tx.raw("k575") : tx.raw("k576")}
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="rounded-(--radius) border border-(--line) bg-(--bg) p-2 text-base text-(--ink)" />
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || (rule === "required" && note.trim().length < 2)} onClick={() => send(asking)} className={`${btn} bg-(--brand-navy) text-white`}>
              {asking ? tx.raw("k577") : tx.raw("k578")}
            </button>
            <button type="button" disabled={busy} onClick={() => setAsking(null)} className={`${btn} border border-(--line) text-(--ink)`}>{tx.raw("k280")}</button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {errorText(error)}
        </p>
      )}

      {asking === null && (
        <div className="mt-3 flex flex-wrap gap-2">
          {a && (
            <button type="button" disabled={busy} onClick={() => press(true)} className={`${btn} bg-(--brand-navy) text-white`}>
              {a.kind === "wo_review" || a.kind === "petty_spend" ? tx.raw("k579") : tx.raw("k580")}
            </button>
          )}
          {a?.reject && (
            <button type="button" disabled={busy} onClick={() => press(false)} className={`${btn} border border-(--line) text-red-600`}>
              {a.kind === "petty_spend" ? tx.raw("k581") : tx.raw("k582")}
            </button>
          )}
          <Link prefetch={false} href={item.href} className={`${btn} border border-(--line) text-(--ink)`}>{tx.raw("k583")}</Link>
        </div>
      )}
    </li>
  );
}
