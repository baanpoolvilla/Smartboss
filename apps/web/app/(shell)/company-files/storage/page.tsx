import { redirect } from "next/navigation";
import { hasPermission, requireOrg } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { getStorageBreakdown } from "@/modules/admin/data/storage-breakdown";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { StorageBar, sizeText } from "@/modules/company-files/components/storage-bar";
import { COMPANY_FILES_PERMS } from "@/modules/company-files/permissions";

export const dynamic = "force-dynamic";

/** หมวดที่นับเข้าเพดาน (ตรงกับ getOrgStorageUsage) */
const COUNTED = new Set(["company-files", "chat"]);

/**
 * พื้นที่ของบริษัทแยกตามระบบ — แสดงแค่ยอดรวมต่อหมวด ไม่โชว์ชื่อไฟล์/ห้อง
 * (รายไฟล์ดูได้เฉพาะหน้าของผู้ให้บริการ /admin/storage)
 */
export default async function CompanyStoragePage() {
  const session = await requireOrg();
  if (!hasPermission(session, COMPANY_FILES_PERMS.manage) && !hasPermission(session, ADMIN_PERMS.orgManage)) redirect("/company-files");
  const data = await getStorageBreakdown(session.orgId);

  return (
    <AppScaffold title="พื้นที่จัดเก็บ" backHref="/company-files" width="max-w-3xl">
      <div className="flex flex-col gap-4">
        <StorageBar orgId={session.orgId} detailHref={null} />
        <section className="rounded-(--radius) border border-(--line) bg-(--bg)">
          <h2 className="border-b border-(--line) px-4 py-3 text-sm font-bold text-(--ink)">
            ไฟล์ทั้งหมดของบริษัท {sizeText(data.totalBytes)} · {data.totalCount.toLocaleString("th-TH")} ไฟล์
          </h2>
          {data.categories.length === 0 && <p className="px-4 py-6 text-sm text-(--ink-soft)">ยังไม่มีไฟล์</p>}
          <ul className="divide-y divide-(--line)">
            {data.categories.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-(--ink)">
                  <span>
                    <strong>{c.system}</strong> · {c.label}
                  </span>
                  <span className="font-semibold tabular-nums">{sizeText(c.bytes)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-(--bg-soft)">
                  <div className="h-full rounded-full bg-(--app-strong)" style={{ width: `${data.totalBytes ? Math.max(1, (c.bytes / data.totalBytes) * 100) : 0}%` }} />
                </div>
                <p className="text-xs text-(--ink-soft)">
                  {c.count.toLocaleString("th-TH")} ไฟล์ · {COUNTED.has(c.id) ? "นับในพื้นที่" : "ยังไม่นับในพื้นที่"} · ลบได้ที่: {c.howToClear}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </AppScaffold>
  );
}
