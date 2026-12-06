/**
 * ย่อรูปก่อนอัปโหลด (ฝั่งหน้าเว็บ) — รูปจากกล้องมือถือ 5–10 MB ต่อรูป แนบ 4 รูปก็เกินเพดาน 24 MB ของฟอร์ม
 * ผู้ใช้ 6/12/2569 "ระบบไม่ยอมให้ลงภาพที่มีขนาดใหญ่ไป เปลี่ยนไปเป็นระบบ force บีบอัดไฟล์ให้ลงได้เลย"
 *
 * ย่อด้านยาวสุดเหลือไม่เกิน 2560px + JPEG คุณภาพ 0.8 (ยังอ่านตัวหนังสือ/รอยร้าวได้ชัด) · หมุนตามแนวถ่ายให้ถูก
 * ไม่แตะ: ไฟล์ที่ไม่ใช่รูป, gif/svg (ภาพเคลื่อนไหว/เวกเตอร์), รูปเล็กกว่า 1 MB, รูปที่เบราว์เซอร์ถอดรหัสไม่ได้ (เช่น HEIC)
 * และถ้าย่อแล้วไฟล์ไม่เล็กลง ใช้ไฟล์เดิม — ตกอยู่ในกรณีไหนก็ส่งไฟล์เดิมต่อ ไม่ทำให้อัปโหลดพังเพราะย่อไม่ได้
 */
export const COMPRESS_MIN_BYTES = 1024 * 1024;
export const COMPRESS_MAX_EDGE = 2560;
const QUALITY = 0.8;

const SKIP_TYPES = new Set(["image/gif", "image/svg+xml"]);

export function shouldCompress(file: { type: string; size: number }): boolean {
  return file.type.startsWith("image/") && !SKIP_TYPES.has(file.type) && file.size >= COMPRESS_MIN_BYTES;
}

/** ขนาดใหม่ที่ด้านยาวสุดไม่เกิน max (ไม่ขยายรูปเล็ก) */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

export function compressedName(name: string): string {
  const dot = name.lastIndexOf(".");
  return (dot > 0 ? name.slice(0, dot) : name) + ".jpg";
}

export async function compressImage(file: File): Promise<File> {
  if (!shouldCompress(file)) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { w, h } = fitWithin(bmp.width, bmp.height, COMPRESS_MAX_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#ffffff"; // PNG โปร่งใสเมื่อเป็น JPEG ไม่ให้พื้นดำ
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", QUALITY));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], compressedName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return file;
  }
}
