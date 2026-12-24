"use client";

import { PickedThumbs, usePickedPhotos } from "@/modules/maintenance/components/picked-photos";
import { SubmitButton } from "./submit-button";

import { useState } from "react";
import { Camera, Images, Undo2 } from "lucide-react";
import { Card } from "@smartboss/ui/components/card";
import { RETURN_PROBLEM_OPTIONS } from "@/modules/maintenance/lib/returns";
import { PasteDropFiles } from "@/components/annotate/paste-drop-files";
import { useTranslations } from "next-intl";
import { labelIn } from "@/modules/maintenance/lib/label-en";

const inputClass =
  "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) focus-visible:border-(--brand-green) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--brand-green)/30";

export interface ReturnPoOption {
  id: string;
  title: string;
  items: string[];
}

/** ฟอร์มแจ้งคืนของ / ของมีปัญหา — port จาก equipment_return_form_screen.dart */
export function ReturnForm({
  action,
  pos,
  initialPoId,
}: {
  action: (formData: FormData) => void | Promise<void>;
  pos: ReturnPoOption[];
  initialPoId?: string;
}) {
  const tx = useTranslations("maint");
  const en = tx.raw("lang") === "en";
  const [poId, setPoId] = useState(
    initialPoId && pos.some((p) => p.id === initialPoId) ? initialPoId : ""
  );
  const picked = usePickedPhotos();
  const items = pos.find((p) => p.id === poId)?.items ?? [];

  return (
    <Card className="p-5">
      <PasteDropFiles label={tx.raw("m2")}>
      <form action={action} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-(--ink)">{tx.raw("m647")}</span>
          <select
            name="purchaseOrderId"
            required
            value={poId}
            onChange={(e) => setPoId(e.target.value)}
            className={inputClass}
          >
            <option value="">{tx.raw("m648")}</option>
            {pos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          {pos.length === 0 && (
            <span className="text-xs text-[#DC2626]">{tx.raw("m649")}</span>
          )}
        </label>

        {items.length > 0 && (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m650")}</span>
            <select name="itemName" defaultValue="" className={inputClass}>
              <option value="">{tx.raw("m651")}</option>
              {items.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="flex items-end gap-3">
          <label className="flex flex-3 flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m652")}</span>
            <select
              name="problemType"
              defaultValue="defective"
              className={inputClass}
            >
              {RETURN_PROBLEM_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {labelIn(en, o.label)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex w-[90px] flex-none flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m260")}</span>
            <input
              name="qty"
              defaultValue="1"
              inputMode="numeric"
              required
              className={inputClass}
            />
          </label>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-(--ink)">{tx.raw("m653")}</span>
          <textarea
            name="reason"
            required
            rows={3}
            placeholder={tx.raw("m654")}
            className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink)"
          />
        </label>

        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-(--ink)">{tx.raw("m655")}</span>
            <label
              className="ml-auto cursor-pointer rounded-(--radius) p-1.5 text-(--ink-soft) hover:bg-(--bg-soft)"
              title={tx.raw("m243")}
            >
              <Camera className="h-5 w-5" />
              <input
                type="file"
                name="images"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={picked.onPick}
              />
            </label>
            <label
              className="cursor-pointer rounded-(--radius) p-1.5 text-(--ink-soft) hover:bg-(--bg-soft)"
              title={tx.raw("m656")}
            >
              <Images className="h-5 w-5" />
              <input
                type="file"
                name="images"
                accept="image/*"
                multiple
                className="hidden"
                ref={picked.inputRef}
                onChange={picked.onPick}
              />
            </label>
          </div>
          <PickedThumbs photos={picked.photos} onRemove={picked.remove} />
        </div>

        <SubmitButton
          raw
          className="flex h-11 w-full items-center justify-center gap-2 rounded-(--radius) bg-(--brand-green) text-sm font-medium text-white hover:brightness-95 disabled:opacity-60"
        >
          <Undo2 className="h-4 w-4" />{tx.raw("m657")}</SubmitButton>
      </form>
      </PasteDropFiles>
    </Card>
  );
}
