import { describe, expect, it } from "vitest";

import { LruMap } from "@/lib/lru-map";

describe("LruMap", () => {
  it("เกินเพดานแล้วทิ้งตัวที่ไม่ได้ใช้นานสุด", () => {
    const m = new LruMap<string, number>(2);
    m.set("a", 1).set("b", 2);
    expect(m.get("a")).toBe(1); // ใช้ a ล่าสุด
    m.set("c", 3);
    expect([...m.keys()]).toEqual(["a", "c"]);
    m.set("a", 4);
    m.set("d", 5);
    expect([...m.entries()]).toEqual([["a", 4], ["d", 5]]);
  });
});
