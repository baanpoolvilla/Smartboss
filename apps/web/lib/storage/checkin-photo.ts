/** รูปใหญ่กว่านี้ไม่แปลง — กันหน่วยความจำพุ่งตอนเช้าที่คนลงเวลาพร้อมกัน (รูปจากหน้าลงเวลาย่อมาแล้ว เล็กกว่านี้มาก) */
const MAX_PIXELS = 16_000_000;

export interface CheckinPhoto {
  base64: string;
  contentType: "image/jpeg" | "image/png" | "image/webp";
}

/**
 * แปลงรูปลงเวลาเป็น WebP ก่อนส่งให้ระบบบุคคล — TOR แถว 14, 152
 * แปลงตรงนี้ (เว็บมี sharp อยู่แล้ว) ระบบบุคคลจึงคิด sha256 จากไฟล์ที่เก็บจริง · แปลงไม่ได้/ไม่เล็กลง = ใช้รูปเดิม
 */
export async function checkinPhotoToWebp(photo: CheckinPhoto, env: Record<string, string | undefined> = process.env): Promise<CheckinPhoto> {
  if (env.IMAGE_WEBP === "0") return photo;
  try {
    const input = Buffer.from(photo.base64, "base64");
    const { default: sharp } = await import("sharp");
    const out = await sharp(input, { limitInputPixels: MAX_PIXELS }).rotate().webp({ quality: 90 }).toBuffer();
    return out.length < input.length ? { base64: out.toString("base64"), contentType: "image/webp" } : photo;
  } catch (err) {
    console.error("[checkin] แปลงรูปเป็น WebP ไม่สำเร็จ ใช้รูปเดิม", err instanceof Error ? err.message : err);
    return photo;
  }
}
