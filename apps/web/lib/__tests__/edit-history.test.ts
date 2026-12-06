import { test } from "node:test";
import assert from "node:assert/strict";
import { appendEditHistory, MAX_EDIT_HISTORY, readEditHistory } from "../edit-history";

test("bad JSON from the database reads as empty, never throws", () => {
  assert.deepEqual(readEditHistory(null), []);
  assert.deepEqual(readEditHistory("x"), []);
  assert.deepEqual(readEditHistory([1, null, { body: "no time" }, { at: "t", body: 5 }]), [{ at: "t", body: null }]);
});
test("append keeps order and the old text", () => {
  const at = new Date("2026-12-06T03:00:00Z");
  assert.deepEqual(appendEditHistory([{ at: "a", body: "v1" }], "v2", at), [
    { at: "a", body: "v1" },
    { at: "2026-12-06T03:00:00.000Z", body: "v2" },
  ]);
});
test("capped at 20 - oldest dropped", () => {
  let h: unknown = [];
  for (let i = 0; i < 30; i++) h = appendEditHistory(h, `v${i}`, new Date(i * 1000));
  const list = readEditHistory(h);
  assert.equal(list.length, MAX_EDIT_HISTORY);
  assert.equal(list[0]!.body, "v10");
  assert.equal(list.at(-1)!.body, "v29");
});
