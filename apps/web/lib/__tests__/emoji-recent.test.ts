import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanEmojiList } from "../emoji-recent";

test("keeps order, drops duplicates and non-strings", () => {
  assert.deepEqual(cleanEmojiList(["👍", "😂", "👍", 5, null, "❤️"]), ["👍", "😂", "❤️"]);
});
test("rejects long text and markup", () => {
  assert.deepEqual(cleanEmojiList(["<script>", "hello world", "x".repeat(40), "🙏"]), ["🙏"]);
});
test("keeps multi-codepoint emoji (family, flag, skin tone)", () => {
  const list = ["👨‍👩‍👧‍👦", "🇹🇭", "👍🏽"];
  assert.deepEqual(cleanEmojiList(list), list);
});
test("caps at 24 and non-array = empty", () => {
  assert.equal(cleanEmojiList(Array.from({ length: 40 }, (_, i) => String.fromCodePoint(0x1f600 + i))).length, 24);
  assert.deepEqual(cleanEmojiList("👍"), []);
});
