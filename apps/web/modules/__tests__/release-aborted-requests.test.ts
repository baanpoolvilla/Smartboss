import test from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { releaseAbortedRequests } from "../../lib/release-aborted-requests";

setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;
const als = new AsyncLocalStorage<{ id: number }>();

/** คำขอหลายตัวจบในรอบเดียวกัน แล้วมีคนถือไว้แค่ตัวแรก — คืนจำนวนคำขอที่ยังค้างในหน่วยความจำ */
async function stillHeld(n: number): Promise<number> {
  const refs: WeakRef<object>[] = [];
  let first: AbortController | null = null;
  await new Promise<void>((resolve) => {
    let left = n;
    for (let i = 0; i < n; i++) {
      const store = { id: i };
      refs.push(new WeakRef(store));
      als.run(store, () =>
        setImmediate(() => {
          const c = new AbortController();
          c.abort();
          if (i === 0) first = c;
          if (--left === 0) resolve();
        }),
      );
    }
  });
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 5));
    gc();
  }
  assert.ok(first);
  return refs.filter((r) => r.deref()).length;
}

test("คำขอที่ยกเลิกแล้วไม่ลากคำขอข้างเคียงไว้ในหน่วยความจำ", async (t) => {
  const before = await stillHeld(50);
  releaseAbortedRequests();
  releaseAbortedRequests(); // เรียกซ้ำไม่ห่อซ้อน
  const after = await stillHeld(50);
  t.diagnostic(`ค้างก่อนแก้ ${before} · หลังแก้ ${after}`);
  assert.ok(after <= 2, `ยังค้าง ${after} คำขอ`);

  const c = new AbortController();
  const why = new Error("x");
  c.abort(why);
  assert.equal(c.signal.aborted, true);
  assert.equal(c.signal.reason, why);
  c.abort("ครั้งที่สอง");
  assert.equal(c.signal.reason, why);
});
