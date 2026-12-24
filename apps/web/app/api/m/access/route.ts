import { NextResponse } from "next/server";
import { getSession, hasPermission } from "@smartboss/auth";
import { isWorkerUser } from "@/lib/worker-role";
import { REPORT_TASK_PERMS } from "@/modules/report_task/permissions";
import { REQ_PERMS } from "@/modules/requests/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** แท็บไหนมีของให้คนนี้ — ใช้ซ่อนแท็บเท่านั้น สิทธิ์จริงตรวจที่แต่ละเส้นเอง */
export async function GET() {
  const session = await getSession();
  if (!session?.orgId) return NextResponse.json({ error: "ไม่ได้เข้าสู่ระบบ" }, { status: 401 });
  const worker = await isWorkerUser(session.userId);
  return NextResponse.json({
    work: hasPermission(session, REPORT_TASK_PERMS.taskView) || hasPermission(session, REPORT_TASK_PERMS.reportView),
    requests: !worker || hasPermission(session, REQ_PERMS.access),
  });
}
