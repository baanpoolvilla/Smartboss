import test from "node:test";
import assert from "node:assert/strict";
import { newPostsForReview, parseVerdict } from "../report_task/lib/boss-brief/instant-rules";

const p = (id: string, topicId = "t1") => ({ id, topicId });

test("ตรวจเฉพาะโพสต์ใหม่ในห้องที่เปิด และจำกัดจำนวน", () => {
  const before = { posts: [p("a")] };
  const after = { posts: [p("a"), p("b"), p("c", "other"), p("d"), p("e"), p("f")] };
  assert.deepEqual(newPostsForReview(before, after, ["t1"]).map((x) => x.id), ["b", "d", "e"]);
  assert.deepEqual(newPostsForReview(null, after, ["t1"]), []);
  assert.deepEqual(newPostsForReview(before, before, ["t1"]), []);
});

test("คำตอบ AI: เกรดต่ำต้องแจ้งเสมอ · อ่านไม่ได้ = ไม่แจ้ง", () => {
  assert.deepEqual(parseVerdict('{"attention":false,"grade":"a","reason":"ครบ"}'), { attention: false, grade: "A", reason: "ครบ" });
  assert.equal(parseVerdict('{"attention":false,"grade":"F"}')!.attention, true);
  assert.equal(parseVerdict('{"attention":true,"grade":"B"}')!.attention, true);
  assert.equal(parseVerdict('{"grade":"Z"}'), null);
  assert.equal(parseVerdict("oops"), null);
});
