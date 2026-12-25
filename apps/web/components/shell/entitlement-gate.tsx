"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lock } from "lucide-react";

import { EXPIRED_OPEN, groupOfPath, inPrefix } from "@/lib/billing/entitlement";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

export interface ShellEntitlement {
  phase: "trial" | "grace" | "paid" | "expired";
  daysLeft: number | null;
  locked: { code: string; name: string; prefixes: string[]; tiles: string[] }[];
  /** ผู้ใช้คนนี้จ่ายค่าบริการแทนบริษัทได้ (ผู้ดูแลบริษัท) */
  canPay: boolean;
}

/**
 * ล็อกหน้าตามสถานะค่าบริการ (TOR แถว 21): ช่วงทดลองล็อกเฉพาะโมดูลที่ไม่ได้เปิดให้ทดลอง · หมดอายุล็อกทั้งหมดเหลือหน้าจ่ายเงิน
 * ทำฝั่งหน้าเว็บ (ใช้ได้ทั้งตอนโหลดหน้าและตอนกดเมนูข้ามหน้า) · หน้าที่ปลายทางตอนโหลดใหม่ตรวจซ้ำที่ layout (redirect)
 * ไม่มีสถานะ = ไม่ทำอะไร (บริษัทที่ทีมเราเปิดให้ หรือยังไม่เปิดบังคับ)
 */
export function EntitlementGate({ entitlement, children }: { entitlement: ShellEntitlement | null; children: React.ReactNode }) {
  const tx = useMoreUiTx();
  const path = usePathname() ?? "/";
  if (!entitlement || entitlement.phase === "paid") return <>{children}</>;

  if (entitlement.phase === "expired") {
    if (EXPIRED_OPEN.some((p) => inPrefix(path, p))) return <>{children}</>;
    return (
      <Notice
        title={tx.raw("k84")}
        body={entitlement.canPay ? tx.raw("k85") : tx.raw("k86")}
        canPay={entitlement.canPay}
      />
    );
  }

  const g = groupOfPath(path);
  const locked = g && entitlement.locked.find((x) => x.code === g.code);
  if (!locked) return <>{children}</>;
  return (
    <Notice
      title={tx("k87", { p0: String(locked.name) })}
      body={tx("k88", { p0: String(entitlement.phase === "trial" && entitlement.daysLeft !== null ? tx("k89", { p0: String(entitlement.daysLeft) }) : "") })}
      canPay={entitlement.canPay}
    />
  );
}

function Notice({ title, body, canPay }: { title: string; body: string; canPay: boolean }) {
  const tx = useMoreUiTx();
  return (
    <div className="mx-auto mt-10 flex max-w-md flex-col items-center gap-4 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-8 text-center shadow-(--shadow-card)">
      <span className="grid h-14 w-14 place-items-center rounded-full bg-(--bg-soft) text-(--ink-soft)">
        <Lock className="h-6 w-6" aria-hidden />
      </span>
      <h1 className="text-lg font-bold text-(--ink)">{title}</h1>
      <p className="text-sm text-(--ink-soft)">{body}</p>
      {canPay && (
        <Link href="/billing" className="inline-flex h-11 items-center rounded-(--radius) bg-(--brand-navy) px-6 text-sm font-semibold text-white">{tx.raw("k90")}</Link>
      )}
    </div>
  );
}
