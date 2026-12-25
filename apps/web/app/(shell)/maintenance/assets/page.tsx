import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Package } from "lucide-react";
import { Card } from "@smartboss/ui/components/card";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { getTx } from "@/lib/i18n-server";
import { labelIn } from "@/modules/maintenance/lib/label-en";
import { getAreaTx } from "@/lib/area-tx/server";
import type { AreaTx } from "@/lib/area-tx/core";

function fmtDate(txa: AreaTx, d: Date | null | undefined): string {
  if (!d) return txa.raw("k282");
  return new Intl.DateTimeFormat(txa.en ? "en-GB" : "th-TH", { dateStyle: "medium" }).format(d);
}

export default async function AssetsListPage() {
  const txa = await getAreaTx("office-page");
  const tx = await getTx("maint");
  const en = tx.raw("lang") === "en";
  const _data = await readData("maintenance.assetsList", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { assets, propNames, lastMaint } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold title={tx.raw("m674")} backHref="/maintenance/properties">
      {assets.length === 0 ? (
        <Card className="p-10 text-center text-sm text-(--ink-soft)">{tx.raw("m675")}</Card>
      ) : (
        <div className="flex flex-col gap-2">
          {assets.map((a) => (
            <Link key={a.id} href={`/maintenance/assets/${a.id}`}>
              <Card className="flex items-center gap-3 p-3 hover:bg-(--bg-soft)">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#ECFDF7]">
                  <Package className="h-5 w-5" style={{ color: "#0D9488" }} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-(--ink)">
                    {a.name}
                  </p>
                  <p className="truncate text-xs text-(--ink-soft)">
                    {propNames[a.propertyId] ?? "-"} · 🔧 {labelIn(en, fmtDate(txa, lastMaint[a.id]))}
                  </p>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </AppScaffold>
  );
}
