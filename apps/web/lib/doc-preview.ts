/**
 * หน้าดูไฟล์ในแอป แบบ Google Drive (ผู้ใช้ 30/11/2569 "กดดูได้เลยไม่ต้องโหลด และจะโหลดก็โหลดได้"
 * → "ทำให้ครบเลย") — ไฟล์นี้ไม่แตะเซิร์ฟเวอร์ หน้าเว็บใช้ตัดสินว่าไฟล์ชนิดไหนดูแบบไหน
 *
 * - pages:   PDF / Office / OpenDocument / Apple iWork / rtf / tiff / eps / Illustrator / รูป HEIC จาก iPhone
 *            → เซิร์ฟเวอร์แปลงเป็นรูปทีละหน้า (soffice + poppler, HEIC ด้วย heic-convert)
 * - sheet:   Excel / ods / Numbers → ตารางจริงในหน้าเว็บ (SheetJS) แท็บสลับชีต ค้นหาได้ สลับเป็นแบบหน้ากระดาษได้
 * - text:    txt csv tsv html json md xml log yaml → เนื้อไฟล์ (HTML อยู่ในกรอบแยก รันสคริปต์ได้แต่แตะแอปไม่ได้)
 * - image / video / audio: ตัวเล่นของเบราว์เซอร์ · วิดีโอที่เบราว์เซอร์เล่นไม่ได้ (HEVC จาก iPhone) ให้เซิร์ฟเวอร์แปลง (ffmpeg)
 * - model:   3D (.stl .obj .glb .gltf .ply .fbx .3mf .dae) → หมุน/ซูม (three.js)
 * - dxf:     แบบ CAD .dxf → เส้นแบบ ซูม/เลื่อนได้ (dxf-viewer)
 * - psd:     Photoshop → ภาพรวมทั้งไฟล์ (ag-psd)
 * - archive: zip rar 7z tar gz → รายชื่อไฟล์ข้างใน (zip อ่านสารบัญเอง ที่เหลือ 7z-wasm บนเซิร์ฟเวอร์) ไม่แตกไฟล์
 * - email:   .eml .msg → หัวจดหมาย เนื้อความ และรายชื่อไฟล์แนบ
 * - none:    ที่เหลือ (.dwg .skp Revit ฯลฯ — ไม่มีตัวเปิดบนเว็บ) → ข้อความ + ปุ่มดาวน์โหลด
 *
 * ทุกอย่างผ่าน route ของเราเอง (โดเมนเดียวกับแอป) — ไฟล์จริงบน prod อยู่โดเมนไฟล์แยก
 * ฝังกรอบหรือ fetch ข้ามโดเมนตรง ๆ ติดสิทธิ์ข้ามโดเมน
 */

