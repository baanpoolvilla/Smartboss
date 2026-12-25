import { readData } from "@/lib/data-api/read";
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
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Input } from "@smartboss/ui/components/input";
import { formatBaht, categoryLabel } from "@/modules/maintenance/lib/expense";
import { createAssetAction } from "../../assets/actions";
import { PropertyArchiveButtons } from "./property-archive-buttons";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { PasteDropFiles } from "@/components/annotate/paste-drop-files";
import { getTx } from "@/lib/i18n-server";
import { labelIn } from "@/modules/maintenance/lib/label-en";

function fmtDate(d: Date | null | undefined, en = false): string {
  if (!d) return "-";
  return new Intl.DateTimeFormat(en ? "en-GB" : "th-TH", { dateStyle: "medium" }).format(d);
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
  const tx = await getTx("maint");
  const en = tx.raw("lang") === "en";
  const { id } = await params;
  const _data = await readData("maintenance.propertyDetail", { id });
  if ("redirect" in _data) redirect(_data.redirect as string);
  if ("notFound" in _data) notFound();
  const { property, canManageProp, canManageAsset, canArchiveProp, depCounts, assets, expenseSum, caretakerNames, lastMaint, categoryNames } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold
      title={property.name}
      width="max-w-none"
      backHref="/maintenance/properties"
    >
      {property.archivedAt && (
        <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">{tx.raw("m761")}<b>{tx.raw("m762")}</b>{tx.raw("m763")}</div>
      )}
      <header className="mb-4 flex items-start justify-end gap-3">
        {(canManageProp || canArchiveProp) && (
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
            {canManageProp && (
              <Link href={`/maintenance/properties/${id}/edit`}>
                <Button variant="outline" size="sm" className="gap-1">
                  <Pencil className="h-4 w-4" />{tx.raw("m732")}</Button>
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
        <h2 className="mb-2 text-sm font-semibold text-(--ink)">{tx.raw("m764")}</h2>
        <InfoRow
          label={tx.raw("m730")}
          value={
            property.categoryId
              ? (categoryNames[property.categoryId] ?? "-")
              : tx.raw("m765")
          }
        />
        <InfoRow
          label={tx.raw("m766")}
          value={property.caretakerId ? caretakerNames[property.caretakerId] ?? "-" : tx.raw("m767")}
        />
        <InfoRow label={tx.raw("m768")} value={property.address || "-"} />
        <InfoRow label={tx.raw("m769")} value={property.ownerName || "-"} />
        <InfoRow label={tx.raw("m770")} value={property.ownerContact || "-"} />
        {property.notes && <InfoRow label={tx.raw("m538")} value={property.notes} />}
      </Card>

      {/* ลิงก์ไปงานที่เกี่ยวข้อง */}
      <div className="mb-6 grid grid-cols-2 gap-3">
        <Link href={`/maintenance/work-orders?propertyId=${id}`}>
          <Card className="flex items-center gap-2 p-3 text-sm hover:bg-(--bg-soft)">
            <ClipboardList className="h-4 w-4" style={{ color: "#0D9488" }} />{tx.raw("m771")}</Card>
        </Link>
        <Link href={`/maintenance/pm?propertyId=${id}`}>
          <Card className="flex items-center gap-2 p-3 text-sm hover:bg-(--bg-soft)">
            <CalendarClock className="h-4 w-4" style={{ color: "#0D9488" }} />{tx.raw("m772")}</Card>
        </Link>
      </div>

      {/* ค่าใช้จ่ายของบ้านนี้ (ผู้ใช้ 26/11/2569) — ลงราคาจากใบงาน/ใบสั่งซื้อ/PM แล้วขึ้นที่นี่ */}
      {expenseSum && (
        <Card className="mb-6 p-5" data-testid="property-expenses">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-(--ink)">
              <Wallet className="h-4 w-4" style={{ color: "#0D9488" }} />{tx.raw("m773")}</h2>
            <Link href="/maintenance/expenses" className="text-xs font-medium text-(--app-strong) hover:underline">{tx.raw("m774")}</Link>
          </div>
          <div className="mb-3 grid grid-cols-3 gap-2">
            {([
              [tx.raw("m775"), expenseSum.month],
              [tx.raw("m776"), expenseSum.year],
              [tx.raw("m777"), expenseSum.all],
            ] as const).map(([label, v]) => (
              <div key={label} className="rounded-(--radius) bg-(--bg-soft) px-3 py-2">
                <div className="text-xs text-(--ink-soft)">{label}</div>
                <div className="text-base font-semibold tabular-nums text-(--ink)">{formatBaht(v.total)}</div>
                <div className="text-[11px] text-(--ink-soft)">{v.count}{tx.raw("m130")}</div>
              </div>
            ))}
          </div>
          {expenseSum.recent.length === 0 ? (
            <p className="m-0 text-sm text-(--ink-soft)">{tx.raw("m778")}</p>
          ) : (
            <ul className="m-0 grid list-none gap-1 p-0">
              {expenseSum.recent.map((e) => {
                const title = e.workOrder ? `${e.workOrder.code} ${e.workOrder.title}` : e.description?.trim() || labelIn(en, categoryLabel(e.category));
                const href = e.workOrderId ? `/maintenance/work-orders/${e.workOrderId}` : e.purchaseOrderId ? `/maintenance/purchase-orders/${e.purchaseOrderId}` : null;
                return (
                  <li key={e.id} className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-(--bg-soft)">
                    <span className="w-20 shrink-0 text-xs tabular-nums text-(--ink-soft)">{fmtDate(e.expenseDate, tx.en)}</span>
                    <span className="min-w-0 flex-1">
                      {href ? <Link href={href} className="block truncate hover:underline">{title}</Link> : <span className="block truncate">{title}</span>}
                      {e.workOrder && e.description?.trim() && <span className="block truncate text-xs text-(--ink-soft)">{e.description}</span>}
                    </span>
                    {e.receiptUrl ? (
                      <a href={e.receiptUrl} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-medium text-(--app-strong) hover:underline">{tx.raw("m779")}</a>
                    ) : e.noReceipt ? (
                      <span className="shrink-0 text-xs text-(--ink-soft)">{tx.raw("m780")}</span>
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
        <h2 className="text-base font-semibold text-(--ink)">{tx.raw("m781")}{assets.length})
        </h2>
      </div>

      {canManageAsset && <AddAssetForm propertyId={id} />}

      {assets.length === 0 ? (
        <Card className="p-8 text-center text-sm text-(--ink-soft)">
          <Package className="mx-auto mb-2 h-12 w-12 opacity-40" />{tx.raw("m782")}</Card>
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
                      {last ? tx("m783", { p0: String(fmtDate(last, tx.en)) }) : tx.raw("m784")}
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

async function AddAssetForm({ propertyId }: { propertyId: string }) {
  const tx = await getTx("maint");
  const action = createAssetAction.bind(null, propertyId);
  return (
    <details className="mb-3">
      <summary className="mb-2 inline-flex cursor-pointer items-center gap-1 rounded-(--radius) bg-[#CCFBF1] px-3 py-1.5 text-sm font-medium text-[#0F766E]">
        <Plus className="h-4 w-4" />{tx.raw("m785")}</summary>
      <Card className="p-4">
        <PasteDropFiles label={tx.raw("m2")}>
        <form action={action} className="flex flex-col gap-3">
          <Input name="name" placeholder={tx.raw("m786")} required />
          <textarea
            name="notes"
            rows={2}
            placeholder={tx.raw("m538")}
            className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink)"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input name="category" placeholder={tx.raw("m787")} />
            <Input name="brand" placeholder={tx.raw("m679")} />
            <Input name="model" placeholder={tx.raw("m680")} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="text-xs text-(--ink-soft)">
              <div className="mb-1">{tx.raw("m681")}</div>
              <FormDateField name="installDate" clearable startYear={2000} label={tx.raw("m681")} />
            </div>
            <div className="text-xs text-(--ink-soft)">
              <div className="mb-1">{tx.raw("m686")}</div>
              <FormDateField name="warrantyExpiry" clearable startYear={2000} label={tx.raw("m686")} />
            </div>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-(--ink-soft)">{tx.raw("m788")}</span>
            <input
              type="file"
              name="image"
              accept="image/*"
              className="text-sm text-(--ink) file:mr-3 file:rounded-(--radius) file:border file:border-(--line) file:bg-(--bg-soft) file:px-3 file:py-1.5 file:text-sm"
            />
          </label>
          <Button type="submit" className="sm:w-40">{tx.raw("m789")}</Button>
        </form>
        </PasteDropFiles>
      </Card>
    </details>
  );
}
