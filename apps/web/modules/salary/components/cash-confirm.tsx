"use client";

import { useState } from "react";

import { confirmCashAction } from "../actions";
import { outline } from "./ui";
import { useRun } from "./use-run";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

/** รับเป็นเงินสด: พนักงานกดยืนยันว่าได้รับแล้ว (เป็นหลักฐานแทนสลิปโอน) */
export function CashConfirm({ runId }: { runId: string }) {
  const tx = useTranslations("people.ui");
  const [done, setDone] = useState(false);
  const { busy, error, run } = useRun();
  if (done) return <p className="text-center text-sm font-medium text-emerald-800">{tx.raw("k254")}</p>;
  return (
    <div className="flex flex-col gap-1">
      <button type="button" className={outline} disabled={busy} onClick={() => run(() => confirmCashAction({ runId }), () => setDone(true))}>{tx.raw("k255")}</button>
      {error && <span className="text-xs text-red-700">{errorText(error)}</span>}
    </div>
  );
}
