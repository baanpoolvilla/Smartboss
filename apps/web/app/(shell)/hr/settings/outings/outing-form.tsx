"use client";

import { useActionState, useState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { Field, inputClass } from "@/modules/hr/components/ui";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { cn } from "@/modules/report_task/lib/utils";
import { addOutingAction, type OutingState } from "./actions";

const EMPTY: OutingState = {};

const AUDIENCES: { value: "staff" | "worker" | "all"; label: string }[] = [
  { value: "staff", label: "เฉพาะพนักงาน" },
  { value: "worker", label: "เฉพาะคนงานรายวัน" },
  { value: "all", label: "ทุกคน" },
];

export function OutingForm({ defaultDate }: { defaultDate: string }) {
  const [state, formAction, pending] = useActionState(addOutingAction, EMPTY);
  const [from, setFrom] = useState(defaultDate);
  const [to, setTo] = useState(defaultDate);
  const [audience, setAudience] = useState<"staff" | "worker" | "all">("staff");

  return (
    <>
      <form action={formAction} data-save-toast="off" className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="วันแรก *">
            <FormDateField
              name="starts_on"
              value={from}
              onChange={(v) => {
                setFrom(v);
                if (!to || to < v) setTo(v);
              }}
              required
            />
          </Field>
          <Field label="วันสุดท้าย *">
            <FormDateField name="ends_on" value={to} onChange={setTo} minDate={from} required />
          </Field>
          <Field label="ชื่อ *">
            <input name="name" required maxLength={120} placeholder="เที่ยวบริษัทประจำปี" className={inputClass} />
          </Field>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-(--ink-soft)">ใครได้หยุด</p>
          <input type="hidden" name="applies_to" value={audience} />
          <div className="flex flex-wrap gap-2">
            {AUDIENCES.map((a) => (
              <button
                key={a.value}
                type="button"
                onClick={() => setAudience(a.value)}
                aria-pressed={audience === a.value}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-sm",
                  audience === a.value
                    ? "border-(--brand-navy) bg-(--brand-navy) text-white"
                    : "border-(--line) text-(--ink) hover:bg-(--bg-soft)",
                )}
              >
                {a.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "กำลังบันทึก…" : "บันทึกวันหยุดพิเศษ"}
          </Button>
        </div>
      </form>

      {state.error && <p className="mt-2 text-sm text-(--danger)">{state.error}</p>}
      {state.ok && <p className="mt-2 text-sm text-(--ink)">{state.message}</p>}
    </>
  );
}
