import { describe, expect, it } from "vitest";

import { removedItems } from "./removed-items";

const feed = () => ({
  topics: [{ id: "t1", name: "ห้อง" }],
  posts: [
    { id: "p1", authorId: "u1", title: "รายงาน", replies: [{ id: "r1", authorId: "u2", body: "ลับ" }], images: [{ id: "i1" }] },
    { id: "p2", authorId: "u2", replies: [], images: [] },
  ],
});

describe("หารายการที่ถูกลบจากข้อมูลก้อน (TOR แถว 144)", () => {
  it("แก้ข้อความ สลับลำดับ เพิ่ม ติ๊ก = ไม่มีอะไรถูกลบ", () => {
    const next = feed();
    next.posts.reverse();
    (next.posts[1] as { title?: string }).title = "แก้";
    next.posts[0]!.replies = [{ id: "r9", authorId: "u1", body: "x" }];
    expect(removedItems(feed(), next)).toEqual([]);
  });

  it("ลบความเห็น = หนึ่งรายการ พร้อมแม่และคนเขียน ไม่เก็บเนื้อความ", () => {
    const next = feed();
    next.posts[0]!.replies = [];
    expect(removedItems(feed(), next)).toEqual([{ in: "replies", id: "r1", parentId: "p1", authorId: "u2" }]);
  });

  it("ย้ายไปใต้รายการอื่นไม่นับว่าลบ", () => {
    const next = feed();
    next.posts[1]!.replies = next.posts[0]!.replies.splice(0) as never;
    expect(removedItems(feed(), next)).toEqual([]);
  });

  it("ลบโพสต์ทั้งอัน = แถวของโพสต์แถวเดียว นับลูกไว้", () => {
    const next = feed();
    next.posts.shift();
    expect(removedItems(feed(), next)).toEqual([{ in: "posts", id: "p1", authorId: "u1", name: "รายงาน", children: 2 }]);
  });

  it("id ย่อยซ้ำกันข้ามแม่: ลบของแม่ไหนก็รายงานแม่นั้น", () => {
    const before = [{ id: "a", sections: [{ id: "s1" }] }, { id: "b", sections: [{ id: "s1" }] }];
    const after = [{ id: "a", sections: [{ id: "s1" }] }, { id: "b", sections: [] }];
    expect(removedItems(before, after, "projects")).toEqual([{ in: "sections", id: "s1", parentId: "b" }]);
  });

  it("ก้อนเดิมว่าง หรือไม่ใช่รายการ = ไม่มีอะไร", () => {
    expect(removedItems(null, feed())).toEqual([]);
    expect(removedItems({ a: 1, list: ["x", "y"] }, { list: [] })).toEqual([]);
  });
});
