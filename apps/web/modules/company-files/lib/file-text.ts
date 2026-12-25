import "server-only";
import { prisma, type Prisma } from "@smartboss/database";

import { vectorBackend } from "@/modules/report_task/lib/boss-brief/vector-store";
import { prismaSql } from "@/modules/report_task/lib/boss-brief/vector-sql";

import { extractText, ExtractBusyError } from "./text-extract";
import { MAX_BYTES, ownedKey, textKindOf } from "./text-rules";

/**
 * ข้อความที่อ่านจากไฟล์บริษัท เก็บแถวละไฟล์ใน stores key `company-file-text:<fileId>`
 * - ไม่อยู่ใน store-registry ⇒ หน้าเว็บอ่านตรงไม่ได้ (ถ้าเก็บเป็นไฟล์ข้างไฟล์จริง คนนอกห้องจะเปิดด้วย URL ได้)
 * - จำ storageKey ของเวอร์ชันที่อ่าน อัปโหลดเวอร์ชันใหม่ = อ่านใหม่เอง
 * - เขียนด้วย prisma ตรง ไม่ผ่าน writeStore เพราะตัวนั้นปลุกหน้าจอทั้งบริษัท
 */
const PREFIX = "company-file-text:";
const RETRY_FAILED_MS = 6 * 3600_000;
const MAX_QUEUE = 200;
/** งานเดียวค้าง (เช่น ที่เก็บไฟล์ไม่ตอบ) ต้องไม่บล็อกคิวของทุกบริษัท */
const JOB_TIMEOUT_MS = 3 * 60_000;

export interface TextFile {
  id: string;
  storageKey: string;
  size: number;
  currentVersion: number;
}
type Row = { storageKey: string; status: "ok" | "empty" | "failed"; text: string; at: string };
export type FileText = { status: "ok"; text: string } | { status: "empty" | "failed" };

type Queue = { tail: Promise<unknown>; jobs: Map<string, Promise<void>> };
/** อ่านทีละไฟล์ทั้งเซิร์ฟเวอร์ ไฟล์เดิมไม่เข้าคิวซ้ำ */
function queue(): Queue {
  const g = globalThis as unknown as { __sbFileText?: Queue };
  return (g.__sbFileText ??= { tail: Promise.resolve(), jobs: new Map() });
}

export const canExtract = (orgId: string, f: TextFile): boolean => {
  const kind = textKindOf(f.storageKey);
  return !!kind && f.size <= MAX_BYTES[kind] && ownedKey(orgId, f.storageKey) !== null;
};

/** ข้อความที่อ่านไว้แล้วของเวอร์ชันปัจจุบัน — ไม่มีในผลลัพธ์ = ยังไม่ได้อ่าน */
export async function readFileTexts(orgId: string, files: readonly TextFile[]): Promise<Map<string, FileText>> {
  if (!files.length) return new Map();
  const rows = await prisma.reportTaskStore.findMany({
    where: { orgId, key: { in: files.map((f) => PREFIX + f.id) } },
    select: { key: true, data: true },
  });
  const byKey = new Map(rows.map((r) => [r.key, r.data as unknown as Row]));
  const out = new Map<string, FileText>();
  for (const f of files) {
    const row = byKey.get(PREFIX + f.id);
    if (!row || row.storageKey !== f.storageKey) continue;
    if (row.status === "ok") out.set(f.id, { status: "ok", text: row.text });
    else if (row.status === "empty" || Date.now() - Date.parse(row.at) < RETRY_FAILED_MS) out.set(f.id, { status: row.status });
  }
  return out;
}

/** สั่งอ่านไฟล์เบื้องหลัง — คืน promise ที่จบเมื่ออ่านไฟล์นี้เสร็จ (ไม่โยน error) · คิวเต็ม = null */
export function queueExtract(orgId: string, file: TextFile): Promise<void> | null {
  const q = queue();
  const id = `${orgId}|${file.id}|${file.storageKey}`;
  const running = q.jobs.get(id);
  if (running) return running;
  if (q.jobs.size >= MAX_QUEUE || !canExtract(orgId, file)) return null;
  const job = q.tail
    .then(() => extractAndSave(orgId, file))
    .catch((e: unknown) => console.warn("[file-text]", file.id, e instanceof Error ? e.message : e))
    .finally(() => q.jobs.delete(id));
  q.jobs.set(id, job);
  q.tail = job;
  return job;
}

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new ExtractBusyError("อ่านไฟล์นานเกินไป")), JOB_TIMEOUT_MS)));
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

