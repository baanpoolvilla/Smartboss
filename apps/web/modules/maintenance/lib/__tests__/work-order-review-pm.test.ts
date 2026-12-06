import test from "node:test";
import assert from "node:assert/strict";
import { canReviewOrder, needsReview, reviewerOf } from "../work-order-review.ts";

const manual = { autoCreated: false, pmRoundDate: null, isPrivate: false, createdBy: "opener" };
const pmAuto = { autoCreated: true, pmRoundDate: new Date("2026-12-04"), isPrivate: false, createdBy: null };

test("ใบที่คนเปิด: ตรวจเหมือนเดิม (ไม่ขึ้นกับสวิตช์ PM)", () => {
  assert.equal(needsReview(manual, true), true);
  assert.equal(needsReview(manual, false), false);
  assert.equal(needsReview(manual, true, { enabled: true, owner: "x" }), true);
  assert.equal(needsReview({ ...manual, isPrivate: true }, true), false);
});

test("ใบ PM อัตโนมัติ: เดิมไม่ตรวจ · เปิดสวิตช์ PM + มีคนสร้างแผน = ตรวจ", () => {
  assert.equal(needsReview(pmAuto, true), false); // เหมือนเดิม
  assert.equal(needsReview(pmAuto, true, { enabled: false, owner: "creator" }), false);
  assert.equal(needsReview(pmAuto, false, { enabled: true, owner: "creator" }), true); // ไม่ขึ้นกับสวิตช์ใบทั่วไป
  assert.equal(needsReview(pmAuto, true, { enabled: true, owner: null }), false); // แผนเก่าไม่มีคนสร้าง
});

test("คนตรวจใบ PM = คนสร้างแผน · บอสตรวจได้เสมอ · ใบทั่วไปไม่เปลี่ยน", () => {
  assert.equal(reviewerOf(pmAuto, "creator"), "creator");
  assert.equal(reviewerOf(manual, "creator"), "opener");
  assert.equal(reviewerOf(pmAuto), null);
  assert.equal(canReviewOrder(pmAuto, "creator", false, "creator"), true);
  assert.equal(canReviewOrder(pmAuto, "other", false, "creator"), false);
  assert.equal(canReviewOrder(pmAuto, "boss", true, "creator"), true);
  assert.equal(canReviewOrder(manual, "opener", false), true);
});
