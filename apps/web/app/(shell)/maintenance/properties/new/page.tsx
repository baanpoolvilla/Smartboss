import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { PropertyForm } from "@/modules/maintenance/components/property-form";
import { createPropertyAction } from "../actions";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";

export default async function NewPropertyPage() {
  const _data = await readData("maintenance.propertyNew", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { caretakers, categories } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold
      title="เพิ่มบ้านใหม่"
      width="max-w-none"
      backHref="/maintenance/properties"
    >
      <PropertyForm
        action={createPropertyAction}
        caretakers={caretakers}
        categories={categories}
        submitLabel="เพิ่มบ้าน"
      />
    </AppScaffold>
  );
}
