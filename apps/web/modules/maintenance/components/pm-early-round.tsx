"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FastForward } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { Modal } from "./dialog";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";
import { enDateText } from "@/lib/en-date-text";

/**
 * ทำรอบล่วงหน้า (ผู้ใช้ 10/11/2569) — คนตั้ง PM เลือกรอบในอนาคตมาเปิดใบตอนนี้
 * ทำเสร็จ = รอบนั้นจบ ถึงวันของรอบระบบไม่เปิดซ้ำ · รอบที่มีใบแล้วไม่อยู่ในรายการ
 */
export function PmEarlyRound({
  pmId,
  title,
  options,
  windowDays,
  action,
}: {
  pmId: string;
  title: string;
  /** value = YYYY-MM-DD ของรอบ · label = วันของรอบ · dueLabel = ทำให้เสร็จภายใน */
  options: { value: string; label: string; dueLabel: string }[];
  windowDays: number;
  action: (formData: FormData) => Promise<{ error?: string; id?: string }>;
}) {
  const tx = useTranslations("maint");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(options[0]?.value ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (options.length === 0) return null;

  const submit = () => {
    setError(null);
    const fd = new FormData();
    fd.set("pmId", pmId);
    fd.set("round", round);
    start(async () => {
      // สำเร็จ = ฝั่งเซิร์ฟเวอร์พาไปหน้าใบงานเอง (redirect) · กลับมาที่นี่แปลว่ามีข้อผิดพลาด
      const r = await action(fd);
      if (r?.error) return setError(r.error);
      if (r?.id) router.push(`/maintenance/work-orders/${r.id}`);
    });
  };

  return (
    <>
      <Button type="button" variant="outline" className="mt-2 w-full" onClick={() => setOpen(true)} data-testid="pm-early-round">
        <FastForward className="h-4 w-4" />{tx.raw("k95")}</Button>
      {open && (
        <Modal
          title={tx.raw("k96")}
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>{tx.raw("k97")}</Button>
              <Button type="button" size="sm" onClick={submit} disabled={!round || pending} data-testid="pm-early-round-submit">
                {pending ? tx.raw("k98") : tx.raw("k99")}
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm text-(--ink)" data-testid="pm-early-round-dialog">
            <p className="font-medium">{title}</p>
            <p className="text-(--ink-soft)">{tx.raw("k100")}</p>
            <fieldset className="space-y-1.5">
              <legend className="sr-only">{tx.raw("k101")}</legend>
              {options.map((o, i) => (
                <label
                  key={o.value}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 ${
                    round === o.value ? "border-(--brand-navy,#1b2537) bg-(--bg-soft)" : "border-(--line)"
                  }`}
                >
                  <input
                    type="radio"
                    name="early-round"
                    value={o.value}
                    checked={round === o.value}
                    onChange={() => setRound(o.value)}
                    className="accent-(--brand-navy,#1b2537)"
                  />
                  <span className="flex-1">{tx.raw("k102")}{enDateText(o.label, tx.raw("lang") === "en")}
                    {i === 0 ? <span className="ml-1.5 text-xs text-(--ink-soft)">{tx.raw("k103")}</span> : null}
                  </span>
                  <span className="text-xs text-(--ink-soft)">{tx.raw("k104")}{enDateText(o.dueLabel, tx.raw("lang") === "en")}</span>
                </label>
              ))}
            </fieldset>
            <p className="text-xs text-(--ink-soft)">{tx.raw("k105")}{windowDays}{tx.raw("k106")}</p>
            {error && <p className="text-xs text-(--tone-danger,#b91c1c)">{errorText(error)}</p>}
          </div>
        </Modal>
      )}
    </>
  );
}
