import { NextResponse } from "next/server";
import { getSession, hasPermission, type OrgSession } from "@smartboss/auth";
import { logErrorRef } from "@/lib/error-ref";
import { listDirectory } from "@/modules/report_task/lib/db/employee-directory";
import { listMaintenanceBoardItems } from "@/modules/report_task/lib/db/maintenance-board";
import { readTasksCached } from "@/modules/report_task/lib/db/task-cache";
import { REPORT_TASK_PERMS } from "@/modules/report_task/permissions";
import { todayIso } from "@/modules/hr/lib/date";
import { canTick, closeState, myPartState } from "./options";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface MiniTask {
  id: string;
  code: string;
  title: string;
  detail: string;
  status: string;
  /** YYYY-MM-DD · null = ไม่มีกำหนด */
  due: string | null;
  dueTime: string | null;
  overdue: boolean;
  /** คนสั่งงาน หรือบ้านของใบงาน */
  from: string;
  /** งานกลุ่ม: ส่วนของฉันเสร็จแล้ว รอคนอื่น */
  myPartDone: boolean;
  checklist: { id: string; text: string; done: boolean; canTick: boolean }[];
  /** ปุ่มที่กดได้จาก Mini App (เฉพาะงาน · ใบงานซ่อมไม่มี = เปิดหน้าเว็บ) */
  act?: { start: boolean; part: boolean | null; close: ReturnType<typeof closeState> };
  link: string;
}

/**
 * งานของฉันที่ยังไม่เสร็จ (งาน + ใบงานซ่อม) สำหรับ Mini App
 * กดเดินงานได้ที่ ./act (ใช้กติกาของ task-store ตัวเดียวกับหน้าเว็บ) · ใบงานซ่อมยังเปิดหน้าเว็บ
 */
export async function GET() {
  const session = await getSession();
  if (!session?.orgId) return NextResponse.json({ error: "ไม่ได้เข้าสู่ระบบ" }, { status: 401 });
  if (!hasPermission(session, REPORT_TASK_PERMS.taskView)) return NextResponse.json({ canView: false, items: [] });

  const { orgId, userId } = session;
  const today = todayIso();
  try {
    const [{ tasks }, people, orders] = await Promise.all([
      readTasksCached(orgId),
      listDirectory(orgId),
      listMaintenanceBoardItems(session as OrgSession),
    ]);
    const nameOf = new Map(people.map((p) => [p.id, p.name]));

    const mine: MiniTask[] = tasks
      .filter((t) => t.status !== "done" && t.assigneeIds.includes(userId))
      .map((t) => {
        const due = (t.assigneeDueDates?.[userId] ?? t.dueDate)?.slice(0, 10) || null;
        const myPartDone = !!t.completedAssigneeIds?.includes(userId);
        return {
          id: t.id,
          code: t.code ?? "",
          title: t.title,
          detail: (t.description ?? "").slice(0, 300),
          status: myPartDone ? "ส่วนของฉันเสร็จแล้ว" : t.status === "in_progress" ? "กำลังทำ" : "รอทำ",
          due,
          dueTime: t.dueTime ?? null,
          overdue: !myPartDone && due !== null && due < today,
          from: t.assignedById === userId ? "" : (nameOf.get(t.assignedById) ?? ""),
          myPartDone,
          checklist: (t.checklist ?? [])
            .filter((c) => !c.ownerId || c.ownerId === userId)
            .map((c) => ({ id: c.id, text: c.text, done: c.done, canTick: canTick(tasks, t, c, userId) })),
          act: { start: t.status === "todo" && !myPartDone, part: myPartState(t, userId), close: closeState(t) },
          link: `/report-task/tasks?task=${encodeURIComponent(t.id)}`,
        };
      });

    const workOrders: MiniTask[] = orders
      .filter(
        (o) =>
          o.kind === "wo" &&
          (o.column === "todo" || o.column === "in_progress"
            ? o.assigneeId === userId || !!o.groupMemberIds?.includes(userId) || (!!o.expensePending && o.responsibleId === userId)
            : !!o.expensePending && o.responsibleId === userId),
      )
      .map((o) => ({
        id: o.id,
        code: o.code,
        title: o.title,
        detail: "",
        status: o.statusLabel,
        due: o.dueDate ? bangkokDay(o.dueDate) : null,
        dueTime: null,
        overdue: o.overdue,
        from: o.place ?? "",
        myPartDone: false,
        checklist: [],
        link: o.href,
      }));

    const items = [...mine, ...workOrders].sort(
      (a, b) => Number(a.myPartDone) - Number(b.myPartDone) || (a.due ?? "9999").localeCompare(b.due ?? "9999"),
    );
    return NextResponse.json({ canView: true, items });
  } catch (error) {
    return NextResponse.json({ error: `โหลดงานไม่สำเร็จ (รหัส ${logErrorRef("m/tasks GET", error)})` }, { status: 500 });
  }
}

const bangkokDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
