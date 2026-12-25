/** รูปในฟีดรายงานที่ขอฉบับย่อได้ — ไฟล์ของระบบเองชนิด jpg/png/webp เท่านั้น (GIF ขยับได้ จึงไม่ย่อ) */
export const FEED_THUMB_QUERY = "thumb=feed";
const FILE_IMAGE = /^\/api\/files\/[^?#]+\.(?:jpe?g|png|webp)$/i;

/** URL ที่การ์ดในฟีดใช้วาดรูป · เปิดเต็มจอ/ดาวน์โหลดยังใช้ URL เดิม */
export function feedImageSrc(url: string | undefined, thumbs: boolean): string | undefined {
  return thumbs && url && FILE_IMAGE.test(url) ? `${url}?${FEED_THUMB_QUERY}` : url;
}
