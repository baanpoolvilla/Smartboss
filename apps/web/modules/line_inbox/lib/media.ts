import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { putStoredFileAtKey } from "@/lib/storage";

import { lineSecret } from "./env";

/**
 * ชนิดที่เก็บจากเนื้อไฟล์จริง — ไฟล์จากคนนอกบริษัทเชื่อชื่อไฟล์ไม่ได้ (.html จะเปิดรันในเบราว์เซอร์)
 * ไม่เข้ารายการ = .bin (ดาวน์โหลดอย่างเดียว)
 */
export function safeExtension(data: Buffer, name: string): string {
  const named = name.split(".").pop()?.toLowerCase() ?? "";
  const head = data.subarray(0, 12);
  const starts = (...bytes: number[]) => bytes.every((b, i) => head[i] === b);
  if (starts(0xff, 0xd8, 0xff)) return "jpg";
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "png";
  if (head.toString("latin1", 0, 4) === "GIF8") return "gif";
  if (head.toString("latin1", 0, 4) === "RIFF" && head.toString("latin1", 8, 12) === "WEBP") return "webp";
  if (head.toString("latin1", 0, 4) === "%PDF") return "pdf";
  if (starts(0x50, 0x4b, 0x03, 0x04)) return ["docx", "xlsx", "pptx"].includes(named) ? named : "zip";
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) return ["doc", "xls", "ppt"].includes(named) ? named : "bin";
  // ข้อความล้วนเสิร์ฟเป็น text/plain / text/csv — ไม่รันสคริปต์
  if (named === "txt" || named === "csv") return named;
  return "bin";
}

/** เก็บใต้โฟลเดอร์ของบริษัทเอง — ไม่แปลงรูป (LINE รับเฉพาะ JPEG/PNG) · สิทธิ์เปิดอยู่ที่ lib/file-access.ts */
export async function storeLineFile(orgId: string, data: Buffer, ext: string): Promise<string> {
  const key = `${orgId}/line-inbox/${Date.now()}-${randomBytes(12).toString("hex")}.${ext}`;
  await putStoredFileAtKey(key, data);
  return `/api/files/${key}`;
}

/* ── ลิงก์ให้ LINE/พาร์ทเนอร์เปิดไฟล์ที่เราส่งไป โดยไม่ต้องมีบัญชี ── */

export const PUBLIC_LINK_DAYS = 90;

const sign = (messageId: string, variant: string, exp: number) =>
  createHmac("sha256", lineSecret()).update(`line-inbox-media.${messageId}.${variant}.${exp}`).digest("base64url");

/** ที่อยู่เว็บแบบ https — ไม่ได้ตั้ง = ส่งรูป/ไฟล์ไม่ได้ */
export function publicOrigin(): string | null {
  const origin = process.env.NEXT_PUBLIC_APP_ORIGIN?.trim().replace(/\/$/, "") ?? "";
  return origin.startsWith("https://") ? origin : null;
}

export function publicMediaUrl(origin: string, messageId: string, variant: "file" | "preview", now = Date.now()): string {
  const exp = now + PUBLIC_LINK_DAYS * 86_400_000;
  return `${origin}/api/webhooks/line/media/${messageId}?v=${variant}&e=${exp}&s=${sign(messageId, variant, exp)}`;
}

export function verifyMediaSignature(messageId: string, variant: string, exp: number, signature: string, now = Date.now()): boolean {
  if (!lineSecret() || !Number.isFinite(exp) || exp < now) return false;
  const expected = Buffer.from(sign(messageId, variant, exp));
  const got = Buffer.from(signature);
  return got.length === expected.length && timingSafeEqual(got, expected);
}
