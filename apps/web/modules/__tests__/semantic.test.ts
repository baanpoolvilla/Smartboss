import test from "node:test";
import assert from "node:assert/strict";
import { cosine, needsIndex, rank } from "../report_task/lib/boss-brief/semantic-rules";

test("ความใกล้เคียง: ทิศเดียวกัน = 1 ตั้งฉาก = 0 ขนาดไม่ตรง = 0", () => {
  assert.equal(Math.round(cosine([1, 2], [2, 4]) * 1000), 1000);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([1], [1, 2]), 0);
  assert.equal(cosine([0, 0], [1, 1]), 0);
});

test("ทำดัชนีเฉพาะที่ใหม่/แก้แล้ว จำกัดจำนวน และเรียงตามคะแนน", () => {
  const docs = [{ id: "a", text: "", hash: "1" }, { id: "b", text: "", hash: "2" }, { id: "c", text: "", hash: "3" }];
  assert.deepEqual(needsIndex(docs, new Map([["a", "1"], ["b", "old"]]), 10).map((d) => d.id), ["b", "c"]);
  assert.equal(needsIndex(docs, new Map(), 2).length, 2);
  assert.deepEqual(rank([1, 0], [{ id: "x", embedding: [0, 1] }, { id: "y", embedding: [1, 0] }], 1).map((r) => r.id), ["y"]);
});
