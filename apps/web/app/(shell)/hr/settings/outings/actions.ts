"use server";

import { revalidatePath } from "next/cache";
import { audit, requireOrg } from "@smartboss/auth";
import { ceoTitle } from "@/lib/ceo-title";
import { wfFetch, type Paged } from "@/modules/hr/lib/api";
import { todayIso } from "@/modules/hr/lib/date";
import {
  canManageOutings,
  createOuting,
  deleteOuting,
  outingTableReady,
  type OutingAudience,
} from "@/modules/hr/lib/outing-days";

export interface OutingState {
  ok?: boolean;
  message?: string;
  error?: string;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

async function guardOuting() {
  const session = await requireOrg();
  if (!canManageOutings(session)) {
    throw new Error(`เฉพาะ ${await ceoTitle(session.orgId)} และผู้ดูแลระบบสูงสุดเท่านั้นที่ตั้งวันหยุดพิเศษ ได้`);
  }
  return session;
}

/**
 * วันที่ผ่านมาแล้ว (ถึงวันนี้) ต้องคำนวณผลลงเวลาใหม่ — ผลที่คำนวณไว้ยังเป็น "ขาดงาน"/"วันทำงาน"
 * วันในอนาคตยังไม่มีผล ไม่ต้องทำอะไร · ล้มทีละคนไม่ล้มทั้งชุด (เหมือน recalculateAttendanceAction)
 */
async function recalcPast(employmentIds: string[] | null, from: string, to: string): Promise<void> {
  const today = todayIso();
  if (from > today) return;
  const end = to > today ? today : to;
  let ids = employmentIds;
  if (ids === null) {
    const list = await wfFetch<Paged<{ id: string; terminated_on: string | null }>>("/employments").catch(() => null);
    ids = (list?.items ?? []).filter((e) => e.terminated_on === null).map((e) => e.id);
  }
  for (const employmentId of ids) {
    await wfFetch("/attendance-results:recalculate", {
      method: "POST",
      body: { employment_id: employmentId, from, to: end },
    }).catch(() => undefined);
  }
}

export async function addOutingAction(_prev: OutingState, formData: FormData): Promise<OutingState> {
  let session;
  try {
    session = await guardOuting();
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ไม่มีสิทธิ์ดำเนินการนี้" };
  }
  if (!(await outingTableReady(session.orgId))) {
    return { error: "ระบบยังไม่พร้อม — ต้องอัปเดตฐานข้อมูลระบบบุคคลก่อน (pnpm wf:migrate)" };
  }

  const startsOn = String(formData.get("starts_on") ?? "");
  const endsOnRaw = String(formData.get("ends_on") ?? "");
  const endsOn = endsOnRaw || startsOn;
  const name = String(formData.get("name") ?? "").trim();
  const appliesToRaw = String(formData.get("applies_to") ?? "staff");
  const appliesTo: OutingAudience = appliesToRaw === "worker" || appliesToRaw === "all" ? appliesToRaw : "staff";

  if (!YMD.test(startsOn)) return { error: "กรุณาเลือกวันแรก" };
  if (!YMD.test(endsOn)) return { error: "กรุณาเลือกวันสุดท้าย" };
  if (endsOn < startsOn) return { error: "วันสุดท้ายต้องไม่ก่อนวันแรก" };
  const days = Math.round((Date.parse(endsOn) - Date.parse(startsOn)) / 86_400_000) + 1;
  if (days > 31) return { error: "ช่วงวันยาวเกิน 31 วัน" };
  if (!name) return { error: "กรุณาตั้งชื่อ เช่น เที่ยวบริษัทประจำปี" };
  if (name.length > 120) return { error: "ชื่อยาวเกินไป" };

  try {
    const { id, employmentIds } = await createOuting(session.orgId, session.userId, { startsOn, endsOn, name, appliesTo });
    await audit({
      userId: session.userId,
      action: "OUTING_DAY_CREATED",
      targetId: id,
      detail: { orgId: session.orgId, startsOn, endsOn, name, appliesTo, people: employmentIds?.length ?? "all" },
    });
    await recalcPast(employmentIds, startsOn, endsOn);
  } catch (error) {
    console.error("[outing] create failed", error);
    return { error: "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง" };
  }

  revalidatePath("/hr/settings/outings");
  return { ok: true, message: `บันทึกวันหยุดพิเศษ "${name}" ${days} วันแล้ว` };
}

export async function deleteOutingAction(formData: FormData): Promise<void> {
  const session = await guardOuting();
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const removed = await deleteOuting(session.orgId, id);
  if (removed) {
    await audit({
      userId: session.userId,
      action: "OUTING_DAY_DELETED",
      targetId: id,
      detail: { orgId: session.orgId, startsOn: removed.startsOn, endsOn: removed.endsOn, name: removed.name },
    });
    await recalcPast(removed.employmentIds, removed.startsOn, removed.endsOn);
  }
  revalidatePath("/hr/settings/outings");
}
