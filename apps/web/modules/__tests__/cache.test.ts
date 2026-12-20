import test from "node:test";
import assert from "node:assert/strict";
import { cached, cacheTtl } from "../../lib/cache";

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
