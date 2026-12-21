"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { Modal } from "./dialog";
import { useTranslations } from "next-intl";

/**
 * ลบแผน PM — ถามก่อนทุกครั้ง (ผู้ใช้ 5/11/2569 "กดลบแล้วลบเลย อยากให้ถามก่อน")
 * บอกผลให้ชัด: ใบรอบที่เปิดอยู่ถูกลบไปด้วย (ใบที่มีคะแนนหักผูกอยู่ยกเลิกไว้แทน) และย้อนกลับไม่ได้
 */
export function PmDeleteButton({
  id,
  title,
  openRounds,
  action,
}: {
  id: string;
  title: string;
  /** จำนวนใบรอบที่ยังเปิดอยู่ของแผนนี้ */
  openRounds: number;
  action: (formData: FormData) => void | Promise<void>;
}) {
  const tx = useTranslations("maint");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="ghost" className="text-[#DC2626]" onClick={() => setOpen(true)} data-testid="pm-delete">{tx.raw("k84")}</Button>
      {open && (
        <Modal
          title={tx.raw("k85")}
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>{tx.raw("k86")}</Button>
              <form action={action}>
                <input type="hidden" name="id" value={id} />
                <Button type="submit" variant="danger" size="sm" className="gap-1" data-testid="pm-delete-confirm">
                  <Trash2 className="h-4 w-4" />{tx.raw("k87")}</Button>
              </form>
            </>
          }
        >
          <div className="flex flex-col gap-2 text-sm text-(--ink)" data-testid="pm-delete-message">
            <p>{tx.raw("k88")}<span className="font-semibold">&quot;{title}&quot;</span>{tx.raw("k89")}</p>
            <ul className="list-disc space-y-1 pl-5 text-(--ink-soft)">
              {openRounds > 0 && <li className="text-[#B91C1C]">{tx("k90", { p0: String(openRounds) })}</li>}
              <li>{tx.raw("k91")}</li>
              <li>{tx.raw("k92")}</li>
              <li>{tx.raw("k93")}</li>
              <li>{tx.raw("k94")}</li>
            </ul>
          </div>
        </Modal>
      )}
    </>
  );
}
