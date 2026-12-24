import { redirect } from "next/navigation";
import { readData } from "@/lib/data-api/read";
import { requireOrg } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { StorageBar, sizeText } from "@/modules/company-files/components/storage-bar";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

/** หมวดที่นับเข้าเพดาน (ตรงกับ getOrgStorageUsage) */
const COUNTED = new Set(["company-files", "chat"]);

/**
 * พื้นที่ของบริษัทแยกตามระบบ — แสดงแค่ยอดรวมต่อหมวด ไม่โชว์ชื่อไฟล์/ห้อง
 * (รายไฟล์ดูได้เฉพาะหน้าของผู้ให้บริการ /admin/storage)
 */
export default async function CompanyStoragePage() {
  const tx = await getAreaTx("files-page");
  const session = await requireOrg();
  const _data = await readData("cf.storage");
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { data } = _data as Exclude<typeof _data, { redirect: unknown }>;

  return (
    <AppScaffold title={tx.raw("k18")} backHref="/company-files" width="max-w-3xl">
      <div className="flex flex-col gap-4">
        <StorageBar orgId={session.orgId} detailHref={null} />
        <section className="rounded-(--radius) border border-(--line) bg-(--bg)">
          <h2 className="border-b border-(--line) px-4 py-3 text-sm font-bold text-(--ink)">{tx.raw("k19")}{sizeText(data.totalBytes)} · {data.totalCount.toLocaleString("th-TH")}{tx.raw("k20")}</h2>
          {data.categories.length === 0 && <p className="px-4 py-6 text-sm text-(--ink-soft)">{tx.raw("k21")}</p>}
          <ul className="divide-y divide-(--line)">
            {data.categories.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-(--ink)">
                  <span>
                    <strong>{tx.label(c.system)}</strong> · {tx.label(c.label)}
                  </span>
                  <span className="font-semibold tabular-nums">{sizeText(c.bytes)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-(--bg-soft)">
                  <div className="h-full rounded-full bg-(--app-strong)" style={{ width: `${data.totalBytes ? Math.max(1, (c.bytes / data.totalBytes) * 100) : 0}%` }} />
                </div>
                <p className="text-xs text-(--ink-soft)">
                  {c.count.toLocaleString("th-TH")}{tx.raw("k22")}{COUNTED.has(c.id) ? tx.raw("k23") : tx.raw("k24")}{tx.raw("k25")}{tx.label(c.howToClear)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </AppScaffold>
  );
}
