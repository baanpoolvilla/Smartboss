import "server-only";

import { insertAudit, withDailyWorkerTenant } from "./db";
import { NO_PLACES, type Places } from "./places";

type By = { byUserId: string; byName: string };

/** อ่านไม่ได้ = แสดงรายชื่อแบบไม่แบ่งกลุ่ม หน้าลงเวลาและจ่ายเงินต้องเปิดได้เสมอ */
export async function loadPlaces(orgId: string): Promise<Places> {
  try {
    return await withDailyWorkerTenant(orgId, async (tx) => {
      const places = await tx.dailyWorkerPlace.findMany({ where: { orgId, archivedAt: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true } });
      if (places.length === 0) return NO_PLACES;
      const members = await tx.dailyWorkerPlaceMember.findMany({ where: { orgId, placeId: { not: null } }, select: { employmentId: true, placeId: true } });
      return { places, of: Object.fromEntries(members.map((m) => [m.employmentId, m.placeId!])) };
    });
  } catch (error) {
    console.error("[daily-workers] places load failed", error);
    return NO_PLACES;
  }
}

export async function createPlaceDb(orgId: string, name: string, by: By) {
  return withDailyWorkerTenant(orgId, async (tx) => {
    const row = await tx.dailyWorkerPlace.create({ data: { orgId, name }, select: { id: true } });
    await insertAudit(tx, orgId, { ...by, action: "place", summary: `เพิ่มสถานที่ ${name}` });
    return row.id;
  });
}

export async function renamePlaceDb(orgId: string, id: string, name: string, by: By): Promise<boolean> {
  return withDailyWorkerTenant(orgId, async (tx) => {
    const old = await tx.dailyWorkerPlace.findFirst({ where: { orgId, id, archivedAt: null }, select: { name: true } });
    if (!old) return false;
    await tx.dailyWorkerPlace.updateMany({ where: { orgId, id }, data: { name } });
    await insertAudit(tx, orgId, { ...by, action: "place", summary: `เปลี่ยนชื่อสถานที่ ${old.name} เป็น ${name}` });
    return true;
  });
}

/** ลบสถานที่: ไม่ลบคน คนในนั้นกลับไป "ยังไม่ได้เลือก" */
export async function archivePlaceDb(orgId: string, id: string, by: By): Promise<boolean> {
  return withDailyWorkerTenant(orgId, async (tx) => {
    const old = await tx.dailyWorkerPlace.findFirst({ where: { orgId, id, archivedAt: null }, select: { name: true } });
    if (!old) return false;
    const members = await tx.dailyWorkerPlaceMember.findMany({ where: { orgId, placeId: id }, select: { employmentId: true } });
    await tx.dailyWorkerPlaceMember.updateMany({ where: { orgId, placeId: id }, data: { placeId: null } });
    await tx.dailyWorkerPlace.updateMany({ where: { orgId, id }, data: { archivedAt: new Date() } });
    await insertAudit(tx, orgId, { ...by, action: "place", employmentIds: members.map((m) => m.employmentId), summary: `ลบสถานที่ ${old.name}` });
    return true;
  });
}

/**
 * บันทึกเฉพาะส่วนที่เปลี่ยน: add = ย้ายมาที่นี่ · remove = เอาออกเฉพาะคนที่ยังอยู่ที่นี่
 * หน้าจอที่เปิดค้างไว้จึงไม่ย้อนการย้ายของคนอื่น · placeId null = เอาออกจากทุกที่
 */
export async function setPlaceMembersDb(orgId: string, placeId: string | null, add: string[], remove: string[], by: By): Promise<boolean> {
  return withDailyWorkerTenant(orgId, async (tx) => {
    const place = placeId ? await tx.dailyWorkerPlace.findFirst({ where: { orgId, id: placeId, archivedAt: null }, select: { name: true } }) : null;
    if (placeId && !place) return false;
    for (const employmentId of add) {
      const done = await tx.dailyWorkerPlaceMember.updateMany({ where: { orgId, employmentId }, data: { placeId } });
      if (done.count === 0) await tx.dailyWorkerPlaceMember.create({ data: { orgId, employmentId, placeId } });
    }
    if (placeId && remove.length) await tx.dailyWorkerPlaceMember.updateMany({ where: { orgId, placeId, employmentId: { in: remove } }, data: { placeId: null } });
    if (add.length) await insertAudit(tx, orgId, { ...by, action: "place", employmentIds: add, summary: place ? `ย้ายมาอยู่ ${place.name}` : "เอาออกจากสถานที่" });
    if (remove.length && place) await insertAudit(tx, orgId, { ...by, action: "place", employmentIds: remove, summary: `เอาออกจาก ${place.name}` });
    return true;
  });
}
