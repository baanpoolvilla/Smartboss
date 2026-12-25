"use client";

import { useActionState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { Field, inputClass } from "@/modules/hr/components/ui";
import { addHolidayAction, type HolidayState } from "../../actions";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

const EMPTY: HolidayState = {};

export function AddHolidayForm({
  companyId,
  defaultDate,
}: {
  companyId: string;
  defaultDate: string;
}) {
  const tx = useTranslations("people.ui");
  const [state, formAction, pending] = useActionState(addHolidayAction, EMPTY);

  return (
    <>
      {/* ผลแสดงใต้ฟอร์มเองแล้ว และ action คืน { error } แบบไม่โยน — ปิด toast กลาง */}
      <form action={formAction} data-save-toast="off" className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <input type="hidden" name="company_id" value={companyId} />
        <Field label={tx.raw("k702")}>
          <input
            type="date"
            name="holiday_date"
            required
            defaultValue={defaultDate}
            className={inputClass}
          />
        </Field>
        <Field label={tx.raw("k703")}>
          <input
            name="name"
            required
            maxLength={120}
            placeholder={tx.raw("k704")}
            className={inputClass}
          />
        </Field>
        <Field label={tx.raw("k705")}>
          <select name="paid" defaultValue="1" className={inputClass}>
            <option value="1">{tx.raw("k706")}</option>
            <option value="0">{tx.raw("k707")}</option>
          </select>
        </Field>
        <div className="flex items-end">
          <Button type="submit" disabled={pending}>
            {pending ? tx.raw("k708") : tx.raw("k709")}
          </Button>
        </div>
      </form>

      {state.error && <p className="mt-2 text-sm text-(--danger)">{errorText(state.error)}</p>}
      {state.ok && (
        <p className="mt-2 text-sm">{tx.raw("k710")}{state.added}{tx.raw("k711")}</p>
      )}
    </>
  );
}
