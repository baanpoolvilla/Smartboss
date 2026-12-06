import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanFixedDates,
  firstLockedRound,
  fixedSlotsBetween,
  nextDueAfterCompletion,
  nextFixedSlot,
} from "../pm-schedule.ts";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);
const AIR = ["03-03", "09-03", "12-03"]; // ล้างแอร์ 3 ครั้งต่อปี (ห่าง 6 · 3 · 3 เดือน)

test("cleanFixedDates: ตัดค่าเพี้ยน/ซ้ำ เรียงตามปฏิทิน", () => {
  assert.deepEqual(cleanFixedDates(["12-03", "03-03", "03-03", "13-01", "02-30", "x", "02-29"]), ["02-29", "03-03", "12-03"]);
  assert.deepEqual(cleanFixedDates(null), []);
});

test("nextFixedSlot: ไล่ 3 มี.ค. → 3 ก.ย. → 3 ธ.ค. → 3 มี.ค. ปีถัดไป", () => {
  assert.equal(iso(nextFixedSlot(AIR, d("2026-01-10"))), "2026-03-03");
  assert.equal(iso(nextFixedSlot(AIR, d("2026-03-03"))), "2026-09-03"); // "หลัง" วันนั้น ไม่นับวันเดียวกัน
  assert.equal(iso(nextFixedSlot(AIR, d("2026-09-04"))), "2026-12-03");
  assert.equal(iso(nextFixedSlot(AIR, d("2026-12-03"))), "2027-03-03");
});

test("29 ก.พ. ปีไม่อธิกสุรทินใช้ 28 ก.พ.", () => {
  assert.equal(iso(nextFixedSlot(["02-29"], d("2026-01-01"))), "2026-02-28");
  assert.equal(iso(nextFixedSlot(["02-29"], d("2027-12-31"))), "2028-02-29");
});

test("ปิดงานตรงเวลา/ล่วงหน้า/ช้า — รอบถัดไปคือวันที่ล็อกไว้วันแรกหลังวันกำหนดหรือวันปิด", () => {
  const pm = { anchorDate: d("2026-03-03"), nextDueDate: d("2026-03-03"), frequency: "monthly", roundsPerYear: null, fixedDates: AIR };
  assert.equal(iso(nextDueAfterCompletion(pm, d("2026-03-03")).nextDue), "2026-09-03");
  assert.equal(iso(nextDueAfterCompletion(pm, d("2026-02-20")).nextDue), "2026-09-03"); // ปิดก่อน ไม่ข้ามรอบ
  assert.equal(iso(nextDueAfterCompletion(pm, d("2026-10-01")).nextDue), "2026-12-03"); // ปิดช้าข้าม 3 ก.ย. → ไม่ย้อนมาซ้ำ
});

test("ไม่ล็อกวัน = ผลเหมือนเดิมทุกประการ", () => {
  const base = { anchorDate: d("2026-01-31"), nextDueDate: d("2026-01-31"), frequency: "monthly", roundsPerYear: null as number | null };
  const a = nextDueAfterCompletion(base, d("2026-01-31"));
  assert.deepEqual(nextDueAfterCompletion({ ...base, fixedDates: [] }, d("2026-01-31")), a);
  assert.deepEqual(nextDueAfterCompletion({ ...base, fixedDates: null }, d("2026-01-31")), a);
  assert.equal(iso(a.nextDue), "2026-02-28");
});

test("fixedSlotsBetween: ช่วงข้ามปี", () => {
  assert.deepEqual(fixedSlotsBetween(AIR, d("2026-11-01"), d("2027-04-01")).map(iso), ["2026-12-03", "2027-03-03"]);
});

test("firstLockedRound: ข้ามวันที่มีใบแล้ว", () => {
  assert.equal(iso(firstLockedRound(AIR, d("2026-03-03"))), "2026-03-03");
  assert.equal(iso(firstLockedRound(AIR, d("2026-03-03"), new Set(["2026-03-03"]))), "2026-09-03");
});
