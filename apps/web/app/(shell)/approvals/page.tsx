import { requireOrg } from "@smartboss/auth";

import { LauncherPage } from "@/components/shell/launcher-page";
import { callData } from "@/lib/data-api/call";
import { readData } from "@/lib/data-api/read";
import { ApprovalsList } from "@/modules/approvals/components/approvals-list";
import { TaskDueHost } from "@/modules/approvals/components/task-due-host";
import type { User } from "@/modules/report_task/types";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const tx = await getAreaTx("office-ui");
  const session = await requireOrg();
  const { groups } = await readData("approvals.list");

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
      <ApprovalsList groups={groups} />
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
