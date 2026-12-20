/**
 * แปลง JPG/PNG เป็น WebP ก่อนเก็บ — TOR แถว 14, 152 (ฝั่งเซิร์ฟเวอร์ ไม่พึ่งว่าเบราว์เซอร์จะแปลงมาให้)
 * ปิดได้ด้วย IMAGE_WEBP=0 · คืน null = เก็บไฟล์เดิม
 */
const CONVERTIBLE = new Set(["jpg", "jpeg", "png"]);
/** คลังไฟล์บริษัทเก็บต้นฉบับ · สติกเกอร์อาจเป็นภาพเคลื่อนไหว */
const KEEP_ORIGINAL = ["company-files", "/stickers"];

export async function toWebp(
  buf: Buffer,
  ext: string,
  prefix: string,
  env: Record<string, string | undefined> = process.env,
): Promise<Buffer | null> {
  if (env.IMAGE_WEBP === "0" || !CONVERTIBLE.has(ext) || KEEP_ORIGINAL.some((k) => prefix.includes(k))) return null;
  // APNG (ภาพเคลื่อนไหว) แปลงแล้วเหลือเฟรมเดียว
  if (ext === "png" && buf.includes("acTL")) return null;
  try {
    const { default: sharp } = await import("sharp");
    // rotate() = หมุนตาม EXIF ก่อน เพราะ metadata ถูกตัดทิ้งหลังแปลง
    const out = await sharp(buf).rotate().webp({ quality: 85 }).toBuffer();
    return out.length < buf.length ? out : null;
  } catch (err) {
    console.error("[storage] แปลง WebP ไม่สำเร็จ เก็บไฟล์เดิม", err);
    return null;
  }
}
