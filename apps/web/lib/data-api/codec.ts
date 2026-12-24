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
  // ส่วนที่ไม่มีอะไรต้องแปลง (ข้อความ ตัวเลข ล้วน ๆ — ข้อมูลส่วนใหญ่) ใช้ตัวเดิม ไม่สร้างสำเนาทั้งก้อน
  if (Array.isArray(v)) {
    let copy: unknown[] | undefined;
    for (let i = 0; i < v.length; i++) {
      if (!(i in v)) continue;
      const next = wrap(v[i]);
      if (next !== v[i]) (copy ??= v.slice())[i] = next;
    }
    return copy ?? v;
  }
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) throw new Error(`data-api: ส่งชนิด ${proto?.constructor?.name} ไม่ได้`);
  let copy: Record<string, unknown> | undefined;
  for (const key of Object.keys(v)) {
    const value = (v as Record<string, unknown>)[key];
    const next = wrap(value);
    if (next !== value) (copy ??= { ...(v as Record<string, unknown>) })[key] = next;
  }
  const out = copy ?? (v as Record<string, unknown>);
  // ข้อมูลจริงที่มีคีย์ "$t" ต้องห่อไว้ ไม่งั้นตอนแปลงกลับจะถูกอ่านเป็นชนิดพิเศษ
  return Object.prototype.propertyIsEnumerable.call(v, "$t") ? { $t: "o", v: Object.keys(v).map((k) => [k, out[k]]) } : out;
}

export function decode<T>(text: string): T {
  return unwrap(JSON.parse(text)) as T;
}

/** แปลงกลับบนก้อนที่ JSON.parse เพิ่งสร้าง (ไม่มีใครถืออยู่) จึงแก้ในที่ได้ ไม่ต้องสร้างสำเนา */
function unwrap(v: unknown): unknown {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) if (v[i] !== null && typeof v[i] === "object") v[i] = unwrap(v[i]);
    return v;
  }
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
  const record = v as Record<string, unknown>;
  for (const key in record) {
    const value = record[key];
    if (value !== null && typeof value === "object") record[key] = unwrap(value);
  }
  return record;
}
