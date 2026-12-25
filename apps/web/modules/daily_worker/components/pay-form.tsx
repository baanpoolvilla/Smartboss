"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { recordPaymentAction, voidPaymentAction } from "../actions";
import { baht } from "../lib/types";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";
import { errorText } from "@/lib/error-text";

/**
 * ปุ่มจ่ายเงินของคนงานหนึ่งคน (บัญชีค้างจ่าย) — ค่าเริ่มต้น = ยอดค้างทั้งหมด
 * ผู้ดูแลบ้านจ่ายได้ไม่เกินยอดค้าง · HR (สิทธิ์ตั้งค่าแรง) จ่ายเกินได้ = เบิกล่วงหน้า ต้องใส่หมายเหตุ · เซิร์ฟเวอร์ตรวจซ้ำ
 */
export function PayForm({
  employmentId,
  name,
  date,
  owed,
  earnedToday,
  canAdvance,
}: {
  employmentId: string;
  name: string;
  date: string;
  owed: number;
  earnedToday: number;
  canAdvance: boolean;
}) {
  const tx = usePayUiTx();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(owed > 0 ? String(owed) : "");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const n = Number(amount);
  const over = n > owed + 0.005;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={owed > 0 ? "rounded-full bg-(--ink) px-3 py-1 text-xs font-semibold text-(--bg)" : "rounded-full border border-(--line) px-3 py-1 text-xs font-semibold"}
      >
        {owed > 0 ? tx("k158", { p0: String(baht(owed)) }) : canAdvance ? tx.raw("k159") : tx.raw("k160")}
      </button>
    );
  }

  return (
    <div className="flex w-full min-w-[260px] flex-col gap-2 rounded-xl border border-(--line) bg-(--bg-soft) p-2.5 text-left text-sm">
      <b className="text-[13px]">{tx.raw("k161")}{name}</b>
      <div className="flex flex-wrap gap-1.5">
        {owed > 0 && (
          <button type="button" onClick={() => setAmount(String(owed))} className="rounded-full border border-(--line) bg-(--bg) px-2 py-0.5 text-xs">{tx.raw("k162")}{baht(owed)}
          </button>
        )}
        {earnedToday > 0 && earnedToday !== owed && (
          <button type="button" onClick={() => setAmount(String(earnedToday))} className="rounded-full border border-(--line) bg-(--bg) px-2 py-0.5 text-xs">{tx.raw("k163")}{baht(earnedToday)}
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k164")}<input
            id={`dw-pay-${employmentId}`}
            type="number"
            min={0}
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-32 rounded-lg border border-(--line) bg-(--bg) px-2 py-1 text-sm text-(--ink) tabular-nums"
          />
        </label>
        <input
          id={`dw-pay-note-${employmentId}`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={over ? tx.raw("k165") : tx.raw("k166")}
          className="min-w-0 flex-1 rounded-lg border border-(--line) bg-(--bg) px-2 py-1 text-sm"
          aria-label={tx.raw("k167")}
        />
      </div>
      {over && (
        <p className={`text-xs ${canAdvance ? "text-(--tone-warn)" : "text-(--tone-danger)"}`}>
          {canAdvance
            ? tx("k168", { p0: String(baht(Math.round((n - owed) * 100) / 100)) })
            : tx("k169", { p0: String(baht(owed)) })}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending || !(n > 0) || (over && (!canAdvance || !note.trim()))}
          onClick={() =>
            startTransition(async () => {
              const r = await recordPaymentAction({ employmentId, date, amount: n, note });
              if (r.error) setError(r.error);
              else {
                setOpen(false);
                setNote("");
                router.refresh();
              }
            })
          }
          className="rounded-full bg-(--ink) px-3 py-1.5 text-xs font-semibold text-(--bg) disabled:opacity-40"
        >{tx.raw("k170")}</button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-full border border-(--line) px-3 py-1.5 text-xs">{tx.raw("k171")}</button>
      </div>
      {error && <p className="text-xs text-(--tone-danger)">{errorText(error)}</p>}
    </div>
  );
}

/** ยกเลิกรายการจ่ายที่กดผิด — ต้องใส่เหตุผล (ไม่ลบทิ้ง เก็บประวัติไว้) */
export function VoidPayment({ id }: { id: string }) {
  const tx = usePayUiTx();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-(--ink-soft) underline">{tx.raw("k172")}</button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <input
        id={`dw-void-${id}`}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={tx.raw("k173")}
        className="rounded-lg border border-(--line) bg-(--bg) px-2 py-0.5 text-xs"
        aria-label={tx.raw("k174")}
      />
      <button
        type="button"
        disabled={pending || !reason.trim()}
        onClick={() =>
          startTransition(async () => {
            const r = await voidPaymentAction({ id, reason });
            if (r.error) setError(r.error);
            else router.refresh();
          })
        }
        className="rounded-full border border-(--tone-danger) px-2 py-0.5 text-xs text-(--tone-danger) disabled:opacity-40"
      >{tx.raw("k175")}</button>
      {error && <span className="text-xs text-(--tone-danger)">{errorText(error)}</span>}
    </span>
  );
}
