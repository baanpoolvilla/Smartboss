import { readData } from "@/lib/data-api/read";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { redirect, notFound } from "next/navigation";
import { Pencil, Star } from "lucide-react";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Input } from "@smartboss/ui/components/input";
import {
  selectClass,
  Field,
  ComboInput,
} from "@/modules/maintenance/components/ui";
import { fmtThaiDate } from "@/modules/maintenance/lib/format";
import { formatBaht } from "@/modules/maintenance/lib/expense";
import { updateContractorAction, deleteContractorAction, addHistoryAction } from "../actions";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { getTx } from "@/lib/i18n-server";

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="text-(--ink-soft)">{label}</span>
      <span className="text-right font-medium text-(--ink)">{value}</span>
    </div>
  );
}

export default async function ContractorDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tx = await getTx("maint");
  const { id } = await params;
  const _data = await readData("maintenance.contractorDetail", { id });
  if ("redirect" in _data) redirect(_data.redirect as string);
  if ("notFound" in _data) notFound();
  const { contractor, canManage, history, options } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold
      title={tx.raw("m727")}
      width="max-w-none"
      backHref="/maintenance/contractors"
    >

      <header className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-(--ink)">{contractor.name}</h1>
          {contractor.rating && (
            <span className="mt-1 inline-flex items-center gap-0.5 text-[#EAB308]">
              {Array.from({ length: Math.min(5, contractor.rating) }).map((_, i) => (
                <Star key={i} className="h-4 w-4 fill-current" />
              ))}
            </span>
          )}
        </div>
        {canManage && (
          <form action={deleteContractorAction}>
            <input type="hidden" name="id" value={id} />
            <Button type="submit" variant="ghost" size="sm">{tx.raw("m18")}</Button>
          </form>
        )}
      </header>

      <Card className="mb-4 p-5">
        <InfoRow label={tx.raw("m716")} value={contractor.specialty || "-"} />
        <InfoRow label={tx.raw("m718")} value={contractor.companyName || "-"} />
        <InfoRow label={tx.raw("m708")} value={contractor.phone || "-"} />
        <InfoRow label={tx.raw("m728")} value={contractor.email || "-"} />
        <InfoRow label={tx.raw("m729")} value={contractor.zone || "-"} />
        <InfoRow label={tx.raw("m730")} value={contractor.category || "-"} />
        <InfoRow label={tx.raw("m731")} value={contractor.price != null ? formatBaht(Number(contractor.price)) : "-"} />
        {contractor.notes && <InfoRow label={tx.raw("m538")} value={contractor.notes} />}
      </Card>

      {canManage && (
        <details className="mb-6">
          <summary className="mb-2 inline-flex cursor-pointer items-center gap-1 text-sm text-(--brand-green)">
            <Pencil className="h-4 w-4" />{tx.raw("m732")}</summary>
          <Card className="p-4">
            <form action={updateContractorAction.bind(null, id)} className="flex flex-col gap-3">
              <Input name="name" defaultValue={contractor.name} required />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input name="phone" defaultValue={contractor.phone ?? ""} placeholder={tx.raw("m708")} />
                <Input name="email" defaultValue={contractor.email ?? ""} placeholder={tx.raw("m728")} />
                <Input name="specialty" defaultValue={contractor.specialty ?? ""} placeholder={tx.raw("m716")} />
                <Input name="companyName" defaultValue={contractor.companyName ?? ""} placeholder={tx.raw("m718")} />
                <ComboInput
                  name="zone"
                  listId="edit-contact-zones"
                  options={options.zones}
                  defaultValue={contractor.zone ?? ""}
                  placeholder={tx.raw("m733")}
                />
                <ComboInput
                  name="category"
                  listId="edit-contact-categories"
                  options={options.categories}
                  defaultValue={contractor.category ?? ""}
                  placeholder={tx.raw("m734")}
                />
                <Input name="price" inputMode="decimal" defaultValue={contractor.price != null ? String(contractor.price) : ""} placeholder={tx.raw("m731")} />
              </div>
              <Field label={tx.raw("m722")}>
                <select name="rating" defaultValue={contractor.rating ? String(contractor.rating) : ""} className={selectClass}>
                  <option value="">{tx.raw("m573")}</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>{n}{tx.raw("m723")}</option>
                  ))}
                </select>
              </Field>
              <Input name="notes" defaultValue={contractor.notes ?? ""} placeholder={tx.raw("m538")} />
              <Button type="submit" className="sm:w-40">{tx.raw("m300")}</Button>
            </form>
          </Card>
        </details>
      )}

      {/* History */}
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-(--ink)">{tx.raw("m735")}{history.length})</h2>
      </div>
      {canManage && (
        <details className="mb-3">
          <summary className="mb-2 inline-flex cursor-pointer items-center gap-1 text-sm text-(--brand-green)">{tx.raw("m736")}</summary>
          <Card className="p-4">
            <form action={addHistoryAction.bind(null, id)} className="flex flex-col gap-3">
              <Input name="description" placeholder={tx.raw("m737")} required />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input name="amount" inputMode="decimal" placeholder={tx.raw("m738")} />
                <FormDateField name="workDate" clearable startYear={2000} label={tx.raw("m739")} />
                <select name="rating" defaultValue="" className={selectClass}>
                  <option value="">{tx.raw("m722")}</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>{n}{tx.raw("m723")}</option>
                  ))}
                </select>
              </div>
              <Input name="notes" placeholder={tx.raw("m538")} />
              <Button type="submit" className="sm:w-40">{tx.raw("m300")}</Button>
            </form>
          </Card>
        </details>
      )}
      {history.length === 0 ? (
        <Card className="p-6 text-center text-sm text-(--ink-soft)">{tx.raw("m740")}</Card>
      ) : (
        <div className="flex flex-col gap-2">
          {history.map((h) => (
            <Card key={h.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-(--ink)">{h.description || "-"}</p>
                <p className="text-xs text-(--ink-soft)">
                  {h.workDate ? fmtThaiDate(h.workDate, tx.en) : "-"}
                  {h.rating ? ` · ${h.rating}★` : ""}
                </p>
              </div>
              {h.amount != null && (
                <span className="text-sm font-semibold text-(--ink)">{formatBaht(Number(h.amount))}</span>
              )}
            </Card>
          ))}
        </div>
      )}
    </AppScaffold>
  );
}
