import { describe, expect, it } from "vitest";

import { isOthersPersonalTask, isPersonalTask, isScoreFreeTask, isSoloProjectTask } from "./personal-task";

const self = { assignedById: "a", assigneeIds: ["a"] };
const project = { projectId: "p", sectionId: "s", dependsOn: [] };

describe("งานที่มอบให้ตัวเอง", () => {
  it("ไม่มีธง = ส่วนตัวแบบเดิม (งานเก่าไม่เปลี่ยน)", () => {
    expect(isPersonalTask(self)).toBe(true);
    expect(isScoreFreeTask(self)).toBe(true);
    expect(isOthersPersonalTask(self, "b")).toBe(true);
  });
  it("เลือก งานที่ต้องทำ = งานปกติ เห็นได้และนับคะแนน", () => {
    const work = { ...self, selfWork: true };
    expect(isPersonalTask(work)).toBe(false);
    expect(isScoreFreeTask(work)).toBe(false);
    expect(isOthersPersonalTask(work, "b")).toBe(false);
  });
  it("ในโปรเจกต์: ไม่มีธง = ป้ายส่วนตัวไม่คิดคะแนน · มีธง = คิดคะแนน", () => {
    expect(isSoloProjectTask({ ...self, project })).toBe(true);
    expect(isScoreFreeTask({ ...self, project })).toBe(true);
    expect(isSoloProjectTask({ ...self, project, selfWork: true })).toBe(false);
    expect(isScoreFreeTask({ ...self, project, selfWork: true })).toBe(false);
  });
});
