/** ข้อความในไฟล์บริษัทสำหรับค้นตามความหมาย — ส่วนคำนวณล้วน ทดสอบได้ (TOR แถว 50, 51, 111, 112) */
const MB = 1024 * 1024;

/** เพดานต่อไฟล์ก่อนอ่าน — ใหญ่กว่านี้ข้าม */
export const MAX_BYTES = { pdf: 25 * MB, office: 10 * MB, text: 2 * MB } as const;
/** ข้อความที่เก็บต่อไฟล์ (~80 หน้า) */
export const MAX_TEXT_CHARS = 150_000;
export const CHUNK_CHARS = 900;
export const CHUNK_OVERLAP = 100;

export type TextKind = keyof typeof MAX_BYTES;

/** อ่านได้เฉพาะ PDF, Word, Excel, ข้อความ — อื่น ๆ = null */
export function textKindOf(storageKey: string): TextKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(storageKey)?.[1]?.toLowerCase() ?? "";
  if (ext === "pdf") return "pdf";
  if (["doc", "docx", "xls", "xlsx"].includes(ext)) return "office";
  if (["txt", "md"].includes(ext)) return "text";
  return null;
}

/**
 * key ในที่เก็บของไฟล์นี้ — ต้องเป็นของบริษัทนี้เท่านั้น
 * storageKey มาจากหน้าเว็บตอนสร้างไฟล์ จึงตรวจซ้ำก่อนอ่านเนื้อ กันแถวปลอมชี้ไฟล์บริษัทอื่น
 */
export function ownedKey(orgId: string, storageKey: string): string | null {
  const prefix = "/api/files/";
  if (!orgId || !storageKey.startsWith(prefix)) return null;
  const key = storageKey.slice(prefix.length);
  return key.startsWith(`${orgId}/`) && !key.includes("..") ? key : null;
}

/** ตัดอักขระที่ฐานข้อมูลเก็บไม่ได้ และช่องว่างเกิน */
export function cleanText(raw: string): string {
  return raw
    .replace(/\r\n?|\f/g, "\n")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\uFEFF\uFFFD]/g, "")
    .replace(/\u0E4D([\u0E48-\u0E4B]?)\u0E32/g, "$1\u0E33") // PDF มักแยกสระอำเป็นสองตัว
    .replace(/[ \t\u00A0]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT_CHARS)
    .replace(/\p{Surrogate}/gu, "");
}

/** ไฟล์ข้อความ: UTF-8 ก่อน ไม่ใช่ก็ภาษาไทยแบบ Windows เดิม */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-874").decode(bytes);
  }
}

/** ตัดเป็นท่อน ๆ เลือกตัดที่ขึ้นบรรทัด/เว้นวรรคก่อน · ท่อนติดกันซ้อนกันเล็กน้อยกันประโยคขาด */
export function chunkText(text: string, size = CHUNK_CHARS, overlap = CHUNK_OVERLAP): string[] {
  const out: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + size);
    if (end < text.length) {
      const min = start + Math.floor(size * 0.6);
      const line = text.lastIndexOf("\n", end);
      const cut = line > min ? line : text.lastIndexOf(" ", end);
      if (cut > min) end = cut;
      else if (/[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
    }
    const piece = text.slice(start, end).trim();
    if (piece) out.push(piece);
    if (end >= text.length) break;
    let next = Math.max(start + 1, end - overlap);
    if (/[\uDC00-\uDFFF]/.test(text[next]!)) next++;
    start = next;
  }
  return out;
}
