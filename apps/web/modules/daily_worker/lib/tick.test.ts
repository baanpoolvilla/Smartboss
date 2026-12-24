import { expect, test } from "vitest";

import { TICK_REASON, tickTimes } from "./tick";

type Row = Parameters<typeof tickTimes>[0];
const row = (over: Partial<Row> = {}) => ({ employmentId: "e1", shift: "08:00–17:00", inAt: null, outAt: null, status: "none", source: null, cell: null, ...over }) as unknown as Row;
const at = (hm: string) => new Date(`2026-12-23T${hm}:00+07:00`);
const D = "2026-12-23";

test("ก่อนเข้ากะติ๊กไม่ได้ ระหว่างกะใส่แค่เวลาเข้า หลังเลิกกะใส่ครบ", () => {
  expect(tickTimes(row(), D, at("07:59"))).toBeNull();
  expect(tickTimes(row(), D, at("08:00"))).toEqual({ inAt: "08:00", outAt: null });
  expect(tickTimes(row(), D, at("17:00"))).toEqual({ inAt: "08:00", outAt: "17:00" });
});

test("ย้อนหลังใส่ครบ ล่วงหน้าไม่ได้", () => {
  expect(tickTimes(row(), "2026-12-20", at("06:00"))).toEqual({ inAt: "08:00", outAt: "17:00" });
  expect(tickTimes(row(), "2026-12-24", at("20:00"))).toBeNull();
});

test("ติ๊กซ้ำหลังเลิกกะเติมเวลาออก แต่ไม่ทับเวลาที่คนแก้เอง", () => {
  const ticked = (reason: string) => row({ inAt: "08:00", cell: { edit: { reason, outAt: null } } } as unknown as Partial<Row>);
  expect(tickTimes(ticked(TICK_REASON), D, at("12:00"))).toBeNull();
  expect(tickTimes(ticked(TICK_REASON), D, at("17:30"))).toEqual({ inAt: "08:00", outAt: "17:00" });
  expect(tickTimes(ticked("ลืมสแกน"), D, at("17:30"))).toBeNull();
});

test("วันหยุด ลา ไม่มา ไม่มีกะ หรือสแกนแล้ว ติ๊กไม่ได้", () => {
  for (const status of ["o", "l", "r", "ns"]) expect(tickTimes(row({ status } as Partial<Row>), D, at("18:00"))).toBeNull();
  expect(tickTimes(row({ shift: null }), D, at("18:00"))).toBeNull();
  expect(tickTimes(row({ inAt: "08:03" }), D, at("18:00"))).toBeNull();
});
