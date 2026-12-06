/** ทำความสะอาดรายการอิโมจิล่าสุดที่รับมาจากหน้าเว็บ — string สั้น ๆ ไม่ซ้ำ ไม่เกิน max ตัว ลำดับเดิม */
export const EMOJI_RECENT_MAX = 24;

export function cleanEmojiList(raw: unknown, max = EMOJI_RECENT_MAX): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const e of raw) {
    if (typeof e !== "string") continue;
    const s = e.trim();
    // อิโมจิหนึ่งตัว (รวมธง/ครอบครัว/สีผิว) ยาวไม่เกิน ~16 code unit — กันข้อความยาวยัดมา
    if (!s || s.length > 16 || /[\s<>]/.test(s) || out.includes(s)) continue;
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}
