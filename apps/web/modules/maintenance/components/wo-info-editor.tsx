"use client";

import { useState, useTransition } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { Card } from "@smartboss/ui/components/card";

const field =
  "w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink) focus-visible:border-(--brand-green) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--brand-green)/30";

/** ปุ่ม "แก้หัวข้อ/รายละเอียด" ของใบแจ้งซ่อมที่สร้างแล้ว */
export function WoInfoEditor({
  title,
  description,
  priority,
  priorities,
  action,
}: {
  title: string;
  description: string | null;
  priority: string;
  priorities: { value: string; label: string }[];
  action: (fd: FormData) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} data-testid="wo-info-edit" className="mt-2 inline-flex items-center gap-1 text-sm text-[#0F766E] hover:underline">
        <Pencil className="h-3.5 w-3.5" /> แก้หัวข้อ / รายละเอียด / ความเร่งด่วน
      </button>
    );
  }
  return (
    <Card className="mt-3 p-3">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const r = await action(fd);
            if (r.ok) setOpen(false);
            else setError(r.error ?? "บันทึกไม่สำเร็จ");
          });
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium text-(--ink)">
          หัวข้อ
          <input name="title" defaultValue={title} maxLength={200} required className={`${field} h-11`} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-(--ink)">
          รายละเอียด
          <textarea name="description" defaultValue={description ?? ""} rows={4} maxLength={4000} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-(--ink)">
          ความเร่งด่วน
          <select name="priority" defaultValue={priority} className={`${field} h-11`}>
            {priorities.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        {error && <p className="text-sm text-[#DC2626]">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={pending}>
            ยกเลิก
          </Button>
          <Button type="submit" size="sm" disabled={pending} data-testid="wo-info-save">
            {pending ? "กำลังบันทึก…" : "บันทึก"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
