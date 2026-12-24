"use client";

import { useRef, useState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { ConfirmDestructive } from "@/components/module/confirm-destructive";
import { deleteEnrollmentsAction } from "../../actions";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";

/** ลบลายนิ้วมือทุกเครื่องของคนคนนี้ — อธิบายผลก่อนกด แทนปุ่มแดงลอย ๆ (สเปคข้อ 4.10) */
export function DeleteEnrollmentsButton({
  employmentId,
  employeeName,
}: {
  employmentId: string;
  employeeName: string;
}) {
  const tx = useHrUiTx();
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <>
      <Button type="button" size="sm" variant="danger" onClick={() => setOpen(true)}>{tx.raw("k127")}</Button>
      {open && (
        <ConfirmDestructive
          title={tx("k128", { p0: String(employeeName) })}
          confirmLabel={tx.raw("k127")}
          onClose={() => setOpen(false)}
          onConfirm={() => formRef.current?.requestSubmit()}
          description={
            <>{tx.raw("k129")}<strong>{tx.raw("k130")}</strong>{tx.raw("k131")}</>
          }
        />
      )}
      <form ref={formRef} action={deleteEnrollmentsAction} className="hidden">
        <input type="hidden" name="employmentId" value={employmentId} />
      </form>
    </>
  );
}
