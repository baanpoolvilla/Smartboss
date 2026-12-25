import { refreshSession } from "@/lib/auth-fetch";

/**
 * เรียก /api ของ Mini App — คืนข้อมูลหรือโยนข้อความที่ขึ้นจอได้เลย
 * แอปเปิดค้างจนเซสชันหมด (401 = เซิร์ฟเวอร์ยังไม่ได้ทำอะไร) → ต่ออายุแล้วลองใหม่หนึ่งครั้ง
 */
export async function mFetch<T>(path: string, body?: unknown): Promise<T> {
  const call = () =>
    fetch(path, {
      cache: "no-store",
      ...(body === undefined
        ? {}
        : body instanceof FormData
          ? { method: "POST", body }
          : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
  let response: Response;
  try {
    response = await call();
    if (response.status === 401 && (await refreshSession(true)) === "ok") response = await call();
  } catch {
    throw new Error("เชื่อมต่อไม่ได้ ตรวจสัญญาณอินเทอร์เน็ตแล้วลองใหม่");
  }
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (response.status === 401) throw new Error("หมดเวลาเข้าสู่ระบบ ปิดแล้วเปิดใหม่อีกครั้ง");
  if (!response.ok) throw new Error(data.error ?? "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง");
  return data;
}

const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-24" → "24 ธ.ค." */
export function shortDay(day: string, en = false): string {
  const [, m, d] = day.split("-").map(Number);
  return `${d} ${(en ? EN_MONTHS : MONTHS)[m! - 1]}`;
}

/** วันนี้ตามเวลาไทย YYYY-MM-DD */
export function bangkokToday(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
}
