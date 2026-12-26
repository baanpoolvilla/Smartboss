/**
 * บรรทัดเทียบสแกนกับช่วง OT (modules/requests/lib/ot-scan.ts ประกอบเป็นภาษาไทย) → อังกฤษตอนแสดง (TOR แถว 95)
 * ชื่อคนแก้เวลาและเหตุผลที่พิมพ์คงเดิม · ประโยคที่ไม่รู้จัก = คงภาษาไทย
 */
const NO_EVIDENCE = " · ไม่ได้แนบหลักฐาน — ถามผู้ลงหรือคนสั่งงานก่อนอนุมัติ";
const NO_EVIDENCE_EN = " · No evidence attached. Ask whoever filed it or assigned the work before approving";

const who = (name: string, inAt: string, outAt: string) => `A supervisor corrected that day's time (${name}): in ${inAt} · out ${outAt}`;
const WHO = String.raw`^ผู้ดูแลแก้เวลาวันนั้น \((.+?)\) เข้า (\S+) · ออก (\S+)`;

const RULES: [RegExp, (m: RegExpExecArray) => string][] = [
  [new RegExp(`${WHO} — ครอบช่วง OT · เหตุผล: ([\\s\\S]*)$`), (m) => `${who(m[1]!, m[2]!, m[3]!)} (covers the OT period) · Reason: ${m[4]}`],
  [new RegExp(`${WHO} — ไม่ครอบช่วง OT (\\S+)$`), (m) => `${who(m[1]!, m[2]!, m[3]!)} (does not cover the OT period ${m[4]})`],
  [/^ไม่มีสแกนเข้า-ออกวันนั้นในระบบ — ตรวจจากหลักฐานแทน$/, () => "No clock-in/out scan for that day. Check the evidence instead"],
  [/^ไม่มีสแกนเข้า-ออกวันนั้นในระบบ$/, () => "No clock-in/out scan for that day"],
  [/^สแกนวันนั้น เข้า (\S+) · ออก (\S+) — ครอบช่วง OT$/, (m) => `Scans that day: in ${m[1]} · out ${m[2]} (covers the OT period)`],
  [/^สแกนวันนั้น เข้า (\S+) · ออก (\S+) — ไม่มีสแกนครอบช่วง OT (\S+)$/, (m) => `Scans that day: in ${m[1]} · out ${m[2]} (no scan covers the OT period ${m[3]})`],
];

export function enOtScanText(text: string): string {
  const bare = text.endsWith(NO_EVIDENCE) ? text.slice(0, -NO_EVIDENCE.length) : text;
  for (const [re, to] of RULES) {
    const m = re.exec(bare);
    if (m) return to(m) + (bare === text ? "" : NO_EVIDENCE_EN);
  }
  return text;
}

export const enOtScanNote = <T extends { text: string } | null | undefined>(note: T): T => (note ? { ...note, text: enOtScanText(note.text) } : note);
