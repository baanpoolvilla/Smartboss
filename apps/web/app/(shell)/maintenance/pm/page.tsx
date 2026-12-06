import { readChecklistTemplate } from "@/modules/maintenance/lib/work-order-checklist";
import { redirect } from "next/navigation";
import { ListChecks } from "lucide-react";
import { requireOrg, hasPermission, canViewAll } from "@smartboss/auth";
import { loadPerformanceSettings } from "@/lib/performance";
import { PmRulesNote } from "@/modules/maintenance/components/pm-rules-note";
import { prisma } from "@smartboss/database";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { listPmSchedules } from "@/modules/maintenance/data/pm";
import {
  listProperties,
  propertyCategoryMap,
} from "@/modules/maintenance/data/properties";
import { listAssets } from "@/modules/maintenance/data/assets";
import { listOrgUsers, userNameMap } from "@/modules/maintenance/data/users";
import { fmtThaiDate, fmtThaiDateTime, toDateInput } from "@/modules/maintenance/lib/format";
import { canEditDueDate } from "@/modules/maintenance/lib/due-request-access";
import { pmIdsWithHiddenOpenRounds } from "@/modules/maintenance/data/pm-hidden-rounds";
import {
  freqLabel,
  pmMode,
  PM_FREQUENCIES,
} from "@/modules/maintenance/lib/pm-schedule";
import {
  PmCalendar,
  type PmRow,
} from "@/modules/maintenance/components/pm-calendar";
import { isoOf, type PmHistoryRound } from "@/modules/maintenance/lib/pm-calendar";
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
import { earlyRoundOptions, loadRoundOrg } from "@/modules/maintenance/data/pm-rounds";
import { pmUsesRounds, roundDueAt, ymd } from "@/modules/maintenance/lib/pm-rounds";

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
  const session = await requireOrg();
  if (!hasPermission(session, MAINT_PERMS.pmView)) redirect("/");
  const orgId = session.orgId;
  const canManage = hasPermission(session, MAINT_PERMS.pmManage);
  const { propertyId } = await searchParams;

  const [schedules, properties, assets, propCats] = await Promise.all([
    listPmSchedules(orgId, { propertyId }),
    listProperties(orgId),
    listAssets(orgId),
    propertyCategoryMap(orgId),
  ]);

  const propNames: Record<string, string> = Object.fromEntries(
    properties.map((p) => [p.id, p.name])
  );
  const assetNames: Record<string, string> = Object.fromEntries(
    assets.map((a) => [a.id, a.name])
  );
  const names = await userNameMap(orgId, [
    ...schedules.map((s) => s.assignedTo),
    ...schedules.map((s) => s.createdBy),
  ]);

  // PM ที่มีใบงานค้างอยู่ (open/in_progress) — ใช้แยกสถานะ "เปิดใบงานแล้ว"
  // เก็บ id ของใบงานไว้ด้วย ไม่ใช่แค่ว่า "มี" — ใบที่ค้างคือสิ่งที่บล็อกไม่ให้
  // PM ออกรอบใหม่ คนอ่านการ์ดจึงต้องกดไปหามันเจอ ไม่ใช่ไปไล่หาเองในบอร์ดใบงาน
  const pendingWos = await prisma.workOrder.findMany({
    where: { orgId, status: { in: ["open", "in_progress"] } },
    select: { id: true, pmScheduleId: true, pmScheduleIds: true, pmRoundDate: true },
    orderBy: { createdAt: "desc" },
  });
  const pending = new Map<string, string>();
  for (const w of pendingWos) {
    if (w.pmScheduleId) pending.set(w.pmScheduleId, w.id);
    for (const id of w.pmScheduleIds) pending.set(id, w.id);
  }

  // ประวัติรอบบนปฏิทิน (ผู้ใช้ 24/11/2569): ใบ PM ย้อนหลัง 13 เดือน + ใบที่ยังเปิดอยู่ทุกใบ → วางลงวันของรอบ
  // (pmRoundDate · ใบแบบเดิมที่ไม่มีวันรอบใช้วันกำหนดส่ง) — เดิมปฏิทินวางแค่ nextDueDate รอบที่เปิดใบแล้วเลยหาย
  const scheduleIds = schedules.map((s) => s.id);
  const historyFrom = historyStart();
  const historyWos = scheduleIds.length
    ? await prisma.workOrder.findMany({
        where: {
          orgId,
          status: { not: "cancelled" },
          AND: [
            { OR: [{ pmScheduleId: { in: scheduleIds } }, { pmScheduleIds: { hasSome: scheduleIds } }] },
            { OR: [{ status: { in: ["open", "in_progress"] } }, { pmRoundDate: { gte: historyFrom } }, { dueDate: { gte: historyFrom } }] },
          ],
        },
        select: { id: true, status: true, pmScheduleId: true, pmScheduleIds: true, pmRoundDate: true, dueDate: true, createdAt: true },
      })
    : [];
  const historyBy = new Map<string, PmHistoryRound[]>();
  for (const w of historyWos) {
    const when = w.pmRoundDate ?? w.dueDate ?? w.createdAt;
    // pmRoundDate = @db.Date (เที่ยงคืน UTC) ตัดตรง ๆ · วันกำหนด/วันสร้างเป็นเวลาจริง → วันตามเวลาไทย
    const iso = w.pmRoundDate ? w.pmRoundDate.toISOString().slice(0, 10) : new Date(when.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
    const round: PmHistoryRound = { iso, kind: w.status === "completed" ? "done" : "open", workOrderId: w.id };
    for (const id of new Set([w.pmScheduleId, ...w.pmScheduleIds].filter((x): x is string => !!x))) {
      const list = historyBy.get(id);
      if (list) list.push(round);
      else historyBy.set(id, [round]);
    }
  }

  // แผนที่มีใบรอบซึ่งคนนี้มองไม่เห็น — แก้วันไม่ได้ (updatePmAction) ล็อกช่องพร้อมบอกเหตุผลก่อนกดบันทึก
  const hiddenRoundPms = await pmIdsWithHiddenOpenRounds(session, schedules.map((s) => s.id));

  // ทำรอบล่วงหน้า — เฉพาะแผนที่คนนี้ตั้งเอง และเดินแบบนับรอบ (ผู้ใช้ 10/11/2569 "ต้องเป็นคนตั้ง PM")
  const roundOrg = await loadRoundOrg(orgId);
  const earlyBy = new Map<string, { value: string; label: string; dueLabel: string }[]>();
  for (const s of schedules) {
    if (s.createdBy !== session.userId || !s.isActive || s.awaitingSchedule || !pmUsesRounds(roundOrg, s)) continue;
    const opts = await earlyRoundOptions(orgId, s);
    earlyBy.set(
      s.id,
      opts.map((d) => ({ value: ymd(d), label: fmtThaiDate(d), dueLabel: fmtThaiDate(roundDueAt(d, roundOrg!.pmLeadDays)) })),
    );
  }

  const rows: PmRow[] = schedules.map((s) => ({
    id: s.id,
    title: s.title,
    description: s.description,
    propertyId: s.propertyId,
    propertyName: propNames[s.propertyId] ?? "",
    categoryName: propCats[s.propertyId] ?? null,
    assetId: s.assetId,
    assetName: s.assetId ? (assetNames[s.assetId] ?? null) : null,
    frequencyLabel: freqLabel(s.frequency),
    frequency: s.frequency,
    anchorInput: s.anchorDate ? toDateInput(s.anchorDate) : null,
    history: historyBy.get(s.id) ?? [],
    mode: pmMode(s),
    roundsDone: s.roundsDone,
    totalRounds: s.totalRounds,
    roundsPerYear: s.roundsPerYear,
    fixedDates: s.fixedDates,
    awaitingSchedule: s.awaitingSchedule,
    daysUntilDue: daysUntil(s.nextDueDate),
    nextDueLabel: fmtThaiDate(s.nextDueDate),
    nextDueInput: toDateInput(s.nextDueDate),
    createdAtLabel: fmtThaiDateTime(s.createdAt),
    createdByName: s.createdBy ? (names[s.createdBy] ?? null) : null,
    assignedTo: s.assignedTo,
    assignedToName: s.assignedTo ? (names[s.assignedTo] ?? null) : null,
    groupMemberIds: s.groupMemberIds,
    completionRule: s.completionRule,
    checklist: readChecklistTemplate(s.checklist),
    requiresExpense: s.requiresExpense,
    hasPendingWorkOrder: pending.has(s.id),
    pendingWorkOrderId: pending.get(s.id) ?? null,
    firstOpenRoundInput: (() => {
      const first = pendingWos
        .filter((w) => w.pmRoundDate && w.pmScheduleId === s.id)
        .sort((a, b) => a.pmRoundDate!.getTime() - b.pmRoundDate!.getTime())[0];
      return first ? toDateInput(first.pmRoundDate!) : null;
    })(),
    canMoveRounds: canEditDueDate({ userId: session.userId, viewAll: canViewAll(session) || hasPermission(session, MAINT_PERMS.pmMoveRounds) }, { createdBy: s.createdBy }) && !hiddenRoundPms.has(s.id),
    roundsHidden: hiddenRoundPms.has(s.id),
    earlyRounds: earlyBy.get(s.id) ?? [],
    roundMode: pmUsesRounds(roundOrg, s),
    openRoundLabels: pendingWos
      .filter((w) => w.pmRoundDate && (w.pmScheduleId === s.id || w.pmScheduleIds.includes(s.id)))
      .sort((a, b) => a.pmRoundDate!.getTime() - b.pmRoundDate!.getTime())
      .map((w) => fmtThaiDate(w.pmRoundDate)),
  }));

  // รายชื่อสำหรับกล่องแก้ไข PM (เปลี่ยนผู้รับผิดชอบ)
  const orgUsers = await listOrgUsers(orgId);

  /**
   * "วันนี้" คิดจากฝั่ง server เพื่อให้ปฏิทินไฮไลต์วันเดียวกับที่ daysUntilDue ใช้คิด
   * ถ้าปล่อยให้ client เรียก new Date() เอง จะได้คนละวันตอน hydrate และช่อง
   * "วันนี้" อาจไม่ตรงกับป้าย "ครบกำหนดวันนี้" บนการ์ด
   */
  const nowLocal = new Date();
  const todayIso = isoOf(
    nowLocal.getFullYear(),
    nowLocal.getMonth(),
    nowLocal.getDate()
  );

  // ผู้ดูแลบ้าน (จัดการ PM ได้แต่แก้ข้อมูลบ้านไม่ได้) มอบงานให้ตัวเองอัตโนมัติ
  const isCaretaker =
    canManage && !hasPermission(session, MAINT_PERMS.propertyManage);

  const perf = await loadPerformanceSettings(session.orgId);

  return (
    <AppScaffold
      title="ปฏิทิน PM"
      width="max-w-none"
      actions={
        <AppBarLink
          href="/maintenance/equipment-overview"
          label="สรุปอุปกรณ์ทุกหลัง"
        >
          <ListChecks className="h-5 w-5" />
        </AppBarLink>
      }
      fab={canManage ? <Fab href="/maintenance/pm/new" label="เพิ่ม PM" /> : null}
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
