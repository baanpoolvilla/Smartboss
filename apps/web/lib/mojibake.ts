/**
 * ซ่อมข้อความที่ภาษาไทย (UTF-8) ถูกอ่านผิดเป็นตารางอักษรอื่น — เช่น "สติกเกอร์" กลายเป็น "α╕¬α╕..." (DOS CP437)
 * เจอกับชื่อไฟล์ที่แตกมาจาก ZIP บน Windows ที่ไม่ได้ตั้งธง UTF-8 (ผู้ใช้ 21/12/2569 ชื่อสติกเกอร์เป็นตัวประหลาด)
 *
 * ลองตาราง CP437 · CP850 · Windows-1252 ตามลำดับ ใช้อันแรกที่ย้อนกลับเป็น UTF-8 ที่ถูกต้องและมีอักษรไทย
 * ทำเฉพาะเมื่อ: ไม่มีอักษรไทยอยู่แล้ว · ทุกตัวอักษรย้อนกลับเป็นไบต์ได้ · มีไบต์สูง ≥ 3 ตัว
 * ข้อความปกติ (อังกฤษ ตัวเลข ไทยที่ถูกต้อง) คืนเดิมทุกกรณี
 */
const CP437_HIGH =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";
const CP850_HIGH =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0";
/** Windows-1252 ช่วง 0x80–0x9F (ที่เหลือ 0xA0–0xFF ตรงกับ Unicode ตรง ๆ) · ช่องว่าง = ไม่ได้กำหนด */
const CP1252_80_9F = "€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ";

function tableOf(high: string): Map<string, number> {
  const m = new Map<string, number>();
  [...high].forEach((ch, i) => {
    if (!m.has(ch)) m.set(ch, 0x80 + i);
  });
  return m;
}
const cp1252 = (() => {
  const m = new Map<string, number>();
  [...CP1252_80_9F].forEach((ch, i) => {
    if (ch !== "\u0000") m.set(ch, 0x80 + i);
  });
  for (let b = 0xa0; b <= 0xff; b++) m.set(String.fromCharCode(b), b);
  // ถอดแบบ ISO-8859-1 ล้วน (ไม่ใช่ 1252) ไบต์ 0x80–0x9F จะเป็นอักขระควบคุม U+0080–U+009F
  for (let b = 0x80; b <= 0x9f; b++) if (!m.has(String.fromCharCode(b))) m.set(String.fromCharCode(b), b);
  return m;
})();
const TABLES: Map<string, number>[] = [tableOf(CP437_HIGH), tableOf(CP850_HIGH), cp1252];

const THAI = /[\u0E00-\u0E7F]/;

function tryTable(input: string, table: Map<string, number>): string | null {
  const bytes: number[] = [];
  let high = 0;
  for (const ch of input) {
    const code = ch.codePointAt(0)!;
    if (code < 0x80) {
      bytes.push(code);
      continue;
    }
    const b = table.get(ch);
    if (b === undefined) return null;
    bytes.push(b);
    high++;
  }
  if (high < 3) return null; // ไบต์สูงน้อยเกินไป เช่น "café" — ไม่แตะ
  try {
    // stream: true = ยอมให้ท้ายข้อความเป็นอักษรที่ถูกตัดกลางคัน (ชื่อถูกตัด 40 ตัวตอนอัปโหลด) แล้วทิ้งเศษนั้น — ไบต์เสียตรงกลางยังถือว่าผิด
    const out = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes), { stream: true });
    return THAI.test(out) ? out : null;
  } catch {
    return null;
  }
}

export function repairMojibake(input: string): string {
  if (!input || THAI.test(input)) return input;
  for (const table of TABLES) {
    const out = tryTable(input, table);
    if (out) return out;
  }
  return input;
}
