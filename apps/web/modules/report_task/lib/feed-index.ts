import { extractMentionedIds, mentionMarker, type MentionType } from "./report-feed-rich-text";
import { FEED_LISTS, FeedWriteError, type FeedItem } from "./feed-window";
import type { StoreDelta } from "./store-delta";

/**
 * สารบัญฟีด (TOR แถว 153, FEED_WINDOW=1): ทุกโพสต์แบบ "ย่อ" — ไม่มีชื่อเรื่อง ข้อความ หรือไฟล์แนบ
 * เนื้อหาเต็มโหลดเฉพาะโพสต์ที่เลื่อนไปถึง (ขอด้วย ids)
 *
 * โพสต์ย่อต้องให้ผลเท่าโพสต์เต็มกับทุกอย่างที่นับจากฟีด: ยังไม่อ่าน/จุดแดง/ป้าย NEW · ส่งครบ-สาย-ขาด ·
 * ถูกแท็ก · ตัวกรอง · จำนวนไฟล์กับลิงก์ — จึงเก็บเวลา คน รอบส่ง เครื่องหมายแท็ก และลิงก์ไว้ (ดู feed-index.test.ts)
 * เพิ่มที่ใหม่ที่อ่านช่องอื่นจาก "ทุกโพสต์" ⇒ ต้องเพิ่มช่องนั้นที่นี่ด้วย
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const allHaveId = (v: unknown) => v == null || (Array.isArray(v) && v.every((x) => isObj(x) && typeof x.id === "string" && x.id !== ""));

/** ตรงกับ URL_PATTERN ของแท็บไฟล์ (report-topic-panels.tsx) */
const URL_PATTERN = /https?:\/\/[^\s<>"']+/g;
const MENTION_TYPES: MentionType[] = ["user", "dept", "role", "everyone"];

/** เหลือเฉพาะเครื่องหมายแท็กกับลิงก์ */
function marksOf(text: unknown): string[] {
  if (typeof text !== "string" || text === "") return [];
  const out: string[] = [];
  if (text.includes("@[")) for (const type of MENTION_TYPES) for (const id of extractMentionedIds(text, type)) out.push(mentionMarker(type, id, "-"));
  if (text.includes("http")) out.push(...new Set(text.match(URL_PATTERN) ?? []));
  return out;
}

const lightImages = (v: unknown) => (arr(v) as Obj[]).map((i) => (i.mime === undefined ? { id: i.id } : { id: i.id, mime: i.mime }));
const onlyMe = (v: unknown, me: string) => (arr(v).includes(me) ? [me] : undefined);

/** ช่องที่เก็บทั้งค่า (ไม่มีข้อความยาว) */
const KEEP = ["id", "topicId", "authorId", "createdAt", "tagIds", "roundId", "roundTimeAtSubmission", "excludeFromSubmission", "retroFor", "lateBadgeHidden"] as const;

/** รูปไม่ปกติ (คอมเมนต์/รูปไม่มี id) = ส่งเต็ม เพราะรวมการแก้ทีละรายการไม่ได้ */
export function lightPost(p: FeedItem, me: string): FeedItem {
  const replies = arr(p.replies) as Obj[];
  if (!allHaveId(p.replies) || !allHaveId(p.images) || !replies.every((r) => allHaveId(r.images))) return p;
  const out: Obj = { light: true };
  for (const k of KEEP) {
    const v = p[k];
    if (v !== undefined && v !== null && v !== false && !(Array.isArray(v) && v.length === 0)) out[k] = v;
  }
  const saved = onlyMe(p.savedBy, me);
  const unread = onlyMe(p.unreadFor, me);
  if (p.pinned) out.pinned = true;
  if (saved) out.savedBy = saved;
  if (unread) out.unreadFor = unread;
  // แถบปักหมุดและรายการที่บันทึกไว้โชว์ชื่อโพสต์โดยไม่ต้องเลื่อนไปถึง
  if (p.pinned || saved) out.title = p.title;
  const marks = (arr(p.sections) as Obj[]).flatMap((s) => arr(s?.bullets).flatMap(marksOf));
  if (marks.length > 0) out.sections = [{ id: "light", heading: "", bullets: marks }];
  if (arr(p.images).length > 0) out.images = lightImages(p.images);
  if (replies.length > 0) {
    out.replies = replies.map((r) => {
      const reply: Obj = { id: r.id, authorId: r.authorId, createdAt: r.createdAt, body: marksOf(r.body).join("\n") };
      const mine = onlyMe(r.unreadFor, me);
      if (mine) reply.unreadFor = mine;
      if (arr(r.images).length > 0) reply.images = lightImages(r.images);
      return reply;
    });
  }
  return out as FeedItem;
}

/** ห้อง/อัลบั้ม ฯลฯ ครบ + โพสต์ย่อทุกโพสต์ ลำดับเดิม · ข้อมูลที่บันทึกทีละรายการไม่ได้ (ไม่มี id / id ซ้ำ) = throw ให้เครื่องใช้แบบเดิม */
export function feedIndex(data: unknown, me: string): Obj {
  if (!isObj(data)) throw new FeedWriteError("ยังไม่มีฟีด");
  for (const list of FEED_LISTS) {
    const v = data[list];
    if (!allHaveId(v)) throw new FeedWriteError(`${list}: ข้อมูลเดิมไม่ใช่รายการที่มี id`);
    const ids = (arr(v) as FeedItem[]).map((x) => x.id);
    if (new Set(ids).size !== ids.length) throw new FeedWriteError(`${list}: id ซ้ำ`);
  }
  return { ...data, posts: (arr(data.posts) as FeedItem[]).map((p) => lightPost(p, me)) };
}

/** เปลี่ยนไม่กี่โพสต์ = ส่งเนื้อหาไปเลย ไม่ต้องให้เครื่องถามซ้ำ */
const INLINE_BODIES = 3;

/** ส่วนที่เปลี่ยน — ถ้าหลายโพสต์ (เช่น มีคนเปิดห้องแล้วทั้งห้องกลายเป็นอ่านแล้ว) ส่งแบบย่อ */
export function lightDeltas(deltas: StoreDelta[], me: string): StoreDelta[] {
  const touched = new Set(deltas.flatMap((d) => (d.arrays.posts?.upsert ?? []).map((p) => (p as FeedItem).id)));
  if (touched.size <= INLINE_BODIES) return deltas;
  return deltas.map((d) => {
    const posts = d.arrays.posts;
    if (!posts) return d;
    return { ...d, arrays: { ...d.arrays, posts: { ...posts, upsert: posts.upsert.map((p) => lightPost(p as FeedItem, me)) } } };
  });
}
