import Link from "next/link";
import { AppScaffold } from "@/components/module/app-scaffold";
import { SyncStamp } from "./ui";
import { useAdsUiTx } from "@/lib/area-tx/ads-ui";

/** โครงหน้ามาตรฐานของโมดูล — ชื่อหน้า + เวลาซิงค์ล่าสุดทุกหน้า */
export function AdsPage({
  title,
  lastSynced,
  actions,
  children,
}: {
  title: string;
  lastSynced: Date | null;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    // เต็มความกว้างจอ — ตารางแคมเปญ/กลุ่มโฆษณามีหลายคอลัมน์ ยิ่งกว้างยิ่งไม่ต้องเลื่อนแนวนอน
    <AppScaffold title={title} width="max-w-none">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SyncStamp at={lastSynced} />
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {children}
      </div>
    </AppScaffold>
  );
}

export function NoAccounts({ canConfigure }: { canConfigure: boolean }) {
  const tx = useAdsUiTx();
  return (
    <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-10 text-center text-sm text-(--ink-soft)">{tx.raw("k95")}{canConfigure ? (
        <>
          {" · "}
          <Link href="/ads/settings/connection" className="text-[#1A73E8] underline">{tx.raw("k96")}</Link>{" "}{tx.raw("k97")}</>
      ) : (
        tx.raw("k98")
      )}
    </div>
  );
}
