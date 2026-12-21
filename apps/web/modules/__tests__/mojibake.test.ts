import assert from "node:assert/strict";
import test from "node:test";

import { repairMojibake } from "../../lib/mojibake";

const CP437_HIGH =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";
/** จำลองสิ่งที่ Windows ทำกับชื่อไฟล์ไทย: เอาไบต์ UTF-8 ไปอ่านเป็น CP437 */
const garble = (s: string) => [...Buffer.from(s, "utf8")].map((b) => (b < 0x80 ? String.fromCharCode(b) : CP437_HIGH[b - 0x80])).join("");
/** UTF-8 ที่ถูกอ่านเป็น Windows-1252 (แบบ "à¸ªà¸…") — Buffer ไม่รองรับ จึงทำด้วยมือ: ไบต์ A0–FF = ตัวเดียวกันใน Unicode */
const garbleLatin1 = (s: string) => [...Buffer.from(s, "utf8")].map((b) => String.fromCharCode(b)).join("");

test("ซ่อมชื่อไทยที่เสียรหัส CP437 กลับเป็นเดิม", () => {
  for (const original of ["สติกเกอร์", "แซวเสียเลยนะ", "หยอกเล่นเฉียดฉิว", "ทักทาย 01", "ท่านเจ้าของ-บ้านพัก", "ขอบคุณค่ะ!"]) {
    const bad = garble(original);
    assert.notEqual(bad, original);
    assert.equal(repairMojibake(bad), original, `${original} ← ${bad}`);
  }
});

test("ข้อความปกติไม่ถูกแตะ: ไทยถูกต้อง อังกฤษ ตัวเลข ค่าว่าง", () => {
  for (const s of ["สติกเกอร์", "Thank you", "23", "05", "IMG_1234", "", "café", "ñandú", "ทักทาย hello 2"]) {
    assert.equal(repairMojibake(s), s);
  }
});

test("ข้อความที่ไม่ใช่ CP437 หรือถอดเป็น UTF-8 ไม่ได้ → คืนเดิม ไม่พัง", () => {
  for (const s of ["╕╕╕", "α╕", "αα╕", "日本語タイトル", "Привет"]) {
    assert.equal(repairMojibake(s), s);
  }
});

test("ซ่อมแบบ Latin-1 / Windows-1252 (à¸...) ด้วย", () => {
  for (const original of ["สติกเกอร์", "แซวเสียเลยนะ", "ทักทาย 01"]) {
    const bad = garbleLatin1(original);
    assert.notEqual(bad, original);
    assert.equal(repairMojibake(bad), original, `${original} ← ${bad}`);
  }
});

test("ชื่อที่ถูกตัดที่ 40 ตัวอักษรตอนอัปโหลด (ตัดกลางอักษรไทย) ก็ซ่อมได้", () => {
  const original = "สติกเกอร์ทักทายตอนเช้าสวัสดีครับ";
  for (const cut of [38, 39, 40]) {
    const fixed = repairMojibake(garble(original).slice(0, cut));
    assert.equal(fixed, original.slice(0, Math.floor(cut / 3)), `cut=${cut} → ${fixed}`);
  }
  const numbered = repairMojibake(`23 ${garble(original)}`.slice(0, 40));
  assert.ok(numbered.startsWith("23 สติกเกอร์"), numbered);
});
