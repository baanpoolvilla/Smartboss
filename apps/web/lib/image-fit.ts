/**
 * กติกาย่อรูปก่อนอัปโหลด (รายงาน/งาน/แชท) — จำกัดที่ "จำนวนพิกเซลรวม" ไม่ใช่ด้านยาว (ผู้ใช้ 21/12/2569 "รูปไม่ชัด" · ให้ครอบคลุม)
 * Full HD (1920×1080) และภาพแคปหน้าจอมือถือ (1080×2400) ไม่ถูกย่อ · รูปกล้อง/4K ย่อเหลือราว 2.8 ล้านพิกเซล
 * รูปที่ไม่ถูกย่อก็ยังผ่าน canvas เหมือนเดิม (ตัดข้อมูลพิกัด GPS/EXIF ออก) — ห้ามส่งไฟล์ต้นฉบับข้ามขั้นนี้
 */
export const UPLOAD_IMAGE_MAX_PIXELS = 2_800_000;

export interface ImageLimit {
  maxEdge?: number;
  maxPixels?: number;
}

/** อัตราย่อ (≤ 1 — ไม่ขยายรูป) */
export function fitScale(width: number, height: number, limit: ImageLimit): number {
  if (!(width > 0) || !(height > 0)) return 1;
  let scale = 1;
  if (limit.maxEdge) scale = Math.min(scale, limit.maxEdge / Math.max(width, height));
  if (limit.maxPixels) scale = Math.min(scale, Math.sqrt(limit.maxPixels / (width * height)));
  return scale;
}
