"use client";

import type { BossBriefSettings } from "@/modules/report_task/lib/boss-brief/types";

/** สวิตช์เพิ่มของผู้ช่วย AI — ปิดทั้งคู่เป็นค่าเริ่มต้น (TOR แถว 117, 123) */
export function AssistantExtras({
  settings,
  disabled,
  onSave,
}: {
  settings: BossBriefSettings;
  disabled: boolean;
  onSave: (patch: Record<string, unknown>) => void;
}) {
  const row = (key: "staffAssistant" | "assistantDrafts", title: string, detail: string) => (
    <label className="flex items-center gap-3">
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-[var(--ink)]">{title}</span>
        <span className="block text-[12.5px] text-[var(--ink-soft)]">{detail}</span>
      </span>
      <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--brand-navy)]" checked={settings[key] === true} disabled={disabled} onChange={(e) => onSave({ [key]: e.target.checked })} />
    </label>
  );
  return (
    <div className="mt-4 flex flex-col gap-4 border-t border-[var(--line)] pt-4">
      {row("staffAssistant", "ให้พนักงานใช้ผู้ช่วย AI", "พนักงานถามได้เฉพาะข้อมูลที่ตัวเองมีสิทธิ์เห็น เช่น งานของตัวเอง ใบลาของตัวเอง ค่า AI นับรวมในเพดานของบริษัท")}
      {settings.staffAssistant === true && (
        <label className="flex items-center gap-3 text-[13px] text-[var(--ink)]">
          <span className="min-w-0 flex-1">พนักงานถามได้คนละกี่คำถามต่อวัน</span>
          <input
            key={settings.staffDailyQuestions ?? 10}
            type="number"
            min={1}
            max={100}
            defaultValue={settings.staffDailyQuestions ?? 10}
            disabled={disabled}
            onBlur={(e) => {
              const n = Number(e.target.value);
              if (n >= 1 && n !== (settings.staffDailyQuestions ?? 10)) onSave({ staffDailyQuestions: n });
            }}
            className="w-20 rounded-lg border border-[var(--line)] px-2 py-1.5 text-right"
          />
        </label>
      )}
      {row("assistantDrafts", "ให้ AI ร่างรายการให้", "ร่างงานใหม่ ใบลา และคำขอเลื่อนใบงานได้ ทุกรายการต้องกดยืนยันเองก่อนจึงจะทำจริง")}
    </div>
  );
}
