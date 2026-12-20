import Redis from "ioredis";

import { torStrict } from "./tor-strict";

/**
 * แคชข้อมูลที่อ่านบ่อยใน Redis — TOR แถว 13, 77, 150
 * อายุแคช = CACHE_TTL_SECONDS (0 = ปิด · TOR_STRICT=1 ใช้ 30) · ข้อมูลที่แก้แล้วอาจเห็นช้าได้ไม่เกินอายุนี้
 * Redis ไม่มี/ล่ม = ใช้หน่วยความจำของโปรเซส หรืออ่านฐานข้อมูลตรง ๆ ระบบไม่ล้มตาม
 *
 * แนะนำ: ฐานตอบ 1–3 ms อยู่แล้ว เปิดเมื่อมีผู้ใช้พร้อมกันมาก · ไม่แคชสิทธิ์ของผู้ใช้ (เก็บในโทเคนอยู่แล้ว)
 */
export function cacheTtl(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.CACHE_TTL_SECONDS || (torStrict(env) ? 30 : 0));
  return n > 0 ? Math.min(n, 3600) : 0;
}

const g = globalThis as unknown as { __cacheRedis?: Redis | null; __cacheMemory?: Map<string, { until: number; value: string }> };

function redis(): Redis | null {
  if (g.__cacheRedis !== undefined) return g.__cacheRedis;
  const url = process.env.REDIS_URL;
  if (!url) return (g.__cacheRedis = null);
  const client = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: true });
  client.on("error", () => {});
  void client.connect().catch(() => {});
  return (g.__cacheRedis = client);
}

/** ค่าต้องแปลงเป็น JSON ได้ (ห้ามมี Date/Decimal) */
export async function cached<T>(key: string, load: () => Promise<T>, ttl = cacheTtl()): Promise<T> {
  if (!ttl) return load();
  const memory = (g.__cacheMemory ??= new Map());
  const client = redis();
  try {
    const hit = client ? await client.get(`sb:cache:${key}`) : null;
    if (hit !== null) return JSON.parse(hit) as T;
  } catch {
    // Redis ใช้ไม่ได้ — ตกไปหน่วยความจำ
  }
  const local = memory.get(key);
  if (local && local.until > Date.now()) return JSON.parse(local.value) as T;

  const value = await load();
  const text = JSON.stringify(value);
  try {
    if (client) {
      await client.set(`sb:cache:${key}`, text, "EX", ttl);
      return value;
    }
  } catch {
    // เขียน Redis ไม่ได้
  }
  if (memory.size > 2000) memory.clear();
  memory.set(key, { until: Date.now() + ttl * 1000, value: text });
  return value;
}
