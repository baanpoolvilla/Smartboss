/**
 * หาว่ารายการไหน "ถูกลบ" ระหว่างข้อมูล JSON ก้อนเก่ากับก้อนใหม่ — TOR แถว 144
 * ข้อมูลของโมดูลรายงานและงานเก็บเป็นก้อน ฐานข้อมูลจึงเห็นแค่การแก้แถว ไม่เห็นว่ามีอะไรหายข้างใน
 *
 * รายการ = object ที่มี id และอยู่ในอาร์เรย์ · แก้ค่า / สลับลำดับ / ย้ายไปอยู่ใต้รายการอื่น ไม่นับว่าลบ
 * ลบตัวแม่ = รายงานเฉพาะแม่ (ลูกข้างในนับไว้ใน children) · ไม่เก็บเนื้อความ
 */
export interface RemovedItem {
  /** ชื่ออาร์เรย์ที่เคยอยู่ เช่น posts, replies, comments, checklist */
  in: string;
  id: string;
  parentId?: string;
  authorId?: string;
  name?: string;
  children?: number;
}

type Node = RemovedItem & { up: Node | null; matched: boolean };
type Obj = Record<string, unknown>;

const AUTHOR_FIELDS = ["authorId", "createdBy", "createdById", "uploadedBy", "addedBy", "byUserId", "reporterId", "ownerId", "userId"];
const NAME_FIELDS = ["name", "title"];

const firstString = (o: Obj, fields: string[]) => {
  for (const f of fields) if (typeof o[f] === "string" && o[f]) return o[f] as string;
  return undefined;
};

function collect(value: unknown, collection: string, up: Node | null, out: Node[]): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      const o = item as Obj | null;
      if (o && typeof o === "object" && !Array.isArray(o) && typeof o.id === "string") {
        const node: Node = {
          in: collection,
          id: o.id,
          parentId: up?.id,
          authorId: firstString(o, AUTHOR_FIELDS),
          name: firstString(o, NAME_FIELDS)?.slice(0, 80),
          up,
          matched: false,
        };
        out.push(node);
        for (const [key, child] of Object.entries(o)) collect(child, key, node, out);
      } else {
        collect(item, collection, up, out);
      }
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value as Obj)) collect(child, key, up, out);
  }
}

export function removedItems(before: unknown, after: unknown, rootName = "items"): RemovedItem[] {
  const old: Node[] = [];
  const next: Node[] = [];
  collect(before, rootName, null, old);
  if (old.length === 0) return [];
  collect(after, rootName, null, next);

  // จับคู่ที่เดิมก่อน (แม่เดิม) แล้วที่เหลือค่อยจับคู่ข้ามแม่ = ย้าย · นับจำนวน เพราะ id ย่อยซ้ำกันข้ามแม่ได้
  const match = (keyOf: (n: Node) => string) => {
    const left = new Map<string, number>();
    for (const n of next) if (!n.matched) left.set(keyOf(n), (left.get(keyOf(n)) ?? 0) + 1);
    const used = new Map<string, number>();
    for (const n of old) {
      if (n.matched) continue;
      const k = keyOf(n);
      if ((left.get(k) ?? 0) === 0) continue;
      left.set(k, left.get(k)! - 1);
      used.set(k, (used.get(k) ?? 0) + 1);
      n.matched = true;
    }
    for (const n of next) {
      const k = keyOf(n);
      if (n.matched || !used.get(k)) continue;
      used.set(k, used.get(k)! - 1);
      n.matched = true;
    }
  };
  match((n) => JSON.stringify([n.up?.in, n.up?.id, n.in, n.id]));
  match((n) => JSON.stringify([n.in, n.id]));

  const out = new Map<Node, RemovedItem>();
  for (const n of old) {
    if (n.matched) continue;
    let top: Node | null = null;
    for (let p = n.up; p; p = p.up) if (!p.matched) top = p;
    if (top) {
      // แม่ถูกลบอยู่แล้ว (แม่มาก่อนลูกในลำดับการเก็บเสมอ)
      const parent = out.get(top)!;
      parent.children = (parent.children ?? 0) + 1;
      continue;
    }
    const { up: _up, matched: _matched, ...item } = n;
    out.set(n, item);
  }
  return [...out.values()];
}
