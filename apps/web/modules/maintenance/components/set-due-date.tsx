"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@smartboss/ui/components/button";
import { editDueDateAction } from "@/app/(shell)/maintenance/work-orders/due-request-actions";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { todayBangkok } from "@/modules/maintenance/lib/no-past-date";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import { errorText } from "@/lib/error-text";

/** ใบที่ยังไม่มีกำหนดส่ง — เลือกวันแล้วบันทึก (เส้นเดียวกับการแก้กำหนดส่ง) */
export function SetDueDate({ workOrderId }: { workOrderId: string }) {
  const tx = useHrUiTx();
  const router = useRouter();
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-2" data-testid="set-due-date">
      <span className="text-(--ink-soft)">{tx.raw("k425")}</span>
      <div className="flex flex-wrap items-center gap-2">
        <FormDateField value={date} minDate={todayBangkok()} onChange={setDate} label={tx.raw("k426")} className="text-(--ink)" />
        <Button
          type="button"
          size="sm"
          disabled={!date || pending}
          onClick={() =>
            start(async () => {
              const result = await editDueDateAction(workOrderId, date, "");
              if (result.error) setError(result.error);
              else router.refresh();
            })
          }
        >
          {pending ? tx.raw("k9") : tx.raw("k427")}
        </Button>
      </div>
      {error && <p role="alert" className="text-sm text-(--danger)">{errorText(error)}</p>}
    </div>
  );
}
