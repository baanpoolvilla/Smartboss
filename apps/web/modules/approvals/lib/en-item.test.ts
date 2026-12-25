import { describe, expect, it } from "vitest";
import { enApprovalDetail, enApprovalTitle } from "./en-item";

describe("รายการรออนุมัติภาษาอังกฤษ", () => {
  it("คนใช้ไทยได้ข้อความเดิม", () => {
    expect(enApprovalTitle("ตรวจงาน ล้างแอร์", false)).toBe("ตรวจงาน ล้างแอร์");
    expect(enApprovalDetail("ค้าง 3 รอบ", false)).toBe("ค้าง 3 รอบ");
  });
  it("แปลเฉพาะส่วนที่ระบบประกอบ ข้อความผู้ใช้คงเดิม", () => {
    expect(enApprovalTitle("ตรวจงาน ล้างแอร์", true)).toBe("Check work: ล้างแอร์");
    expect(enApprovalTitle("ขอเลื่อนกำหนดส่งงาน ทาสี", true)).toBe("New task due date: ทาสี");
    expect(enApprovalDetail("ขอเป็น 3 ม.ค. · ฝนตก 5 ธ.ค.", true)).toBe("New date: 3 Jan · ฝนตก 5 ธ.ค.");
    expect(enApprovalDetail("1 ธ.ค. – 3 ธ.ค. · ไปต่างจังหวัด", true)).toBe("1 Dec – 3 Dec · ไปต่างจังหวัด");
    expect(enApprovalDetail("24 ธ.ค. · ตรวจพบ 2 ชม. 30 นาที", true)).toBe("24 Dec · 2 h 30 min found");
    expect(enApprovalDetail("คืน 3 คะแนน · ส่งแล้ว · ภายใน 25 ธ.ค. 23:59", true)).toBe("Return 3 points · ส่งแล้ว · by 25 Dec 23:59");
  });
});
