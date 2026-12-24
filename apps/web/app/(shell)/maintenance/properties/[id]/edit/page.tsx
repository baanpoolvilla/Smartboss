import { readData } from "@/lib/data-api/read";
import { redirect, notFound } from "next/navigation";
import { PropertyForm } from "@/modules/maintenance/components/property-form";
import { updatePropertyAction } from "../../actions";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { getTx } from "@/lib/i18n-server";

export default async function EditPropertyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tx = await getTx("maint");
  const { id } = await params;
  const _data = await readData("maintenance.propertyEdit", { id });
  if ("redirect" in _data) redirect(_data.redirect as string);
  if ("notFound" in _data) notFound();
  const { property, caretakers, categories } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  const action = updatePropertyAction.bind(null, id);

  return (
    <AppScaffold
      title={tx.raw("m790")}
      width="max-w-none"
      backHref={`/maintenance/properties/${id}`}
    >
      <PropertyForm
        action={action}
        caretakers={caretakers}
        categories={categories}
        submitLabel={tx.raw("m300")}
        defaults={{
          name: property.name,
          caretakerId: property.caretakerId,
          address: property.address,
          ownerName: property.ownerName,
          ownerContact: property.ownerContact,
          notes: property.notes,
          categoryId: property.categoryId,
        }}
      />
    </AppScaffold>
  );
}
