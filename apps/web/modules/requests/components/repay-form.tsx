"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { recordRepaymentAction, voidRepaymentAction } from "../actions";
import { baht, parseMoney, thaiDate } from "../lib/types";
import { Notice } from "./ui";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

const field = "h-10 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) focus-visible:border-(--app) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--app)/25";

/**
 * "หักคืนแล้ว" — เงินยืมของคนที่ยังไม่มีในระบบ (ผู้ใช้ 2/12/2569)
 * HR หักจากค่าแรง/เงินเดือนที่จ่ายเงินสดเอง แล้วจดไว้ที่นี่ · หักทีละส่วนได้ · ยอดตั้งต้น = ที่ค้างทั้งหมด
 */
export function RepayForm({ requestId, left, today, compact = false }: { requestId: string; left: number; today: string; compact?: boolean }) {
  const tx = useTranslations("req");
  const router = useRouter();
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(!compact);
  const [amount, setAmount] = useState(String(left));
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" onClick={() => { setAmount(String(left)); setOpen(true); }} className="inline-flex h-8 items-center rounded-full border border-(--line) bg-(--bg) px-3 text-xs font-semibold text-(--ink) hover:bg-(--bg-soft)">{tx.raw("k422")}</button>
    );
  }
  const n = parseMoney(amount === "" ? String(left) : amount);
  const bad = !Number.isFinite(n) || n <= 0 || n > left + 0.005;
  return (
    <div className="flex flex-col gap-2 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3">
      <div className="text-sm font-semibold text-(--ink)">{tx.raw("k423")}{baht(left)}</div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[8rem_10rem_1fr]">
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k424")}<input inputMode="decimal" value={amount} placeholder={String(left)} onChange={(e) => setAmount(e.target.value)} className={`${field} text-right tabular-nums`} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k425")}<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k426")}<input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={tx.raw("k427")} className={field} />
        </label>
      </div>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      <div className="flex flex-wrap gap-2">
        {compact && (
          <button type="button" onClick={() => setOpen(false)} className="inline-flex h-9 items-center rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm">{tx.raw("k428")}</button>
        )}
        <button
          type="button"
          disabled={busy || bad}
          onClick={() =>
            start(async () => {
              setError(null);
              const res = await recordRepaymentAction({ requestId, amount: n, repaidOn: date, note });
              if ("error" in res && res.error) return setError(res.error);
              setNote("");
              // ยอดค้างใหม่มาจากหน้าเมื่อ refresh — ปิดฟอร์ม (แบบย่อ) และไม่ค้างยอดเดิมไว้
              if (compact) setOpen(false);
              setAmount("");
              router.refresh();
            })
          }
          className="inline-flex h-9 items-center gap-2 rounded-(--radius) bg-(--app) px-4 text-sm font-semibold text-white hover:brightness-95 disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k429")}{Number.isFinite(n) && n > 0 ? baht(n) : ""}
        </button>
      </div>
    </div>
  );
}

export function RepaymentList({ items, canVoid }: { items: { id: string; amount: number; repaidOn: string; note: string; byName: string }[]; canVoid: boolean }) {
  const tx = useTranslations("req");
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <ul className="divide-y divide-(--line) rounded-(--radius) border border-(--line)">
        {items.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <span>
              <span className="font-semibold tabular-nums">{baht(x.amount)}</span>
              <span className="text-xs text-(--ink-soft)"> · {thaiDate(x.repaidOn)}{tx.raw("k430")}{x.byName}{x.note ? ` · ${x.note}` : ""}</span>
            </span>
            {canVoid && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  start(async () => {
                    setError(null);
                    const res = await voidRepaymentAction({ repaymentId: x.id });
                    if ("error" in res && res.error) return setError(res.error);
                    router.refresh();
                  })
                }
                className="text-xs text-red-700 hover:underline disabled:opacity-50"
              >{tx.raw("k431")}</button>
            )}
          </li>
        ))}
      </ul>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
    </div>
  );
}
