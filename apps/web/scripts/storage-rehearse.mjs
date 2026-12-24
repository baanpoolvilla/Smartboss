/**
 * ซ้อมย้ายไฟล์ทั้งรอบ: ดูเฉย ๆ → คัดลอก → รันซ้ำ → ส่วนต่าง → ตรวจเทียบ → ถอยกลับ
 *
 *   node apps/web/scripts/storage-rehearse.mjs          # ที่เก็บปลอมในหน่วยความจำ ไม่ต้องมีอะไรเพิ่ม
 *   bash deploy/rehearse-storage-local.sh --minio       # MinIO จริงสองตัวใน Docker
 *
 * ค่า REHEARSE_OLD_ENDPOINT / REHEARSE_NEW_ENDPOINT รับเฉพาะ 127.0.0.1 (กันชี้ไปที่เก็บจริง)
 */
import assert from "node:assert/strict";
import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { s3ClientConfig } from "../lib/storage/s3-compat.mjs";
import { startFakeS3 } from "./storage-fake-s3.mjs";
import { migrate, s3Store } from "./storage-migrate-core.mjs";
import { check } from "./storage-migrate.mjs";

const fakes = [];
async function side(name) {
  let endpoint = process.env[`REHEARSE_${name}_ENDPOINT`];
  if (endpoint) assert.equal(new URL(endpoint).hostname, "127.0.0.1", "ซ้อมได้เฉพาะที่เก็บบนเครื่องตัวเอง");
  else {
    const fake = await startFakeS3({ rejectSse: true });
    fakes.push(fake);
    endpoint = fake.endpoint;
  }
  const t = { bucket: `rehearse-${name.toLowerCase()}-${Date.now()}`, endpoint, region: "us-east-1", accessKeyId: "rehearse", secretAccessKey: "rehearse-secret" };
  await new S3Client(s3ClientConfig(t)).send(new CreateBucketCommand({ Bucket: t.bucket }));
  return { target: t, store: s3Store(t) };
}

const step = (name) => console.log(`✓ ${name}`);
const file = (text) => ({ body: Buffer.from(text), contentType: "text/plain" });

try {
  const old = await side("OLD");
  const fresh = await side("NEW");
  for (const org of ["org-a", "org-b"]) {
    for (let i = 0; i < 20; i++) await old.store.put(`${org}/report/${i}.txt`, file(`${org} ไฟล์ ${i}`));
  }
  const run = (from, to, opts) => migrate({ source: from.store, dest: to.store, ...opts });

  assert.equal(await check(fresh.target, "https://app.example.com", (line) => console.log(`  ${line}`)), true);
  if (fakes.length) assert.ok(fakes[1].requests.some((q) => q.headers.origin === "https://app.example.com"), "ไม่ได้ส่ง Origin ตอนตรวจ CORS");
  step("ตรวจถังใหม่ผ่าน");

  let r = await run(old, fresh);
  assert.deepEqual([r.toCopy, r.copied, (await fresh.store.list()).size], [40, 0, 0]);
  step("ดูเฉย ๆ: พบ 40 ไฟล์ ปลายทางยังว่าง");

  r = await run(old, fresh, { apply: true, prefix: "org-a/" });
  assert.deepEqual([r.copied, r.failed.length], [20, 0]);
  step("คัดลอกเฉพาะบริษัทเดียว (เหมือนหยุดกลางคัน)");

  r = await run(old, fresh, { apply: true });
  assert.deepEqual([r.copied, r.identical], [20, 20]);
  r = await run(old, fresh, { apply: true });
  assert.deepEqual([r.copied, r.identical], [0, 40]);
  step("สั่งต่อได้ และรันซ้ำไม่คัดลอกอะไร");

  await old.store.put("org-a/report/late.txt", file("มาหลังคัดลอกรอบแรก"));
  r = await run(old, fresh, { apply: true });
  assert.equal(r.copied, 1);
  r = await run(old, fresh, { verify: true });
  assert.deepEqual([r.identical, r.missing.length, r.failed.length], [41, 0, 0]);
  step("เก็บส่วนต่าง แล้วตรวจเทียบ sha256 ครบ 41 ไฟล์");

  await fresh.store.put("org-b/report/after-switch.txt", file("อัปโหลดหลังสลับ"));
  r = await run(fresh, old, { apply: true });
  assert.deepEqual([r.copied, r.failed.length], [1, 0]);
  assert.equal((await old.store.get("org-b/report/after-switch.txt")).body.toString(), "อัปโหลดหลังสลับ");
  step("ถอยกลับ: ไฟล์ใหม่ถูกคัดลอกกลับที่เก่า");
  console.log("ซ้อมผ่านทุกขั้น");
} finally {
  for (const fake of fakes) await fake.close();
}
