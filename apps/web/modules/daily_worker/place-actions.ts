"use server";

import { revalidatePath } from "next/cache";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { DW_PERMS } from "./permissions";
import { bangkokToday, loadMonth } from "./lib/data";
import { cleanPlaceName } from "./lib/places";
import { archivePlaceDb, createPlaceDb, renamePlaceDb, setPlaceMembersDb } from "./lib/places-db";

type Result = { ok?: true; id?: string; error?: string };

const GONE = "สถานที่นี้ถูกลบไปแล้ว ลองโหลดหน้าใหม่";

async function run(task: (orgId: string, by: { byUserId: string; byName: string }) => Promise<Result>): Promise<Result> {
  try {
    const session = await requireOrg();
    if (!hasPermission(session, DW_PERMS.manage)) return { error: "ไม่มีสิทธิ์ดำเนินการนี้" };
    const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } });
    const result = await task(session.orgId, { byUserId: session.userId, byName: user?.name ?? "" });
    if (result.ok) revalidatePath("/daily-workers", "layout");
    return result;
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return { error: "มีสถานที่ชื่อนี้อยู่แล้ว" };
    console.error("[daily-workers] place action failed", error);
    return { error: "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง" };
  }
}

export async function createPlaceAction(name: string): Promise<Result> {
  return run(async (orgId, by) => {
    const clean = cleanPlaceName(name);
    if (!clean) return { error: "ใส่ชื่อสถานที่" };
    return { ok: true, id: await createPlaceDb(orgId, clean, by) };
  });
}

export async function renamePlaceAction(id: string, name: string): Promise<Result> {
  return run(async (orgId, by) => {
    const clean = cleanPlaceName(name);
    if (!clean) return { error: "ใส่ชื่อสถานที่" };
    return (await renamePlaceDb(orgId, id, clean, by)) ? { ok: true } : { error: GONE };
  });
}

export async function deletePlaceAction(id: string): Promise<Result> {
  return run(async (orgId, by) => ((await archivePlaceDb(orgId, id, by)) ? { ok: true } : { error: GONE }));
}

/** placeId null = เอาออกจากสถานที่ (ใช้กับหน้ารายคน) */
export async function setPlaceMembersAction(input: { placeId: string | null; add: string[]; remove: string[] }): Promise<Result> {
  return run(async (orgId, by) => {
    const data = await loadMonth(orgId, bangkokToday().slice(0, 7));
    const known = new Set(data.workers.map((w) => w.employmentId).filter(Boolean));
    if (![...input.add, ...input.remove].every((id) => known.has(id))) return { error: "ไม่พบคนงานคนนี้ ลองโหลดหน้าใหม่" };
    return (await setPlaceMembersDb(orgId, input.placeId, input.add, input.remove, by)) ? { ok: true } : { error: GONE };
  });
}
