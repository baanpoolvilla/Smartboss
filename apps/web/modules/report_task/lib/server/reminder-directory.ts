import "server-only";

import { listDirectory } from "@/modules/report_task/lib/db/employee-directory";
import { listDepartmentsWithOverlay } from "@/modules/report_task/lib/db/departments";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { listHolidayEvents, listLeaveEvents, listOvertimeEvents, listOutingEvents, orgHolidaysAreLeaveCredit } from "@/modules/report_task/lib/db/workforce-calendar";
import { thaiHolidayEvents } from "@/modules/report_task/data/thai-holidays";
import { buildDateExemptions, type DateExemptions } from "@/modules/report_task/lib/report-feed-exemptions";
import type { RoutineDayOffRule } from "@/modules/report_task/store/routine-dayoff-store";
import type { User } from "@/modules/report_task/types";

/** รายชื่อ + คนที่ได้หยุดของวันนี้ สำหรับเตือนส่งรีพอต — กติกายกเว้นชุดเดียวกับตัวหักคะแนน (report-penalty-sweep-run.ts) */
export async function loadReminderDirectory(orgId: string, today: string) {
  const [users, departments, leaves, holidays, { data: routine }, holidaysAreLeaveCredit, overtime, outings] = await Promise.all([
    listDirectory(orgId),
    listDepartmentsWithOverlay(orgId),
    listLeaveEvents(orgId, today, today),
    listHolidayEvents(orgId, today, today),
    readStore<{ pickedDates?: Record<string, string[]>; rules?: RoutineDayOffRule[]; ruleExceptions?: Record<string, string> }>(orgId, "routine-dayoff"),
    orgHolidaysAreLeaveCredit(orgId),
    listOvertimeEvents(orgId, today, today),
    listOutingEvents(orgId, today, today),
  ]);
  const known = new Set(holidays.map((h) => h.id));
  const exemptions: DateExemptions = buildDateExemptions(
    leaves,
    [...holidays, ...thaiHolidayEvents.filter((h) => !known.has(h.id))],
    { pickedDates: routine?.pickedDates ?? {}, rules: routine?.rules ?? [], ruleExceptions: routine?.ruleExceptions ?? {} },
    undefined,
    holidaysAreLeaveCredit,
    overtime,
    outings
  );
  return { directory: { users: users as unknown as User[], departments }, exemptions };
}
