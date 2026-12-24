/**
 * ฐานข้อมูลจำลองในหน่วยความจำ ใช้ในเทสเท่านั้น — ตีความ where แบบ SQL: เทียบกับ NULL = "ไม่รู้" (ไม่ผ่าน)
 * เงื่อนไขที่ไม่รู้จักโยน error แทนการปล่อยผ่าน · query ที่ไม่มี orgId ชั้นบนสุดโยน error (ตัวกันข้ามบริษัทบนเว็บจริงทำแบบเดียวกัน)
 */
type Row = Record<string, any>;
type Tri = boolean | null;

const val = (v: any) => (v instanceof Date ? v.getTime() : v);
const not = (t: Tri): Tri => (t === null ? null : !t);
const and = (ts: Tri[]): Tri => (ts.includes(false) ? false : ts.includes(null) ? null : true);
const or = (ts: Tri[]): Tri => (ts.includes(true) ? true : ts.includes(null) ? null : false);

function field(v: any, cond: any): Tri {
  if (cond === undefined) return true;
  if (cond === null) return v === null || v === undefined;
  if (typeof cond !== "object" || cond instanceof Date) return v == null ? null : val(v) === val(cond);
  return and(
    Object.entries(cond).map(([op, c]: [string, any]) => {
      if (op === "not" && c === null) return v != null;
      if (v == null) return null;
      if (c instanceof Date && Number.isNaN(c.getTime())) throw new Error("invalid date");
      if (op === "in") return c.map(val).includes(val(v));
      if (op === "notIn") return !c.map(val).includes(val(v));
      if (op === "not") return not(field(v, c));
      if (op === "gte") return val(v) >= val(c);
      if (op === "gt") return val(v) > val(c);
      if (op === "lte") return val(v) <= val(c);
      if (op === "lt") return val(v) < val(c);
      throw new Error(`fake-tx: ไม่รู้จัก ${op}`);
    }),
  );
}

export function matches(row: Row, where: Row = {}): Tri {
  return and(
    Object.entries(where).map(([k, c]) => {
      if (k === "AND") return and((Array.isArray(c) ? c : [c]).map((w: Row) => matches(row, w)));
      if (k === "OR") return or(c.map((w: Row) => matches(row, w)));
      if (k === "NOT") return not(matches(row, c));
      if (!(k in row)) throw new Error(`fake-tx: ไม่มีคอลัมน์ ${k}`);
      return field(row[k], c);
    }),
  );
}

export function fakeTable(rows: () => Row[], log: { op: string; returned: number }[] = []) {
  const find = (where: Row) => {
    if (typeof where?.orgId !== "string") throw new Error("ไม่มี orgId ชั้นบนสุด");
    return rows().filter((r) => matches(r, where) === true);
  };
  return {
    async findMany({ where, orderBy, take, select }: any) {
      const keys: [string, string][] = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : []).flatMap((o: Row) => Object.entries(o));
      let out = find(where).sort((a, b) => {
        for (const [k, dir] of keys) {
          const [x, y] = [val(a[k]), val(b[k])];
          if (x !== y) return (x < y ? -1 : 1) * (dir === "desc" ? -1 : 1);
        }
        return 0;
      });
      if (take !== undefined) out = out.slice(0, take);
      log.push({ op: "findMany", returned: out.length });
      return out.map((r) => (select ? Object.fromEntries(Object.keys(select).map((k) => { if (!(k in r)) throw new Error(`fake-tx: ไม่มีคอลัมน์ ${k}`); return [k, r[k]]; })) : { ...r }));
    },
    async count({ where }: any) {
      return find(where).length;
    },
    async groupBy({ by, where, _sum }: any) {
      const groups = new Map<string, Row[]>();
      for (const r of find(where)) {
        const key = JSON.stringify(by.map((b: string) => val(r[b])));
        groups.set(key, [...(groups.get(key) ?? []), r]);
      }
      return [...groups.values()].map((g) => ({
        ...Object.fromEntries(by.map((b: string) => [b, g[0]![b]])),
        _count: { _all: g.length },
        _sum: Object.fromEntries(Object.keys(_sum ?? {}).map((k) => [k, Math.round(g.reduce((s, r) => s + Number(r[k] ?? 0), 0) * 100) / 100])),
      }));
    },
  };
}
