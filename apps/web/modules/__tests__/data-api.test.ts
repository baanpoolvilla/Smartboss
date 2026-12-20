// TOR แถว 8, 63, 69: ข้อมูลที่ผ่าน API กลางต้องได้ชนิดเดิมกลับมาครบ และปิดเป็นค่าเริ่มต้น
import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";

import { decode, encode } from "../../lib/data-api/codec";
import { apiReadEnabled } from "../../lib/data-api/internal";

test("Date, Decimal, BigInt, Map, Set, undefined และคีย์ $t กลับมาเหมือนเดิม", () => {
  const value = { at: new Date("2026-12-20T03:04:05.678Z"), money: new Prisma.Decimal("1234.50"), big: BigInt(12), map: new Map([["a", new Set([1, 2])]]), none: undefined, list: [null, undefined, "x"], tricky: { $t: "d", v: 1 } };
  const back = decode<typeof value>(encode(value));
  assert.deepEqual(back.at, value.at);
  assert.equal(back.money.toString(), "1234.5");
  assert.ok(Prisma.Decimal.isDecimal(back.money));
  assert.equal(back.big, BigInt(12));
  assert.deepEqual([...back.map.get("a")!], [1, 2]);
  assert.ok("none" in back && back.none === undefined);
  assert.deepEqual(back.list, value.list);
  assert.deepEqual(back.tricky, value.tricky);
  assert.throws(() => encode({ x: new (class Secret {})() }));
  assert.equal(apiReadEnabled({}), false);
});