/** แปลงด้วย soffice เป็น PDF แล้วทำรูปทีละหน้า */
export const OFFICE_PREVIEW_EXTS = new Set([
  "doc", "docx", "docm", "xls", "xlsx", "xlsm", "ppt", "pptx", "pptm", "pps", "ppsx",
  "odt", "ods", "odp", "odg", "rtf", "pages", "numbers", "key", "tif", "tiff", "eps", "vsd", "vsdx", "pub",
]);
/** เปิดเป็น PDF ตรง ๆ (Illustrator บันทึกแบบเข้ากันได้กับ PDF เป็นค่าเริ่มต้น) */
export const PDF_LIKE_EXTS = new Set(["pdf", "ai"]);
/** รูปจาก iPhone — เบราว์เซอร์ส่วนใหญ่เปิดไม่ได้ เซิร์ฟเวอร์แปลงเป็น JPEG */
export const HEIC_EXTS = new Set(["heic", "heif"]);
export const PAGE_EXTS = new Set([...PDF_LIKE_EXTS, ...OFFICE_PREVIEW_EXTS, ...HEIC_EXTS]);
export const SHEET_EXTS = new Set(["xlsx", "xls", "xlsm", "xlsb", "ods", "numbers"]);
export const TEXT_EXTS = new Set(["txt", "csv", "tsv", "html", "htm", "json", "md", "xml", "log", "ini", "yaml", "yml"]);
export const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "bmp", "avif", "ico"]);
export const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "m4v", "ogv", "3gp", "avi", "mkv", "wmv"]);
export const AUDIO_EXTS = new Set(["mp3", "m4a", "wav", "ogg", "oga", "aac", "opus", "flac", "amr", "wma"]);
export const MODEL_EXTS = new Set(["stl", "obj", "glb", "gltf", "ply", "fbx", "3mf", "dae"]);
export const DXF_EXTS = new Set(["dxf"]);
export const PSD_EXTS = new Set(["psd"]);
export const ZIP_EXTS = new Set(["zip"]);
export const ARCHIVE_EXTS = new Set(["zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz"]);
export const EMAIL_EXTS = new Set(["eml", "msg"]);
/** ส่งเนื้อทั้งไฟล์ให้หน้าเว็บอ่านเอง (route &raw=1) */
export const RAW_EXTS = new Set([...MODEL_EXTS, ...PSD_EXTS, ...SHEET_EXTS, ...DXF_EXTS, ...EMAIL_EXTS]);
/** ไฟล์ที่ส่งเนื้อทั้งไฟล์ให้หน้าเว็บอ่านเอง ได้ใหญ่สุด */
export const MAX_RAW_PREVIEW = 150 * 1024 * 1024;
/** เนื้อไฟล์ข้อความที่ส่งมาแสดงได้มากสุด */
export const MAX_TEXT_PREVIEW = 3 * 1024 * 1024;
/** หน้าเอกสารที่แสดงได้มากสุด — เกินนี้ให้ดาวน์โหลดไปดูต่อ */
export const MAX_PREVIEW_PAGES = 100;

export type PreviewKind =
  | "pages" | "sheet" | "text" | "image" | "video" | "audio" | "model" | "dxf" | "psd" | "archive" | "email" | "none";

export function extOfName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "";
}

/** ไฟล์นี้ดูในแอปแบบไหน — ตัดสินจากนามสกุลของไฟล์ที่เก็บจริง (URL) ไม่ใช่ชื่อที่ผู้ส่งตั้ง */
export function previewKind(url: string): PreviewKind {
  const ext = extOfName(url.split(/[?#]/)[0] ?? "");
  if (SHEET_EXTS.has(ext)) return "sheet";
  if (PAGE_EXTS.has(ext)) return "pages";
  if (TEXT_EXTS.has(ext)) return "text";
  if (IMAGE_EXTS.has(ext)) return "image";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (AUDIO_EXTS.has(ext)) return "audio";
  if (MODEL_EXTS.has(ext)) return "model";
  if (DXF_EXTS.has(ext)) return "dxf";
  if (PSD_EXTS.has(ext)) return "psd";
  if (ARCHIVE_EXTS.has(ext)) return "archive";
  if (EMAIL_EXTS.has(ext)) return "email";
  return "none";
}

/** วิดีโอที่เซิร์ฟเวอร์แปลงไว้ให้เบราว์เซอร์เล่นได้ */
export function previewVideoKey(fileKey: string): string {
  return `${fileKey}.preview.mp4`;
}

/** PDF ที่แปลงจาก Office เก็บไว้ใช้ซ้ำ */
export function previewPdfKey(fileKey: string): string {
  return `${fileKey}.preview.pdf`;
}

/** รูปหน้า n (เริ่ม 1) เก็บไว้ใช้ซ้ำ */
export function previewPageKey(fileKey: string, page: number): string {
  return `${fileKey}.p${page}.png`;
}

/** URL ของ route หน้าดูไฟล์ */
export function previewApi(fileUrl: string, q: "info" | "text" | "raw" | "list" | "video" | { page: number }): string {
  const base = `/api/file-preview?file=${encodeURIComponent(fileUrl)}`;
  if (typeof q === "string") return `${base}&${q}=1`;
  return `${base}&page=${q.page}`;
}

/** แยก CSV แบบง่าย (รองรับ "…" และ "" ข้างใน) — ไว้แสดงเป็นตาราง ไม่ใช่ตัวอ่านเต็มรูปแบบ */
export function parseCsv(text: string, maxRows = 500, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (rows.length >= maxRows) return rows;
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
