import "server-only";
import { cookies } from "next/headers";
import { requireOrg } from "@smartboss/auth";

import { decode } from "./codec";
import { apiReadEnabled, INTERNAL_HEADER, internalKey } from "./internal";
import { loaders, type Loaders } from "./registry";

/**
 * จุดเดียวที่หน้าเว็บใช้อ่านข้อมูล — TOR แถว 8, 63, 69
 *   WEB_READS_VIA_API=1  เรียกผ่าน API กลาง /api/data/<ชื่อ>
 *   ปิดอยู่ (ค่าเริ่มต้น)  เรียกฟังก์ชันเดียวกันตรง ๆ ได้ผลเหมือนกัน
 * แนะนำ: ปิดไว้เมื่อเว็บกับฐานข้อมูลอยู่เครื่องเดียวกัน เปิดแล้วช้าลงหนึ่งทอด
 */
export async function readData<K extends keyof Loaders>(name: K, params: Record<string, string | undefined> = {}): Promise<Awaited<ReturnType<Loaders[K]>>> {
  const session = await requireOrg();
  if (!apiReadEnabled()) return (await loaders[name](session, params)) as Awaited<ReturnType<Loaders[K]>>;

  const query = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined));
  const base = process.env.DATA_API_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
  const res = await fetch(`${base}/api/data/${name}?${query}`, {
    headers: { cookie: (await cookies()).toString(), [INTERNAL_HEADER]: internalKey() },
    cache: "no-store",
    // ห้ามตามการเปลี่ยนเส้นทาง (เช่น บัตรหมดอายุกลางคำขอ → หน้าต่ออายุ) ไม่งั้นได้ HTML แทน JSON
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const detail = await res.text().then((t) => t.slice(0, 300)).catch(() => "");
    throw new Error(`data-api ${name}: ${res.status} ${detail}`.trim());
  }
  return decode<Awaited<ReturnType<Loaders[K]>>>(await res.text());
}
