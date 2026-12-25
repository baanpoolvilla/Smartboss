"use client";

import { useState, useTransition } from "react";
import { Button } from "@smartboss/ui/components/button";
import { Modal } from "@/components/module/dialog";
import { restoreForfeitedDayAction } from "./actions";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

/** "คืนวันหยุด" — HR คืนวันที่ถูกตัดเพราะสลับวันไม่อนุมัติแล้วไม่มาทำงาน ต้องบอกเหตุผล */
export function RestoreDayOffButton({ requestId, name, dateLabel }: { requestId: string; name: string; dateLabel: string }) {
  const tx = useTranslations("hr");
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="restore-day-off">{tx.raw("k316")}</Button>
      {open && (
        <Modal
          title={tx.raw("k317")}
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setOpen(false)}>{tx.raw("k318")}</Button>
              <Button
                type="button"
                size="sm"
                disabled={busy || reason.trim() === ""}
                data-testid="restore-day-off-confirm"
                onClick={() =>
                  start(async () => {
                    const r = await restoreForfeitedDayAction(requestId, reason);
                    if (r.error) setError(r.error);
                    else setOpen(false);
                  })
                }
              >
                {busy ? tx.raw("k319") : tx.raw("k320")}
              </Button>
            </>
          }
        >
          <p className="text-sm text-(--ink)">
            <span className="font-semibold">{name}</span>{tx.raw("k321")}{dateLabel}{tx.raw("k322")}</p>
          <label className="mt-3 flex flex-col gap-1 text-sm">
            <span className="text-(--ink-soft)">{tx.raw("k323")}</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              className="h-10 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-(--ink)"
            />
          </label>
          {error && <p className="mt-2 text-sm text-(--danger)">{errorText(error)}</p>}
        </Modal>
      )}
    </>
  );
}
