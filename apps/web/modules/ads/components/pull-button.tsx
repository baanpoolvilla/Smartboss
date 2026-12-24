"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2, RefreshCw } from "lucide-react";
import { useAdsUiTx } from "@/lib/area-tx/ads-ui";

/** ดึงตัวเลขล่าสุดจาก Google Ads ของบัญชีที่กำลังดู — รอจนเสร็จแล้วโหลดหน้าใหม่ */
export function PullButton({ customerId }: { customerId: string }) {
  const tx = useAdsUiTx();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [refreshing, startTransition] = useTransition();

  const pull = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/ads/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer_id: customerId, job_type: "manual", wait: true }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: unknown };
      if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : `HTTP ${res.status}`);
      toast.success(tx.raw("k144"));
      startTransition(() => router.refresh());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const working = busy || refreshing;
  return (
    <button
      type="button"
      onClick={pull}
      disabled={working}
      className="inline-flex h-9 items-center gap-1.5 rounded-(--radius) bg-[#1A73E8] px-4 text-sm font-medium text-white disabled:cursor-wait disabled:opacity-70"
    >
      {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
      {busy ? tx.raw("k145") : tx.raw("k146")}
    </button>
  );
}
