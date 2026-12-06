import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCommentEdit, MAX_COMMENT_EDITS } from "./comment-edit";
import type { Comment } from "@/modules/report_task/types";

const base: Comment[] = [
  { id: "c1", authorId: "A", message: "ส่งงานพรุ่งนี", createdAt: "2026-12-06T01:00:00Z" },
  { id: "c2", authorId: "B", message: "ok", createdAt: "2026-12-06T01:01:00Z" },
];

test("owner edits: message replaced, old text kept with time", () => {
  const out = applyCommentEdit(base, "c1", "A", "ส่งงานพรุ่งนี้", "2026-12-06T02:00:00Z");
  assert.equal(out[0]!.message, "ส่งงานพรุ่งนี้");
  assert.equal(out[0]!.editedAt, "2026-12-06T02:00:00Z");
  assert.deepEqual(out[0]!.edits, [{ at: "2026-12-06T02:00:00Z", body: "ส่งงานพรุ่งนี" }]);
  assert.equal(out[1], base[1]); // อันอื่นไม่โดน
});
test("someone else cannot edit", () => {
  assert.equal(applyCommentEdit(base, "c1", "B", "แก้ของคนอื่น", "t"), base);
});
test("same text or blank without files = no change", () => {
  assert.equal(applyCommentEdit(base, "c1", "A", "  ส่งงานพรุ่งนี  ", "t"), base);
  assert.equal(applyCommentEdit(base, "c1", "A", "   ", "t"), base);
});
test("blank allowed when the comment has a file", () => {
  const withFile: Comment[] = [{ ...base[0]!, attachments: [{ id: "f", name: "a.jpg", type: "รูปภาพ", size: "1", uploadedBy: "A", uploadedAt: "t" } as never] }];
  const out = applyCommentEdit(withFile, "c1", "A", "", "t2");
  assert.equal(out[0]!.message, "");
  assert.equal(out[0]!.edits?.[0]?.body, "ส่งงานพรุ่งนี");
});
test("history capped at 20, oldest dropped", () => {
  let list = base;
  for (let i = 0; i < 25; i++) list = applyCommentEdit(list, "c1", "A", `v${i}`, `t${i}`);
  assert.equal(list[0]!.edits!.length, MAX_COMMENT_EDITS);
  assert.equal(list[0]!.edits!.at(-1)!.body, "v23");
  assert.equal(list[0]!.message, "v24");
});
