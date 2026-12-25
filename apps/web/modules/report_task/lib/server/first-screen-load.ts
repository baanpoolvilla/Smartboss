import "server-only";

import { prisma } from "@smartboss/database";

import { currentReportFeed } from "@/modules/report_task/lib/db/feed-current";
import { listDirectory } from "@/modules/report_task/lib/db/employee-directory";
import { listDepartmentsWithOverlay } from "@/modules/report_task/lib/db/departments";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { buildFirstScreen } from "@/modules/report_task/lib/first-screen-build";
import type { FirstScreen } from "@/modules/report_task/lib/first-screen-types";
import type { GrantableSection } from "@/modules/report_task/store/settings-access-store";
import type { User } from "@/modules/report_task/types";

/** อ่านข้อมูลของจอแรก — บริษัทกับผู้ใช้มาจาก session เท่านั้น (เรียกผ่าน lib/data-api/calls.ts) */
export async function loadFirstScreen(s: { orgId: string; userId: string }, topicId: string, bare: boolean): Promise<FirstScreen | null> {
  const [me, { data }, employees, departments, grants] = await Promise.all([
    // บทบาทอ่านจากฐานข้อมูลเหมือนเลย์เอาต์ (reportTaskMe) — token เก่าต้องไม่ทำให้เห็นมากกว่าหน้าจอ
    prisma.user.findUniqueOrThrow({ where: { id: s.userId }, select: { roles: { select: { role: { select: { code: true } } } } } }),
    currentReportFeed(s.orgId),
    listDirectory(s.orgId),
    listDepartmentsWithOverlay(s.orgId),
    readStore<Record<string, GrantableSection[]>>(s.orgId, "settings-access"),
  ]);
  return buildFirstScreen({
    data,
    topicId,
    bare,
    userId: s.userId,
    users: employees as unknown as User[],
    departments,
    sessionOwnerId: me.roles.some((r) => r.role.code === "SUPER_ADMIN") ? s.userId : null,
    grants: grants.data ?? {},
  });
}
