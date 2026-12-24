// TOR แถว 14, 152: รูปลงเวลาเป็น WebP · แปลงไม่ได้ต้องได้รูปเดิม
import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";

import { checkinPhotoToWebp } from "../../lib/storage/checkin-photo";

const jpeg = async (width: number, height: number) =>
  (await sharp({ create: { width, height, channels: 3, background: "#888", noise: { type: "gaussian", mean: 128, sigma: 30 } } }).jpeg({ quality: 95 }).toBuffer()).toString("base64");

test("รูปลงเวลา: JPG → WebP และรูปเดิมได้ผลเดิมทุกครั้ง (ตัวตรวจรูปซ้ำยังใช้ได้)", async () => {
  const photo = { base64: await jpeg(400, 300), contentType: "image/jpeg" as const };
  const a = await checkinPhotoToWebp(photo, {});
  assert.equal(a.contentType, "image/webp");
  assert.equal((await sharp(Buffer.from(a.base64, "base64")).metadata()).format, "webp");
  assert.equal((await checkinPhotoToWebp(photo, {})).base64, a.base64);
});

test("รูปลงเวลา: ไฟล์เสีย ใหญ่เกิน หรือปิดสวิตช์ = รูปเดิม", async () => {
  const bad = { base64: Buffer.from("not an image at all").toString("base64"), contentType: "image/jpeg" as const };
  assert.equal(await checkinPhotoToWebp(bad, {}), bad);
  const huge = { base64: (await sharp({ create: { width: 5000, height: 4000, channels: 3, background: "#888" } }).jpeg().toBuffer()).toString("base64"), contentType: "image/jpeg" as const };
  assert.equal(await checkinPhotoToWebp(huge, {}), huge);
  const photo = { base64: await jpeg(100, 100), contentType: "image/jpeg" as const };
  assert.equal(await checkinPhotoToWebp(photo, { IMAGE_WEBP: "0" }), photo);
});

test("รูปลงเวลา: รูปจากมือถือที่หมุนด้วย EXIF ไม่ตะแคง", async () => {
  const input = await sharp(Buffer.from(await jpeg(400, 300), "base64")).withMetadata({ orientation: 6 }).jpeg({ quality: 95 }).toBuffer();
  const out = await sharp(Buffer.from((await checkinPhotoToWebp({ base64: input.toString("base64"), contentType: "image/jpeg" }, {})).base64, "base64")).metadata();
  assert.deepEqual([out.format, out.width, out.height], ["webp", 300, 400]);
});
