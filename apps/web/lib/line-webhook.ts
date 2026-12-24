import { createHmac, timingSafeEqual } from "node:crypto";

/** ลายเซ็นของ LINE = HMAC-SHA256 ของตัวคำขอดิบ ด้วย Channel secret แล้วแปลงเป็น base64 (header x-line-signature) */
export function verifyLineSignature(rawBody: string | Buffer, header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const got = Buffer.from(header, "base64");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** ชนิดเหตุการณ์เท่านั้น (เช่น message, follow) — ไม่หยิบข้อความหรือรหัสผู้ใช้ออกมา */
export function lineEventTypes(rawBody: string): string[] | null {
  try {
    const events = (JSON.parse(rawBody) as { events?: unknown } | null)?.events;
    if (!Array.isArray(events)) return null;
    return events.map((e: { type?: unknown } | null) => String(e?.type ?? "unknown").replace(/[^a-zA-Z]/g, "").slice(0, 30));
  } catch {
    return null;
  }
}
