import { ceoTitle } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import {
  PM_FREQUENCIES,
  roundsPerYearOptions,
} from "@/modules/maintenance/lib/pm-schedule";
import { ROLE_LABEL_TH } from "@/modules/maintenance/lib/roles";
import { PmForm } from "@/modules/maintenance/components/pm-form";
import { createPmAction } from "../actions";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { getTx } from "@/lib/i18n-server";
import { labelIn } from "@/modules/maintenance/lib/label-en";

export default async function NewPmPage({
  searchParams,
}: {
  searchParams: Promise<{ propertyId?: string; assetId?: string }>;
}) {
  const tx = await getTx("maint");
  const en = tx.raw("lang") === "en";

  const sp = await searchParams;  const [ceo, _data] = await Promise.all([ceoTitle(), readData("maintenance.pmNew", {  })]);
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { properties, assets, users, perf, propNames } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold title={tx.raw("m376")} width="max-w-none" backHref="/maintenance/pm">
      <PmForm
        action={createPmAction}
        properties={properties.filter((p) => !p.archivedAt).map((p) => ({ id: p.id, label: p.name }))}
        assets={assets.map((a) => ({
          id: a.id,
          name: a.name,
          propertyId: a.propertyId,
          propertyName: propNames[a.propertyId] ?? "",
        }))}
        users={users.map((u) => ({
          id: u.id,
          label: u.name,
          sub: labelIn(en, ROLE_LABEL_TH(u.roleCodes, ceo)),
        }))}
        frequencies={PM_FREQUENCIES.map((f) => ({
          value: f.value,
          label: f.label,
        }))}
        roundOptions={Object.fromEntries(
          PM_FREQUENCIES.map((f) => [f.value, roundsPerYearOptions(f.value)])
        )}
        defaultPropertyId={sp.propertyId}
        defaultAssetId={sp.assetId}
        leadDays={perf.pmLeadDays}
        missedPoints={perf.rulePoints.pm_missed}
      />
    </AppScaffold>
  );
}
