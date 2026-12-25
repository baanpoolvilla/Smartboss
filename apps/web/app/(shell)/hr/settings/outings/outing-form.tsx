"use client";

import { useActionState, useState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { Field, inputClass } from "@/modules/hr/components/ui";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { cn } from "@/modules/report_task/lib/utils";
import { addOutingAction, type OutingState } from "./actions";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

const EMPTY: OutingState = {};

const AUDIENCES: { value: "staff" | "worker" | "all"; label: string }[] = [
  { value: "staff", label: "k712" },
  { value: "worker", label: "k713" },
  { value: "all", label: "k714" },
];

export function OutingForm({ defaultDate }: { defaultDate: string }) {
  const tx = useTranslations("people.ui");
  const [state, formAction, pending] = useActionState(addOutingAction, EMPTY);
  const [from, setFrom] = useState(defaultDate);
  const [to, setTo] = useState(defaultDate);
  const [audience, setAudience] = useState<"staff" | "worker" | "all">("staff");

  return (
    <>
      <form action={formAction} data-save-toast="off" className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label={tx.raw("k715")}>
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
          <Field label={tx.raw("k716")}>
            <FormDateField name="ends_on" value={to} onChange={setTo} minDate={from} required />
          </Field>
          <Field label={tx.raw("k717")}>
            <input name="name" required maxLength={120} placeholder={tx.raw("k718")} className={inputClass} />
          </Field>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-(--ink-soft)">{tx.raw("k719")}</p>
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
                {tx.raw(a.label)}
              </button>
            ))}
          </div>
        </div>
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? tx.raw("k576") : tx.raw("k720")}
          </Button>
        </div>
      </form>

      {state.error && <p className="mt-2 text-sm text-(--danger)">{errorText(state.error)}</p>}
      {state.ok && <p className="mt-2 text-sm text-(--ink)">{errorText(state.message)}</p>}
    </>
  );
}
