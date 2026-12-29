import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { redirect } from "next/navigation";
import { HardDrive } from "lucide-react";
import { requireOrg } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { EmptyState, Pill } from "@/modules/admin/components/ui";
import { orgQuotaBytes, toGB } from "@/modules/company-files/lib/quota";
import { setOrgStorageQuotaAction } from "./actions";
import { getAreaTx } from "@/lib/area-tx/server";

/**
 * จำนวนรายงานของแต่ละบริษัท (13/11/2569) — รายงานทั้งหมดเก็บเป็นก้อนเดียวต่อบริษัท (stores key "report-feed")
 * ถึงหลักหมื่นฉบับห้องรายงานจะเริ่มช้า ⇒ ขึ้นเตือนที่ 8,000 ให้วางแผนย้ายไปเก็บเป็นตารางก่อนผู้ใช้รู้สึก
 * นับด้วย jsonb_array_length ในฐานข้อมูล ไม่ดึงก้อน JSON มาที่เว็บ · หน้านี้เห็นเฉพาะผู้ให้บริการ (SUPER_ADMIN)
 */
const REPORT_WARN = 8000;

/**
 * พื้นที่จัดเก็บไฟล์ (ทุกบริษัท) — หน้าจอระดับผู้ให้บริการ (SUPER_ADMIN เท่านั้น)
 *
 * ตั้งเพดานพื้นที่ไฟล์คลังกลางได้รายบริษัท (แพ็กเกจเสริม) — เว้นว่าง = ใช้ค่ากลางจาก
 * env COMPANY_FILES_ORG_QUOTA_GB การบล็อกตอนอัปโหลดใช้เพดานเดียวกันนี้
 */
export const dynamic = "force-dynamic";

export default async function StorageAdminPage() {
  const tx = await getAreaTx("office-page");
  const session = await requireOrg();

  const globalLimit = orgQuotaBytes();  const _data = await readData("admin.storage", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { orgs, breakdown, reports } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const usages = breakdown.map((b) => b.total);

  const rows = orgs
    .map((o, i) => {
      const used = usages[i] ?? 0;
      const custom = o.storageQuotaMb != null && o.storageQuotaMb > 0;
      const limit = custom ? o.storageQuotaMb! * 1024 * 1024 : globalLimit;
      const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
      const over = used >= limit;
      const near = !over && used >= limit * 0.75;
      const customGb = custom ? (o.storageQuotaMb! / 1024).toString() : "";
      const { companyFiles, chat } = breakdown[i] ?? { companyFiles: 0, chat: 0 };
      const reportCount = reports.get(o.id) ?? 0;
      return { ...o, used, companyFiles, chat, limit, custom, customGb, pct, over, near, reportCount };
    })
    .sort((a, b) => b.used - a.used);

  const totalUsed = usages.reduce((s, b) => s + b, 0);

  return (
    <AppScaffold title={tx.raw("k94")} width="max-w-none" backHref="/provider">
      <p className="mb-4 text-sm text-(--ink-soft)">{tx.raw("k95")}{" "}
        <span className="font-medium text-(--ink)">{toGB(globalLimit)} GB</span>{" "}
        (env <span className="font-mono text-(--ink)">COMPANY_FILES_ORG_QUOTA_GB</span>{tx.raw("k96")}</p>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-(--ink-soft)">{tx.raw("k60")}</p>
          <p className="mt-1 text-xl font-bold text-(--ink)">{orgs.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-(--ink-soft)">{tx.raw("k97")}</p>
          <p className="mt-1 text-xl font-bold text-(--ink)">{toGB(totalUsed)} GB</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-(--ink-soft)">{tx.raw("k98")}</p>
          <p className="mt-1 text-xl font-bold text-(--ink)">
            {rows.filter((r) => r.near || r.over).length}
          </p>
        </Card>
      </div>

      {rows.length === 0 ? (
        <EmptyState>{tx.raw("k68")}</EmptyState>
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((r) => {
            const barColor = r.over
              ? "var(--tone-danger)"
              : r.near
                ? "var(--tone-warn)"
                : "var(--tone-ok)";
            return (
              <Card key={r.id} className="p-4">
                <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-(--radius)"
                    style={{ backgroundColor: "var(--bg-soft)" }}
                  >
                    <HardDrive className="h-5 w-5 text-(--app-strong)" />
                  </div>

                  <div className="min-w-0 flex-1 basis-56">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-(--ink)">
                      {r.name}
                      {r.id === session.orgId && (
                        <span className="text-[11px] font-normal text-(--ink-soft)">{tx.raw("k69")}</span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-(--ink-soft)">
                      <span className="font-mono text-(--ink)">{r.code}</span>{tx.raw("k99")}{" "}
                      {r.planCode ?? "—"}
                    </p>

                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-(--bg-soft)">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${r.pct}%`, backgroundColor: barColor }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-(--ink-soft)">{tx.raw("k100")}<span className="font-medium text-(--ink)">{toGB(r.used)} GB</span>{tx.raw("k101")}{" "}
                      {toGB(r.limit)} GB ({r.pct}%){" "}
                      {r.custom ? tx.raw("k102") : tx.raw("k103")}
                    </p>
                    <p className="mt-0.5 text-[11px] text-(--ink-soft)">{tx.raw("k104")}{toGB(r.companyFiles)}{tx.raw("k105")}{toGB(r.chat)} GB ·{" "}
                      <Link href={`/admin/storage/${r.id}`} className="font-medium text-(--ink) underline">{tx.raw("k106")}</Link>
                    </p>
                    <p className="mt-0.5 text-[11px] text-(--ink-soft)">{tx.raw("k107")}<span className="font-medium text-(--ink)">{r.reportCount.toLocaleString("th-TH")}</span>{tx.raw("k108")}{r.reportCount >= REPORT_WARN && (
                        <span className="ml-1.5 font-semibold" style={{ color: "var(--tone-warn)" }}>{tx.raw("k109")}</span>
                      )}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-2 max-sm:w-full max-sm:flex-row max-sm:items-center max-sm:justify-between">
                    <Pill color={barColor}>
                      {r.over ? tx.raw("k110") : r.near ? tx.raw("k111") : tx.raw("k112")}
                    </Pill>

                    {/* ตั้งเพดานเฉพาะบริษัท (GB) — เว้นว่าง = ใช้ค่ากลาง */}
                    <form action={setOrgStorageQuotaAction} className="flex items-center gap-1.5">
                      <input type="hidden" name="orgId" value={r.id} />
                      <input
                        type="number"
                        name="quotaGb"
                        min="0"
                        step="0.5"
                        defaultValue={r.customGb}
                        placeholder={tx("k113", { p0: String(toGB(globalLimit)) })}
                        className="h-9 w-28 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm text-(--ink)"
                        aria-label={tx("k114", { p0: String(r.name) })}
                      />
                      <span className="text-xs text-(--ink-soft)">GB</span>
                      <Button type="submit" variant="outline" className="h-9 px-3 text-sm">{tx.raw("k115")}</Button>
                    </form>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <p className="mt-4 text-xs text-(--ink-soft)">{tx.raw("k116")}</p>
    </AppScaffold>
  );
}
