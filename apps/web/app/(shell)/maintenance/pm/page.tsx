import { redirect } from "next/navigation";
import { readData } from "@/lib/data-api/read";
import { ListChecks } from "lucide-react";
import { requireOrg } from "@smartboss/auth";
import { PmRulesNote } from "@/modules/maintenance/components/pm-rules-note";
import { PM_FREQUENCIES } from "@/modules/maintenance/lib/pm-schedule";
import { PmCalendar } from "@/modules/maintenance/components/pm-calendar";
import {
  AppScaffold,
  AppBarLink,
  Fab,
} from "@/modules/maintenance/components/app-scaffold";
import {
  deletePmAction,
  earlyRoundAction,
  scheduleNextAction,
  setPmFixedDatesAction,
  updatePmAction,
} from "./actions";
import { getTx } from "@/lib/i18n-server";

/** ประวัติรอบบนปฏิทิน PM ย้อนหลังราว 13 เดือน */
function historyStart(): Date {
  return new Date(Date.now() - 400 * 86_400_000);
}

function daysUntil(due: Date): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(due);
  d.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - today.getTime()) / 86_400_000);
}

export default async function PmListPage({
  searchParams,
}: {
  searchParams: Promise<{ propertyId?: string }>;
}) {
  const tx = await getTx("maint");
  const session = await requireOrg();
  const { propertyId } = await searchParams;
  const data = await readData("maintenance.pmList", { propertyId });
  if ("redirect" in data) redirect(data.redirect as string);
  const { canManage, rows, orgUsers, todayIso, isCaretaker, perf } = data as Exclude<typeof data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold
      title={tx.raw("m373")}
      width="max-w-none"
      actions={
        <AppBarLink
          href="/maintenance/equipment-overview"
          label={tx.raw("m374")}
        >
          <ListChecks className="h-5 w-5" />
        </AppBarLink>
      }
      fab={canManage ? <Fab href="/maintenance/pm/new" label={tx.raw("m375")} /> : null}
    >
      <PmRulesNote points={perf.rulePoints.pm_missed} leadDays={perf.pmLeadDays} className="mb-3" />
      <PmCalendar
        schedules={rows}
        canManage={canManage}
        todayIso={todayIso}
        selfIdForAssign={isCaretaker ? session.userId : null}
        scheduleNextAction={scheduleNextAction}
        deleteAction={deletePmAction}
        updateAction={updatePmAction}
        frequencyOptions={PM_FREQUENCIES.map((f) => ({
          value: f.value,
          label: f.label,
        }))}
        userOptions={orgUsers.map((u) => ({ id: u.id, label: u.name }))}
        earlyRoundAction={earlyRoundAction}
        lockDatesAction={setPmFixedDatesAction}
        windowDays={perf.pmLeadDays}
      />
    </AppScaffold>
  );
}
