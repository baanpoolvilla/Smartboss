import { HrPage } from "@/modules/hr/components/hr-page";
import { SettingsSubnav } from "@/modules/hr/components/design-kit";
import { HR_PERMS } from "@/modules/hr/permissions";
import { wfFetch, type AuditEvent, type Paged } from "@/modules/hr/lib/api";
import {
  DataTable,
  EmptyState,
  StatusBadge,
  Td,
} from "@/modules/hr/components/ui";
import { formatDateTime } from "@/modules/hr/lib/labels";
import { getAreaTx } from "@/lib/area-tx/server";

export default async function HrAuditPage() {
  const tx = await getAreaTx("hr-page");
  return (
    <HrPage
      title={tx.raw("k49")}
      backHref="/hr/settings"
      permission={HR_PERMS.settingManage}
      load={async () => {
        const events = await wfFetch<Paged<AuditEvent>>("/audit-events");

        return (
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
          <SettingsSubnav active="/hr/settings/audit" />
          <div className="min-w-0 flex-1">
            {events.items.length === 0 ? (
              <EmptyState>{tx.raw("k50")}</EmptyState>
            ) : (
              <>
                <p className="mb-3 text-sm text-(--ink-soft)">{tx.raw("k51")}</p>

                <DataTable head={[tx.raw("k37"), tx.raw("k52"), tx.raw("k53"), tx.raw("k54"), tx.raw("k55")]}>
                  {events.items.map((event) => (
                    <tr key={event.id} className="hover:bg-(--bg-soft)">
                      <Td className="whitespace-nowrap text-xs">
                        {formatDateTime(event.occurred_at, tx.en)}
                      </Td>
                      <Td className="font-mono text-xs">{event.action}</Td>
                      <Td>{event.resource_type}</Td>
                      <Td className="font-mono text-xs text-(--ink-soft)">
                        {event.resource_id ? event.resource_id.slice(0, 8) : "—"}
                      </Td>
                      <Td>
                        <StatusBadge value={event.outcome} />
                      </Td>
                    </tr>
                  ))}
                </DataTable>
              </>
            )}
          </div>
          </div>
        );
      }}
    />
  );
}
