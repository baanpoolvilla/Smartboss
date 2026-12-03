import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import {
  Pencil,
  Plus,
  Package,
  ClipboardList,
  CalendarClock,
  ChevronRight,
  Wallet,
} from "lucide-react";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Input } from "@smartboss/ui/components/input";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { getProperty, propertyDependentCounts } from "@/modules/maintenance/data/properties";
import { propertyExpenseSummary } from "@/modules/maintenance/data/expenses";
import { formatBaht, categoryLabel } from "@/modules/maintenance/lib/expense";
import { categoryNameById } from "@/modules/maintenance/data/categories";
import { listAssets, lastMaintenanceDates } from "@/modules/maintenance/data/assets";
import { userNameMap } from "@/modules/maintenance/data/users";
import { createAssetAction } from "../../assets/actions";
import { PropertyArchiveButtons } from "./property-archive-buttons";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { PasteDropFiles } from "@/components/annotate/paste-drop-files";

function fmtDate(d: Date | null | undefined): string {
  if (!d) return "-";
  return new Intl.DateTimeFormat("th-TH", { dateStyle: "medium" }).format(d);
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="text-(--ink-soft)">{label}</span>
      <span className="text-right font-medium text-(--ink)">{value}</span>
    </div>
  );
}

export default async function PropertyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await requireOrg();
  if (!hasPermission(session, MAINT_PERMS.propertyView)) redirect("/");
  const orgId = session.orgId;

  const property = await getProperty(orgId, id);
  if (!property) notFound();

  const canManageProp = hasPermission(session, MAINT_PERMS.propertyManage);
  const canManageAsset = hasPermission(session, MAINT_PERMS.assetManage);
  const canArchiveProp = canManageProp || hasPermission(session, MAINT_PERMS.propertyArchive);
  const depCounts = canManageProp ? await propertyDependentCounts(orgId, id) : { workOrders: 0, pm: 0, assets: 0 };

  const assets = await listAssets(orgId, id);
  // ค่าใช้จ่ายของบ้านนี้ — เห็นเฉพาะคนที่ดูค่าใช้จ่ายได้ (สิทธิ์เดียวกับเมนูค่าใช้จ่าย)
  const canSeeExpense = hasPermission(session, MAINT_PERMS.expenseView);
  const expenseSum = canSeeExpense ? await propertyExpenseSummary(orgId, id) : null;
  const [caretakerNames, lastMaint, categoryNames] = await Promise.all([
    userNameMap(orgId, [property.caretakerId]),
    lastMaintenanceDates(orgId, assets.map((a) => a.id)),
    property.categoryId
      ? categoryNameById(orgId)
      : Promise.resolve({} as Record<string, string>),
  ]);

  return (
    <AppScaffold
      title={property.name}
      width="max-w-none"
      backHref="/maintenance/properties"
    >
      {property.archivedAt && (
        <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          บ้านนี้<b>เลิกใช้แล้ว</b> — ไม่ขึ้นในรายชื่อบ้านและช่องเลือกบ้าน แต่ใบงานและค่าใช้จ่ายเก่ายังดูได้ตามปกติ
        </div>
      )}
      <header className="mb-4 flex items-start justify-end gap-3">
        {(canManageProp || canArchiveProp) && (
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
            {canManageProp && (
              <Link href={`/maintenance/properties/${id}/edit`}>
                <Button variant="outline" size="sm" className="gap-1">
                  <Pencil className="h-4 w-4" /> แก้ไข
                </Button>
              </Link>
            )}
            <PropertyArchiveButtons
              // เปลี่ยนสถานะแล้วเริ่มใหม่ — ไม่งั้นกล่องยืนยันค้างอยู่หลังกดเลิกใช้
              key={property.archivedAt ? "archived" : "active"}
              id={id}
              name={property.name}
              archived={!!property.archivedAt}
              canArchive={canArchiveProp}
              canDelete={canManageProp}
              counts={depCounts}
            />
          </div>
        )}
      </header>

      {/* ข้อมูลบ้าน */}
      <Card className="mb-4 p-5">
        <h2 className="mb-2 text-sm font-semibold text-(--ink)">ข้อมูลบ้าน</h2>
        <InfoRow
          label="หมวดหมู่"
          value={
            property.categoryId
              ? (categoryNames[property.categoryId] ?? "-")
              : "ยังไม่จัดหมวด"
          }
        />
        <InfoRow
          label="ผู้จัดการบ้าน"
          value={property.caretakerId ? caretakerNames[property.caretakerId] ?? "-" : "ไม่มี"}
        />
        <InfoRow label="ที่อยู่" value={property.address || "-"} />
        <InfoRow label="เจ้าของ" value={property.ownerName || "-"} />
        <InfoRow label="ติดต่อเจ้าของ" value={property.ownerContact || "-"} />
        {property.notes && <InfoRow label="หมายเหตุ" value={property.notes} />}
      </Card>

      {/* ลิงก์ไปงานที่เกี่ยวข้อง */}
      <div className="mb-6 grid grid-cols-2 gap-3">
        <Link href={`/maintenance/work-orders?propertyId=${id}`}>
          <Card className="flex items-center gap-2 p-3 text-sm hover:bg-(--bg-soft)">
            <ClipboardList className="h-4 w-4" style={{ color: "#0D9488" }} />
            ใบแจ้งซ่อมของบ้านนี้
          </Card>
        </Link>
        <Link href={`/maintenance/pm?propertyId=${id}`}>
          <Card className="flex items-center gap-2 p-3 text-sm hover:bg-(--bg-soft)">
            <CalendarClock className="h-4 w-4" style={{ color: "#0D9488" }} />
            แผน PM ของบ้านนี้
          </Card>
        </Link>
      </div>

      {/* ค่าใช้จ่ายของบ้านนี้ (ผู้ใช้ 26/11/2569) — ลงราคาจากใบงาน/ใบสั่งซื้อ/PM แล้วขึ้นที่นี่ */}
      {expenseSum && (
        <Card className="mb-6 p-5" data-testid="property-expenses">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-(--ink)">
              <Wallet className="h-4 w-4" style={{ color: "#0D9488" }} /> ค่าใช้จ่ายของบ้านนี้
            </h2>
            <Link href="/maintenance/expenses" className="text-xs font-medium text-(--app-strong) hover:underline">ดูทุกบ้าน ›</Link>
          </div>
          <div className="mb-3 grid grid-cols-3 gap-2">
            {([
              ["เดือนนี้", expenseSum.month],
              ["ปีนี้", expenseSum.year],
              ["ทั้งหมด", expenseSum.all],
            ] as const).map(([label, v]) => (
              <div key={label} className="rounded-(--radius) bg-(--bg-soft) px-3 py-2">
                <div className="text-xs text-(--ink-soft)">{label}</div>
                <div className="text-base font-semibold tabular-nums text-(--ink)">{formatBaht(v.total)}</div>
                <div className="text-[11px] text-(--ink-soft)">{v.count} รายการ</div>
              </div>
            ))}
          </div>
          {expenseSum.recent.length === 0 ? (
            <p className="m-0 text-sm text-(--ink-soft)">ยังไม่มีค่าใช้จ่ายของบ้านนี้</p>
          ) : (
            <ul className="m-0 grid list-none gap-1 p-0">
              {expenseSum.recent.map((e) => {
                const title = e.workOrder ? `${e.workOrder.code} ${e.workOrder.title}` : e.description?.trim() || categoryLabel(e.category);
                const href = e.workOrderId ? `/maintenance/work-orders/${e.workOrderId}` : e.purchaseOrderId ? `/maintenance/purchase-orders/${e.purchaseOrderId}` : null;
                return (
                  <li key={e.id} className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-(--bg-soft)">
                    <span className="w-20 shrink-0 text-xs tabular-nums text-(--ink-soft)">{fmtDate(e.expenseDate)}</span>
                    <span className="min-w-0 flex-1">
                      {href ? <Link href={href} className="block truncate hover:underline">{title}</Link> : <span className="block truncate">{title}</span>}
                      {e.workOrder && e.description?.trim() && <span className="block truncate text-xs text-(--ink-soft)">{e.description}</span>}
                    </span>
                    {e.receiptUrl ? (
                      <a href={e.receiptUrl} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-medium text-(--app-strong) hover:underline">ดูบิล</a>
                    ) : e.noReceipt ? (
                      <span className="shrink-0 text-xs text-(--ink-soft)">ไม่มีบิล</span>
                    ) : null}
                    <span className="w-24 shrink-0 text-right font-semibold tabular-nums">{formatBaht(e.amount)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {/* อุปกรณ์ */}
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-base font-semibold text-(--ink)">
          อุปกรณ์ ({assets.length})
        </h2>
      </div>

      {canManageAsset && <AddAssetForm propertyId={id} />}

      {assets.length === 0 ? (
        <Card className="p-8 text-center text-sm text-(--ink-soft)">
          <Package className="mx-auto mb-2 h-12 w-12 opacity-40" />
          ยังไม่มีอุปกรณ์
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          {assets.map((a) => {
            const last = lastMaint[a.id];
            return (
              <Link key={a.id} href={`/maintenance/assets/${a.id}`}>
                <Card className="flex items-center gap-3 p-3 hover:bg-(--bg-soft)">
                  {a.imageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={a.imageUrl}
                      alt={a.name}
                      className="h-12 w-12 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#ECFDF7]">
                      <Package className="h-5 w-5" style={{ color: "#0D9488" }} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-(--ink)">
                      {a.name}
                    </p>
                    {a.notes && (
                      <p className="truncate text-xs text-(--ink-soft)">
                        {a.notes}
                      </p>
                    )}
                    <p className="truncate text-xs text-(--ink-soft)">
                      🔧{" "}
                      {last ? `ล่าสุด: ${fmtDate(last)}` : "ยังไม่เคย maintenance"}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-(--ink-soft)" />
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </AppScaffold>
  );
}

function AddAssetForm({ propertyId }: { propertyId: string }) {
  const action = createAssetAction.bind(null, propertyId);
  return (
    <details className="mb-3">
      <summary className="mb-2 inline-flex cursor-pointer items-center gap-1 rounded-(--radius) bg-[#CCFBF1] px-3 py-1.5 text-sm font-medium text-[#0F766E]">
        <Plus className="h-4 w-4" /> อุปกรณ์ที่จะ PM
      </summary>
      <Card className="p-4">
        <PasteDropFiles label="ปล่อยเพื่อแนบรูป">
        <form action={action} className="flex flex-col gap-3">
          <Input name="name" placeholder="ชื่ออุปกรณ์ *" required />
          <textarea
            name="notes"
            rows={2}
            placeholder="หมายเหตุ"
            className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink)"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input name="category" placeholder="หมวด (เช่น แอร์)" />
            <Input name="brand" placeholder="ยี่ห้อ" />
            <Input name="model" placeholder="รุ่น" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="text-xs text-(--ink-soft)">
              <div className="mb-1">วันติดตั้ง</div>
              <FormDateField name="installDate" clearable startYear={2000} label="วันติดตั้ง" />
            </div>
            <div className="text-xs text-(--ink-soft)">
              <div className="mb-1">ประกันหมดอายุ</div>
              <FormDateField name="warrantyExpiry" clearable startYear={2000} label="ประกันหมดอายุ" />
            </div>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-(--ink-soft)">รูปอุปกรณ์</span>
            <input
              type="file"
              name="image"
              accept="image/*"
              className="text-sm text-(--ink) file:mr-3 file:rounded-(--radius) file:border file:border-(--line) file:bg-(--bg-soft) file:px-3 file:py-1.5 file:text-sm"
            />
          </label>
          <Button type="submit" className="sm:w-40">
            เพิ่มอุปกรณ์
          </Button>
        </form>
        </PasteDropFiles>
      </Card>
    </details>
  );
}
