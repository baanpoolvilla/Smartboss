import assert from "node:assert/strict";
import test from "node:test";

import { isVideoUrl, videoExtOf } from "../wo-media";
import { appendLinks, cleanLink } from "../wo-links";

const ftyp = (brand: string) => new Uint8Array([0, 0, 0, 24, ...Buffer.from("ftyp" + brand)]);

test("ชนิดวิดีโอจากเนื้อไฟล์: webm / mp4 / mov · HEIC และรูปไม่นับ", () => {
  assert.equal(videoExtOf(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]), "a.webm"), "webm");
  assert.equal(videoExtOf(ftyp("isom"), "a.mp4"), "mp4");
  assert.equal(videoExtOf(ftyp("qt  "), "IMG_1.MOV"), "mov");
  assert.equal(videoExtOf(ftyp("heic"), "a.heic"), null);
  assert.equal(videoExtOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]), "x.mp4"), null);
  assert.ok(isVideoUrl("/api/files/o/a.mov?v=1"));
  assert.ok(!isVideoUrl("/api/files/o/a.webp"));
});

test("ลิงก์: รับ http/https เติม https ให้ · javascript:/ข้อความมั่วถูกทิ้ง · ไม่ซ้ำ", () => {
  assert.equal(cleanLink("youtu.be/abc"), "https://youtu.be/abc");
  assert.equal(cleanLink("javascript:alert(1)"), null);
  assert.equal(cleanLink("สวัสดี ครับ"), null);
  assert.deepEqual(appendLinks("อาการ", ["youtu.be/a", "https://youtu.be/a", "file:///c", ""]), { description: "อาการ\n\nhttps://youtu.be/a", bad: ["file:///c"] });
});
