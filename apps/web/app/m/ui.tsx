"use client";

import type { ReactNode } from "react";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";

/** เปิดหน้าเต็มของเว็บจาก Mini App (mini-app.tsx openPage) */
export type OpenPage = (path: string) => void;

export function Screen({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col gap-4 p-5 pt-8">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h1 className="text-lg font-bold">{title}</h1>
        {action}
      </div>
      {children}
    </div>
  );
}

export function LoadState({ error, loading, onRetry }: { error: string | null; loading: boolean; onRetry: () => void }) {
  const tx = useOfficeUiTx();
  if (error) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert" className="text-sm text-(--danger)">{errorText(error)}</p>
        <button type="button" onClick={onRetry} className="h-11 rounded-(--radius) border border-(--line) px-4 text-sm font-semibold">{tx.raw("k380")}</button>
      </div>
    );
  }
  return loading ? <p className="text-sm text-(--ink-soft)">{tx.raw("k375")}</p> : null;
}

export const plainButton = "h-11 shrink-0 rounded-(--radius) border border-(--line) px-4 text-sm font-semibold text-(--ink)";
export const bigButton = "min-h-12 w-full rounded-(--radius) border border-(--line) px-4 py-2 text-base font-semibold text-(--ink) disabled:opacity-60";
export const field = "h-12 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-base text-(--ink)";
export const navyButton = "h-12 w-full rounded-(--radius) bg-(--brand-navy) text-base font-semibold text-white disabled:opacity-60";
