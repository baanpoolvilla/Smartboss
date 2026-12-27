import "server-only";
import pg from "pg";

/**
 * เขียนก้อน JSON ใหญ่ (ฟีดรายงาน ~5 MB · แจ้งเตือน ~1 MB) ผ่านไดรเวอร์ pg ตรง ๆ แทน Prisma
 *
 * Prisma เดินทั้งก้อนเพื่อแปลงเป็นคำสั่งของมันเอง — วัด 27/12/2569 ก้อน 4.6 MB กิน CPU 3.6 วิ (เครื่องจริง 7–9 วิ
 * ต่อการส่งรายงาน 1 ครั้ง คำขออื่นทุกตัวรอตาม) · pg ส่งข้อความ JSON ก้อนเดียว ใช้ CPU ไม่ถึง 0.05 วิ
 *
 * ความหมายเหมือนเดิมทุกข้อ: ตรวจเลขรุ่นกับเขียนในคำสั่งเดียว · updated_at เป็น UTC แบบที่ Prisma ใส่
 * พลาดอะไรก็ตาม (ต่อไม่ได้ ฐานข้อมูลไม่รับตัวอักษรบางตัว) = คืน null ให้ผู้เรียกเขียนทาง Prisma เดิม — ไม่มีการบันทึกหาย
 * ปิดได้ด้วย STORE_FAST_WRITE=0
 */
const FAST_KEYS = new Set<string>(["report-feed", "notifications", "activity-log"]);

const g = globalThis as unknown as { __storeWritePool?: pg.Pool };

function pool(): pg.Pool | null {
  if (g.__storeWritePool) return g.__storeWritePool;
  const raw = process.env.DATABASE_URL;
  // ชุดทดสอบจำลอง Prisma ไว้ — ห้ามให้ทางนี้ไปเขียนฐานข้อมูลจริงในเครื่อง
  if (!raw || process.env.VITEST) return null;
  const url = new URL(raw);
  const sslmode = url.searchParams.get("sslmode");
  // ค่าที่เป็นของ Prisma เอง (connection_limit ฯลฯ) ไม่ส่งต่อ · sslmode แปลเอง เพราะ pg ตีความ require เข้มกว่า Prisma
  url.search = "";
  const created = new pg.Pool({
    connectionString: url.toString(),
    ssl: sslmode && sslmode !== "disable" ? { rejectUnauthorized: false } : false,
    max: 3,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 30_000,
  });
  // ฐานข้อมูลรีสตาร์ตตอนมีช่องว่างค้างอยู่ — ไม่ดักไว้ โปรเซสเว็บจะล้ม
  created.on("error", (error) => console.error("[store-fast-write] connection error", error.message));
  return (g.__storeWritePool = created);
}

/**
 * expectedVersion null/0 = สร้างหรือทับ · ตัวเลข = เขียนเฉพาะเมื่อรุ่นยังตรง
 * คืน { version } · { version: null } = รุ่นไม่ตรง · null = ทางนี้ใช้ไม่ได้ ให้เขียนทาง Prisma
 */
export async function fastWriteStore(
  orgId: string,
  key: string,
  data: unknown,
  expectedVersion: number | null,
  updatedBy: string | null,
): Promise<{ version: number | null } | null> {
  if (!FAST_KEYS.has(key) || data == null || process.env.STORE_FAST_WRITE === "0") return null;
  try {
    const db = pool();
    if (!db) return null;
    const started = performance.now();
    const text = JSON.stringify(data);
    const result = expectedVersion
      ? await db.query<{ version: number }>(
          `UPDATE report_task.stores SET data = $3::jsonb, version = version + 1, updated_by = $4, updated_at = timezone('utc', now())
            WHERE org_id = $1 AND key = $2 AND version = $5 RETURNING version`,
          [orgId, key, text, updatedBy, expectedVersion],
        )
      : await db.query<{ version: number }>(
          `INSERT INTO report_task.stores AS s (org_id, key, data, version, updated_by, updated_at)
           VALUES ($1, $2, $3::jsonb, 1, $4, timezone('utc', now()))
           ON CONFLICT (org_id, key) DO UPDATE SET data = excluded.data, version = s.version + 1, updated_by = excluded.updated_by, updated_at = excluded.updated_at
           RETURNING s.version`,
          [orgId, key, text, updatedBy],
        );
    const took = Math.round(performance.now() - started);
    if (took >= 300) console.warn(`[perf] slow query ReportTaskStore.fastWrite ${took}ms key=${key} data`);
    return { version: result.rows[0]?.version ?? null };
  } catch (error) {
    console.error(`[store-fast-write] ${key} failed, falling back to Prisma:`, error instanceof Error ? error.message : error);
    return null;
  }
}
