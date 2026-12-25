import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { AUDIT_ACTION_LABELS } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { AppScaffold } from "@/components/module/app-scaffold";
import { EmptyState, Pill } from "@/modules/admin/components/ui";
import { getTx } from "@/lib/i18n-server";

/** สีตามความสำคัญของเหตุการณ์ — เรื่องความปลอดภัยให้เด่นกว่าเรื่องทั่วไป */
function actionColor(action: string): string {
  if (action.includes("FAILED") || action.includes("LOCKED") || action.includes("REUSE"))
    return "#DC2626";
  if (action.includes("DELETED")) return "#EA580C";
  if (action.includes("CREATED")) return "#16A34A";
  if (action.includes("PERMISSION") || action.includes("ROLE")) return "#8B5CF6";
  return "#3B82F6";
}

export default async function AdminAuditPage() {
  const tx = await getTx("people.page");
  const _data = await readData("admin.audit", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { logs } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold title={tx.raw("k827")} width="max-w-none">
      <p className="mb-3 text-sm text-(--ink-soft)">{tx.raw("k828")}{logs.length}{tx.raw("k829")}</p>

      {logs.length === 0 ? (
        <EmptyState>{tx.raw("k830")}</EmptyState>
      ) : (
        <div className="flex flex-col gap-1.5">
          {logs.map((l) => (
            <Card key={l.id} className="flex items-center gap-3 p-3">
              <Pill color={actionColor(l.action)}>
                {AUDIT_ACTION_LABELS[l.action] ?? l.action}
              </Pill>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-(--ink)">{l.userName}</p>
                {l.ip && (
                  <p className="truncate font-mono text-[11px] text-(--ink-soft)">
                    {l.ip}
                  </p>
                )}
              </div>
              <span className="shrink-0 text-[11px] text-(--ink-soft)">
                {new Intl.DateTimeFormat(tx.en ? "en-GB" : "th-TH", {
                  dateStyle: "short",
                  timeStyle: "short",
                }).format(l.createdAt)}
              </span>
            </Card>
          ))}
        </div>
      )}
    </AppScaffold>
  );
}
