import { describe, expect, it } from "vitest";

import { maintenanceVerb, verbOf } from "./log-verb";

describe("verbOf", () => {
  it("แยกเพิ่ม แก้ไข ลบ อนุมัติ", () => {
    expect(["สร้าง สั่งซื้ออุปกรณ์ PO-2569-0001", "สร้างงาน", "ลง OT"].map(verbOf)).toEqual(["add", "add", "add"]);
    expect(["แก้ไข บ้าน", "เปลี่ยนสถานะ ใบงาน", "แก้ฐานค่าจ้าง", "ปิดใช้งานผู้ใช้"].map(verbOf)).toEqual(["edit", "edit", "edit", "edit"]);
    expect(["ลบผู้ใช้", "ยกเลิกใบลา", "ลบ OT"].map(verbOf)).toEqual(["delete", "delete", "delete"]);
    expect(["อนุมัติ", "ไม่อนุมัติใบลา"].map(verbOf)).toEqual(["approve", "approve"]);
  });

  it("อย่างอื่นไม่ถูกนับเป็นการแก้ข้อมูล", () => {
    expect(["เข้าสู่ระบบสำเร็จ", "ลงเวลาด้วยมือถือ", "ความคิดเห็น ใบงาน"].map(verbOf)).toEqual(["other", "other", "other"]);
  });
});

describe("maintenanceVerb", () => {
  it("อนุมัติ/ยกเลิกที่บันทึกเป็นเปลี่ยนสถานะ ถูกแยกออกมา", () => {
    const cases = ["อนุมัติ PR ฉุกเฉิน ยอด ฿1", "ยกเลิก: ซื้อแล้ว", "ตรวจแล้ว ผ่าน", "รับของ PO-1", "เปลี่ยนสถานะ รอ → เสร็จ"].map((s) => maintenanceVerb("status", s));
    expect(cases).toEqual(["อนุมัติ", "ยกเลิก", "ตรวจงาน", null, null]);
    expect(cases.slice(0, 3).map((w) => verbOf(`${w} ใบงาน`))).toEqual(["approve", "delete", "approve"]);
    expect(maintenanceVerb("comment", "ลบแล้วหรือยัง")).toBeNull();
  });
});
