"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";

import { Modal } from "./dialog";
import { MultiPicker, type PickOption } from "./multi-picker";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

/**
 * ปุ่ม "แก้" ข้างแถว "บ้าน" ในหน้ารายละเอียดใบงาน — เลือกบ้านผิดตอนเปิดใบ แก้ได้ไม่ต้องสร้างใบใหม่
 * ตัวเช็คสิทธิ์/เงื่อนไขอยู่ที่ updateWorkOrderPropertiesAction (หน้านี้แค่ซ่อนปุ่ม)
 */
export function EditWorkOrderProperties({
  options,
  selected,
  action,
}: {
  options: PickOption[];
  selected: string[];
  action: (formData: FormData) => Promise<{ error?: string }>;
}) {
  const tx = useTranslations("maint");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const formId = "wo-edit-properties";

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        className="ml-2 inline-flex items-center gap-1 rounded-(--radius) px-1.5 py-0.5 text-xs font-normal text-[#0F766E] hover:bg-(--bg-soft)"
      >
        <Pencil className="h-3.5 w-3.5" />{tx.raw("k74")}</button>
      {open && (
        <Modal
          title={tx.raw("k75")}
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>{tx.raw("k76")}</Button>
              <Button type="submit" form={formId} size="sm" disabled={pending}>
                {pending ? tx.raw("k77") : tx.raw("k78")}
              </Button>
            </>
          }
        >
          <form
            id={formId}
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              startTransition(async () => {
                const r = await action(fd);
                if (r.error) setError(r.error);
                else {
                  setOpen(false);
                  router.refresh();
                }
              });
            }}
          >
            <MultiPicker
              name="propertyIds"
              title={tx.raw("k79")}
              heading={tx.raw("k80")}
              quickPick
              emptyText={tx.raw("k81")}
              addLabel={tx.raw("k82")}
              options={options}
              defaultSelected={selected}
            />
            <p className="text-xs text-(--ink-soft)">{tx.raw("k83")}</p>
            {error && <p className="text-sm text-[#DC2626]">{errorText(error)}</p>}
          </form>
        </Modal>
      )}
    </>
  );
}
