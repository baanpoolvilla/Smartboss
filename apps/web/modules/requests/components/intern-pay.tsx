"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { payInternAction, saveInternRateAction, voidInternPaymentAction } from "../intern-actions";
import { baht, parseMoney } from "../lib/types";
import { Notice } from "./ui";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

const field = "h-10 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)";
const button = "inline-flex h-10 items-center justify-center gap-2 rounded-(--radius) bg-(--brand-navy) px-4 text-sm font-semibold text-white disabled:opacity-60";

function useAction() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ error?: string }>) => {
    setError(null);
    start(async () => {
      const res = await fn();
      if (res.error) setError(res.error);
      router.refresh();
    });
  };
  return { busy, error, run };
}

export function InternPayForm({ employmentId, name, upTo, total }: { employmentId: string; name: string; upTo: string; total: number }) {
  const tx = useTranslations("req");
  const [amount, setAmount] = useState(String(total));
  const [note, setNote] = useState("");
  const { busy, error, run } = useAction();
  const n = parseMoney(amount);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k1305")}<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${field} w-32 text-right tabular-nums`} />
        </label>
        <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k1306")}<input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className={field} />
        </label>
        <button
          type="button"
          className={button}
          disabled={busy || !Number.isFinite(n) || n < 0}
          onClick={() => {
            if (!window.confirm(tx("k1307", { p0: String(name), p1: String(baht(n)) }))) return;
            run(() => payInternAction({ employmentId, upTo, expected: total, amount: n, note }));
          }}
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k1308")}</button>
      </div>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
    </div>
  );
}

export function VoidInternPayment({ id }: { id: string }) {
  const tx = useTranslations("req");
  const { busy, error, run } = useAction();
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        className="text-xs text-(--danger) hover:underline disabled:opacity-60"
        onClick={() => {
          if (window.confirm(tx.raw("k1309"))) run(() => voidInternPaymentAction({ id }));
        }}
      >{tx.raw("k1310")}</button>
      {error && <span className="text-xs text-(--danger)">{errorText(error)}</span>}
    </span>
  );
}

export function InternRate({ initial }: { initial: number }) {
  const tx = useTranslations("req");
  const [value, setValue] = useState(String(initial));
  const { busy, error, run } = useAction();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("k1311")}<input type="number" min={1} max={10000} step={1} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} className={`${field} w-32`} />
        </label>
        <button type="button" className={button} disabled={busy || value === String(initial)} onClick={() => run(() => saveInternRateAction({ baht: Number(value) }))}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k1312")}</button>
      </div>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
    </div>
  );
}
