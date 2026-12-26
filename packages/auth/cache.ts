import Redis from "ioredis";

/**
 * แคชข้อมูลที่อ่านบ่อยใน Redis — TOR แถว 13, 77, 150 (สิทธิ์ของบทบาท แผนก โมดูล ตัวเลขแดชบอร์ด)
 * อยู่ในแพ็กเกจนี้เพราะตัวอ่านสิทธิ์ (user.ts) ต้องใช้ด้วย — เว็บเรียกผ่าน apps/web/lib/cache.ts
 *
 * อายุแคช = CACHE_TTL_SECONDS (0 = ปิด · TOR_STRICT=1 ใช้ 30) · แก้ผ่านหน้าเว็บ = ล้างทันที (uncache)
 * แก้ฐานข้อมูลตรง ๆ = เห็นช้าได้ไม่เกินอายุแคช
 * Redis ไม่มี/ล่ม = ใช้หน่วยความจำของโปรเซส หรืออ่านฐานข้อมูลตรง ๆ ระบบไม่ล้มตาม
 */
export function cacheTtl(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.CACHE_TTL_SECONDS || (env.TOR_STRICT === "1" ? 30 : 0));
  return n > 0 ? Math.min(n, 3600) : 0;
}

const PREFIX = "sb:cache:";

const g = globalThis as unknown as {
  __cacheRedis?: Redis | null;
  __cacheMemory?: Map<string, { until: number; value: string }>;
  __cacheDropped?: Map<string, number>;
  __cacheLoading?: Map<string, { generation: number | undefined; text: Promise<string> }>;
};

function redis(): Redis | null {
  if (g.__cacheRedis !== undefined) return g.__cacheRedis;
  const url = process.env.REDIS_URL;
  if (!url) return (g.__cacheRedis = null);
  // commandTimeout สั้น: อ่านสิทธิ์ผ่านทางนี้ทุกคำขอ Redis ค้างต้องไม่ทำให้หน้าเว็บค้างตาม
  const client = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: true, commandTimeout: 200 });
  client.on("error", () => {});
  void client.connect().catch(() => {});
  return (g.__cacheRedis = client);
}

/** ค่าต้องแปลงเป็น JSON ได้ (ห้ามมี Date/Decimal) */
export async function cached<T>(key: string, load: () => Promise<T>, ttl = cacheTtl()): Promise<T> {
  if (!ttl) return load();
  const memory = (g.__cacheMemory ??= new Map());
  const dropped = (g.__cacheDropped ??= new Map());
  const loading = (g.__cacheLoading ??= new Map());
  const client = redis();
  // หน่วยความจำใช้เมื่อไม่มี Redis หรือถาม Redis ไม่ได้ (ค้างเกิน 200ms ตอนเครื่องยุ่ง) เท่านั้น — Redis ตอบว่าไม่มี = อ่านใหม่
  let redisFailed = !client;
  try {
    const hit = client ? await client.get(PREFIX + key) : null;
    if (hit !== null) return JSON.parse(hit) as T;
  } catch {
    redisFailed = true;
  }
  const local = redisFailed ? memory.get(key) : undefined;
  if (local && local.until > Date.now()) return JSON.parse(local.value) as T;

  const before = dropped.get(key);
  // คีย์เดียวกันกำลังอ่านอยู่ (ตอนแคชหมดอายุ หลายคำขอมาพร้อมกัน) — รออันเดียวกัน · เริ่มอ่านก่อน uncache = ไม่ใช้ร่วม
  const pending = loading.get(key);
  if (pending && pending.generation === before) return JSON.parse(await pending.text) as T;

  let value!: T;
  const text = (async () => {
    value = await load();
    const json = JSON.stringify(value);
    // มีคนแก้ (uncache) ระหว่างที่กำลังอ่าน — ค่าที่ได้อาจเป็นของเก่า ไม่เก็บ
    if (dropped.get(key) !== before) return json;
    if (memory.size > 2000) memory.clear();
    memory.set(key, { until: Date.now() + ttl * 1000, value: json });
    try {
      await client?.set(PREFIX + key, json, "EX", ttl);
    } catch {
      // เขียน Redis ไม่ได้ — ยังมีในหน่วยความจำ
    }
    return json;
  })();
  const entry = { generation: before, text };
  loading.set(key, entry);
  try {
    await text;
    return value;
  } finally {
    // ไม่เก็บ Promise ค้าง (Node ผูกข้อมูลของคำขอไว้กับ Promise)
    if (loading.get(key) === entry) loading.delete(key);
  }
}

/** ข้อมูลเปลี่ยนแล้ว — ล้างแคชทั้งใน Redis และหน่วยความจำ (เรียกหลังบันทึกลงฐานข้อมูลสำเร็จ) */
export async function uncache(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const on = cacheTtl() > 0;
  // ปิดแคชอยู่แต่เคยเปิดในโปรเซสนี้ — ต้องล้างด้วย ไม่งั้นเปิดกลับภายในอายุแคชจะได้สิทธิ์ชุดเก่า
  if (!on && !g.__cacheRedis && !g.__cacheMemory?.size) return;
  const dropped = (g.__cacheDropped ??= new Map());
  for (const key of keys) {
    g.__cacheMemory?.delete(key);
    dropped.set(key, (dropped.get(key) ?? 0) + 1);
  }
  try {
    await (on ? redis() : g.__cacheRedis)?.del(...keys.map((key) => PREFIX + key));
  } catch {
    // Redis ใช้ไม่ได้ — ค่าเก่าหมดอายุเองภายในอายุแคช
  }
}
