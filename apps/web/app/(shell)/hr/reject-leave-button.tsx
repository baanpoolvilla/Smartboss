"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@smartboss/ui/components/button";
import { Modal } from "@/components/module/dialog";
import { decideLeaveAction } from "./actions";
import { useTranslations } from "next-intl";

function ConfirmButton() {
  const tx = useTranslations("hr");
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant="danger" disabled={pending} data-testid="reject-leave-confirm">
      {pending ? tx.raw("k310") : tx.raw("k311")}
    </Button>
  );
}

/**
 * "ไม่อนุมัติ" ถามยืนยันก่อน พร้อมบอกว่าเป็นใบของใคร — ปุ่มบนมือถือใหญ่ กดพลาดได้ง่าย และผลจะแจ้งเจ้าของใบทันที
 * ผู้ใช้ 5/11/2569 · ปุ่มอนุมัติยังกดแล้วมีผลทันทีตามเดิม
 */
export function RejectLeaveButton({ requestId, name, typeName, dateLabel }: { requestId: string; name: string; typeName: string; dateLabel: string }) {
  const tx = useTranslations("hr");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="danger" className="max-sm:h-11 pointer-coarse:h-11 max-sm:w-full" onClick={() => setOpen(true)}>{tx.raw("k312")}</Button>
      {open && (
        <Modal
          title={tx.raw("k313")}
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>{tx.raw("k314")}</Button>
              <form action={decideLeaveAction} onSubmit={() => setTimeout(() => setOpen(false), 0)}>
                <input type="hidden" name="requestId" value={requestId} />
                <input type="hidden" name="outcome" value="REJECTED" />
                <ConfirmButton />
              </form>
            </>
          }
        >
          <p className="text-sm text-(--ink)">
            <span className="font-semibold">{name}</span> · {typeName} · {dateLabel}
          </p>
          <p className="mt-1 text-sm text-(--ink-soft)">{tx.raw("k315")}</p>
        </Modal>
      )}
    </>
  );
}
