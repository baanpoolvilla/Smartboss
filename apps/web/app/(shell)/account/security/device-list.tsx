"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Monitor, Smartphone } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { revokeOtherSessionsAction, revokeSessionAction } from "./actions";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

export interface DeviceRow {
  id: string;
  label: string;
  mobile: boolean;
  lastActiveText: string;
  ip: string | null;
}

/**
 * อุปกรณ์ที่ยังเข้าสู่ระบบบัญชีนี้อยู่ — เจ้าของบัญชีดูเองและเตะออกเองได้
 * "เครื่องนี้" หาจาก /api/auth/refresh/current (ที่เดียวที่อ่าน cookie ของ session เครื่องนี้ได้)
 */
export function DeviceList({ devices }: { devices: DeviceRow[] }) {
  const tx = useTranslations("people.ui");
  const router = useRouter();
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/refresh/current", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { id?: string | null } | null) => {
        if (alive) setCurrentId(d?.id ?? null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [devices.length]);

  // เครื่องนี้ขึ้นก่อนเสมอ
  const rows = [...devices].sort((a, b) => Number(b.id === currentId) - Number(a.id === currentId));
  const others = devices.filter((d) => d.id !== currentId).length;

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-(--line) rounded-(--radius) border border-(--line)">
        {rows.map((d) => {
          const isCurrent = d.id === currentId;
          const Icon = d.mobile ? Smartphone : Monitor;
          return (
            <li key={d.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-(--ink-soft)" />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-(--ink)">
                    {d.label}
                    {isCurrent && (
                      <span className="rounded-full bg-(--brand-navy,var(--ink)) px-2 py-0.5 text-[11px] font-semibold text-white">{tx.raw("k39")}</span>
                    )}
                  </p>
                  <p className="text-xs text-(--ink-soft)">{tx.raw("k40")}{d.lastActiveText}
                    {d.ip ? ` · IP ${d.ip}` : ""}
                  </p>
                </div>
              </div>
              {!isCurrent && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  className="h-10 shrink-0 sm:h-9"
                  onClick={() => {
                    if (!window.confirm(tx("k41", { p0: String(d.label) }))) return;
                    setMessage(null);
                    start(async () => {
                      const r = await revokeSessionAction(d.id);
                      setMessage(r.ok ? tx("k42", { p0: String(d.label) }) : r.error);
                      router.refresh();
                    });
                  }}
                >{tx.raw("k43")}</Button>
              )}
            </li>
          );
        })}
        {rows.length === 0 && <li className="p-3 text-sm text-(--ink-soft)">{tx.raw("k44")}</li>}
      </ul>

      {message && (
        <p role="status" className="rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">
          {errorText(message)}
        </p>
      )}

      {others > 0 && (
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          className="h-11 w-full sm:w-64"
          onClick={() => {
            if (!window.confirm(tx("k45", { p0: String(others) }))) return;
            setMessage(null);
            start(async () => {
              const r = await revokeOtherSessionsAction(currentId);
              setMessage(r.ok ? tx("k46", { p0: String(r.count) }) : r.error);
              router.refresh();
            });
          }}
        >{tx.raw("k47")}</Button>
      )}

      <p className="text-xs text-(--ink-soft)">{tx.raw("k48")}</p>
    </div>
  );
}
