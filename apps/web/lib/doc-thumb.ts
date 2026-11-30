/**
 * รูปหน้าแรกของเอกสาร — กติกากลางของทั้งระบบ (ห้องรายงาน ความคิดเห็น งาน แชท แจ้งปัญหา
 * คลังไฟล์บริษัท เบิกจ่าย) · งานซ่อมบำรุงรับแต่รูปภาพ จึงไม่มีเอกสารให้แสดง
 *
 * รูปอยู่ที่ key ตายตัว `<ไฟล์>.thumb.png` เสมอ จึงหาเจอจาก URL ของไฟล์ได้เลย
 * ไม่ต้องเก็บฟิลด์เพิ่มในข้อมูลของแต่ละโมดูล และโพสต์/คอมเมนต์/ข้อความเก่าก็ใช้ได้ทันที
 *
 * ไฟล์นี้ไม่แตะเซิร์ฟเวอร์ — ฝั่งหน้าเว็บใช้ได้
 */
const DOC_FILE_URL = /^\/api\/files\/[^/?#]+\/(?:report-task|chat|company-files|requests)\/[^?#]+\.(?:pdf|docx?|xlsx?|pptx?)$/i;
const THUMB_SUFFIX = ".thumb.png";
const DOC_FILE_KEY = /\.(?:pdf|docx?|xlsx?|pptx?)$/i;

/** key ของรูปหน้าแรกของไฟล์นี้ */
export function docThumbKey(fileKey: string): string {
  return `${fileKey}${THUMB_SUFFIX}`;
}

/** key ของไฟล์ต้นทาง ถ้า key นี้เป็นรูปหน้าแรก · ไม่ใช่ก็คืนค่าเดิม — ใช้ตรวจสิทธิ์ */
export function sourceKeyOfThumb(key: string): string {
  if (key.endsWith(THUMB_SUFFIX)) return key.slice(0, -THUMB_SUFFIX.length);
  // ไฟล์ที่หน้าดูไฟล์สร้างไว้ (lib/doc-preview.ts) — PDF ที่แปลงจาก Office และรูปทีละหน้า
  // เห็นเนื้อหาเต็มของไฟล์ จึงต้องใช้สิทธิ์ของไฟล์ต้นทางเหมือนรูปหน้าแรก
  const derived = /^(.+)\.(?:preview\.pdf|preview\.mp4|p\d{1,4}\.png)$/.exec(key);
  return derived ? derived[1]! : key;
}

/** key นี้เป็นเอกสารที่อาจมีรูปหน้าแรกไหม */
export function isDocFileKey(fileKey: string): boolean {
  return DOC_FILE_KEY.test(fileKey);
}

/**
 * URL รูปหน้าแรกที่จะโชว์ — ไม่มีทางมีรูป = undefined (แสดงการ์ดไอคอน)
 * โหลดรูปไม่ขึ้น (route ตอบ 404/503) ผู้เรียกต้องกลับไปการ์ดไอคอนเองที่ onError
 */
export function docThumbSrc(media: { url?: string; thumbUrl?: string }): string | undefined {
  if (media.thumbUrl) return media.thumbUrl;
  if (media.url && DOC_FILE_URL.test(media.url)) {
    return `/api/report-task/doc-thumbnail?file=${encodeURIComponent(media.url)}`;
  }
  return undefined;
}

/** ลิงก์เปิดไฟล์ที่บอกชื่อจริง — เปิด/บันทึกจากตัวดู PDF จะได้ชื่อเดิม ไม่ใช่ชื่อสุ่มของที่เก็บ */
export function fileUrlWithName(url: string, name: string): string {
  if (!url.startsWith("/api/files/")) return url;
  return `${url}${url.includes("?") ? "&" : "?"}name=${encodeURIComponent(name)}`;
}
