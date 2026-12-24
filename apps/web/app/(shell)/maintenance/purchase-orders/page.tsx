import { ceoTitle } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { Undo2 } from "lucide-react";
import { requireOrg, canViewAll } from "@smartboss/auth";
import { PoBoard } from "@/modules/maintenance/components/po-board";
import {
  AppScaffold,
  AppBarLink,
  Fab,
} from "@/modules/maintenance/components/app-scaffold";
import { getTx } from "@/lib/i18n-server";

export default async function PurchaseOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const tx = await getTx("maint");
  const session = await requireOrg();

  const { tab } = await searchParams;  const [ceo, _data] = await Promise.all([ceoTitle(), readData("maintenance.poList", {  })]);
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { canCreate, boardOrders, boardReturns } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold
      title={tx.raw("m548")}
      width="max-w-none"
      hideTitle
      leading={<div id="po-board-toolbar" className="flex min-w-0 items-center" />}
      actions={
        <AppBarLink
          href="/maintenance/purchase-orders/returns/new"
          label={tx.raw("m549")}
        >
          <Undo2 className="h-5 w-5" />
        </AppBarLink>
      }
      fab={
        canCreate ? (
          <Fab href="/maintenance/purchase-orders/new" label={tx.raw("m526")} />
        ) : null
      }
    >
      <PoBoard orders={boardOrders} returns={boardReturns} initialTab={tab} currentUserId={session.userId} canPickPeople={canViewAll(session)} />
    </AppScaffold>
  );
}
