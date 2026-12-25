"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, Trash2 } from "lucide-react";

import { Notice } from "@/modules/requests/components/ui";
import { decideRunAction, deleteRunAction, markPaidAction, recomputeAction, runNoteAction, submitRunAction } from "../actions";
import { fmtBaht, thaiDate } from "../lib/types";
import { dangerOutline, field, hint, label, labelText, navy, outline } from "./ui";
import { useRun } from "./use-run";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";
export function RecomputeButton({ runId }: { runId: string }) {
  const tx = useTranslations("people.ui");
  const { busy, error, run } = useRun();
  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" className={outline} disabled={busy} onClick={() => run(() => recomputeAction({ runId }))} title={tx.raw("k75")}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}{tx.raw("k76")}</button>
      {error && <span className="text-xs text-red-700">{errorText(error)}</span>}
    </div>
  );
}

/** ลบร่าง (สร้างผิด) — ถามยืนยันก่อน แล้วกลับไปหน้ารายการ */
export function DeleteRunButton({ runId, period }: { runId: string; period: string }) {
  const tx = useTranslations("people.ui");
  const router = useRouter();
  const { busy, error, run } = useRun();
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex flex-col items-end gap-1">
      {!confirm ? (
        <button type="button" className={dangerOutline} disabled={busy} onClick={() => setConfirm(true)}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />{tx.raw("k77")}</button>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-2">
          <span className="text-sm text-(--ink)">{tx.raw("k78")}{period}{tx.raw("k79")}</span>
          <button type="button" className={outline} onClick={() => setConfirm(false)} disabled={busy}>{tx.raw("k80")}</button>
          <button type="button" className={dangerOutline} disabled={busy} onClick={() => run(() => deleteRunAction({ runId }), () => router.push("/salary"))}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k81")}</button>
        </div>
      )}
      {error && <span className="text-xs text-red-700">{errorText(error)}</span>}
    </div>
  );
}

export function SubmitButton({ runId, mode, negatives }: { runId: string; mode: "ceo" | "ceo_on_change" | "hr"; negatives: number }) {
  const tx = useTranslations("people.ui");
  const ceo = useCeoTitle();
  const { busy, error, run } = useRun();
  const [confirm, setConfirm] = useState(false);
  const labelBtn = mode === "hr" ? tx.raw("k82") : tx("k83", { p0: String(ceo) });
  return (
    <div className="flex flex-col items-end gap-1">
      {!confirm ? (
        <button type="button" className={navy} disabled={busy || negatives > 0} onClick={() => setConfirm(true)} title={negatives > 0 ? tx.raw("k84") : undefined}>
          {labelBtn}
        </button>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-2">
          <span className="text-sm text-(--ink)">{tx.raw("k85")}</span>
          <button type="button" className={outline} onClick={() => setConfirm(false)} disabled={busy}>{tx.raw("k80")}</button>
          <button type="button" className={navy} disabled={busy} onClick={() => run(() => submitRunAction({ runId }), () => setConfirm(false))}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k86")}</button>
        </div>
      )}
      {negatives > 0 && <span className="text-xs text-red-700">{tx.raw("k87")}{negatives}{tx.raw("k88")}</span>}
      {error && <span className="text-xs text-red-700">{errorText(error)}</span>}
    </div>
  );
}

/** CEO: อนุมัติจ่าย / ส่งกลับให้ HR แก้ (ต้องมีเหตุผล) */
export function ApproveBar({ runId, net, canApprove, approved }: { runId: string; net: number; canApprove: boolean; approved: boolean }) {
  const tx = useTranslations("people.ui");
  const { busy, error, run } = useRun();
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-col gap-2">
      {returning && (
        <label className={label}>
          <span className={labelText}>{tx.raw("k89")}</span>
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx.raw("k90")} />
        </label>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className={returning ? dangerOutline : outline}
          disabled={busy || (returning && !note.trim())}
          onClick={() => (returning ? run(() => decideRunAction({ runId, outcome: "return", note }), () => setReturning(false)) : setReturning(true))}
        >
          {returning ? tx.raw("k91") : approved ? tx.raw("k92") : tx.raw("k93")}
        </button>
        {returning && (
          <button type="button" className={outline} onClick={() => setReturning(false)} disabled={busy}>{tx.raw("k20")}</button>
        )}
        {!approved && canApprove && !returning && (
          <button type="button" className={navy} disabled={busy} onClick={() => run(() => decideRunAction({ runId, outcome: "approve", note: "" }))}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k94")}{fmtBaht(net)}
          </button>
        )}
      </div>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
    </div>
  );
}

