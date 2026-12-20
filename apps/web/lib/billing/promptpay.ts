/** ข้อความใน QR พร้อมเพย์ (มาตรฐาน EMVCo ของไทย) — ใส่ยอดไว้ในตัว ผู้โอนไม่ต้องพิมพ์เอง */
const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

/** CRC-16/CCITT-FALSE */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(text, "ascii")) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** id = เบอร์มือถือ 10 หลัก, เลขบัตร/เลขผู้เสียภาษี 13 หลัก หรือ e-Wallet 15 หลัก · รูปแบบอื่นคืน null */
export function promptPayPayload(id: string, amount: number): string | null {
  const digits = id.replace(/[\s-]/g, "");
  const target = /^0\d{9}$/.test(digits)
    ? tlv("01", `0066${digits.slice(1)}`)
    : /^\d{13}$/.test(digits)
      ? tlv("02", digits)
      : /^\d{15}$/.test(digits)
        ? tlv("03", digits)
        : null;
  if (!target || !(amount > 0)) return null;
  const body =
    tlv("00", "01") + tlv("01", "12") + tlv("29", tlv("00", "A000000677010111") + target) +
    tlv("58", "TH") + tlv("53", "764") + tlv("54", amount.toFixed(2)) + "6304";
  return body + crc16(body);
}
