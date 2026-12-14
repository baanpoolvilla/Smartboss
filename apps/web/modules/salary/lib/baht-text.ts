/** จำนวนเงินเป็นตัวอักษรไทย — 23625 → "สองหมื่นสามพันหกร้อยยี่สิบห้าบาทถ้วน" (พิมพ์บนสลิปเงินเดือน) */
const DIGIT = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
const PLACE = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];

/** จำนวนเต็มต่ำกว่าหนึ่งล้าน · hasHigher = มีหลักล้านนำหน้า (หลักหน่วยเป็น 1 อ่านว่า "เอ็ด") */
function group(n: number, hasHigher: boolean): string {
  let out = "";
  const s = String(n);
  for (let i = 0; i < s.length; i++) {
    const d = Number(s[i]);
    const place = s.length - 1 - i;
    if (d === 0) continue;
    if (place === 0 && d === 1 && (hasHigher || n > 1)) out += "เอ็ด";
    else if (place === 1 && d === 1) out += "สิบ";
    else if (place === 1 && d === 2) out += "ยี่สิบ";
    else out += DIGIT[d]! + PLACE[place]!;
  }
  return out;
}

function integer(n: number): string {
  if (n < 1_000_000) return group(n, false);
  const rest = n % 1_000_000;
  return `${integer(Math.floor(n / 1_000_000))}ล้าน${rest ? group(rest, true) : ""}`;
}

export function bahtText(amount: number): string {
  if (!Number.isFinite(amount)) return "";
  const satang = Math.round(Math.abs(amount) * 100);
  const baht = Math.floor(satang / 100);
  const st = satang % 100;
  if (satang === 0) return "ศูนย์บาทถ้วน";
  const sign = amount < 0 ? "ลบ" : "";
  const main = baht > 0 ? `${integer(baht)}บาท` : "";
  return `${sign}${main}${st ? `${group(st, false)}สตางค์` : "ถ้วน"}`;
}
