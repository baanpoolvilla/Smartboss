import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@smartboss/auth";
import { logErrorRef } from "@/lib/error-ref";
import { getNotificationPrefs } from "@/lib/notification-prefs";
import { listNotifications, markAllRead, markRead } from "@/modules/maintenance/data/notify";
import { isRoomPost, maintenanceHrefFor, taskIdFromLink } from "@/modules/notifications/derive";
import { isNotificationVisible, topicForCoreType, topicForReportNotification } from "@/modules/notifications/prefs";
import { writeOwnNotifications } from "@/modules/report_task/lib/db/org-store";
import { readStorePayload } from "@/modules/report_task/lib/db/store-read";
import { readTasksCached } from "@/modules/report_task/lib/db/task-cache";
import { isWithdrawnDueRequestNotification } from "@/modules/report_task/lib/withdrawn-due-request-notif";
import type { AppNotification } from "@/modules/report_task/store/notification-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX = 50;

const bodySchema = z.union([z.object({ all: z.literal(true) }), z.object({ id: z.string().regex(/^(rt|mt):.+/).max(300) })]);

/** แถวแจ้งเตือนงาน/รีพอตของฉันที่เก็บอยู่จริง (readStorePayload กรองเหลือของเจ้าของให้แล้ว) */
async function ownRows(orgId: string, userId: string): Promise<AppNotification[]> {
  const { payload } = await readStorePayload(orgId, userId, "notifications");
  return Array.isArray(payload) ? (payload as AppNotification[]).filter((n) => n.userId === userId) : [];
}

/** ลิงก์ในแจ้งเตือนมาจากเครื่องของคนที่สร้าง — ให้เปิดเฉพาะหน้าในเว็บนี้ */
const ownPage = (link: string | undefined) => (link && /^\/(?![/\\])/.test(link) ? link : null);

/** แจ้งเตือนของฉันจากสองที่เก็บ รวมเป็นรายการเดียว — ตัวกรองชุดเดียวกับกระดิ่งบนเว็บ (use-unified-notifications.ts) */
export async function GET() {
  const session = await getSession();
  if (!session?.orgId) return NextResponse.json({ error: "ไม่ได้เข้าสู่ระบบ" }, { status: 401 });
  const { orgId, userId } = session;
  try {
    const [core, own, { tasks }, prefs] = await Promise.all([
      listNotifications(userId),
      ownRows(orgId, userId),
      readTasksCached(orgId),
      getNotificationPrefs(orgId, userId),
    ]);
    const taskById = new Map(tasks.map((t) => [t.id, t]));

    const fromReport = own
      .filter((n) => {
        if (isRoomPost(n)) return false;
        const taskId = n.taskId ?? taskIdFromLink(n.link);
        if (taskId && !taskById.has(taskId)) return false;
        const task = n.taskId ? taskById.get(n.taskId) : undefined;
        if (task && isWithdrawnDueRequestNotification(n, task.dueDateRequests)) return false;
        return isNotificationVisible(prefs, topicForReportNotification(n), n.createdAt);
      })
      .map((n) => ({ id: `rt:${n.id}`, title: n.message, body: n.topicName ?? "", createdAt: n.createdAt, read: !!n.read, link: ownPage(n.link) }));

    const fromCore = core
      .map((n) => ({ ...n, createdAt: n.createdAt.toISOString() }))
      .filter((n) => isNotificationVisible(prefs, topicForCoreType(n.type, n.title), n.createdAt))
      .map((n) => ({
        id: `mt:${n.id}`,
        title: n.title,
        body: n.body ?? "",
        createdAt: n.createdAt,
        read: n.readAt !== null,
        link: maintenanceHrefFor(n.type, n.referenceId),
      }));

    const all = [...fromReport, ...fromCore].sort((a, b) => Number(a.read) - Number(b.read) || b.createdAt.localeCompare(a.createdAt));
    return NextResponse.json({ items: all.slice(0, MAX), unread: all.filter((n) => !n.read).length });
  } catch (error) {
    return NextResponse.json({ error: `โหลดแจ้งเตือนไม่สำเร็จ (รหัส ${logErrorRef("m/notifications GET", error)})` }, { status: 500 });
  }
}

/** ทำเครื่องหมายว่าอ่านแล้ว — `{ id }` ทีละเรื่อง หรือ `{ all: true }` · เขียนจากแถวที่เซิร์ฟเวอร์เก็บอยู่ ไม่รับเนื้อหาจากเครื่อง */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.orgId) return NextResponse.json({ error: "ไม่ได้เข้าสู่ระบบ" }, { status: 401 });
  const { orgId, userId } = session;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });

  try {
    const id = "id" in parsed.data ? parsed.data.id : null;
    if (id?.startsWith("mt:")) {
      await markRead(userId, id.slice(3));
      return NextResponse.json({ ok: true });
    }
    if (!id) await markAllRead(userId);
    const unread = (await ownRows(orgId, userId)).filter((n) => !n.read && (!id || n.id === id.slice(3)));
    if (unread.length > 0) {
      const saved = await writeOwnNotifications(orgId, userId, unread.map((n) => ({ ...n, read: true })), null);
      if (!saved.ok) return NextResponse.json({ error: "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง" }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: `บันทึกไม่สำเร็จ (รหัส ${logErrorRef("m/notifications POST", error)})` }, { status: 500 });
  }
}
