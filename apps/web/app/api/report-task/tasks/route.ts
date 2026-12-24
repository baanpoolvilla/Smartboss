import type { NextRequest } from "next/server";
import { z } from "zod";
import { audit, hasPermission, requireOrg } from "@smartboss/auth";

import { clearTasks, writeTasks } from "@/modules/report_task/lib/db/task-repo";
import { readTasksJson } from "@/modules/report_task/lib/db/task-cache";
import { isOthersPersonalTask } from "@/modules/report_task/lib/personal-task";
import { listDirectory } from "@/modules/report_task/lib/db/employee-directory";
import { taskListSchema } from "@/modules/report_task/lib/db/task-schema";
import { REPORT_TASK_PERMS } from "@/modules/report_task/permissions";
import type { Task } from "@/modules/report_task/types";

/**
 * งานทั้งหมดของบริษัท — เขียนทั้งคอลเลกชันต่อครั้ง (write-through)
 *
 * ต่างจากต้นฉบับของ workspace ตรงที่เก็บลง Postgres แยกตามบริษัท ไม่ใช่ไฟล์
 * `data/tasks/tasks.json` ที่ทุกบริษัทใช้ร่วมกัน — orgId มาจาก session เท่านั้น
 *
 * ใช้ตารางเดียวกับ /store/{key} โดยจองคีย์ "tasks" ไว้ ต่างกันแค่ route นี้
 * ตรวจรูปร่างข้อมูลด้วย zod ก่อนเขียน (ต้นทางก็ทำ) ส่วน store อื่นยังไม่มี schema
 */
export const dynamic = "force-dynamic";

// กันไม่ให้ payload บวมเกินจริง (ไฟล์แนบ base64 คือตัวที่ทำให้บวมได้มากสุด)
const MAX_BODY_BYTES = 8 * 1024 * 1024;

// expectedVersion อยู่ใน body ไม่ใช่ If-Match header เพราะตอนปิดแท็บ
// client ส่งด้วย fetch(keepalive) ที่ตั้ง header เพิ่มไม่สะดวก
const putBodySchema = z.object({
  tasks: taskListSchema,
  expectedVersion: z.number().nullable(),
});

/**
 * Boss = "เจ้าของบริษัท" ของโมดูลนี้ (CEO/ADMIN/SUPER_ADMIN หรือคนที่ติ๊กไว้) — ตัวเดียวกับ isOwner ฝั่งหน้าจอ
 * เห็นงานส่วนตัวของทุกคน (ผู้ใช้ 10/11/2569 "บอสต้องเห็นงานส่วนตัวของทุกคน จะได้แพลนถูก")
 */
async function viewerIsBoss(orgId: string, userId: string): Promise<boolean> {
  const users = await listDirectory(orgId);
  return users.some((u) => u.id === userId && u.isOwner === true);
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function putTasks(request: NextRequest) {
  const session = await requireOrg();

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return Response.json({ error: "ข้อมูลใหญ่เกินไป" }, { status: 413 });
  }
  const parsed = putBodySchema.safeParse(safeJsonParse(raw));
  if (!parsed.success) {
    return Response.json(
      { error: "รูปแบบข้อมูลไม่ถูกต้อง", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const result = await writeTasks(
    session.orgId,
    // กติกาทำซ้ำ/แม่แบบรอบในสคีมาเป็น looseObject (ตรวจแค่โครง) — ชนิดเต็มอยู่ที่ Task
    parsed.data.tasks as Task[],
    parsed.data.expectedVersion,
    session.userId,
    // Boss ได้งานส่วนตัวของทุกคนไปแล้ว — แก้แล้วบันทึกกลับได้ ไม่ต้องกันไว้เป็น "งานที่เครื่องนี้ไม่มี"
    await viewerIsBoss(session.orgId, session.userId)
  );
  if (!result.ok) {
    return Response.json(
      { error: "ข้อมูลถูกแก้ไขโดยผู้ใช้อื่นแล้ว กรุณาโหลดใหม่", currentVersion: result.currentVersion },
      { status: 409 }
    );
  }
  return Response.json({ ok: true, count: parsed.data.tasks.length, version: result.version, codes: result.codes });
}

export async function GET() {
  const session = await requireOrg();
  const [{ version, bodyFor }, boss] = await Promise.all([readTasksJson(session.orgId), viewerIsBoss(session.orgId, session.userId)]);
  // งานส่วนตัวของคนอื่นไม่ส่งออกไปเลย (personal-task.ts) — ซ่อนแค่ในหน้าจอยังเปิด DevTools อ่านได้
  // ฝั่งบันทึก (writeTasks) รู้ว่าเครื่องนี้ไม่มีงานพวกนี้ จึงไม่ลบทิ้ง · Boss (เจ้าของบริษัท) ได้ครบทุกงาน (10/11/2569)
  const body = bodyFor((t) => boss || !isOthersPersonalTask(t, session.userId));
  // บริษัทที่ยังไม่เคยบันทึก = ยังไม่มีงาน — คืนอาร์เรย์ว่าง ไม่ใช่ข้อมูลตัวอย่าง
  // (ต้นฉบับ seed ข้อมูลสาธิตให้ ซึ่งใช้กับบริษัทลูกค้าจริงไม่ได้)
  return new Response(body, {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Data-Version": String(version) },
  });
}

export async function PUT(request: NextRequest) {
  return putTasks(request);
}

// fetch(keepalive) ตอนปิดแท็บส่งได้แต่ POST — ไม่มี alias นี้แล้วการแก้ไข
// ~500 มิลลิวินาทีสุดท้ายก่อนปิดแท็บจะหายเงียบ ๆ
export async function POST(request: NextRequest) {
  return putTasks(request);
}

/**
 * ล้างงานทั้งหมดของบริษัท — ทำลายล้าง กู้คืนไม่ได้ (deleteMany จริง ไม่ใช่ soft
 * delete) จำกัดไว้ที่คนตั้งค่าโมดูลได้เท่านั้น (report_task.setting.manage) —
 * เดิมมีแค่ requireOrg() แปลว่าสมาชิกคนไหนในบริษัทก็ล้างข้อมูลทั้งบอร์ดทิ้งได้
 * (เจอจาก route-permissions audit — เป็น caller เดียวของ endpoint นี้คือปุ่ม
 * "ล้างข้อมูลงานทั้งหมด" ใน sticker-manager-dialog.tsx ซึ่งซ่อนปุ่มใน UI ตาม
 * สิทธิ์ไม่ได้ช่วยอะไรเลยถ้า API เองไม่เช็ค)
 */
export async function DELETE(request: NextRequest) {
  const session = await requireOrg();
  if (!hasPermission(session, REPORT_TASK_PERMS.settingManage)) {
    return Response.json({ error: "ไม่มีสิทธิ์ล้างข้อมูลงานทั้งหมด" }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  // ไม่ echo ค่าที่ต้องส่งกลับไปในข้อความ error (defense in depth) — คนที่ควร
  // กดปุ่มนี้เห็นคำเตือนจาก dialog ยืนยันในหน้าเว็บอยู่แล้ว ไม่ต้องพึ่ง error นี้
  if (body?.confirm !== "RESET_ALL_DATA") {
    return Response.json({ error: "ต้องยืนยันก่อนล้างข้อมูลทั้งหมด" }, { status: 400 });
  }
  await clearTasks(session.orgId);
  await audit({
    userId: session.userId,
    action: "REPORT_TASK_DATA_RESET",
    targetId: session.orgId,
  });
  return Response.json({ ok: true, count: 0 });
}
