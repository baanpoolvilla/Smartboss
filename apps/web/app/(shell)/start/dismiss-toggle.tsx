"use client";

import { useTransition } from "react";
import { setOnboardingDismissedAction } from "./actions";

/** ซ่อน/แสดงการ์ด "เริ่มต้นใช้งาน" บนหน้าแรก */
export function DismissToggle({ dismissed }: { dismissed: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} className="text-(--ink-soft) underline" data-testid="start-dismiss" onClick={() => start(() => setOnboardingDismissedAction(!dismissed))}>
      {dismissed ? "แสดงการ์ดเริ่มต้นใช้งานบนหน้าแรก" : "ซ่อนการ์ดเริ่มต้นใช้งานจากหน้าแรก"}
    </button>
  );
}
