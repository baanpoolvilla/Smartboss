/**
 * ปิดเลขบัตรประชาชนและเลขบัญชีก่อนส่งข้อความให้ AI — เกินไว้ดีกว่าขาด
 * ไม่แตะยอดเงิน วันที่ แถวตัวเลขในตาราง และเบอร์โทรที่เขียนแบบ 0xx-xxx-xxxx หรือมีคำว่าโทรนำหน้า
 */
const D = "[0-9๐-๙]";
/** ตัวคั่นหนึ่งตัว: ขีดหรือช่องว่าง (ขีดมีช่องว่างรอบได้) */
const SEP = "(?: ?[-‐-―] ?| )";
const START = `(?<![0-9๐-๙.,])`;
const END = `(?![0-9๐-๙]|[.,][0-9๐-๙])`;
const shape = (...groups: number[]) => new RegExp(START + groups.map((n) => `${D}{${n}}`).join(SEP) + END, "g");

const RULES: [RegExp, string][] = [
  [shape(1, 4, 5, 2, 1), "[เลขบัตรประชาชน]"],
  [shape(3, 1, 5, 1), "[เลขบัญชี]"],
  // ธ.ก.ส./ออมสิน ฯลฯ: 12 หลัก
  [shape(3, 1, 7, 1), "[เลขบัญชี]"],
  [shape(4, 1, 6, 1), "[เลขบัญชี]"],
];
/** เลขติดกัน (มีขีดคั่นตรงไหนก็ได้) 10–16 หลัก */
const RUN = new RegExp(`${START}${D}(?:-?${D}){9,15}${END}`, "g");
/** เลขบัตรเครดิต/เดบิต 4-4-4-4 · คั่นด้วยช่องว่างต้องผ่านเลขตรวจสอบด้วย ไม่งั้นแถวตัวเลขในตารางถูกปิดไปด้วย */
const CARD = shape(4, 4, 4, 4);
function validCard(raw: string): boolean {
  const digits = [...raw].flatMap((c) => (/[0-9]/.test(c) ? [Number(c)] : /[๐-๙]/.test(c) ? [c.charCodeAt(0) - 0x0e50] : []));
  const sum = digits.reverse().reduce((t, d, i) => t + (i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : d), 0);
  return digits.length === 16 && sum % 10 === 0;
}
const PHONE_SHAPE = /^[0๐][0-9๐-๙]{1,2}-[0-9๐-๙]{3}-[0-9๐-๙]{4}$/;
const PHONE_WORD = /(?:โทร|เบอร์|มือถือ|tel|phone|mobile|call|hotline|สายด่วน)[^0-9๐-๙\n]{0,20}$/i;
const ACCOUNT_WORD = /(?:บัญชี|พร้อมเพย์|promptpay|account|a\/c)[^0-9๐-๙\n]{0,30}$/i;

export function maskIds(text: string): string {
  let out = text;
  for (const [re, label] of RULES) out = out.replace(re, label);
  out = out.replace(CARD, (run) => (/[-‐-―]/.test(run) || validCard(run) ? "[เลขบัตร]" : run));
  return out.replace(RUN, (run: string, at: number, whole: string) => {
    const before = whole.slice(Math.max(0, at - 50), at);
    const digits = run.replace(/-/g, "").length;
    if (digits === 10 && !ACCOUNT_WORD.test(before) && (PHONE_SHAPE.test(run) || PHONE_WORD.test(before))) return run;
    return digits === 13 ? "[เลขบัตรประชาชน]" : "[เลขบัญชี]";
  });
}
