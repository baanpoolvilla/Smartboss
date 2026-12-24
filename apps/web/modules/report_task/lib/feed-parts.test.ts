import { describe, expect, it } from "vitest";
import { assembleFeed, partBody, partCount, splitFeed, wholeBody } from "./feed-parts";

const feed = (n: number) => ({ topics: [{ id: "t" }], posts: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, text: `"รายงาน", [${i}]` })), albums: [] });

describe("แบ่งส่งฟีดรายงาน", () => {
  for (const n of [0, 1, 99, 100, 101, 1933]) {
    it(`${n} โพสต์: ทั้งก้อนและแบบประกอบได้ข้อมูลเดิมครบ ลำดับเดิม`, async () => {
      const data = feed(n);
      const p = splitFeed(data)!;
      expect(JSON.parse(wholeBody(p))).toEqual(data);
      const first = JSON.parse(partBody(p, 0)!);
      const got = await assembleFeed(first, partCount(p), async (i) => JSON.parse(partBody(p, i)!).posts);
      expect(got).toEqual(data);
      expect(partBody(p, partCount(p))).toBeNull();
    });
  }
  it("มีแต่ posts / รูปอื่น", () => {
    expect(JSON.parse(wholeBody(splitFeed({ posts: [{ id: "a" }] })!))).toEqual({ posts: [{ id: "a" }] });
    expect(splitFeed(null)).toBeNull();
    expect(splitFeed({ topics: [] })).toBeNull();
  });
  it("ชุดใดชุดหนึ่งพลาดหรือว่าง = ไม่คืนข้อมูลที่ขาด", async () => {
    await expect(assembleFeed({ posts: [1] }, 3, async (i) => { if (i === 2) throw new Error("x"); return [i]; })).rejects.toThrow();
    await expect(assembleFeed({ posts: [1] }, 2, async () => [])).rejects.toThrow();
  });
});
