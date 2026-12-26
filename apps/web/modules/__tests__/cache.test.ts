import test from "node:test";
import assert from "node:assert/strict";
import { cached, cacheTtl, uncache } from "../../lib/cache";

test("แคช: ปิดเป็นค่าเริ่มต้น · เปิดแล้วอ่านครั้งเดียวในอายุแคช (ไม่มี Redis ใช้หน่วยความจำ)", async () => {
  assert.equal(cacheTtl({}), 0);
  assert.equal(cacheTtl({ TOR_STRICT: "1" }), 30);
  assert.equal(cacheTtl({ TOR_STRICT: "1", CACHE_TTL_SECONDS: "0" }), 0);
  assert.equal(cacheTtl({ CACHE_TTL_SECONDS: "99999" }), 3600);
  let loads = 0;
  const load = async () => ({ n: ++loads });
  await cached("t:off", load, 0);
  await cached("t:off", load, 0);
  assert.equal(loads, 2);
  assert.deepEqual(await cached("t:on", load, 60), { n: 3 });
  assert.deepEqual(await cached("t:on", load, 60), { n: 3 });
  assert.equal(loads, 3);
});

test("แคช: เปิด → ปิด → แก้สิทธิ์ → เปิดกลับ ต้องไม่ได้ชุดเก่า", async () => {
  process.env.CACHE_TTL_SECONDS = "60";
  let n = 0;
  const load = async () => ++n;
  assert.equal(await cached("t:toggle", load), 1);
  process.env.CACHE_TTL_SECONDS = "0";
  await uncache("t:toggle");
  process.env.CACHE_TTL_SECONDS = "60";
  assert.equal(await cached("t:toggle", load), 2);
  delete process.env.CACHE_TTL_SECONDS;
});

test("แคช: ล้างแล้วอ่านใหม่ · ล้างระหว่างกำลังอ่าน ค่าเก่าไม่ถูกเก็บ", async () => {
  process.env.CACHE_TTL_SECONDS = "60";
  let n = 0;
  const load = async () => ++n;
  assert.equal(await cached("t:drop", load), 1);
  assert.equal(await cached("t:drop", load), 1);
  await uncache("t:drop");
  assert.equal(await cached("t:drop", load), 2);
  await uncache("t:drop");
  let release = () => {};
  const slow = cached("t:drop", () => new Promise<number>((r) => (release = () => r(99))));
  await new Promise((r) => setTimeout(r, 5));
  await uncache("t:drop");
  release();
  assert.equal(await slow, 99);
  assert.equal(await cached("t:drop", load), 3);
  delete process.env.CACHE_TTL_SECONDS;
});

test("แคช: ขอคีย์เดียวกันพร้อมกันอ่านครั้งเดียว · ได้สำเนาคนละชุด · อ่านพลาดไม่ถูกจำ · เริ่มอ่านก่อนล้างไม่ใช้ร่วม", async () => {
  let loads = 0;
  const releases: (() => void)[] = [];
  const load = () => new Promise<{ n: number }>((resolve) => {
    const n = ++loads;
    releases.push(() => resolve({ n }));
  });
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const a = cached("t:flight", load, 60);
  const b = cached("t:flight", load, 60);
  await tick();
  assert.equal(loads, 1);
  releases[0]!();
  const [x, y] = await Promise.all([a, b]);
  assert.deepEqual([x, y], [{ n: 1 }, { n: 1 }]);
  assert.notEqual(x, y);

  await uncache("t:flight");
  const before = cached("t:flight", load, 60);
  await tick();
  await uncache("t:flight"); // แก้สิทธิ์ระหว่างกำลังอ่าน
  const afterDrop = cached("t:flight", load, 60);
  await tick();
  assert.equal(loads, 3);
  releases[1]!();
  releases[2]!();
  assert.deepEqual(await before, { n: 2 });
  assert.deepEqual(await afterDrop, { n: 3 });
  assert.deepEqual(await cached("t:flight", load, 60), { n: 3 });

  await assert.rejects(cached("t:fail", async () => Promise.reject(new Error("x")), 60));
  assert.equal(await cached("t:fail", async () => 7, 60), 7);
});
