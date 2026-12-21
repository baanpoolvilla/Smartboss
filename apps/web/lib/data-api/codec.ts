import { Prisma } from "@prisma/client";

/** ส่งข้อมูลผ่าน API โดยคงชนิดเดิม (Date, Decimal, BigInt, Map, Set, undefined) หน้าจอจึงใช้โค้ดเดิมได้ */
export function encode(value: unknown): string {
  return JSON.stringify(wrap(value));
}

function wrap(v: unknown): unknown {
  if (v === undefined) return { $t: "u" };
  // ฟังก์ชันและชิ้นส่วนหน้าจอส่งผ่าน API ไม่ได้ — แจ้งทันที ดีกว่าหายเงียบแล้วไปพังที่หน้าจอ
  if (typeof v === "function") throw new Error("data-api: ส่งฟังก์ชันไม่ได้");
  if (v !== null && typeof v === "object" && "$$typeof" in v) throw new Error("data-api: ส่งชิ้นส่วนหน้าจอ (React element) ไม่ได้");
  if (typeof v === "bigint") return { $t: "n", v: v.toString() };
  if (v === null || typeof v !== "object") return v;
  if (v instanceof Date) return { $t: "d", v: v.getTime() };
  if (Prisma.Decimal.isDecimal(v)) return { $t: "c", v: (v as Prisma.Decimal).toString() };
  if (v instanceof Map) return { $t: "m", v: [...v].map(([k, x]) => [wrap(k), wrap(x)]) };
  if (v instanceof Set) return { $t: "s", v: [...v].map(wrap) };
  if (Array.isArray(v)) return v.map(wrap);
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) throw new Error(`data-api: ส่งชนิด ${proto?.constructor?.name} ไม่ได้`);
  const entries = Object.entries(v).map(([k, x]) => [k, wrap(x)]);
  const out = Object.fromEntries(entries);
  return "$t" in out ? { $t: "o", v: entries } : out;
}

export function decode<T>(text: string): T {
  return unwrap(JSON.parse(text)) as T;
}

function unwrap(v: unknown): unknown {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(unwrap);
  const o = v as { $t?: string; v?: unknown };
  switch (o.$t) {
    case "u": return undefined;
    case "n": return BigInt(o.v as string);
    case "d": return new Date(o.v as number);
    case "c": return new Prisma.Decimal(o.v as string);
    case "m": return new Map((o.v as [unknown, unknown][]).map(([k, x]) => [unwrap(k), unwrap(x)]));
    case "s": return new Set((o.v as unknown[]).map(unwrap));
    case "o": return Object.fromEntries((o.v as [string, unknown][]).map(([k, x]) => [k, unwrap(x)]));
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unwrap(x)]));
}