async function extractAndSave(orgId: string, file: TextFile): Promise<void> {
  let row: Row;
  try {
    const text = await withTimeout(extractText(ownedKey(orgId, file.storageKey)!, textKindOf(file.storageKey)!));
    row = { storageKey: file.storageKey, status: text ? "ok" : "empty", text, at: new Date().toISOString() };
  } catch (e) {
    if (e instanceof ExtractBusyError) throw e; // ไม่จำ ครั้งหน้าลองใหม่
    console.warn("[file-text] อ่านไม่ได้", file.id, e instanceof Error ? e.message : e);
    row = { storageKey: file.storageKey, status: "failed", text: "", at: new Date().toISOString() };
  }
  // ระหว่างรอคิวไฟล์อาจถูกลบถาวรหรือมีเวอร์ชันใหม่แล้ว — ไม่เก็บของเก่าทับ
  const now = await prisma.companyFile.findFirst({ where: { id: file.id, orgId }, select: { storageKey: true, currentVersion: true } });
  if (!now || now.storageKey !== file.storageKey) return;
  const key = PREFIX + file.id;
  await prisma.reportTaskStore.upsert({
    where: { orgId_key: { orgId, key } },
    create: { orgId, key, data: row, version: 1 },
    update: { data: row, version: { increment: 1 } },
  });
  // เวกเตอร์ของเวอร์ชันเก่าไม่ใช้แล้ว
  await dropVectors(orgId, {
    orgId,
    sourceId: { startsWith: `cf_${file.id}_` },
    NOT: { sourceId: { startsWith: `cf_${file.id}_v${now.currentVersion}_` } },
  });
}

/** ลบเวกเตอร์ทั้งในฐานหลักและใน pgvector/Meilisearch (ถ้าเปิดใช้) — ที่เก็บภายนอกลบพลาดแค่เหลือค้าง ค้นไม่เจอเพราะกรองรหัส */
async function dropVectors(orgId: string, where: Prisma.SearchVectorWhereInput & { orgId: string }): Promise<void> {
  const backend = vectorBackend(prismaSql);
  const ids = backend ? (await prisma.searchVector.findMany({ where, select: { sourceId: true } })).map((r) => r.sourceId) : [];
  await prisma.searchVector.deleteMany({ where });
  if (backend && ids.length) await backend.remove(orgId, ids).catch((e: unknown) => console.warn("[file-text] ลบเวกเตอร์ภายนอกไม่สำเร็จ", e instanceof Error ? e.message : e));
}

/** รหัสท่อนข้อความในที่เก็บเวกเตอร์ — มีเลขเวอร์ชันกันใช้เวกเตอร์เก่ากับข้อความใหม่ · Meilisearch รับแค่ A-Z a-z 0-9 _ - */
export const chunkId = (file: Pick<TextFile, "id" | "currentVersion">, index: number) => `cf_${file.id}_v${file.currentVersion}_${index}`;

/** ลบข้อความและเวกเตอร์ ของไฟล์ที่ถูกลบถาวรแล้ว — พลาดต้องไม่ทำให้การลบไฟล์พลาดตาม */
export async function forgetPurgedTexts(orgId: string): Promise<void> {
  try {
    const rows = await prisma.reportTaskStore.findMany({ where: { orgId, key: { startsWith: PREFIX } }, select: { key: true } });
    if (!rows.length) return;
    const ids = rows.map((r) => r.key.slice(PREFIX.length));
    const alive = new Set((await prisma.companyFile.findMany({ where: { orgId, id: { in: ids } }, select: { id: true } })).map((f) => f.id));
    for (const id of ids.filter((x) => !alive.has(x))) {
      await dropVectors(orgId, { orgId, sourceId: { startsWith: `cf_${id}_` } });
      await prisma.reportTaskStore.deleteMany({ where: { orgId, key: PREFIX + id } });
    }
  } catch (e) {
    console.error("[file-text] ล้างข้อความของไฟล์ที่ลบไม่สำเร็จ", e instanceof Error ? e.message : e);
  }
}
