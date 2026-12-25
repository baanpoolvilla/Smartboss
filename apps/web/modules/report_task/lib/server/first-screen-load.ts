import "server-only";

import { currentReportFeed } from "@/modules/report_task/lib/db/feed-current";
import { listDirectory } from "@/modules/report_task/lib/db/employee-directory";
import { listDepartmentsWithOverlay } from "@/modules/report_task/lib/db/departments";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { buildFirstScreen } from "@/modules/report_task/lib/first-screen-build";
import type { FirstScreen } from "@/modules/report_task/lib/first-screen-types";
import type { GrantableSection } from "@/modules/report_task/store/settings-access-store";
import type { User } from "@/modules/report_task/types";

/** อ่านข้อมูลของจอแรก — บริษัทกับผู้ใช้มาจาก session เท่านั้น (เรียกผ่าน lib/data-api/calls.ts) */
export async function loadFirstScreen(s: { orgId: string; userId: string; roles: string[] }, topicId: string): Promise<FirstScreen | null> {
  const [{ data }, employees, departments, grants] = await Promise.all([
    currentReportFeed(s.orgId),
    listDirectory(s.orgId),
    listDepartmentsWithOverlay(s.orgId),
    readStore<Record<string, GrantableSection[]>>(s.orgId, "settings-access"),
  ]);
  return buildFirstScreen({
    data,
    topicId,
    userId: s.userId,
    users: employees as unknown as User[],
    departments,
    sessionOwnerId: s.roles.includes("SUPER_ADMIN") ? s.userId : null,
    grants: grants.data ?? {},
  });
}
