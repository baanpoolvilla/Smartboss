"use client";

import { useState, useTransition } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { Card } from "@smartboss/ui/components/card";

const field =
  "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) focus-visible:border-(--brand-green) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--brand-green)/30";

type Opt = { id: string; name: string };

/** ปุ่ม "แก้ไขข้อมูลใบ" — หมายเหตุ · บ้าน · ผู้รับ PO · ผู้รับของ (แก้หลังบันทึกแล้วได้) */
export function PoMetaEditor({
  id,
  notes,
  propertyId,
  poAssignedTo,
  receiverAssignedTo,
  users,
  properties,
  action,
}: {
  id: string;
  notes: string | null;
  propertyId: string | null;
  poAssignedTo: string | null;
  receiverAssignedTo: string | null;
  users: Opt[];
  properties: Opt[];
  action: (fd: FormData) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="po-meta-edit"
        className="mb-4 inline-flex items-center gap-1 text-sm text-[#0F766E] hover:underline"
      >
        <Pencil className="h-3.5 w-3.5" /> แก้ไขข้อมูลใบ (หมายเหตุ · บ้าน · ผู้รับ PO · ผู้รับของ)
      </button>
    );
  }
  return (
    <Card className="mb-4 p-3">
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
        <input type="hidden" name="id" value={id} />
        <label className="flex flex-col gap-1 text-sm font-medium text-(--ink)">
          หมายเหตุ
          <textarea name="notes" defaultValue={notes ?? ""} rows={3} maxLength={1000} className={`${field} h-auto py-2`} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-(--ink)">
          บ้าน
          <select name="propertyId" defaultValue={propertyId ?? ""} className={field}>
            <option value="">ไม่ระบุบ้าน</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium text-(--ink)">
            ผู้รับ PO
            <select name="poAssignedTo" defaultValue={poAssignedTo ?? ""} className={field}>
              <option value="">ไม่ระบุ</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-(--ink)">
            ผู้รับของ
            <select name="receiverAssignedTo" defaultValue={receiverAssignedTo ?? ""} className={field}>
              <option value="">ไม่ระบุ</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && <p className="text-sm text-[#DC2626]">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={pending}>
            ยกเลิก
          </Button>
          <Button type="submit" size="sm" disabled={pending} data-testid="po-meta-save">
            {pending ? "กำลังบันทึก…" : "บันทึก"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
