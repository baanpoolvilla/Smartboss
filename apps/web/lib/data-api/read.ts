import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { requireAuth, requireOrg, type OrgSession } from "@smartboss/auth";

import { currentPage, PAGE_HEADER } from "../current-page";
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
  // pub.* = หน้าสาธารณะที่เข้าด้วยโทเคนในลิงก์ ไม่มี session
  const isPublic = String(name).startsWith("pub.");
  const session = isPublic ? (null as unknown as OrgSession) : String(name).startsWith("account.") ? ((await requireAuth()) as OrgSession) : await requireOrg();
  if (!apiReadEnabled()) return settle((await loaders[name](session, params)) as Awaited<ReturnType<Loaders[K]>>);

  const query = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined));
  // เก็บตัวข้อความไว้ แล้วแปลงใหม่ทุกครั้ง — ผู้เรียกแก้ค่าที่ได้ไปจะไม่กระทบคนอื่น (เหมือนตอนเรียกตรง)
  return settle(decode<Awaited<ReturnType<Loaders[K]>>>(await fetchData(String(name), query.toString(), isPublic)));
}

/** ข้อมูลชุดเดียวกันในหน้าเดียว (layout + page + ชิ้นส่วน) ขอ API ครั้งเดียว — cache() ของ React อยู่ได้แค่คำขอเดียว ไม่ข้ามคนหรือข้ามคลิก */
const fetchData = cache(async (name: string, query: string, isPublic: boolean): Promise<string> => {
  const base = process.env.DATA_API_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
  // ส่ง IP และอุปกรณ์ของผู้ใช้ต่อไปด้วย — ตัวตรวจสิทธิ์บางตัวดูจากค่านี้ (เช่น จำกัด IP หน้าเงินเดือน)
  const incoming = await headers();
  const forwarded = Object.fromEntries(["x-forwarded-for", "x-real-ip", "user-agent"].flatMap((h) => (incoming.get(h) ? [[h, incoming.get(h)!]] : [])));
  const long = query.length > 2000; // ข้อมูลชุดใหญ่ใส่ใน URL ไม่พอ
  // ไม่ใช้ AbortSignal.timeout: ตัวจับเวลาถือข้อมูลทั้งหน้าค้างไว้ครบ 30 วินาทีแม้คำขอเสร็จแล้ว — คนใช้มากหน่วยความจำเต็มจนเว็บล่ม (TOR แถว 1)
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(new Error(`data-api ${name}: timeout`)), 30_000);
  try {
    const res = await fetch(`${base}/api/data/${name}${long ? "" : `?${query}`}`, {
      method: long ? "POST" : "GET",
      body: long ? new URLSearchParams(query) : undefined,
      headers: {
        ...forwarded,
        cookie: isPublic ? "" : (await cookies()).toString(),
        [INTERNAL_HEADER]: internalKey(),
        // ให้บันทึกข้อผิดพลาดฝั่ง API รู้ว่าผู้ใช้อยู่หน้าไหน (lib/error-capture.ts)
        [PAGE_HEADER]: await currentPage(),
        // เรียกตัวเองในเครื่องเดียวกันไม่ต้องบีบอัด — ปกติ fetch ขอ gzip แล้ว Next บีบให้ เสีย CPU ทั้งบีบและคลายในโปรเซสเดียวกัน
        // ตั้ง DATA_API_URL (API อยู่คนละเครื่อง) ยังบีบอัดตามเดิม
        ...(process.env.DATA_API_URL ? {} : { "accept-encoding": "identity" }),
      },
      cache: "no-store",
      // ห้ามตามการเปลี่ยนเส้นทาง (เช่น บัตรหมดอายุกลางคำขอ → หน้าต่ออายุ) ไม่งั้นได้ HTML แทน JSON
      redirect: "manual",
      signal: abort.signal,
    });
    if (!res.ok) {
      const detail = await res.text().then((t) => t.slice(0, 300)).catch(() => "");
      throw new Error(`data-api ${name}: ${res.status} ${detail}`.trim());
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
});

/**
 * loader ตรวจสิทธิ์เองแล้วตอบ { redirect } หรือ { notFound: true } — จัดการที่จุดนี้จุดเดียว
 * หน้าที่ลืมเช็กจะไม่กลายเป็น error (เคยเกิดกับหน้าโฆษณาตอนไม่มีสิทธิ์ 21/12/2569)
 */
function settle<T>(data: T): T {
  const d = data as { redirect?: unknown; notFound?: unknown } | null;
  if (d && typeof d === "object") {
    if (typeof d.redirect === "string") redirect(d.redirect);
    if (d.notFound === true) notFound();
  }
  return data;
}
