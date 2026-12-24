import { describe, expect, it } from "vitest";

import { canReviewTaskHere, type ReviewFacts } from "./task-rules";

const facts = (o: Partial<ReviewFacts> = {}): ReviewFacts => ({ userId: "me", superAdmin: false, owner: false, departments: [{ id: "d1", headId: "head" }], settings: { headsCanReview: true, extraReviewerIds: [] }, ...o });
const task = { departmentIds: ["d1"], assignedById: "boss", assigneeIds: ["staff"] };

describe("canReviewTaskHere", () => {
  it("คนทั่วไปตรวจไม่ได้", () => expect(canReviewTaskHere(task, facts())).toBe(false));
  it("คนมอบหมายที่ไม่ได้ทำเอง ตรวจได้", () => {
    expect(canReviewTaskHere(task, facts({ userId: "boss" }))).toBe(true);
    expect(canReviewTaskHere({ ...task, assigneeIds: ["boss"] }, facts({ userId: "boss" }))).toBe(false);
  });
  it("หัวหน้าแผนกและผู้ตรวจที่ตั้งไว้", () => {
    expect(canReviewTaskHere(task, facts({ userId: "head" }))).toBe(true);
    expect(canReviewTaskHere(task, facts({ userId: "head", settings: { headsCanReview: false, extraReviewerIds: [] } }))).toBe(false);
    expect(canReviewTaskHere(task, facts({ settings: { headsCanReview: true, extraReviewerIds: ["me"] } }))).toBe(true);
  });
  it("เจ้าของบริษัทตรวจเฉพาะงานที่ไม่มีคนอื่นตรวจได้", () => {
    expect(canReviewTaskHere(task, facts({ owner: true }))).toBe(false);
    expect(canReviewTaskHere({ departmentIds: [], assigneeIds: ["staff"] }, facts({ owner: true }))).toBe(true);
  });
});
