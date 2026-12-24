/**
 * แบ่งส่งฟีดรายงานทีละชุด (TOR แถว 153, 159) — ใช้ร่วมกันทั้งเซิร์ฟเวอร์และเบราว์เซอร์
 *
 * prod 24/12/2569: ฟีด 1,933 โพสต์ ~6 MB ส่งทีเดียว p95 1,073 ms · แบ่งแล้วแต่ละคำขอเล็กลง
 * เบราว์เซอร์ต้องประกอบให้ครบทุกชุดของ "เลขรุ่นเดียวกัน" ก่อนใส่ลง store เสมอ — ถือไม่ครบแล้วบันทึกกลับ
 * จะกลายเป็น "ลบโพสต์ที่ขาด" · ไม่ครบ/รุ่นเปลี่ยน = โหลดทั้งก้อนแบบเดิม
 */
export const FEED_PART_SIZE = 100;

/** head = ทุกช่องยกเว้น posts · chunks = โพสต์ทีละชุด (JSON ไม่มีวงเล็บ) */
export type FeedParts = { head: string; chunks: string[] };

/** รูปไม่ใช่ { posts: [...] } = null (ส่งทั้งก้อนแบบเดิม) */
export function splitFeed(payload: unknown, size = FEED_PART_SIZE): FeedParts | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const { posts, ...rest } = payload as Record<string, unknown>;
  if (!Array.isArray(posts)) return null;
  const chunks: string[] = [];
  for (let i = 0; i < posts.length; i += size) chunks.push(JSON.stringify(posts.slice(i, i + size)).slice(1, -1));
  return { head: JSON.stringify(rest), chunks };
}

function withPosts(head: string, posts: string): string {
  return head === "{}" ? `{"posts":[${posts}]}` : `${head.slice(0, -1)},"posts":[${posts}]}`;
}

/** ทั้งก้อน (คำขอแบบเดิม) */
export const wholeBody = (p: FeedParts) => withPosts(p.head, p.chunks.join(","));

/** ชุดที่ 0 มีช่องอื่นครบ + โพสต์ชุดแรก · ชุดถัดไปมีแต่โพสต์ · ไม่มีชุดนั้น = null */
export function partBody(p: FeedParts, index: number): string | null {
  if (index === 0) return withPosts(p.head, p.chunks[0] ?? "");
  const chunk = p.chunks[index];
  return chunk === undefined ? null : `{"posts":[${chunk}]}`;
}

export const partCount = (p: FeedParts) => Math.max(1, p.chunks.length);

/** ดึงชุดที่ 1..n-1 พร้อมกันไม่เกิน concurrency แล้วต่อท้ายชุดแรกตามลำดับเดิม · พลาดชุดเดียว = โยน error ให้ผู้เรียกโหลดเต็ม */
export async function assembleFeed<T extends { posts?: unknown[] }>(
  first: T,
  total: number,
  fetchPart: (index: number) => Promise<unknown[]>,
  concurrency = 4,
): Promise<T> {
  if (total <= 1) return first;
  const rest: unknown[][] = new Array(total - 1);
  let next = 1;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, total - 1) }, async () => {
      while (next < total) {
        const i = next++;
        const posts = await fetchPart(i);
        if (!Array.isArray(posts) || posts.length === 0) throw new Error("feed part missing");
        rest[i - 1] = posts;
      }
    }),
  );
  return { ...first, posts: [...(first.posts ?? []), ...rest.flat()] };
}
