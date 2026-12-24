import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@smartboss/auth";
import { submitLeaveAction } from "@/app/(shell)/hr/actions";
import { logErrorRef } from "@/lib/error-ref";
import { isWorkerUser } from "@/lib/worker-role";
import { wfFetch, WorkforceError, WorkforceUnavailableError, type Me } from "@/modules/hr/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const isRealDay = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
};

const bodySchema = z.object({
  leaveTypeId: z.string().min(1).max(64),
  days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDay)).min(1).max(31),
  reason: z.string().trim().max(500).default(""),
});

/**
 * ยื่นวันหยุด/วันลาของตัวเองจาก Mini App — กติกาทั้งหมดอยู่ที่ submitLeaveAction ตัวเดียวกับเว็บ
 * ⚠ employment_id มาจาก `/me` เท่านั้น ห้ามรับจาก body ไม่งั้นลงวันหยุดแทนคนอื่นได้
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.orgId) return NextResponse.json({ error: "ไม่ได้เข้าสู่ระบบ" }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "เลือกประเภทและวันที่ก่อน" }, { status: 400 });
  const days = [...new Set(parsed.data.days)].sort();

  try {
    if (await isWorkerUser(session.userId)) {
      return NextResponse.json({ error: "วันหยุดของคนงาน ผู้ดูแลเป็นคนลงให้" }, { status: 403 });
    }
    const me = await wfFetch<Me>("/me");
    if (!me.employment_id) {
      return NextResponse.json({ error: "บัญชีนี้ยังไม่ผูกกับทะเบียนพนักงาน แจ้งฝ่ายบุคคล" }, { status: 409 });
    }
    const form = new FormData();
    form.set("employment_id", me.employment_id);
    form.set("leave_type_id", parsed.data.leaveTypeId);
    form.set("reason", parsed.data.reason);
    for (const day of days) form.append("day", day);

    const result = await submitLeaveAction({}, form);
    if (!result.ok) return NextResponse.json({ error: result.error ?? "ส่งคำขอไม่สำเร็จ" }, { status: 422 });
    return NextResponse.json({ ok: true, requested: days.length, submitted: result.days ?? 0, lateNoticeDates: result.lateNoticeDates ?? [] });
  } catch (error) {
    if (error instanceof WorkforceUnavailableError) {
      return NextResponse.json({ error: "ระบบบุคคลไม่ตอบ ลองใหม่อีกครั้ง" }, { status: 503 });
    }
    if (error instanceof WorkforceError) return NextResponse.json({ error: error.displayMessage }, { status: error.status });
    return NextResponse.json({ error: `ส่งคำขอไม่สำเร็จ (รหัส ${logErrorRef("m/leave POST", error)})` }, { status: 500 });
  }
}
