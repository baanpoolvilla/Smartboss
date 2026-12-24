import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ request: vi.fn(async () => ({ error: "คุณอนุมัติใบนี้ไม่ได้" })), leave: vi.fn(async (_f: FormData) => {}), review: vi.fn(async () => ({})) }));

vi.mock("next/navigation", () => ({ unstable_rethrow: () => {} }));
vi.mock("@/app/(shell)/hr/actions", () => ({ decideLeaveAction: h.leave, approveAttendanceCorrectionAction: vi.fn(), rejectAttendanceCorrectionAction: vi.fn() }));
vi.mock("@/app/(shell)/hr/my-score/score-request-actions", () => ({ decideScoreRequestAction: vi.fn() }));
vi.mock("@/app/(shell)/maintenance/purchase-orders/actions", () => ({ decidePoDueAction: vi.fn() }));
vi.mock("@/app/(shell)/maintenance/work-orders/actions", () => ({ reviewWorkOrderAction: h.review }));
vi.mock("@/app/(shell)/maintenance/work-orders/due-request-actions", () => ({ decideDueRequestAction: vi.fn() }));
vi.mock("@/app/(shell)/maintenance/work-orders/expense-deadline-actions", () => ({ decideExpenseExtensionAction: vi.fn() }));
vi.mock("@/modules/requests/actions", () => ({ decideRequestAction: h.request, reviewPettySpendAction: vi.fn() }));

const { decideAction } = await import("@/app/(shell)/approvals/actions");

describe("decideAction", () => {
  it("ส่งข้อความปฏิเสธสิทธิ์จาก action เดิมกลับมา", async () => {
    expect(await decideAction({ kind: "request", id: "1", approve: true, note: "" })).toEqual({ error: "คุณอนุมัติใบนี้ไม่ได้" });
  });
  it("action เดิมโยน error = คืนข้อความ ไม่ถือว่าสำเร็จ", async () => {
    h.leave.mockRejectedValueOnce(new Error("ไม่มีสิทธิ์อนุมัติใบลา"));
    expect(await decideAction({ kind: "leave", id: "1", approve: false, note: "" })).toEqual({ error: "ไม่มีสิทธิ์อนุมัติใบลา" });
    expect(h.leave.mock.calls[0]![0].get("outcome")).toBe("REJECTED");
  });
  it("ใบแจ้งซ่อมกดไม่ผ่านจากหน้านี้ไม่ได้", async () => {
    expect((await decideAction({ kind: "wo_review", id: "1", approve: false, note: "x" })).error).toBeTruthy();
    expect(h.review).not.toHaveBeenCalled();
  });
});
