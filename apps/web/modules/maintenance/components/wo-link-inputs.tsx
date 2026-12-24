"use client";

import { useState } from "react";
import { Link2, Plus, X } from "lucide-react";

import { cleanLink, WO_LINKS_MAX } from "@/modules/maintenance/lib/wo-links";
import { useTranslations } from "next-intl";

/** ช่องลิงก์วิดีโอ/เอกสารในฟอร์มเปิดใบงาน — เพิ่มได้หลายลิงก์ ✕ เอาออกได้ · ส่งไปกับฟอร์มชื่อ "links" */
export function WoLinkInputs() {
  const tx = useTranslations("maint");
  const [rows, setRows] = useState<{ id: number; value: string }[]>([]);
  const add = () => setRows((r) => [...r, { id: (r.at(-1)?.id ?? 0) + 1, value: "" }]);
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="wo-links">
      {rows.map((row, i) => (
        <div key={row.id} className="flex items-center gap-2">
          <input
            name="links"
            value={row.value}
            autoFocus
            inputMode="url"
            placeholder={tx.raw("m12")}
            aria-label={tx("m13", { p0: String(i + 1) })}
            onChange={(e) => {
              e.target.setCustomValidity(e.target.value.trim() && !cleanLink(e.target.value) ? tx.raw("m14") : "");
              setRows((r) => r.map((x) => (x.id === row.id ? { ...x, value: e.target.value } : x)));
            }}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            className="h-10 min-w-0 flex-1 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)"
          />
          <button type="button" aria-label={tx("m15", { p0: String(i + 1) })} onClick={() => setRows((r) => r.filter((x) => x.id !== row.id))} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-(--ink-soft) hover:bg-(--bg-soft)">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
      {rows.length < WO_LINKS_MAX && (
        <button type="button" onClick={add} className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-dashed border-(--line) px-3 py-1.5 text-sm text-(--ink-soft) hover:text-(--ink)">
          {rows.length === 0 ? <Link2 className="h-4 w-4" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}{tx.raw("m16")}</button>
      )}
    </div>
  );
}
