"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { DropdownMenuSeparator } from "@smartboss/ui/components/dropdown-menu";
import { getSetupGuideAction, setOnboardingDismissedAction } from "../start/actions";

function SwitchState({ on, label }: { on: boolean; label: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2 text-xs text-(--ink-soft)">
      {label}
      <span className={`relative h-6 w-11 rounded-full transition-colors ${on ? "bg-(--brand-navy)" : "bg-(--line)"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </span>
  );
}

/** เมนูรูปโปรไฟล์ (คอม): สวิตช์เดียวกับหน้าบัญชี · โหลดสถานะตอนเปิดเมนู ไม่ต้องนับข้อมูลตั้งค่าทุกหน้า · ไม่ใช่คนจัดการบริษัท/ตั้งครบแล้ว = ไม่ขึ้น */
export function SetupGuideMenuRow() {
  const t = useTranslations("ui");
  const [dismissed, setDismissed] = useState<boolean | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    getSetupGuideAction().then((r) => setDismissed(r ? r.dismissed : null), () => {});
  }, []);
  if (dismissed === null) return null;
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={!dismissed}
        disabled={pending}
        data-testid="menu-setup-guide"
        onClick={() =>
          start(async () => {
            await setOnboardingDismissedAction(!dismissed);
            setDismissed(!dismissed);
          })
        }
        className="flex w-full items-center justify-between gap-3 rounded-[calc(var(--radius)-4px)] px-3 py-2 text-sm text-(--ink) hover:bg-(--bg-soft) disabled:opacity-60"
      >
        <span className="whitespace-nowrap">{t("setupGuide")}</span>
        <SwitchState on={!dismissed} label={dismissed ? t("switchOff") : t("switchOn")} />
      </button>
      <DropdownMenuSeparator />
    </>
  );
}

/** หน้าบัญชี: เปิดคืน/ซ่อนแถบ "ตั้งค่าบริษัท" บนหน้าแรก — กดซ่อนไปแล้วต้องมีที่เปิดคืนที่หาเจอ */
export function SetupGuideToggle({ dismissed, labels }: { dismissed: boolean; labels: { show: string; on: string; off: string; open: string } }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={!dismissed}
        disabled={pending}
        data-testid="account-setup-guide"
        onClick={() => start(() => setOnboardingDismissedAction(!dismissed))}
        className="flex w-full items-center justify-between gap-3 rounded-lg border border-(--line) px-3 py-2.5 text-sm font-medium text-(--ink) hover:bg-(--bg-soft) disabled:opacity-60"
      >
        <span>{labels.show}</span>
        <SwitchState on={!dismissed} label={dismissed ? labels.off : labels.on} />
      </button>
      <Link href="/start" className="flex w-full items-center justify-between rounded-lg border border-(--line) px-3 py-2.5 text-sm font-medium text-(--ink) hover:bg-(--bg-soft)">
        {labels.open}
        <span className="text-(--ink-soft)">›</span>
      </Link>
    </div>
  );
}
