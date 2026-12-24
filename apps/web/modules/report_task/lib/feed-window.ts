import { deepEqual } from "./store-delta";

/**
 * ฟีดรายงานแบบถือไม่ครบ (TOR แถว 153) — ฟังก์ชันล้วน ยังไม่มีหน้าจอใช้ (FEED_WINDOW ปิดอยู่)
 *
 * ของเดิม: เครื่องถือทุกโพสต์ แล้วบันทึกทั้งก้อน ⇒ โพสต์ที่ไม่อยู่ในก้อน = ถูกลบ
 * แบบนี้: เครื่องถือบางส่วน จึงห้ามตีความ "ไม่มีในมือ" ว่าลบเด็ดขาด — เครื่องต้องบอกทีละรายการว่า เพิ่ม/แก้/ลบ อะไร
 *   add     รายการใหม่ · มี id นี้อยู่แล้ว = ไม่ทับ
 *   edit    { base: ที่เห็นก่อนแก้, mine: หลังแก้ } · มีคนลบไปแล้ว = ไม่คืนชีพ · มีคนแก้ด้วย = รวมทีละช่อง
 *   remove  ฉบับที่ถืออยู่ตอนกดลบ (ต้องส่งทั้งรายการ ยืนยันว่าเคยเห็น)
 *   set     ช่องอื่นที่ไม่ใช่รายการ { base, mine }
 */
