/**
 * กติกากลางว่าไฟล์ชนิดไหนรับได้ — ใช้ทั้งหน้าเว็บและ upload route (ไฟล์นี้ไม่แตะเซิร์ฟเวอร์)
 */

/**
 * รูปถ่ายที่เบราว์เซอร์เปิดและย่อได้จริงไหม — เบราว์เซอร์บางเครื่องรายงานไฟล์ CAD/ออกแบบเป็น
 * `image/vnd.dwg` `image/vnd.dxf` `image/vnd.adobe.photoshop` ถ้าเชื่อแค่ "image/" จะเอาไปย่อ
 * ด้วย canvas แล้วล้มเหลว ไฟล์พวกนี้ต้องส่งไปทั้งก้อนแบบไฟล์ทั่วไป
 */
export function isPhotoFile(type: string): boolean {
  return type.startsWith("image/") && !type.startsWith("image/vnd.");
}

/** โปรแกรมและสคริปต์ที่เปิดแล้วรันบนเครื่องคนรับได้ — ไม่รับทุกที่ทั้งระบบ */
const PROGRAM_EXTS = new Set([
  "exe", "msi", "bat", "cmd", "com", "scr", "pif", "cpl", "dll", "sys",
  "ps1", "psm1", "vbs", "vbe", "js", "jse", "mjs", "wsf", "wsh", "hta", "lnk", "reg", "jar", "apk", "sh",
]);

/** หน้าเว็บที่รันสคริปต์ได้เมื่อเปิด — แชท/คลังไฟล์ไม่รับ ห้องรายงาน/งานรับ .html โดยตั้งใจให้เปิดดูได้ */
const WEB_PAGE_EXTS = new Set(["html", "htm", "xhtml", "shtml", "svg", "php"]);

function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  const raw = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  return raw.replace(/[^a-z0-9]/g, "").slice(0, 12);
}

const blockedMessage = (ext: string) => `ส่งไฟล์ .${ext} ไม่ได้เพื่อความปลอดภัย — ถ้าจำเป็นต้องส่งจริง ให้บีบอัดเป็น .zip ก่อน`;

/** ไฟล์นี้เป็นโปรแกรม/สคริปต์ที่ไม่รับไหม — คืนข้อความบอกผู้ใช้ · รับได้ = null */
export function programFileError(name: string): string | null {
  const ext = extOf(name);
  return PROGRAM_EXTS.has(ext) ? blockedMessage(ext) : null;
}

/** นามสกุลที่ตรวจเนื้อไฟล์ได้จริง — มาถึงทางไฟล์ทั่วไปแปลว่าเนื้อไฟล์ไม่ตรงกับนามสกุล
 * (เช่น เปลี่ยนชื่อ .exe เป็น .pdf) ถ้าเก็บตามนามสกุลจะเสิร์ฟกลับเป็นชนิดที่ไม่จริง */
const SNIFFABLE_EXTS = new Set([
  "jpg", "jpeg", "png", "gif", "webp", "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "zip", "mp4", "webm",
]);

/**
 * นามสกุลสำหรับเก็บไฟล์ชนิดอื่น ๆ (CAD, Photoshop, rar ฯลฯ) — เสิร์ฟกลับเป็น
 * application/octet-stream เท่านั้น จึงดาวน์โหลดอย่างเดียว ไม่เปิดในเบราว์เซอร์
 * ชื่อจริงอยู่กับข้อมูลของแต่ละโมดูล นามสกุลนี้เป็นแค่ส่วนท้าย key ในที่เก็บ
 */
export function genericUploadExt(
  name: string,
  opts: { allowHtml?: boolean } = {}
): { ext: string } | { error: string } {
  const ext = extOf(name);
  // แชทรับ .html/.htm ได้ (ผู้ใช้ 30/11/2569) เหมือนห้องรายงาน — เก็บเป็น .html แล้วเปิดดูบน
  // โดเมนไฟล์ (files.<โดเมน>) ซึ่งอ่านคุกกี้ของแอปไม่ได้ · .svg/.php/.xhtml/.shtml ยังไม่รับ
  if (opts.allowHtml && (ext === "html" || ext === "htm")) return { ext };
  if (PROGRAM_EXTS.has(ext) || WEB_PAGE_EXTS.has(ext)) return { error: blockedMessage(ext) };
  if (SNIFFABLE_EXTS.has(ext)) return { error: `เนื้อไฟล์ไม่ตรงกับนามสกุล .${ext} — ไฟล์อาจเสียหรือถูกเปลี่ยนชื่อมา` };
  return { ext: ext || "bin" };
}

/**
 * รูปแบบไฟล์ที่ใช้ "เปลือก" ร่วมกับชนิดอื่น — ตรวจเนื้อไฟล์แล้วเห็นแค่ zip หรือ mp4 (ผู้ใช้ 30/11/2569)
 * - OpenDocument (.odt .ods .odp) / Apple iWork (.pages .numbers .key) / 3D .3mf / Visio .vsdx เป็น zip
 *   → เดิมเก็บเป็น .zip เปิดดูก็เห็นแต่ไฟล์ข้างใน
 * - รูป HEIC/AVIF จาก iPhone ขึ้นต้นด้วย ftyp เหมือน mp4 → เดิมกลายเป็น "วิดีโอ" ที่เล่นไม่ได้
 * - อีเมล Outlook .msg / Visio .vsd / Publisher .pub ใช้เปลือกเดียวกับ Office รุ่นเก่า → เดิมกลายเป็น .doc
 * คืนนามสกุลที่ควรเก็บ (เป็นไฟล์ทั่วไป) · null = ใช้ผลตรวจเดิม
 */
const ZIP_BASED_EXTS = new Set(["odt", "ods", "odp", "odg", "pages", "numbers", "key", "3mf", "vsdx", "epub", "xps", "oxps"]);
const OLE_BASED_EXTS = new Set(["msg", "vsd", "pub", "mpp"]);
const OLE_MIMES = new Set(["application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint"]);
const FTYP_IMAGE_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1", "avif", "avis"]);

export function containerFormatExt(name: string, sniffed: string | null, bytes: Uint8Array): string | null {
  const ext = extOf(name);
  if (sniffed === "application/zip" && ZIP_BASED_EXTS.has(ext)) return ext;
  if (sniffed && OLE_MIMES.has(sniffed) && OLE_BASED_EXTS.has(ext)) return ext;
  if (sniffed === "video/mp4" && bytes.length >= 12) {
    const brand = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
    if (FTYP_IMAGE_BRANDS.has(brand)) {
      if (ext === "heic" || ext === "heif" || ext === "avif") return ext;
      return brand.startsWith("avi") ? "avif" : "heic";
    }
  }
  return null;
}
