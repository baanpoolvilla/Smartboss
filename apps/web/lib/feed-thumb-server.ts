import "server-only";

import { LruMap } from "@/lib/lru-map";
import { readStoredBytes, storedFileExists } from "@/lib/storage";
import { readThumb, removeThumb, writeThumb } from "@/lib/thumb-disk";

/**
 * รูปย่อของฟีดรายงาน (`/api/files/<key>?thumb=feed`) — สร้างตอนถูกขอครั้งแรก จำไว้ในหน่วยความจำและดิสก์ของเครื่องเว็บ (thumb-disk.ts)
 * ไม่เขียนอะไรลงที่เก็บไฟล์ ต้นฉบับไม่ถูกแตะ · สิทธิ์ตรวจด้วย route เดิมก่อนเรียกที่นี่
 */
// กรอบใหญ่สุดในฟีด 280×200 px × จอความละเอียด 3 เท่า
const WIDTH = 840;
const HEIGHT = 600;
const MAX_INPUT_PIXELS = 40_000_000;
/** เครื่อง 2 คอร์ — แปลงพร้อมกันได้เท่านี้ ที่เหลือรอคิว */
const CONCURRENCY = 2;

const g = globalThis as unknown as { __feedThumbs?: LruMap<string, Buffer | null> };
// 300 รูป × ~40 KB ≈ 12 MB
const cache = (g.__feedThumbs ??= new LruMap<string, Buffer | null>(300));

let running = 0;
const waiting: (() => void)[] = [];

async function make(key: string): Promise<Buffer | null> {
  const data = await readStoredBytes(key);
  if (!data) return null;
  const { default: sharp } = await import("sharp");
  const image = sharp(data, { limitInputPixels: MAX_INPUT_PIXELS });
  // ภาพเคลื่อนไหว (webp/apng) ย่อแล้วเหลือเฟรมเดียว — ส่งต้นฉบับ
  if (((await image.metadata()).pages ?? 1) > 1 || Buffer.from(data).includes("acTL")) return null;
  const out = await image.rotate().resize(WIDTH, HEIGHT, { fit: "outside", withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
  return out.length < data.length ? out : null;
}

/** null = ใช้ต้นฉบับ (ย่อไม่ได้หรือย่อแล้วไม่เล็กลง) */
export async function feedThumb(key: string): Promise<Buffer | null> {
  const held = cache.get(key) ?? (cache.has(key) ? null : await readThumb(key));
  if (held !== undefined) {
    // ไฟล์ถูกลบแล้ว = ห้ามส่งฉบับที่จำไว้
    if (held === null || (await storedFileExists(key))) {
      cache.set(key, held);
      return held;
    }
    cache.delete(key);
    await removeThumb(key);
  }
  while (running >= CONCURRENCY) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    const again = cache.get(key);
    if (again !== undefined) return again;
    const out = await make(key).catch((error) => {
      console.warn("[feed-thumb]", key, error);
      return null;
    });
    cache.set(key, out);
    if (out) await writeThumb(key, out);
    return out;
  } finally {
    running--;
    waiting.shift()?.();
  }
}
