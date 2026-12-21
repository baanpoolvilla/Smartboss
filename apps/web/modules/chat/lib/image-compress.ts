"use client";

/**
 * ย่อรูปในเครื่องก่อนอัปโหลด — จำกัดพิกเซลรวมราว 2.8 ล้าน (lib/image-fit.ts) Full HD/ภาพแคปจอไม่ถูกย่อ
 * และทำรูปย่อ ~480px ไว้แสดงในห้อง ห้องที่มีรูปเยอะจะเปิดเร็ว ไม่หน่วง และประหยัดพื้นที่
 * ของบริษัทราว 10 เท่า ส่วนการกด "ดูรูปเต็ม" ค่อยโหลดรูปใหญ่
 *
 * GIF ไม่ย่อ (จะเสียภาพเคลื่อนไหว) ย่อไม่ได้ด้วยเหตุใดก็ตาม → ส่งไฟล์เดิมแทน ไม่ให้ส่งพัง
 */

const THUMB_EDGE = 480;
const QUALITY = 0.82;
const FULL_LIMIT: ImageLimit = { maxPixels: UPLOAD_IMAGE_MAX_PIXELS };

import { fitScale, UPLOAD_IMAGE_MAX_PIXELS, type ImageLimit } from "@/lib/image-fit";

export interface CompressedImage {
  full: File;
  thumb: File | null;
  width: number;
  height: number;
}

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      // Safari รุ่นเก่ารับ option นี้ไม่ได้ — ลองแบบ <img> ต่อ
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function sizeOf(src: ImageBitmap | HTMLImageElement) {
  return "naturalWidth" in src ? { w: src.naturalWidth, h: src.naturalHeight } : { w: src.width, h: src.height };
}

async function encode(src: ImageBitmap | HTMLImageElement, limit: ImageLimit, baseName: string): Promise<File | null> {
  const { w, h } = sizeOf(src);
  const scale = fitScale(w, h, limit);
  const cw = Math.max(1, Math.round(w * scale));
  const chh = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = chh;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, cw, chh);

  const toBlob = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));
  // webp เล็กกว่า — เบราว์เซอร์ที่เข้ารหัส webp ไม่ได้จะคืน png มาแทน ให้ถอยไป jpeg
  let blob = await toBlob("image/webp");
  if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg");
  if (!blob) return null;
  const ext = blob.type === "image/webp" ? "webp" : "jpg";
  return new File([blob], `${baseName}.${ext}`, { type: blob.type });
}

export async function compressImage(file: File): Promise<CompressedImage> {
  const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
  try {
    const src = await loadBitmap(file);
    const { w, h } = sizeOf(src);
    if (file.type === "image/gif") {
      const thumb = await encode(src, { maxEdge: THUMB_EDGE }, `${baseName}-thumb`);
      return { full: file, thumb, width: w, height: h };
    }
    const [full, thumb] = await Promise.all([encode(src, FULL_LIMIT, baseName), encode(src, { maxEdge: THUMB_EDGE }, `${baseName}-thumb`)]);
    if ("close" in src) src.close();
    // ใช้ไฟล์ที่ผ่าน canvas เสมอ (ตัดพิกัด GPS/EXIF) แม้จะใหญ่กว่าเดิมเล็กน้อย
    // ยกเว้น PNG (ภาพแคปจอ ไม่มีพิกัด) ที่ต้นฉบับเล็กกว่า — ส่งต้นฉบับ คมกว่าด้วย
    const useFull = full && (full.size < file.size || file.type !== "image/png") ? full : file;
    const scale = fitScale(w, h, FULL_LIMIT);
    return {
      full: useFull,
      thumb: thumb && thumb.size < useFull.size ? thumb : null,
      width: useFull === file ? w : Math.round(w * scale),
      height: useFull === file ? h : Math.round(h * scale),
    };
  } catch {
    return { full: file, thumb: null, width: 0, height: 0 };
  }
}
