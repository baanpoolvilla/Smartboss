import { createHash, randomInt } from "node:crypto";

/** ไม่มี I O 0 1 กันพิมพ์สับสน · 8 ตัว = 40 บิต อายุ 30 นาที ใช้ครั้งเดียว */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_MINUTES = 30;

export function newClaimCode(): string {
  const part = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `SB-${part()}-${part()}`;
}

/** ข้อความนี้เป็นรหัสเชื่อมกลุ่มไหม — ต้องเป็นทั้งข้อความ (มีคำว่า "ผูก" นำหน้าได้) คืนรูปมาตรฐาน */
export function parseClaimCode(text: string): string | null {
  const m = /^\s*(?:ผูก\s*)?SB[-\s]?([A-HJ-NP-Z2-9]{4})[-\s]?([A-HJ-NP-Z2-9]{4})\s*$/i.exec(text);
  return m ? `SB-${m[1]!.toUpperCase()}-${m[2]!.toUpperCase()}` : null;
}

export const hashClaimCode = (code: string) => createHash("sha256").update(code).digest("hex");
