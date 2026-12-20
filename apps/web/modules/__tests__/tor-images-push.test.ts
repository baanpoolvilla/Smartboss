import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { toWebp } from "../../lib/storage/to-webp";
import { isTransientPushStatus, sendWithRetry } from "../../lib/push-retry";

const noisy = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#888", noise: { type: "gaussian", mean: 128, sigma: 30 } } });

test("webp: แปลง jpg/png และหมุนตาม EXIF", async () => {
  const jpg = await noisy(400, 200).jpeg({ quality: 100 }).withMetadata({ orientation: 6 }).toBuffer();
  const out = await toWebp(jpg, "jpg", "org/maintenance/receipts", {});
  assert.ok(out);
  const meta = await sharp(out).metadata();
  assert.equal(meta.format, "webp");
  assert.deepEqual([meta.width, meta.height], [200, 400]);
  assert.ok(await toWebp(await noisy(100, 100).png().toBuffer(), "png", "org/chat", {}));
});

test("webp: ไม่แตะ pdf, คลังไฟล์บริษัท, สติกเกอร์, ปิดด้วย env, ไฟล์เสีย", async () => {
  const jpg = await noisy(100, 100).jpeg({ quality: 100 }).toBuffer();
  assert.equal(await toWebp(jpg, "pdf", "org/chat", {}), null);
  assert.equal(await toWebp(jpg, "jpg", "org/company-files", {}), null);
  assert.equal(await toWebp(jpg, "jpg", "org/chat/stickers", {}), null);
  assert.equal(await toWebp(jpg, "jpg", "org/chat", { IMAGE_WEBP: "0" }), null);
  assert.equal(await toWebp(Buffer.from("not an image"), "jpg", "org/chat", {}), null);
});

test("push: ลองใหม่เฉพาะตอนปลายทางล่ม และหยุดเมื่อครบรอบ", async () => {
  assert.deepEqual([429, 500, 503, 400, 403, 410].map(isTransientPushStatus), [true, true, true, false, false, false]);
  const queue: (() => void)[] = [];
  const waits: number[] = [];
  let calls = 0;
  const schedule = (fn: () => void, ms: number) => { waits.push(ms); queue.push(fn); };
  await sendWithRetry(async () => (++calls, "retry"), [1, 2], schedule);
  assert.equal(calls, 1);
  while (queue.length) { queue.shift()!(); await new Promise((r) => setImmediate(r)); }
  assert.equal(calls, 3);
  assert.deepEqual(waits, [1, 2]);
  calls = 0;
  await sendWithRetry(async () => (++calls, "done"), [1], schedule);
  assert.equal(calls, 1);
  assert.equal(queue.length, 0);
});