/** บันทึกการชำระเงินเดือน (แบบหน้าต่าง "บันทึกการชำระเงินเดือน" ของ FlowAccount) */
export function PayDialog({
  runId,
  period,
  payDate,
  people,
  transferNet,
  cashNet,
  rows,
}: {
  runId: string;
  period: string;
  payDate: string;
  people: number;
  transferNet: number;
  cashNet: number;
  rows: { name: string; channel: string; net: number }[];
}) {
  const tx = useTranslations("people.ui");
  const [open, setOpen] = useState(false);
  const [paidOn, setPaidOn] = useState(payDate);
  const [fee, setFee] = useState("0");
  const { busy, error, run } = useRun();
  if (!open) {
    return (
      <button type="button" className={navy} onClick={() => setOpen(true)}>{tx.raw("k95")}</button>
    );
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={tx.raw("k96")}>
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-t-(--radius-lg) bg-(--bg) p-5 sm:rounded-(--radius-lg)">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-(--ink)">{tx.raw("k96")}</h2>
            <p className={hint}>{period}</p>
          </div>
          <div className="text-right">
            <div className="text-xs text-(--ink-soft)">{people}{tx.raw("k97")}</div>
            <div className="text-2xl font-bold tabular-nums text-(--ink)">{fmtBaht(transferNet + cashNet)}</div>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={label}>
            <span className={labelText}>{tx.raw("k98")}</span>
            <input type="date" className={field} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </label>
          <label className={label}>
            <span className={labelText}>{tx.raw("k99")}</span>
            <input inputMode="decimal" className={field} value={fee} onChange={(e) => setFee(e.target.value)} />
          </label>
        </div>
        <div className="rounded-(--radius) border border-(--line) p-3 text-sm">
          <div className="flex justify-between"><span>{tx.raw("k100")}</span><span className="font-semibold tabular-nums">{fmtBaht(transferNet)}</span></div>
          <div className="mt-1 flex justify-between"><span>{tx.raw("k101")}</span><span className="font-semibold tabular-nums">{fmtBaht(cashNet)}</span></div>
        </div>
        <div className="max-h-56 overflow-y-auto rounded-(--radius) border border-(--line)">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-(--bg-soft) text-left text-xs text-(--ink-soft)">
              <tr><th className="px-3 py-2">{tx.raw("k102")}</th><th className="px-3 py-2">{tx.raw("k103")}</th><th className="px-3 py-2 text-right">{tx.raw("k104")}</th></tr>
            </thead>
            <tbody className="divide-y divide-(--line)">
              {rows.map((r, i) => (
                <tr key={i}><td className="px-3 py-1.5">{r.name}</td><td className="px-3 py-1.5 text-xs text-(--ink-soft)">{r.channel}</td><td className="px-3 py-1.5 text-right tabular-nums">{fmtBaht(r.net)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <Notice tone="warn">{tx.raw("k105")}</Notice>
        {error && <Notice tone="danger">{errorText(error)}</Notice>}
        <div className="flex justify-end gap-2">
          <button type="button" className={outline} onClick={() => setOpen(false)} disabled={busy}>{tx.raw("k20")}</button>
          <button type="button" className={navy} disabled={busy || !paidOn} onClick={() => run(() => markPaidAction({ runId, paidOn, bankFee: Number(fee.replace(/,/g, "") || 0) }), () => setOpen(false))}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k106")}</button>
        </div>
        <p className={hint}>{tx.raw("k107")}{thaiDate(payDate)}</p>
      </div>
    </div>
  );
}

export function RunNote({ runId, note, editable }: { runId: string; note: string; editable: boolean }) {
  const tx = useTranslations("people.ui");
  const [v, setV] = useState(note);
  const [editing, setEditing] = useState(false);
  const { busy, error, run } = useRun();
  if (!editable) return note ? <p className="whitespace-pre-line text-sm text-(--ink)">{note}</p> : <p className={hint}>—</p>;
  if (!editing) {
    return (
      <div className="flex flex-col gap-1">
        {note ? <p className="whitespace-pre-line text-sm text-(--ink)">{note}</p> : <p className={hint}>{tx.raw("k108")}</p>}
        <button type="button" className="self-start text-sm font-semibold text-(--app-strong) underline" onClick={() => setEditing(true)}>
          {note ? tx.raw("k109") : tx.raw("k110")}
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <textarea className={`${field} h-auto py-2`} rows={3} value={v} onChange={(e) => setV(e.target.value)} />
      <div className="flex gap-2">
        <button type="button" className={outline} onClick={() => setEditing(false)} disabled={busy}>{tx.raw("k20")}</button>
        <button type="button" className={navy} disabled={busy} onClick={() => run(() => runNoteAction({ runId, note: v }), () => setEditing(false))}>{tx.raw("k111")}</button>
      </div>
      {error && <span className="text-xs text-red-700">{errorText(error)}</span>}
    </div>
  );
}
