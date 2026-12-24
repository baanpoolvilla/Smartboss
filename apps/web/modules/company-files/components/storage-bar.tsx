import { getOrgQuotaBytes, getOrgStorageUsage } from "@/lib/data-api/remote";
import Link from "next/link";
import { HardDrive } from "lucide-react";

import { toGB } from "../lib/quota";
import { getAreaTx } from "@/lib/area-tx/server";

/** ขนาดแบบอ่านง่าย — ต่ำกว่า 1 GB บอกเป็น MB */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${toGB(bytes)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.ceil(bytes / 1024)} KB`;
}

/**
 * พื้นที่ของบริษัทตัวเอง (ผู้ใช้ 14/12/2569 "บริษัทต้องรู้ว่าจุได้เท่าไหร่ แยกเป็นอะไรบ้าง")
 * ตัวเลขเดียวกับที่ใช้บล็อกการอัปโหลด = ไฟล์บริษัท + ไฟล์ในแชท
 */
export async function StorageBar({ orgId, detailHref }: { orgId: string; detailHref: string | null }) {
  const tx = await getAreaTx("files-page");
  const [limit, usage] = await Promise.all([getOrgQuotaBytes(orgId), getOrgStorageUsage(orgId)]);
  const pct = limit > 0 ? Math.min(100, (usage.total / limit) * 100) : 0;
  const color = usage.total >= limit ? "var(--tone-danger)" : usage.total >= limit * 0.75 ? "var(--tone-warn)" : "var(--tone-ok)";
  return (
    <section className="flex flex-col gap-2 rounded-(--radius) border border-(--line) bg-(--bg) p-3 sm:p-4" data-testid="storage-bar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm text-(--ink)">
          <HardDrive className="h-4 w-4 text-(--app-strong)" />
          <span>{tx.raw("k5")}<strong>{sizeText(usage.total)}</strong>{tx.raw("k6")}<strong>{sizeText(limit)}</strong>{tx.raw("k7")}{sizeText(Math.max(0, limit - usage.total))}
          </span>
        </p>
        {detailHref && (
          <Link href={detailHref} className="inline-flex min-h-9 items-center text-sm font-semibold text-(--app-strong) hover:underline">{tx.raw("k8")}</Link>
        )}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-(--bg-soft)">
        <div className="h-full rounded-full" style={{ width: `${Math.max(pct, usage.total > 0 ? 1 : 0)}%`, backgroundColor: color }} />
      </div>
      <p className="text-xs text-(--ink-soft)">{tx.raw("k9")}{sizeText(usage.companyFiles)}{tx.raw("k10")}{sizeText(usage.chat)}
      </p>
    </section>
  );
}
