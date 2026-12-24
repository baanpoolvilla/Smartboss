import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";

/**
 * cache() ของ React ที่ใช้ได้ใน API กลางด้วย — ใน route handler ไม่มีรอบเรนเดอร์ cache() ของ React จึงเรียกฟังก์ชันซ้ำทุกครั้ง
 * เปิดสวิตช์ API แล้ว loader เลยอ่านฐานข้อมูลซ้ำในที่ที่ตอนปิดสวิตช์อ่านครั้งเดียว (TOR แถว 8, 63, 69)
 *
 * ค่าอยู่ได้แค่คำขอเดียว (requestScope สร้างใหม่ทุกคำขอและล้างเมื่อจบ) — ไม่ข้ามคน ข้ามบริษัท หรือข้ามคลิก
 * นอก requestScope (หน้าเว็บ ปุ่มบันทึก งานตั้งเวลา) ใช้ cache() ของ React ตามเดิม
 */
type Scope = Map<unknown, Map<string, unknown>>;

// ใช้ร่วมกันทั้งโปรเซส — Next แยกชุดโค้ดของแต่ละเส้นทาง
const g = globalThis as unknown as { __sbRequestScope?: AsyncLocalStorage<Scope> };
const storage = (g.__sbRequestScope ??= new AsyncLocalStorage<Scope>());

export async function requestScope<T>(run: () => Promise<T>): Promise<T> {
  const scope: Scope = new Map();
  try {
    return await storage.run(scope, run);
  } finally {
    // งานที่ปล่อยทิ้งไว้ (ไม่รอผล) ยังถือ scope อยู่ได้ — ล้างเพื่อไม่ให้ข้อมูลค้างในหน่วยความจำ
    scope.clear();
  }
}

/** อาร์กิวเมนต์เป็นข้อความเท่านั้น (orgId, userId) — ใช้เป็นกุญแจได้ตรงตัว */
export function requestCache<A extends string[], R>(load: (...args: A) => R): (...args: A) => R {
  const inRender = cache(load) as (...args: A) => R;
  return (...args: A) => {
    const scope = storage.getStore();
    if (!scope) return inRender(...args);
    let values = scope.get(load);
    if (!values) scope.set(load, (values = new Map()));
    const key = JSON.stringify(args);
    if (!values.has(key)) values.set(key, load(...args));
    return values.get(key) as R;
  };
}
