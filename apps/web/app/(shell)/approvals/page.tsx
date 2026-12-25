import { requireOrg } from "@smartboss/auth";

import { LauncherPage } from "@/components/shell/launcher-page";
import { callData } from "@/lib/data-api/call";
import { readData } from "@/lib/data-api/read";
import { ApprovalRow } from "@/modules/approvals/components/approval-row";
import { TaskDueHost } from "@/modules/approvals/components/task-due-host";
import { TaskDueRow } from "@/modules/approvals/components/task-due-row";
import type { User } from "@/modules/report_task/types";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const tx = await getAreaTx("office-ui");
  const session = await requireOrg();
  const { groups } = await readData("approvals.list");
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  // ปุ่มคำขอเลื่อนกำหนดส่งงานต้องมีตัวตนของโมดูลงาน (แบบเดียวกับ report-task/layout.tsx)
  let taskDueUser: User | null = null;
  if (groups.some((g) => g.items.some((i) => i.taskDue))) {
    const me = await callData("reportTaskMe");
    taskDueUser = {
      id: me.id,
      name: me.name,
      email: me.email,
      ...(me.roles.some((r) => r.role.code === "SUPER_ADMIN") ? { isOwner: true } : {}),
      avatar: me.name.trim().slice(0, 2),
      role: me.roles[0]?.role.name ?? "พนักงาน",
      departmentId: "",
    };
  }

  const content = (
    <LauncherPage title={tx.raw("k145")} width="max-w-3xl">
      <div className="flex flex-col gap-6">
        {groups.length === 0 && <p className="rounded-2xl border border-(--line) bg-(--bg) p-6 text-sm text-(--ink-soft)">{tx.raw("k146")}</p>}
        {total > 0 && <p className="text-sm text-(--ink-soft)">{tx.raw("k147")}{total}{tx.raw("k148")}</p>}
        {groups.map((g) => (
          <section key={g.key} className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold text-(--ink)">
              {g.label}
              {!g.failed && ` (${g.items.length})`}
            </h2>
            {g.failed ? (
              <p className="rounded-2xl border border-red-200 bg-(--bg) p-4 text-sm text-red-600">{tx.raw("k149")}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {g.items.map((item) =>
                  item.taskDue ? (
                    <TaskDueRow key={item.id} item={{ ...item, taskDue: item.taskDue }} />
                  ) : (
                    <ApprovalRow key={item.id} item={item} />
                  ),
                )}
              </ul>
            )}
          </section>
        ))}
      </div>
    </LauncherPage>
  );

  return taskDueUser ? (
    <TaskDueHost currentUser={taskDueUser} draftScope={`${session.orgId}:${session.userId}`}>
      {content}
    </TaskDueHost>
  ) : (
    content
  );
}
