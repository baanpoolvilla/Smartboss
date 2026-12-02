import { describe, expect, it } from "vitest";
import { statusInfo } from "./types";

// เงินยืมของคนที่ยังไม่มีในระบบ — สถานะตามยอดที่ HR กด "หักคืนแล้ว" (2/12/2569)
describe("statusInfo · unlinked advance repayments", () => {
  const base = { approverLevel: "ceo" as const, kind: "advance" as const, status: "paid" as const, beneficiaryKind: "worker" as const, beneficiaryUserId: null, paidTotal: 500, netAmount: 500, clearStatus: null, deductAmount: 0, deductedAt: null };
  it("nothing repaid yet", () => expect(statusInfo(base).label).toBe("จ่ายแล้ว · รอหักคืน"));
  it("partly repaid shows what is left", () => expect(statusInfo({ ...base, repaidTotal: 200 }).label).toBe("จ่ายแล้ว · ค้างคืน ฿300"));
  it("fully repaid", () => expect(statusInfo({ ...base, repaidTotal: 500 }).label).toBe("จ่ายแล้ว · คืนครบแล้ว"));
  it("linked worker unchanged", () => expect(statusInfo({ ...base, beneficiaryUserId: "u1" }).label).toBe("จ่ายแล้ว · หักจากค่าแรงอัตโนมัติ"));
});
