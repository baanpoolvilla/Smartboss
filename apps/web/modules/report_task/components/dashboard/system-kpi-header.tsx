"use client";

import { Gauge } from "lucide-react";
import { useTranslations } from "next-intl";

import { CardHeader, CardTitle } from "@/modules/report_task/components/ui/card";

/** หัวการ์ด KPI รวม — ใช้ทั้งการ์ดจริงและโครงรอโหลด จะได้ขึ้นก่อนข้อมูลในขนาดเดียวกันเป๊ะ (LCP — TOR แถว 156) */
export function SystemKpiHeader() {
  const tx = useTranslations("rt");
  return (
    <CardHeader>
      <CardTitle className="text-base font-semibold flex items-center gap-2">
        <Gauge className="h-4.5 w-4.5 text-[var(--ink-soft)]" />{tx.raw("k151")}</CardTitle>
      <p className="text-[13px] text-[var(--ink-soft)] mt-0.5">{tx.raw("k152")}</p>
    </CardHeader>
  );
}
