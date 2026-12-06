import test from "node:test";
import assert from "node:assert/strict";
import { compressedName, fitWithin, shouldCompress } from "../../../../lib/image-compress.ts";

test("fitWithin: ย่อด้านยาวสุดให้ไม่เกินเพดาน รักษาสัดส่วน ไม่ขยายรูปเล็ก", () => {
  assert.deepEqual(fitWithin(4000, 3000, 2560), { w: 2560, h: 1920 });
  assert.deepEqual(fitWithin(3000, 4000, 2560), { w: 1920, h: 2560 });
  assert.deepEqual(fitWithin(800, 600, 2560), { w: 800, h: 600 });
});

test("shouldCompress: เฉพาะรูปที่ย่อได้และ ≥ 1 MB", () => {
  assert.equal(shouldCompress({ type: "image/jpeg", size: 5_000_000 }), true);
  assert.equal(shouldCompress({ type: "image/jpeg", size: 200_000 }), false);
  assert.equal(shouldCompress({ type: "image/gif", size: 5_000_000 }), false);
  assert.equal(shouldCompress({ type: "application/pdf", size: 5_000_000 }), false);
});

test("compressedName: เปลี่ยนนามสกุลเป็น .jpg", () => {
  assert.equal(compressedName("IMG_1.HEIC"), "IMG_1.jpg");
  assert.equal(compressedName("a.b.png"), "a.b.jpg");
  assert.equal(compressedName("noext"), "noext.jpg");
});
