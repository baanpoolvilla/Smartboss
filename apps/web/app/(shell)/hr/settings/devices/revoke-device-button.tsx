"use client";

import { useRef, useState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { ConfirmDestructive } from "@/components/module/confirm-destructive";
import { revokeDeviceAction } from "../../actions";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";

/** เพิกถอนเครื่อง — อธิบายผลก่อนกด (สเปคข้อ 4.10: "ต้องอธิบายผลลัพธ์ก่อนกด") */
export function RevokeDeviceButton({ deviceId, deviceCode }: { deviceId: string; deviceCode: string }) {
  const tx = useHrUiTx();
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <>
      <Button type="button" size="sm" variant="danger" onClick={() => setOpen(true)}>{tx.raw("k146")}</Button>
      {open && (
        <ConfirmDestructive
          title={tx("k147", { p0: String(deviceCode) })}
          confirmLabel={tx.raw("k146")}
          onClose={() => setOpen(false)}
          onConfirm={() => formRef.current?.requestSubmit()}
          description={tx.raw("k148")}
        />
      )}
      <form ref={formRef} action={revokeDeviceAction} className="hidden">
        <input type="hidden" name="deviceId" value={deviceId} />
      </form>
    </>
  );
}
