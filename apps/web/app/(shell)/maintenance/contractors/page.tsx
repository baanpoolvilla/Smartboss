import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Input } from "@smartboss/ui/components/input";
import {
  selectClass,
  Field,
  ComboInput,
} from "@/modules/maintenance/components/ui";
import { ContactList } from "@/modules/maintenance/components/contact-list";
import { createContractorAction } from "./actions";
import { AppScaffold, Fab } from "@/modules/maintenance/components/app-scaffold";
import { getTx } from "@/lib/i18n-server";

export default async function ContractorsPage({
  searchParams,
}: {
  searchParams: Promise<{ add?: string }>;
}) {
  const tx = await getTx("maint");

  const { add } = await searchParams;  const _data = await readData("maintenance.contractorsList", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { canAdd, rows, catOptions, zoneOptions } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold
      title={tx.raw("m703")}
      width="max-w-none"
      fab={
        canAdd ? (
          <Fab href="/maintenance/contractors?add=1" label={tx.raw("m704")} />
        ) : null
      }
    >
      {canAdd && (
        <details className="mb-4" open={add === "1"}>
          <summary className="mb-2 inline-flex cursor-pointer items-center gap-1 text-sm font-medium text-(--brand-green)">
            <Plus className="h-4 w-4" />{tx.raw("m705")}</summary>
          <Card className="p-4 sm:p-5">
            <form action={createContractorAction} className="flex flex-col gap-3">
              <Field label={tx.raw("m706")}>
                <Input name="name" placeholder={tx.raw("m707")} required />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={tx.raw("m708")}>
                  <Input name="phone" inputMode="tel" placeholder="08x-xxx-xxxx" />
                </Field>
                <Field label={tx.raw("m709")} hint="(LINE ID, Facebook)">
                  <Input name="email" placeholder={tx.raw("m710")} />
                </Field>
                <Field label={tx.raw("m711")} hint={tx.raw("m712")}>
                  <ComboInput
                    name="category"
                    listId="contact-categories"
                    options={catOptions}
                    placeholder={tx.raw("m713")}
                    required
                  />
                </Field>
                <Field label={tx.raw("m714")} hint={tx.raw("m712")}>
                  <ComboInput
                    name="zone"
                    listId="contact-zones"
                    options={zoneOptions}
                    placeholder={tx.raw("m715")}
                  />
                </Field>
                <Field label={tx.raw("m716")}>
                  <Input
                    name="specialty"
                    placeholder={tx.raw("m717")}
                  />
                </Field>
                <Field label={tx.raw("m718")}>
                  <Input name="companyName" placeholder={tx.raw("m719")} />
                </Field>
                <Field label={tx.raw("m720")}>
                  <Input
                    name="price"
                    inputMode="decimal"
                    placeholder={tx.raw("m721")}
                    required
                  />
                </Field>
                <Field label={tx.raw("m722")}>
                  <select name="rating" defaultValue="" className={selectClass}>
                    <option value="">{tx.raw("m573")}</option>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n}{tx.raw("m723")}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label={tx.raw("m538")}>
                <Input name="notes" placeholder={tx.raw("m724")} />
              </Field>
              <div>
                <Button type="submit" className="sm:w-40">{tx.raw("m300")}</Button>
              </div>
            </form>
          </Card>
        </details>
      )}

      {rows.length === 0 ? (
        <Card className="p-10 text-center text-sm text-(--ink-soft)">{tx.raw("m725")}{canAdd ? tx.raw("m726") : ""}
        </Card>
      ) : (
        <ContactList contacts={rows} />
      )}
    </AppScaffold>
  );
}
