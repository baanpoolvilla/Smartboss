import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { Pill } from "@/modules/admin/components/ui";
import { iconByName } from "@/lib/icons";
import { moduleRegistry } from "@/module-registry";
import { WORKERS_MENU_CODE } from "@/modules/daily_worker/permissions";
import { toggleModuleAction } from "../actions";
import { getAreaTx } from "@/lib/area-tx/server";

export default async function AdminModulesPage() {
  const tx = await getAreaTx("office-ui");
  const _data = await readData("admin.modules", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { modules } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold title={tx.raw("k40")} width="max-w-none">
      <p className="mb-4 text-sm text-(--ink-soft)">{tx.raw("k41")}</p>

      <div className="flex flex-col gap-2">
        {modules.map((m) => {
          const manifest = moduleRegistry.find((r) => r.id === m.code);
          const Icon = iconByName(manifest?.icon);
          return (
            <Card key={m.id} className="flex items-center gap-3 p-4">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]"
                style={{ backgroundColor: manifest?.colorBg ?? "#F1F5F9" }}
              >
                <Icon className="h-5 w-5" style={{ color: m.color }} />
              </span>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-(--ink)">
                  {m.name}
                </p>
                <p className="truncate text-xs text-(--ink-soft)">
                  {m.installed
                    ? m.enabled
                      ? tx.raw("k42")
                      : tx.raw("k43")
                    : tx.raw("k44")}
                </p>
                {m.code === WORKERS_MENU_CODE && (
                  <p className="mt-0.5 text-xs text-(--ink-soft)">
                    {m.activeWorkers > 0
                      ? tx("k45", { p0: String(m.activeWorkers) })
                      : m.enabled
                        ? tx.raw("k46")
                        : tx.raw("k47")}
                  </p>
                )}
              </div>

              {!m.installed ? (
                <Pill color="#9E9E9E">{tx.raw("k48")}</Pill>
              ) : (
                <>
                  {m.enabled ? (
                    <Pill color="#16A34A">{tx.raw("k49")}</Pill>
                  ) : (
                    <Pill color="#9E9E9E">{tx.raw("k50")}</Pill>
                  )}
                  <form action={toggleModuleAction}>
                    <input type="hidden" name="moduleId" value={m.id} />
                    <input
                      type="hidden"
                      name="enable"
                      value={m.enabled ? "0" : "1"}
                    />
                    <Button type="submit" size="sm" variant="outline" disabled={m.enabled && m.activeWorkers > 0}>
                      {m.enabled ? tx.raw("k51") : tx.raw("k52")}
                    </Button>
                  </form>
                </>
              )}
            </Card>
          );
        })}
      </div>
    </AppScaffold>
  );
}
