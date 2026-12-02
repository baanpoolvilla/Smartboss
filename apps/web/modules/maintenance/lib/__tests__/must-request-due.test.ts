import { describe, expect, it } from "vitest";
import { canEditDueDate, mustRequestDueChange } from "@/modules/maintenance/lib/due-request-access";

// Boss ที่ถูกคนอื่นเปิดใบงานให้ ต้องขอเลื่อนไปหาคนเปิดใบ (ผู้ใช้ 2/12/2569)
const boss = { userId: "boss", viewAll: true };
const editDirect = (wo: { createdBy: string | null }, member: boolean) => canEditDueDate(boss, wo) && !mustRequestDueChange(boss, wo, member);

describe("ใครแก้กำหนดส่งเอง / ใครต้องขอเลื่อน", () => {
  it("Boss เป็นผู้รับผิดชอบใบที่คนอื่นเปิด → ต้องขอเลื่อน", () => {
    expect(editDirect({ createdBy: "bee" }, true)).toBe(false);
    expect(mustRequestDueChange(boss, { createdBy: "bee" }, true)).toBe(true);
  });
  it("Boss ไม่ได้รับผิดชอบ / เปิดใบเอง / ใบไม่มีคนเปิด → แก้เองได้เหมือนเดิม", () => {
    expect(editDirect({ createdBy: "bee" }, false)).toBe(true);
    expect(editDirect({ createdBy: "boss" }, true)).toBe(true);
    expect(editDirect({ createdBy: null }, true)).toBe(true);
  });
});
