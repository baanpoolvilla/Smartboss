/** เงินสดย่อยทยอยโหลด: ยอดต้องเป็นของทั้งเดือนเสมอ รายการเป็นช่วงต้นของรายการเต็ม — TOR แถว 153 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ tx: null as any }));
vi.mock("@smartboss/database", () => ({ prisma: { $transaction: (run: any) => run(db.tx) } }));

import { fakeTable } from "./fake-tx";
import { scrollLimit } from "./page-size";
import { pettyMonth } from "./petty-report";

const HOLDERS = [{ userId: "a", name: "เอ" }, { userId: "b", name: "บี" }];
let entries: any[] = [];

beforeEach(() => {
  entries = Array.from({ length: 200 }, (_, i) => {
    const kind = ["top_up", "spend", "spend", "return", "adjust"][i % 5]!;
    const at = new Date(Date.UTC(2026, 10, 25 + (i % 45), 3));
    return {
      id: `e${String((i * 37) % 200).padStart(3, "0")}`, orgId: i % 40 === 39 ? "org-2" : "org-1", holderUserId: i % 3 ? "a" : "b", holderName: "x", kind, delta: kind === "spend" ? -(i + 0.25) : i + 0.5,
      requestId: i % 5 === 1 ? "r1" : null, paymentId: null, note: "", category: i % 2 ? "น้ำแข็ง" : null, attachments: [], byUserId: "a", byName: "เอ", createdAt: at,
      voidedAt: i % 11 === 0 ? at : null, voidedByName: "เอ", voidReason: "ผิด", reviewStatus: i % 5 === 2 ? (i % 2 ? "pending" : "rejected") : null, reviewedByName: null, reviewedAt: null, reviewNote: null,
      billAmount: i % 5 === 2 ? 107 : null, vatAmount: 7, whtPercent: 3, whtAmount: i % 4 ? 3 : 0, payeeName: null, payeeKind: i % 3 ? "person" : "company", noReceipt: null,
    };
  });
  db.tx = { $executeRaw: async () => 0, $executeRawUnsafe: async () => 0, moneyPettyCashEntry: fakeTable(() => entries), moneyRequest: fakeTable(() => [{ id: "r1", orgId: "org-1", code: "REQ-1", beneficiaryName: "สมชาย" }]) };
});

describe("pettyMonth แบบแบ่งหน้า", () => {
  it.each([[undefined], ["a"], ["b"], ["คนอื่น"]])("คนถือ %s: ยอดเท่าแบบไม่แบ่งหน้า รายการเป็นช่วงต้น", async (holder) => {
    const { entries: all, ...full } = await pettyMonth("org-1", "2026-12", HOLDERS, holder);
    const { entries: page, ...totals } = await pettyMonth("org-1", "2026-12", HOLDERS, holder, 40);
    expect(totals).toEqual(full);
    expect(full.entriesTotal).toBe(all.length);
    expect(page).toEqual(all.slice(0, 40));
    if (holder) expect(all.every((e) => e.holderUserId === holder)).toBe(true);
  });

  it("รายการที่ยกเลิกยังแสดงและนับจำนวน แต่ไม่นับยอด", async () => {
    const before = await pettyMonth("org-1", "2026-12", HOLDERS);
    expect(before.entries.length).toBeGreaterThan(80);
    expect(before.entries.some((e) => e.voided)).toBe(true);
    entries = entries.filter((e) => !e.voidedAt);
    const after = await pettyMonth("org-1", "2026-12", HOLDERS);
    expect(after.rows).toEqual(before.rows);
    expect(after.entriesTotal).toBeLessThan(before.entriesTotal);
  });

  it("?n= จากลิงก์: ค่าเพี้ยนกลับเป็นชุดแรก และไม่เกินเพดาน", () => {
    expect([undefined, "abc", "-5", "80", "999999"].map(scrollLimit)).toEqual([40, 40, 40, 80, 5000]);
  });
});
