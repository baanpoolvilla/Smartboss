import "server-only";
import { isSuperAdmin, type Session } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";

import { sourceKeyOfThumb } from "@/lib/doc-thumb";
import { LruMap } from "@/lib/lru-map";

/**
 * ไฟล์ซ่อมบำรุงรุ่นเก่า key "maintenance/..." ไม่มีรหัสบริษัทนำหน้า — หาเจ้าของจากรายการที่อ้างถึงไฟล์
 *
 * ปฏิเสธเฉพาะเมื่อ "บริษัทอื่นอ้างถึง และบริษัทเราไม่ได้อ้างถึง" · ไม่มีใครอ้างถึง (รายการถูกลบไปแล้ว)
 * ปล่อยผ่านเหมือนเดิม เพราะบอกไม่ได้ว่าเป็นของใคร และคนที่เคยเปิดได้ต้องยังเปิดได้
 */

/** key ตรงตัวเท่านั้น — "a//b" "a/./b" เป็นไฟล์เดียวกันบนดิสก์แต่เทียบกับฐานข้อมูลไม่เจอ */
export function isPlainFileKey(key: string): boolean {
  if (key.includes("..") || key.includes("\\") || /%(2f|5c|2e)/i.test(key)) return false;
  return key.split("/").every((part) => part !== "" && part !== ".");
}

const urls = (key: string) => [`/api/files/${key}`, key];

/** จุดที่เก็บลิงก์ไฟล์ของโมดูลซ่อมบำรุง — คืนบริษัทของแถวแรกที่เจอ · scope ว่าง = ทุกบริษัท */
type Scope = { orgId?: string };
type Lookup = (key: string, scope: Scope) => PromiseLike<{ orgId: string } | null>;
const select = { orgId: true } as const;

const LOOKUPS: Lookup[] = [
  (k, scope) => prisma.workOrder.findFirst({ where: { ...scope, OR: [{ photoUrls: { hasSome: urls(k) } }, { afterPhotoUrls: { hasSome: urls(k) } }] }, select }),
  (k, scope) => prisma.workOrderComment.findFirst({ where: { ...scope, OR: [{ imageUrl: { in: urls(k) } }, { imageUrls: { hasSome: urls(k) } }] }, select }),
  (k, scope) => prisma.workOrderExternalPhoto.findFirst({ where: { ...scope, storagePath: { in: urls(k) } }, select }),
  (k, scope) => prisma.expense.findFirst({ where: { ...scope, receiptUrl: { in: urls(k) } }, select }),
  (k, scope) =>
    prisma.purchaseOrder.findFirst({
      where: { ...scope, OR: [{ receiptImageUrl: { in: urls(k) } }, { receiptImageUrls: { hasSome: urls(k) } }, { prImageUrls: { hasSome: urls(k) } }] },
      select,
    }),
  (k, scope) => prisma.purchaseOrderComment.findFirst({ where: { ...scope, imageUrls: { hasSome: urls(k) } }, select }),
  (k, scope) => prisma.equipmentReturn.findFirst({ where: { ...scope, imageUrls: { hasSome: urls(k) } }, select }),
  (k, scope) => prisma.asset.findFirst({ where: { ...scope, imageUrl: { in: urls(k) } }, select }),
];

/** หน้าเดียวมีหลายรูป — จำผลไว้ · "ไม่มีใครอ้างถึง" จำสั้น ๆ เพราะรายการอาจเพิ่งถูกบันทึก */
const memo = new LruMap<string, { allow: boolean; until: number }>(5000);
const LONG_MS = 60 * 60_000;
const SHORT_MS = 60_000;

async function decide(orgId: string, key: string): Promise<{ allow: boolean; ttl: number }> {
  // ทีละตาราง หยุดเมื่อเจอ — ยิงพร้อมกันทุกรูปจะกินการเชื่อมต่อฐานข้อมูลหมด
  for (const find of LOOKUPS) {
    if (await find(key, { orgId })) return { allow: true, ttl: LONG_MS };
  }

  // รูปจากลิงก์ช่างภายนอก — token ในชื่อไฟล์บอกบริษัทได้เลย
  const token = /^maintenance\/external\/([^/]+)\//.exec(key)?.[1];
  if (token) {
    const link = await crossOrg("auth:lookup-by-globally-unique-external-id", () =>
      prisma.workOrderUploadLink.findUnique({ where: { token }, select })
    );
    if (link) return { allow: link.orgId === orgId, ttl: LONG_MS };
  }

  for (const find of LOOKUPS) {
    const row = await crossOrg("auth:lookup-by-globally-unique-external-id", async () => find(key, {}));
    if (row) return { allow: false, ttl: LONG_MS };
  }
  return { allow: true, ttl: SHORT_MS };
}

export async function canServeLegacyMaintenanceKey(session: Session, rawKey: string): Promise<boolean> {
  if (isSuperAdmin(session)) return true;
  if (!session.orgId) return false;
  const key = sourceKeyOfThumb(rawKey);
  const id = `${session.orgId}|${key}`;
  const hit = memo.get(id);
  if (hit && hit.until > Date.now()) return hit.allow;
  const { allow, ttl } = await decide(session.orgId, key);
  memo.set(id, { allow, until: Date.now() + ttl });
  return allow;
}
