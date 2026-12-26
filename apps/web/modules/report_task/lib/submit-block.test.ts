import { describe, expect, it } from "vitest";

import type { Task } from "@/modules/report_task/types";
import { submitCheck } from "./submit-block";

const item = (id: string, ownerId: string, done = false, extra: object = {}) => ({ id, text: id, ownerId, done, ...extra });
const shared = (id: string, done = false) => ({ id, text: id, done, shared: true });
const task = (checklist: object[], extra: object = {}) => ({ id: "t", taskMode: "group", assigneeIds: ["me", "you"], checklist, ...extra }) as unknown as Task;

describe("submitCheck", () => {
  it("ปิดทั้งงาน: เช็คลิสต์ไม่ครบยังส่งไม่ได้", () => {
    expect(submitCheck(task([item("a", "me")], { taskMode: "individual", assigneeIds: ["me"] }), "me", [], false)).toEqual({ state: "checklist", left: 1 });
    expect(submitCheck(task([], { taskMode: "individual", assigneeIds: ["me"] }), "me", [], false)).toEqual({ state: "ready", ticks: 0 });
  });
  it("แยกคน: บอกจำนวนข้อที่จะติ๊กให้", () => {
    expect(submitCheck(task([item("a", "me"), item("b", "you")]), "me", [], true)).toEqual({ state: "ready", ticks: 1 });
  });
  it("แยกคน: ไม่มีข้อของตัวเองแต่ข้อช่วยกันทำยังค้าง = ปุ่มต้องไม่กดได้", () => {
    expect(submitCheck(task([item("b", "you"), shared("s")]), "me", [], true)).toEqual({ state: "others", left: 1 });
    expect(submitCheck(task([item("b", "you"), shared("s", true)]), "me", [], true)).toEqual({ state: "ready", ticks: 0 });
  });
  it("แยกคน: ติ๊กของตัวเองครบแล้วรอข้อช่วยกันทำ = ห้ามกดซ้ำ (จะกลายเป็นเอาติ๊กออก)", () => {
    expect(submitCheck(task([item("a", "me", true), shared("s")]), "me", [], true)).toEqual({ state: "others", left: 1 });
  });
  it("แยกคน: ข้อที่มอบต่อแล้วไม่ใช่ของที่กดติ๊กได้", () => {
    const card = { id: "c", parentId: "t", delegation: { fromUserId: "me" }, checklist: [{ sourceItemId: "a" }] } as unknown as Task;
    expect(submitCheck(task([item("a", "me")]), "me", [card], true)).toEqual({ state: "others", left: 1 });
  });
});
