import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { ReturnForm } from "@/modules/maintenance/components/return-form";
import { createReturnAction } from "../../actions";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { getTx } from "@/lib/i18n-server";

export default async function NewReturnPage({
  searchParams,
}: {
  searchParams: Promise<{ poId?: string }>;
}) {
  const tx = await getTx("maint");

  const { poId } = await searchParams;  const _data = await readData("maintenance.returnNew", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { pos } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold
      title={tx.raw("m563")}
      width="max-w-none"
      backHref="/maintenance/purchase-orders"
    >
      <ReturnForm action={createReturnAction} pos={pos} initialPoId={poId} />
    </AppScaffold>
  );
}
