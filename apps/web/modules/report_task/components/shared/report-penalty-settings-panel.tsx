"use client";

import Link from "next/link";
import { useReportPenaltySettingsStore } from "@/modules/report_task/store/report-penalty-settings-store";
import { ShieldAlert } from "lucide-react";
import { useReportSharedTx } from "@/lib/area-tx/report-shared";

/**
 * สวิตช์เปิด/ปิด "หักคะแนน HR เมื่อพลาด/ส่งช้ารายงาน" (เฟส 2 ของ
 * docs/spec-report-submission-rounds.md) — เมื่อเปิด `/api/report-task/reports/sweep`
 * (ทริกเกอร์จากทุกแท็บที่เปิดอยู่ เหมือน tasks/sweep) จะเริ่มบันทึกคะแนน
 * `report_missed`/`report_late` เข้าคะแนนผลงานรวม (core.performance_events)
 * ให้ทุกห้องที่ตั้งรอบส่งไว้ (Daily/Weekly/Monthly ใช้กลไกเดียวกัน)
 *
 * ตัวเลขที่หัก (กี่แต้ม) ยังตั้งที่หน้าคะแนนผลงานรวมเหมือนเดิม (ไม่ใช่ที่นี่)
 * — ที่นี่ควบคุมแค่ "เปิดให้หักจริงไหม" ของโมดูลรายงานเท่านั้น
 */
export function ReportPenaltySettingsPanel() {
  const tx = useReportSharedTx();
  const enabled = useReportPenaltySettingsStore((s) => s.enabled);
  const setEnabled = useReportPenaltySettingsStore((s) => s.setEnabled);
  const graceDays = useReportPenaltySettingsStore((s) => s.weeklyMonthlyGraceDays);
  const setGraceDays = useReportPenaltySettingsStore((s) => s.setWeeklyMonthlyGraceDays);
  const earlyDays = useReportPenaltySettingsStore((s) => s.earlySubmitDays);
  const setEarlyDays = useReportPenaltySettingsStore((s) => s.setEarlySubmitDays);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm font-medium text-[var(--ink)]">
        <ShieldAlert className="h-4 w-4" />{tx.raw("k252")}</div>
      <p className="text-sm text-[var(--ink-soft)]">{tx.raw("k253")}</p>

      <label className="flex items-center gap-2.5 text-sm text-[var(--ink)]">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="h-4 w-4"
        />{tx.raw("k254")}</label>

      <p className="text-xs text-[var(--ink-soft)]">{tx.raw("k255")}{" "}
        <Link href="/admin/performance/settings" className="underline">{tx.raw("k256")}</Link>{" "}{tx.raw("k257")}</p>

      <div className="pt-2 border-t border-[var(--line)]">
        <label className="flex items-center gap-2 text-sm text-[var(--ink)]">{tx.raw("k258")}<input
            type="number"
            min={0}
            max={30}
            value={graceDays}
            onChange={(e) => setGraceDays(Number(e.target.value))}
            className="w-16 rounded-md border border-[var(--line)] px-2 py-1 text-sm"
          />{tx.raw("k259")}</label>
        <p className="mt-1 text-xs text-[var(--ink-soft)]">{tx.raw("k260")}</p>
      </div>

      <div className="pt-2 border-t border-[var(--line)] space-y-2">
        <div className="text-sm text-[var(--ink)]">{tx.raw("k261")}</div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-2 text-sm text-[var(--ink)]">{tx.raw("k164")}<input
              type="number"
              min={0}
              max={6}
              value={earlyDays.weekly}
              onChange={(e) => setEarlyDays({ weekly: Number(e.target.value) })}
              className="w-16 rounded-md border border-[var(--line)] px-2 py-1 text-sm"
            />{tx.raw("k259")}</label>
          <label className="flex items-center gap-2 text-sm text-[var(--ink)]">{tx.raw("k165")}<input
              type="number"
              min={0}
              max={20}
              value={earlyDays.monthly}
              onChange={(e) => setEarlyDays({ monthly: Number(e.target.value) })}
              className="w-16 rounded-md border border-[var(--line)] px-2 py-1 text-sm"
            />{tx.raw("k259")}</label>
        </div>
        <p className="text-xs text-[var(--ink-soft)]">{tx.raw("k262")}</p>
      </div>
    </div>
  );
}
