"use client";

import { useTransition } from "react";
import { setOnboardingDismissedAction } from "./actions";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";

/** ซ่อน/แสดงการ์ด "เริ่มต้นใช้งาน" บนหน้าแรก */
export function DismissToggle({ dismissed }: { dismissed: boolean }) {
  const tx = useOfficeUiTx();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} className="text-(--ink-soft) underline" data-testid="start-dismiss" onClick={() => start(() => setOnboardingDismissedAction(!dismissed))}>
      {dismissed ? tx.raw("k218") : tx.raw("k219")}
    </button>
  );
}
