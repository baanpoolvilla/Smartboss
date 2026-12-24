import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hiredOnError, isYmd, shiftStart, splitName, weekPattern } from "../../lib/onboarding/work-rules";

const at = (iso: string) => new Date(`${iso}+07:00`);

describe("shiftStart", () => {
  it("เข้าร่วมก่อนเวลาเข้างาน = ใช้กะวันนี้", () => assert.deepEqual(shiftStart("2026-12-23", "08:00", at("2026-12-23T07:30:00")), { from: "2026-12-23", freeToday: false }));
  it("เข้าร่วมสาย = วันนี้ไม่คิดสาย กะเริ่มพรุ่งนี้", () => assert.deepEqual(shiftStart("2026-12-23", "08:00", at("2026-12-23T10:00:00")), { from: "2026-12-24", freeToday: true }));
  it("ทำงานมาแล้ว 3 ปี ไม่ย้อนหลัง", () => assert.equal(shiftStart("2023-01-01", "08:00", at("2026-12-23T06:00:00")).from, "2026-12-23"));
  it("เริ่มงานวันหน้า", () => assert.deepEqual(shiftStart("2027-01-04", "08:00", at("2026-12-23T10:00:00")), { from: "2027-01-04", freeToday: false }));
  it("หลังเที่ยงคืนไทยแต่ UTC ยังเป็นเมื่อวาน", () => assert.equal(shiftStart("2020-01-01", "08:00", at("2026-12-23T00:30:00")).from, "2026-12-23"));
});

describe("weekPattern", () => {
  it("หยุดเสาร์อาทิตย์", () => {
    const p = weekPattern("work", "rest", [0, 6]);
    assert.deepEqual([p.sunday_shift_id, p.monday_shift_id, p.saturday_shift_id], ["rest", "work", "rest"]);
  });
  it("ไม่มีวันหยุดประจำ", () => assert.deepEqual([...new Set(Object.values(weekPattern("work", null, [])))], ["work"]));
});

describe("ชื่อและวันที่", () => {
  it("แยกชื่อ", () => {
    assert.deepEqual(splitName(" บีม "), { firstName: "บีม", lastName: "" });
    assert.deepEqual(splitName("สมชาย ณ อยุธยา"), { firstName: "สมชาย", lastName: "ณ อยุธยา" });
  });
  it("วันที่ไม่มีจริง", () => assert.equal(isYmd("2026-02-31"), false));
  it("ปี พ.ศ. หลุดมา", () => assert.match(hiredOnError("2569-12-23", at("2026-12-23T10:00:00")) ?? "", /ไกลเกินไป/));
  it("ปกติ", () => assert.equal(hiredOnError("2023-05-01", at("2026-12-23T10:00:00")), null));
});
