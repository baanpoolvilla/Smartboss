import assert from "node:assert/strict";
import test from "node:test";

import { fitScale, UPLOAD_IMAGE_MAX_PIXELS } from "../../lib/image-fit";

const size = (w: number, h: number, limit = { maxPixels: UPLOAD_IMAGE_MAX_PIXELS } as { maxPixels?: number; maxEdge?: number }) => {
  const s = fitScale(w, h, limit);
  return [Math.round(w * s), Math.round(h * s)];
};

test("Full HD และภาพแคปหน้าจอมือถือไม่ถูกย่อ", () => {
  assert.deepEqual(size(1920, 1080), [1920, 1080]);
  assert.deepEqual(size(1080, 2400), [1080, 2400]);
  assert.deepEqual(size(640, 480), [640, 480]);
});

test("รูปกล้อง 12MP และ 4K ย่อเหลือไม่เกินเพดานพิกเซล สัดส่วนเดิม", () => {
  assert.deepEqual(size(4032, 3024), [1932, 1449]);
  for (const [w, h] of [[3840, 2160], [3024, 4032], [1440, 3200]] as const) {
    const [nw, nh] = size(w, h);
    assert.ok(nw! * nh! <= UPLOAD_IMAGE_MAX_PIXELS * 1.002, `${w}x${h} → ${nw}x${nh}`);
    assert.ok(Math.abs(nw! / nh! - w / h) < 0.01);
  }
});

test("จำกัดด้าน (โลโก้ 256 / รูปย่อ 480) ได้ผลเดิม · ค่าเพี้ยนไม่พัง", () => {
  assert.deepEqual(size(1000, 500, { maxEdge: 256 }), [256, 128]);
  assert.deepEqual(size(200, 100, { maxEdge: 256 }), [200, 100]);
  assert.equal(fitScale(0, 0, { maxEdge: 256 }), 1);
});
