import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Building2, Plus } from "lucide-react";
import { requireOrg } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { EmptyState, Pill } from "@/modules/admin/components/ui";
import { repairWorkforceTenantAction } from "../actions";
import { getAreaTx } from "@/lib/area-tx/server";

/**
 * บริษัททั้งหมดในแพลตฟอร์ม — หน้าจอระดับผู้ให้บริการ ไม่ใช่ของบริษัทใด
 *
 * ต่างจาก /admin/organization (เอกพจน์) ที่แก้ข้อมูลบริษัทตัวเองเท่านั้น
 * หน้านี้เห็นทุกบริษัทและเปิดบริษัทใหม่ได้ — SUPER_ADMIN เท่านั้น
 */
export const dynamic = "force-dynamic";

export default async function OrganizationsPage({
  searchParams,
}: {
  searchParams: Promise<{ created?: string; warn?: string }>;
}) {
  const tx = await getAreaTx("office-page");
  const session = await requireOrg();
  const { created, warn } = await searchParams;
  const _data = await readData("admin.organizations", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { orgs, workforceTenants } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold
      title={tx.raw("k60")}
      width="max-w-none"
      backHref="/provider"
      actions={
        <Link href="/admin/organizations/new">
          <Button className="h-9 gap-1.5 px-3 text-sm">
            <Plus className="h-4 w-4" />{tx.raw("k36")}</Button>
        </Link>
      }
    >
      {created && (
        <Card className="mb-4 border-(--tone-ok) p-4 text-sm">
          <p className="font-semibold text-(--tone-ok)">{tx.raw("k61")}{created}{tx.raw("k62")}</p>
          <p className="mt-1 text-(--ink-soft)">{tx.raw("k63")}</p>
        </Card>
      )}

      {warn && (
        <Card className="mb-4 border-(--tone-warn) p-4 text-sm">
          <p className="font-semibold text-(--tone-warn)">{tx.raw("k64")}</p>
          <p className="mt-1 text-(--ink-soft)">{tx.raw("k65")}</p>
        </Card>
      )}

      <p className="mb-3 text-sm text-(--ink-soft)">
        {orgs.length}{tx.raw("k66")}{" "}
        {orgs.reduce((sum, o) => sum + o.userCount, 0)}{tx.raw("k67")}</p>

      {orgs.length === 0 ? (
        <EmptyState>{tx.raw("k68")}</EmptyState>
      ) : (
        <div className="flex flex-col gap-2">
          {orgs.map((org) => {
            const hasWorkforce = workforceTenants.has(org.id);
            return (
              <Card key={org.id} className="p-4">
                <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-(--radius)"
                    style={{ backgroundColor: "var(--bg-soft)" }}
                  >
                    <Building2 className="h-5 w-5 text-(--app-strong)" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-(--ink)">
                      {org.name}
                      {org.id === session.orgId && (
                        <span className="text-[11px] font-normal text-(--ink-soft)">{tx.raw("k69")}</span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-(--ink-soft)">
                      <span className="font-mono text-(--ink)">{org.code}</span> ·{" "}
                      {org.slug} · {org.userCount}{tx.raw("k70")}{" "}
                      {org.planCode ?? "—"}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Pill color={org.isActive ? "var(--tone-ok)" : "var(--tone-danger)"}>
                        {org.isActive ? tx.raw("k71") : tx.raw("k72")}
                      </Pill>
                      <Pill
                        color={hasWorkforce ? "var(--tone-ok)" : "var(--tone-warn)"}
                      >
                        {hasWorkforce ? tx.raw("k73") : tx.raw("k74")}
                      </Pill>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col gap-2">
                    <Link href={`/admin/users?orgId=${org.id}`}>
                      <Button variant="outline" className="h-9 w-full px-3 text-sm">{tx.raw("k75")}</Button>
                    </Link>
                    {!hasWorkforce && (
                      <form action={repairWorkforceTenantAction}>
                        <input type="hidden" name="orgId" value={org.id} />
                        <Button
                          type="submit"
                          variant="outline"
                          className="h-9 w-full px-3 text-sm"
                        >{tx.raw("k76")}</Button>
                      </form>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <p className="mt-4 text-xs text-(--ink-soft)">{tx.raw("k77")}</p>
    </AppScaffold>
  );
}