export const FEED_LISTS = ["posts", "topics", "albums", "pinnedLinks", "submitterGroups"] as const;
export type FeedList = (typeof FEED_LISTS)[number];
type Obj = Record<string, unknown>;
export type FeedItem = Obj & { id: string };
export interface ListWrite {
  add?: FeedItem[];
  edit?: { base: FeedItem; mine: FeedItem }[];
  remove?: FeedItem[];
}
export interface FeedWrite {
  lists?: Partial<Record<FeedList, ListWrite>>;
  set?: Record<string, { base?: unknown; mine: unknown }>;
}
export interface FeedWriteResult {
  next: Obj;
  changed: boolean;
  /** ไม่ได้ทำตามที่ขอ — เครื่องควรขอรายการนี้ใหม่ */
  skipped: { list: FeedList; id: string; why: "exists" | "gone" }[];
}
export class FeedWriteError extends Error {}

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isItem = (v: unknown): v is FeedItem => isObj(v) && typeof v.id === "string" && v.id !== "";
const isItems = (v: unknown): v is FeedItem[] => Array.isArray(v) && v.every(isItem);
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** รวมสามทาง: เอาของปัจจุบันเป็นหลัก แล้วใส่เฉพาะที่ฉันเปลี่ยนจาก base */
export function merge3(base: unknown, mine: unknown, current: unknown): unknown {
  if (deepEqual(base, mine) || deepEqual(mine, current)) return current;
  if (deepEqual(base, current)) return mine;
  // ลบทั้งช่อง (เช่น เอาหัวใจอันสุดท้ายออก) ตอนคนอื่นเพิ่มเข้ามา = ลบเฉพาะของที่ฉันเห็น
  if (mine === undefined && [isItems, isTexts].some((is) => is(base) && is(current))) {
    const left = merge3(base, [], current) as unknown[];
    return left.length > 0 ? left : undefined;
  }
  if (isObj(mine) && isObj(current)) {
    const b = isObj(base) ? base : {};
    const out: Obj = {};
    for (const k of new Set([...Object.keys(current), ...Object.keys(mine)])) {
      const v = merge3(b[k], mine[k], current[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  // [] นับเป็นได้ทั้งสองแบบ จึงดูจากฝั่งที่ไม่ว่าง
  if (isItems(mine) && isItems(current) && (mine.length > 0 || current.length > 0)) {
    const before = new Map((isItems(base) ? base : []).map((x) => [x.id, x]));
    const my = new Map(mine.map((x) => [x.id, x]));
    const have = new Set(current.map((x) => x.id));
    return [
      ...current.filter((x) => my.has(x.id) || !before.has(x.id)).map((x) => (my.has(x.id) ? merge3(before.get(x.id), my.get(x.id), x) : x)),
      ...mine.filter((x) => !have.has(x.id) && !before.has(x.id)),
    ];
  }
  // รายชื่อคน (อ่านแล้ว/กดหัวใจ): หลายคนกดพร้อมกันต้องอยู่ครบ
  if (isTexts(mine) && isTexts(current)) {
    const before = isTexts(base) ? base : [];
    return [...current.filter((x) => mine.includes(x) || !before.includes(x)), ...mine.filter((x) => !current.includes(x) && !before.includes(x))];
  }
  return mine;
}

function listOf(data: Obj, list: FeedList): FeedItem[] {
  const v = data[list];
  if (v === undefined || v === null) return [];
  if (!isItems(v)) throw new FeedWriteError(`${list}: ข้อมูลเดิมไม่ใช่รายการที่มี id`);
  return v;
}

function checkWrite(write: unknown): asserts write is FeedWrite {
  if (!isObj(write)) throw new FeedWriteError("รูปแบบคำขอไม่ถูกต้อง");
  for (const k of Object.keys(write)) if (k !== "lists" && k !== "set") throw new FeedWriteError(`ไม่รับช่อง ${k}`);
  if (write.lists !== undefined && !isObj(write.lists)) throw new FeedWriteError("lists ไม่ถูกต้อง");
  if (write.set !== undefined && !isObj(write.set)) throw new FeedWriteError("set ไม่ถูกต้อง");
  for (const [list, w] of Object.entries(write.lists ?? {})) {
    if (!(FEED_LISTS as readonly string[]).includes(list) || !isObj(w)) throw new FeedWriteError(`ไม่รู้จักรายการ ${list}`);
    for (const k of Object.keys(w)) if (k !== "add" && k !== "edit" && k !== "remove") throw new FeedWriteError(`${list}: ไม่รับ ${k}`);
    const { add = [], edit = [], remove = [] } = w as ListWrite;
    if (!isItems(add) || !isItems(remove) || !Array.isArray(edit)) throw new FeedWriteError(`${list}: รูปแบบไม่ถูกต้อง`);
    // โพสต์ย่อ (feed-index.ts) ไม่มีเนื้อหา ห้ามกลายเป็นของจริง
    if (add.some((x) => x.light)) throw new FeedWriteError(`${list}: เพิ่มแบบย่อไม่ได้`);
    if (!edit.every((e) => isObj(e) && isItem(e.base) && isItem(e.mine) && e.base.id === e.mine.id)) throw new FeedWriteError(`${list}: การแก้ต้องมีฉบับก่อนแก้`);
    const ids = [...add.map((x) => x.id), ...edit.map((e) => e.mine.id), ...remove.map((x) => x.id)];
    if (new Set(ids).size !== ids.length) throw new FeedWriteError(`${list}: id ซ้ำในคำขอเดียวกัน`);
  }
  for (const [k, v] of Object.entries(write.set ?? {})) {
    // กันส่งรายการทั้งก้อนมาทับ
    if ((FEED_LISTS as readonly string[]).includes(k)) throw new FeedWriteError(`${k} ต้องส่งทีละรายการ`);
    if (k === "__proto__" || !isObj(v) || !("mine" in v)) throw new FeedWriteError(`set.${k} ไม่ถูกต้อง`);
  }
}

/** ใส่สิ่งที่เครื่องเปลี่ยนลงบนฟีดปัจจุบัน · ไม่แก้ `current` · รายการที่ไม่ได้สั่งลบต้องอยู่ครบเสมอ (ไม่ครบ = throw ไม่บันทึก) */
export function applyFeedWrite(current: unknown, write: unknown): FeedWriteResult {
  checkWrite(write);
  if (!isObj(current)) throw new FeedWriteError("ยังไม่มีฟีด");
  const next: Obj = { ...current };
  const skipped: FeedWriteResult["skipped"] = [];
  let changed = false;

  for (const [name, w] of Object.entries(write.lists ?? {})) {
    const list = name as FeedList;
    const now = listOf(current, list);
    const have = new Set(now.map((x) => x.id));
    const edits = new Map((w.edit ?? []).map((e) => [e.mine.id, e]));
    const removed = new Set((w.remove ?? []).map((x) => x.id));
    for (const id of edits.keys()) if (!have.has(id)) skipped.push({ list, id, why: "gone" });

    const out: FeedItem[] = [];
    for (const item of now) {
      if (removed.has(item.id)) {
        changed = true;
        continue;
      }
      const e = edits.get(item.id);
      const merged = e ? (merge3(e.base, e.mine, item) as FeedItem) : item;
      if (merged !== item && !deepEqual(merged, item)) changed = true;
      out.push(merged);
    }
    for (const item of w.add ?? []) {
      const old = now.find((x) => x.id === item.id);
      // ส่งซ้ำเพราะเน็ตหลุด = มีอยู่แล้ว ไม่ทับ (อาจมีคนคอมเมนต์ไปแล้ว)
      if (old) {
        if (!deepEqual(old, item)) skipped.push({ list, id: item.id, why: "exists" });
        continue;
      }
      out.push(item);
      changed = true;
    }

    const kept = new Set(out.map((x) => x.id));
    for (const item of now) if (!kept.has(item.id) && !removed.has(item.id)) throw new FeedWriteError(`${list}: ${item.id} หายโดยไม่ได้สั่งลบ`);
    next[list] = out;
  }

  for (const [k, { base, mine }] of Object.entries(write.set ?? {})) {
    const v = merge3(base, mine, current[k]);
    if (deepEqual(v, current[k])) continue;
    changed = true;
    next[k] = v;
  }
  return { next, changed, skipped };
}

/* ───────────── อ่านทีละช่วง ───────────── */

export const WINDOW_SIZE = 50;
const WINDOW_MAX = 200;
const timeOf = (p: Obj) => (typeof p.createdAt === "string" ? Date.parse(p.createdAt) || 0 : 0);
const newestFirst = (a: FeedItem, b: FeedItem) => timeOf(b) - timeOf(a) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

export interface FeedWindow {
  /** ใหม่ก่อน */
  posts: FeedItem[];
  /** ส่งกลับมาเป็น before เพื่อขอชุดที่เก่ากว่า · null = หมดแล้ว */
  next: string | null;
  total: number;
  /** ช่องอื่นของฟีด (ห้อง อัลบั้ม ฯลฯ) — เฉพาะชุดแรก */
  rest?: Obj;
}

/** โพสต์ล่าสุดทีละชุด · ตำแหน่งอ้างด้วยเวลา+id ไม่ใช่ลำดับที่ จึงไม่ข้าม/ซ้ำเมื่อมีคนโพสต์หรือลบระหว่างเลื่อน */
export function feedWindow(data: unknown, opts: { topicId?: string; before?: string; limit?: number } = {}): FeedWindow {
  const feed = isObj(data) ? data : {};
  const all = listOf(feed, "posts").filter((p) => !opts.topicId || p.topicId === opts.topicId).sort(newestFirst);
  const limit = Math.max(1, Math.min(Math.floor(opts.limit ?? WINDOW_SIZE) || WINDOW_SIZE, WINDOW_MAX));
  let from = all;
  if (opts.before) {
    const m = /^(\d+)_(.+)$/s.exec(opts.before);
    if (!m) throw new FeedWriteError("before ไม่ถูกต้อง");
    const cursor = { id: m[2]!, createdAt: new Date(Number(m[1])).toISOString() };
    from = all.filter((p) => newestFirst(cursor, p) < 0);
  }
  const posts = from.slice(0, limit);
  const last = posts[posts.length - 1];
  const out: FeedWindow = { posts, next: last && from.length > posts.length ? `${timeOf(last)}_${last.id}` : null, total: all.length };
  if (!opts.before) {
    const { posts: _posts, ...rest } = feed;
    out.rest = rest;
  }
  return out;
}

/** โพสต์ตาม id (เปิดจากลิงก์แจ้งเตือน / รวมของใหม่ตอนบันทึกชน) */
export function feedPostsByIds(data: unknown, ids: string[]): { posts: FeedItem[]; missing: string[] } {
  const want = new Set(ids);
  const posts = listOf(isObj(data) ? data : {}, "posts").filter((p) => want.has(p.id));
  const found = new Set(posts.map((p) => p.id));
  return { posts, missing: [...want].filter((id) => !found.has(id)) };
}
