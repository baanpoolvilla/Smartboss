/** แท็กของใบแจ้งซ่อม (TOR แถว 58) — พิมพ์เองได้ ไม่มีทะเบียนกลาง · ใช้ทั้งฟอร์มและเซิร์ฟเวอร์ */
export const MAX_WO_TAGS = 10;
export const MAX_WO_TAG_LENGTH = 30;

/** ตัดช่องว่าง/อักขระซ่อน/# นำหน้า · ยาวเกิน 30 ตัด · ซ้ำ (ไม่สนตัวพิมพ์เล็กใหญ่) เหลือตัวแรก · ไม่เกิน 10 */
export function cleanWoTags(raw: readonly unknown[]): string[] {
  const out = new Map<string, string>();
  for (const value of raw) {
    if (typeof value !== "string") continue;
    for (const part of value.split(/[,\n]/)) {
      const text = part
        .normalize("NFC")
        .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
        .replace(/[\s\u0000-\u001f\u007f]+/g, " ")
        .trim()
        .replace(/^#+\s*/, "");
      const tag = Array.from(text).slice(0, MAX_WO_TAG_LENGTH).join("").trim();
      const key = tag.toLowerCase();
      if (!tag || out.has(key)) continue;
      out.set(key, tag);
      if (out.size === MAX_WO_TAGS) return [...out.values()];
    }
  }
  return [...out.values()];
}

/** แท็กที่เคยใช้ เรียงจากใช้บ่อย — ตัวพิมพ์เล็กใหญ่ต่างกันนับเป็นแท็กเดียว */
export function rankWoTags(rows: readonly { tags: readonly string[] }[], limit = 50): string[] {
  const seen = new Map<string, { tag: string; n: number }>();
  for (const tag of rows.flatMap((r) => r.tags)) {
    const hit = seen.get(tag.toLowerCase());
    if (hit) hit.n += 1;
    else seen.set(tag.toLowerCase(), { tag, n: 1 });
  }
  return [...seen.values()].sort((a, b) => b.n - a.n).slice(0, limit).map((x) => x.tag);
}
