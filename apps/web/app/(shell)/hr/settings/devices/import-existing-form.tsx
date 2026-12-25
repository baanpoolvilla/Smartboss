"use client";

import { useActionState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { importExistingBiometricAction, type ImportState } from "../../actions";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import { errorText } from "@/lib/error-text";

const EMPTY: ImportState = {};

/**
 * นำเข้าลายนิ้วที่ลงทะเบียนไว้ที่เครื่องนี้แล้วเข้าตู้กลาง (ไม่ต้องให้พนักงานสแกนใหม่)
 *
 * ขั้นตอนบังคับสองจังหวะ: นับก่อน (dry run) แล้วค่อยยืนยัน — ไม่ลบ/ไม่แก้ข้อมูลบนเซนเซอร์เลย
 * เครื่องแค่อ่าน template ที่มีอยู่แล้วส่งขึ้นแบบเข้ารหัส
 */
export function ImportExistingForm({ deviceId, deviceCode }: { deviceId: string; deviceCode: string }) {
  const tx = useHrUiTx();
  const [state, formAction, pending] = useActionState(importExistingBiometricAction, EMPTY);

  return (
    <details className="mt-3 text-xs">
      <summary className="cursor-pointer text-(--ink-soft)">{tx.raw("k132")}{deviceCode}{tx.raw("k133")}</summary>
      <form action={formAction} data-save-toast="off" className="mt-2 flex flex-col gap-2">
        <input type="hidden" name="deviceId" value={deviceId} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" variant="outline" disabled={pending} name="confirm" value="no">{tx.raw("k134")}</Button>
          {state.dryRun === true && (state.candidates ?? 0) > 0 && (
            <Button type="submit" size="sm" disabled={pending} name="confirm" value="yes">{tx.raw("k135")}{state.candidates}{tx.raw("k54")}</Button>
          )}
        </div>
        {state.error && <p className="text-(--danger)">{errorText(state.error)}</p>}
        {state.dryRun === true && (
          <p className="text-(--ink-soft)">{tx.raw("k136")}{state.candidates}{tx.raw("k137")}</p>
        )}
        {state.dryRun === false && (
          <p className="text-(--ink-soft)">{tx.raw("k138")}{state.commands}{tx.raw("k139")}</p>
        )}
      </form>
    </details>
  );
}
