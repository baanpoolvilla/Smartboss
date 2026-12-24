"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

/** เรียก server action แล้วรีเฟรชหน้า — กันกดซ้ำระหว่างทำงาน (busy) และแสดงข้อผิดพลาดเป็นภาษาคน */
export function useRun() {
  const tx = useTranslations("people.ui");
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function run(fn: () => Promise<{ ok?: boolean; error?: string } | { ok: true }>, after?: () => void) {
    setError(null);
    start(async () => {
      try {
        const res = (await fn()) as { ok?: boolean; error?: string };
        if (!res.ok) {
          setError(res.error ?? tx.raw("k257"));
          return;
        }
        after?.();
        router.refresh();
      } catch {
        setError(tx.raw("k258"));
      }
    });
  }
  return { busy, error, run, setError };
}
