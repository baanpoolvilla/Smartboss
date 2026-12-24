import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, Lock, Users } from "lucide-react";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { AppScaffold, Fab } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { Pill } from "@/modules/admin/components/ui";
import { getTx } from "@/lib/i18n-server";

export default async function AdminRolesPage() {
  const tx = await getTx("people.page");
  const session = await requireOrg();
  const _data = await readData("admin.roles", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { roles } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const canManage = hasPermission(session, ADMIN_PERMS.roleManage);
  const systemRoles = roles.filter((r) => r.isSystem);
  const orgRoles = roles.filter((r) => !r.isSystem);

  return (
    <AppScaffold
      title={tx.raw("k788")}
      width="max-w-none"
      fab={canManage ? <Fab href="/admin/roles/new" label={tx.raw("k789")} /> : null}
    >
      <p className="mb-4 text-sm text-(--ink-soft)">{tx.raw("k790")}</p>

      <h2 className="mb-2 text-sm font-bold text-(--ink)">{tx.raw("k791")}{orgRoles.length})
      </h2>
      <div className="mb-6 flex flex-col gap-2">
        {orgRoles.map((r) => (
          <Link key={r.id} href={`/admin/roles/${r.id}`}>
            <Card className="flex items-center gap-3 p-4 transition-colors hover:bg-(--bg-soft)">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-(--ink)">
                  {r.name}{" "}
                  <span className="font-normal text-(--ink-soft)">
                    ({r.code})
                  </span>
                </p>
                {r.description && (
                  <p className="truncate text-xs text-(--ink-soft)">
                    {r.description}
                  </p>
                )}
              </div>
              {r.departmentName && <Pill color="#8B5CF6">{r.departmentName}</Pill>}
              <Pill color="#3B82F6">
                <Users className="h-3 w-3" /> {r.userCount}
              </Pill>
              <Pill color="#0D9488">{r.permissionCount}{tx.raw("k792")}</Pill>
              <ChevronRight className="h-4 w-4 shrink-0 text-(--ink-soft)" />
            </Card>
          </Link>
        ))}
      </div>

      {systemRoles.length > 0 && (
        <>
          <h2 className="mb-2 text-sm font-bold text-(--ink)">{tx.raw("k793")}</h2>
          <div className="flex flex-col gap-2">
            {systemRoles.map((r) => (
              <Card key={r.id} className="flex items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-(--ink)">
                    {r.name}{" "}
                    <span className="font-normal text-(--ink-soft)">
                      ({r.code})
                    </span>
                  </p>
                  <p className="truncate text-xs text-(--ink-soft)">{tx.raw("k794")}</p>
                </div>
                <Pill color="#3B82F6">
                  <Users className="h-3 w-3" /> {r.userCount}
                </Pill>
                <Pill color="#9E9E9E">
                  <Lock className="h-3 w-3" />{tx.raw("k795")}</Pill>
              </Card>
            ))}
          </div>
        </>
      )}
    </AppScaffold>
  );
}
