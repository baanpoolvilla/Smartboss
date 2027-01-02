import { notFound, redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";
import { readData } from "@/lib/data-api/read";
import { AppScaffold } from "@/components/module/app-scaffold";
import { canActOnTickets } from "@/modules/admin/support-org";
import { classifyIssueSource } from "@/modules/admin/issue-source";
import { moduleRegistry } from "@/module-registry";
import { IssueTicketDetailClient } from "@/modules/admin/components/issue-reports/issue-ticket-detail-client";
import { MarkReadOnView } from "@/modules/notifications/mark-read-on-view";
import { getAreaTx } from "@/lib/area-tx/server";
import { TicketErrors } from "@/modules/provider/ticket-errors";

export const dynamic = "force-dynamic";

/**
 * Cross-org ticket detail — the one place a Super Admin actually works a
 * ticket (reply, claim, change status/priority/assignee) now that the
 * per-org "issue desk" is retired everywhere else. Reads straight from the
 * target org's own raw store row (no session/org boundary to cross around —
 * requireIssueConsoleAccess() is the gate, same as the list page). Super Admin and
 * the IT/ฝ่ายพัฒนาระบบ of our own company (ISSUE_SUPPORT_ORG) work any ticket;
 * CEO/ADMIN of our company can read any ticket but not work it (readOnly).
 */
export default async function AdminIssueTicketDetailPage({
  params,
}: {
  params: Promise<{ orgId: string; id: string }>;
}) {
  const tx = await getAreaTx("office-page");
  const session = await requireOrg();
  const { orgId, id } = await params;
  const data = await readData("admin.issueDetail", { orgId, id });
  if ("redirect" in data) redirect(data.redirect);
  if ("notFound" in data) notFound();
  const { access, org, ticket, userMap, assignees } = data as Exclude<typeof data, { redirect: unknown } | { notFound: unknown }>;

  // แจ้งมาจากโมดูล › เมนูไหน + (ถ้าเป็นหน้ารายการเดี่ยวของบริษัทที่ผู้ดูสังกัดอยู่) ลิงก์เปิดหน้านั้น
  // — ข้อมูลบริษัทอื่นเปิดจากบัญชีนี้ไม่ได้อยู่แล้ว จึงไม่ให้ลิงก์
  const source = classifyIssueSource(
    ticket.context.pageUrl,
    moduleRegistry.map((m) => ({
      id: m.id,
      name: m.name,
      color: m.color,
      icon: m.icon,
      basePath: m.basePath,
      menus: m.menus.filter((menu) => !menu.parent).map((menu) => ({ label: menu.label, path: menu.path })),
    }))
  );
  const sourceLabel = source.menuLabel ? `${source.moduleName} › ${source.menuLabel}` : source.moduleName;
  const pageLink = orgId === session.orgId ? source.recordPath : null;

  return (
    <AppScaffold title={tx("k1", { p0: String(ticket.code) })} width="max-w-none" backHref="/admin/issue-reports">
      <MarkReadOnView referenceId={`${orgId}:${id}`} />
      <IssueTicketDetailClient
        orgId={orgId}
        orgName={org.name}
        ticket={ticket}
        userMap={userMap}
        assignees={assignees}
        currentUserId={session.userId}
        readOnly={!canActOnTickets(access)}
        sourceLabel={sourceLabel}
        pageLink={pageLink}
      />
      {canActOnTickets(access) && <TicketErrors orgId={orgId} userId={ticket.reporterId} at={ticket.context?.occurredAt || ticket.createdAt} en={tx.en} />}
    </AppScaffold>
  );
}
