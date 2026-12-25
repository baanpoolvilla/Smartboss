/** รูปในฟีดรายงานที่ขอฉบับย่อได้ — ไฟล์ของระบบเองชนิด jpg/png/webp เท่านั้น (GIF ขยับได้ จึงไม่ย่อ) */
export const FEED_THUMB_QUERY = "thumb=feed";
const FILE_IMAGE = /^\/api\/files\/[^?#]+\.(?:jpe?g|png|webp)$/i;

/**
 * สัดส่วนของรูปที่จอแรก (first-screen.tsx) โหลดไว้แล้ว — การ์ดจริงจะได้กรอบขนาดเดียวกันตั้งแต่เฟรมแรก
 * ไม่งั้นวาดสูงเต็มเพดานก่อนแล้วค่อยหด (จอขยับ และเบราว์เซอร์นับ LCP ใหม่เพราะใหญ่กว่าจอแรก)
 */
export function firstScreenRatio(src: string | undefined): number | null {
  if (!src || typeof document === "undefined") return null;
  const seen = [...document.querySelectorAll<HTMLImageElement>('[data-testid="first-screen"] img')].find((i) => i.getAttribute("src") === src);
  return seen?.complete && seen.naturalHeight > 0 ? seen.naturalWidth / seen.naturalHeight : null;
}

/** URL ที่การ์ดในฟีดใช้วาดรูป · เปิดเต็มจอ/ดาวน์โหลดยังใช้ URL เดิม */
export function feedImageSrc(url: string | undefined, thumbs: boolean): string | undefined {
  return thumbs && url && FILE_IMAGE.test(url) ? `${url}?${FEED_THUMB_QUERY}` : url;
}
