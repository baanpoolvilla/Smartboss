import { ceoTitle } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import {
  PoForm,
  type LinkedWorkOrder,
} from "@/modules/maintenance/components/po-form";
import { ROLE_LABEL_TH } from "@/modules/maintenance/lib/roles";
import { createPoAction } from "../actions";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { getTx } from "@/lib/i18n-server";
import { labelIn } from "@/modules/maintenance/lib/label-en";

export default async function NewPoPage({
  searchParams,
}: {
  searchParams: Promise<{ workOrderId?: string; from?: string }>;
}) {
  const tx = await getTx("maint");
  const en = tx.raw("lang") === "en";
  const session = await requireOrg();

  const { workOrderId, from } = await searchParams;
  const fromTasks = from === "tasks";  const [ceo, _data] = await Promise.all([ceoTitle(), readData("maintenance.poNew", { workOrderId })]);
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { properties, users, linkable, woProperty } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  // role สูง (อนุมัติได้) เปิด PO ได้เลยโดยไม่ต้องรออนุมัติ
  const canOpenPo = hasPermission(session, MAINT_PERMS.poApprove);
  const linked: LinkedWorkOrder | null = linkable
    ? {
        id: linkable.id,
        code: linkable.code,
        title: linkable.title,
        propertyName: woProperty?.name ?? "",
      }
    : null;

  return (
    <AppScaffold
      title={linked ? tx("m546", { p0: String(linked.code) }) : tx.raw("m547")}
      width="max-w-none"
      backHref={
        linked
          ? `/maintenance/work-orders/${linked.id}${fromTasks ? "?from=tasks" : ""}`
          : "/maintenance/purchase-orders"
      }
    >
      <PoForm
        action={createPoAction}
        canOpenPo={canOpenPo}
        workOrder={linked}
        fromTasks={fromTasks}
        properties={properties.filter((p) => !p.archivedAt).map((p) => ({ id: p.id, label: p.name }))}
        users={users.map((u) => ({
          id: u.id,
          label: u.name,
          sub: labelIn(en, ROLE_LABEL_TH(u.roleCodes, ceo)),
        }))}
      />
    </AppScaffold>
  );
}
