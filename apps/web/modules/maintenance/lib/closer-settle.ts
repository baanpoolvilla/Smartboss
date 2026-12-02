/**
 * ผู้ปิดงานจบใบเอง (ผู้ใช้ 2/12/2569) — สวิตช์รายบริษัท performance_settings.closer_settle ค่าตั้งต้นปิด
 *   ทุกข้อยังตรวจ ผ่าน/ไม่ผ่าน ตามเดิม (ผู้ใช้ 2/12/2569 "ต้องให้ boss ตรวจผ่านไม่ผ่านด้วย") — ที่ข้ามคือขั้นผู้บันทึกค่าใช้จ่าย
 *   ไม่มีค่าใช้จ่าย = ตรวจผ่านแล้วจบ · รู้ราคาแล้ว = ใส่ราคา ตรวจผ่านแล้วลงยอดให้ จบ
 *   ยังไม่รู้ราคา = ทางเดิมทุกอย่าง (ตรวจ → ผู้บันทึกลงยอด)
 *   ใบที่ไม่ต้องตรวจ (PM อัตโนมัติ) = จบตอนกดยืนยัน
 */
export type CloseMode = "none" | "price" | "later";

export interface SettleLine {
  name: string;
  qty: number;
  price: number;
  houseId: string;
}

/** เพดานคอลัมน์ amount Decimal(12,2) */
const MAX = 9_999_999_999.99;
const num = (raw: string) => {
  const clean = raw.replace(/[\s,฿]/g, "");
  return clean === "" ? NaN : Number(clean);
};
const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** ยอดของบรรทัด — อ่านไม่ออก/ไม่เกิน 0 = null */
export function lineTotal(qty: string, price: string): number | null {
  const q = num(qty);
  const p = num(price);
  if (!Number.isFinite(q) || !Number.isFinite(p) || q <= 0 || p <= 0) return null;
  const t = money(q * p);
  return t > 0 && t <= MAX ? t : null;
}

/** อ่านบรรทัดจากฟอร์ม — มีบรรทัดไหนไม่ครบ คืนข้อความบอก */
export function readSettleLines(
  raw: { name: string; qty: string; price: string; houseId: string }[],
  houseIds: string[],
): { lines: SettleLine[] } | { error: string } {
  if (raw.length === 0 || raw.length > 50) return { error: "ใส่รายการอย่างน้อย 1 รายการ" };
  const lines: SettleLine[] = [];
  for (const r of raw) {
    const name = r.name.trim().slice(0, 200);
    if (!name) return { error: "ใส่ด้วยว่าจ่ายค่าอะไร" };
    if (lineTotal(r.qty, r.price) === null) return { error: `"${name}" ใส่จำนวนและราคาเป็นตัวเลขมากกว่า 0` };
    // ใบบ้านเดียวไม่ต้องเลือกบ้าน · ใบหลายบ้านต้องเลือก ไม่เดาให้
    const houseId = r.houseId || (houseIds.length === 1 ? houseIds[0]! : "");
    if (!houseIds.includes(houseId)) return { error: `"${name}" เลือกบ้านที่จ่าย` };
    lines.push({ name, qty: num(r.qty), price: num(r.price), houseId });
  }
  if (lines.reduce((n, l) => n + money(l.qty * l.price), 0) > MAX) return { error: "จำนวนเงินเกินกว่าที่ระบบรับได้" };
  return { lines };
}

/** "ล้างแอร์ 10 × 400 บาท" · จำนวน 1 = ชื่ออย่างเดียว */
export function lineText(l: SettleLine): string {
  return l.qty === 1 ? l.name : `${l.name} ${l.qty.toLocaleString("en-US")} × ${l.price.toLocaleString("en-US")} บาท`;
}

/** รวมเป็นบ้านละแถว (ใบหลายบ้านลงยอดจริงของแต่ละบ้าน) */
export function settleByHouse(lines: SettleLine[], houseName: (id: string) => string): Map<string, { amount: number; description: string }> {
  const ids = [...new Set(lines.map((l) => l.houseId))];
  const out = new Map<string, { amount: number; description: string }>();
  for (const id of ids) {
    const own = lines.filter((l) => l.houseId === id);
    out.set(id, {
      amount: money(own.reduce((n, l) => n + money(l.qty * l.price), 0)),
      // ใส่ชื่อบ้านกันยอดเท่ากันถูกรวมเป็นชุดเดียว (groupExpenseBatches)
      description: own.map(lineText).join(" · ") + (ids.length > 1 ? ` · ${houseName(id)}` : ""),
    });
  }
  return out;
}

/** เหตุผลที่จบเองไม่ได้ (ไปทางเดิม) · null = จบเองได้ */
export function settleBlockReason(o: { isPrivate: boolean; hasExpense: boolean; hold: boolean }): string | null {
  if (o.isPrivate) return "ใบส่วนตัว ปิดตามขั้นตอนปกติ";
  if (o.hasExpense) return "ใบนี้มีค่าใช้จ่ายลงไว้แล้ว ส่งงานตามขั้นตอนปกติ";
  if (o.hold) return "ใบนี้มีใบสั่งซื้อหรือใบเบิกที่ยังไม่จบ ระบบจะลงยอดให้เองตอนจบ ส่งงานตามขั้นตอนปกติ";
  return null;
}
