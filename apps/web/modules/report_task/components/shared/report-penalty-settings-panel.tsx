"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { useReportPenaltySettingsStore } from "@/modules/report_task/store/report-penalty-settings-store";
import { Save, ShieldAlert } from "lucide-react";
import { Button } from "@/modules/report_task/components/ui/button";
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
  const store = useReportPenaltySettingsStore();

  // เก็บเฉพาะช่องที่แก้ไว้รอกด "บันทึก" — ช่องที่ไม่ได้แก้ยังตามค่าจากเซิร์ฟเวอร์ (ซึ่งอาจโหลดมาทีหลัง)
  const [draft, setDraft] = useState<{ enabled?: boolean; grace?: number; weekly?: number; monthly?: number }>({});
  const enabled = draft.enabled ?? store.enabled;
  const graceDays = draft.grace ?? store.weeklyMonthlyGraceDays;
  const weekly = draft.weekly ?? store.earlySubmitDays.weekly;
  const monthly = draft.monthly ?? store.earlySubmitDays.monthly;
  const dirty =
    enabled !== store.enabled ||
    graceDays !== store.weeklyMonthlyGraceDays ||
    weekly !== store.earlySubmitDays.weekly ||
    monthly !== store.earlySubmitDays.monthly;

  function save() {
    // เรียก setEnabled เฉพาะตอนเปลี่ยนจริง — การเปิดใหม่จะตั้งวันเริ่มนับใหม่
    if (enabled !== store.enabled) store.setEnabled(enabled);
    if (graceDays !== store.weeklyMonthlyGraceDays) store.setWeeklyMonthlyGraceDays(graceDays);
    if (weekly !== store.earlySubmitDays.weekly || monthly !== store.earlySubmitDays.monthly) store.setEarlySubmitDays({ weekly, monthly });
    setDraft({});
    toast.success(tx.raw("penaltySaved"));
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm font-medium text-[var(--ink)]">
        <ShieldAlert className="h-4 w-4" />{tx.raw("k252")}</div>
      <p className="text-sm text-[var(--ink-soft)]">{tx.raw("k253")}</p>

      <label className="flex items-center gap-2.5 text-sm text-[var(--ink)]">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))}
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
            onChange={(e) => setDraft((d) => ({ ...d, grace: Math.min(30, Math.max(0, Math.round(Number(e.target.value)) || 0)) }))}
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
              value={weekly}
              onChange={(e) => setDraft((d) => ({ ...d, weekly: Math.min(6, Math.max(0, Math.round(Number(e.target.value)) || 0)) }))}
              className="w-16 rounded-md border border-[var(--line)] px-2 py-1 text-sm"
            />{tx.raw("k259")}</label>
          <label className="flex items-center gap-2 text-sm text-[var(--ink)]">{tx.raw("k165")}<input
              type="number"
              min={0}
              max={20}
              value={monthly}
              onChange={(e) => setDraft((d) => ({ ...d, monthly: Math.min(20, Math.max(0, Math.round(Number(e.target.value)) || 0)) }))}
              className="w-16 rounded-md border border-[var(--line)] px-2 py-1 text-sm"
            />{tx.raw("k259")}</label>
        </div>
        <p className="text-xs text-[var(--ink-soft)]">{tx.raw("k262")}</p>
      </div>

      <div className="pt-2 border-t border-[var(--line)]">
        <Button onClick={save} disabled={!dirty}>
          <Save className="h-4 w-4" />{tx.raw("k30")}</Button>
      </div>
    </div>
  );
}
