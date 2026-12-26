import test from "node:test";
import assert from "node:assert/strict";
import { enOtScanText } from "../../app/(shell)/requests/en-ot-scan";

// ประโยคประกอบแบบเดียวกับ modules/requests/lib/ot-scan.ts
const noEvidence = " · ไม่ได้แนบหลักฐาน — ถามผู้ลงหรือคนสั่งงานก่อนอนุมัติ";
const who = "ผู้ดูแลแก้เวลาวันนั้น (สมชาย (ช่าง)) เข้า 08:00 · ออก 19:00";
const THAI = /[ก-๙]/;

test("ทุกแบบของบรรทัดสแกน OT เป็นอังกฤษ", () => {
  for (const text of [
    `${who} — ไม่ครอบช่วง OT 17:00–20:00${noEvidence}`,
    "ไม่มีสแกนเข้า-ออกวันนั้นในระบบ — ตรวจจากหลักฐานแทน",
    `ไม่มีสแกนเข้า-ออกวันนั้นในระบบ${noEvidence}`,
    "สแกนวันนั้น เข้า 08:00 · ออก 20:00 — ครอบช่วง OT",
    `สแกนวันนั้น เข้า — · ออก 20:00 — ไม่มีสแกนครอบช่วง OT 17:00–20:00${noEvidence}`,
  ]) {
    assert.equal(THAI.test(enOtScanText(text).replace("สมชาย (ช่าง)", "")), false, enOtScanText(text));
  }
});

test("เหตุผลที่คนพิมพ์คงเดิม · ประโยคไม่รู้จักคงเดิม", () => {
  assert.equal(
    enOtScanText(`${who} — ครอบช่วง OT · เหตุผล: ลืมสแกน`),
    "A supervisor corrected that day's time (สมชาย (ช่าง)): in 08:00 · out 19:00 (covers the OT period) · Reason: ลืมสแกน",
  );
  assert.equal(enOtScanText("ข้อความอื่น"), "ข้อความอื่น");
});
