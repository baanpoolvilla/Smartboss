import { ceoTitle, listOutings, outingTableReady } from "@/lib/data-api/remote";
import { redirect } from "next/navigation";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { SettingsSubnav } from "@/modules/hr/components/design-kit";
import { DataTable, EmptyState, Pill, SectionCard, Td } from "@/modules/hr/components/ui";
import { HR_PERMS } from "@/modules/hr/permissions";
import { formatDate } from "@/modules/hr/lib/labels";
import { todayIso } from "@/modules/hr/lib/date";
import { OUTING_AUDIENCE_LABEL, canManageOutings } from "@/modules/hr/lib/outing-days";
import { deleteOutingAction } from "./actions";
import { OutingForm } from "./outing-form";
import { getTx } from "@/lib/i18n-server";

/**
 * วันหยุดพิเศษ ทั้งบริษัท — Boss / ผู้ดูแลระบบสูงสุดตั้งและลบได้ · HR (ตั้งค่าบุคคล) เปิดดูได้อย่างเดียว
 */
const AUDIENCE_EN: typeof OUTING_AUDIENCE_LABEL = { staff: "Staff only", worker: "Daily workers only", all: "Everyone (staff + workers)" };

export default async function OutingDaysPage() {
  const tx = await getTx("people.page");
  const session = await requireOrg();
  const canManage = canManageOutings(session);
  if (!canManage && !hasPermission(session, HR_PERMS.settingManage)) redirect("/");

  const [ready, outings, ceo] = await Promise.all([
    outingTableReady(session.orgId),
    listOutings(session.orgId),
    ceoTitle(session.orgId),
  ]);
  const today = todayIso();
  const range = (from: string, to: string) => (from === to ? formatDate(from, tx.en) : `${formatDate(from, tx.en)} – ${formatDate(to, tx.en)}`);
  const dayCount = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

  return (
    <AppScaffold title={tx.raw("k728")} backHref="/hr/settings" width="max-w-none">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
        <SettingsSubnav active="/hr/settings/outings" />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <SectionCard
            title={tx.raw("k729")}
            description={tx.raw("k730")}
          >
            {!ready ? (
              <p className="text-sm text-(--danger)">{tx.raw("k731")}</p>
            ) : canManage ? (
              <OutingForm defaultDate={today} />
            ) : (
              <p className="text-sm text-(--ink-soft)">{tx.raw("k732")}{ceo}{tx.raw("k733")}</p>
            )}
            <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-(--ink-soft)">
              <li>{tx.raw("k734")}</li>
              <li>{tx.raw("k735")}</li>
              <li>{tx.raw("k736")}</li>
              <li>{tx.raw("k737")}</li>
            </ul>
          </SectionCard>

          <SectionCard title={tx.raw("k738")}>
            {outings.length === 0 ? (
              <EmptyState>{tx.raw("k739")}</EmptyState>
            ) : (
              <DataTable head={canManage ? [tx.raw("k721"), tx.raw("k609"), tx.raw("k740"), tx.raw("k741"), tx.raw("k724")] : [tx.raw("k721"), tx.raw("k609"), tx.raw("k740"), tx.raw("k741")]}>
                {outings.map((o) => (
                  <tr key={o.id} className="hover:bg-(--bg-soft)">
                    <Td className="text-xs">
                      {range(o.startsOn, o.endsOn)}
                      <span className="ml-1 text-(--ink-soft)">({dayCount(o.startsOn, o.endsOn)}{tx.raw("k742")}</span>
                      {o.endsOn < today && <span className="ml-1 text-(--ink-soft)">{tx.raw("k743")}</span>}
                    </Td>
                    <Td className="font-medium">{o.name}</Td>
                    <Td>
                      <Pill tone="var(--tone-info)">{tx.en ? AUDIENCE_EN[o.appliesTo] : OUTING_AUDIENCE_LABEL[o.appliesTo]}</Pill>
                      {o.people !== null && (
                        <span className="ml-1 text-xs text-(--ink-soft)">{o.people}{tx.raw("k57")}</span>
                      )}
                    </Td>
                    <Td className="text-xs text-(--ink-soft)">{o.createdBy ?? "—"}</Td>
                    {canManage && (
                      <Td>
                        <form action={deleteOutingAction}>
                          <input type="hidden" name="id" value={o.id} />
                          <Button type="submit" size="sm" variant="danger">{tx.raw("k724")}</Button>
                        </form>
                      </Td>
                    )}
                  </tr>
                ))}
              </DataTable>
            )}
          </SectionCard>
        </div>
      </div>
    </AppScaffold>
  );
}
