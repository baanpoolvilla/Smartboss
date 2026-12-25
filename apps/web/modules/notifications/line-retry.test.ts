import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  lineConfig: { findUnique: vi.fn(async () => ({ enabled: true, channelAccessToken: "T" })) },
  user: { findUnique: vi.fn(async () => ({ lineUserId: "U1" })) },
  lineNotificationLog: { create: vi.fn(async (_args: { data: Record<string, unknown> }) => ({})) },
}));
vi.mock("server-only", () => ({}));
vi.mock("@smartboss/database", () => ({ prisma: db }));
vi.mock("@smartboss/database/cross-org", () => ({ crossOrg: vi.fn() }));
vi.mock("@/lib/notify-push", () => ({ announceNotification: vi.fn() }));
vi.mock("@/lib/queue", () => ({ queuedLine: vi.fn() }));
vi.mock("@/lib/notification-prefs", () => ({ wantsTopic: vi.fn() }));

import { pushLineText } from "@/lib/line";
import { pushLineWithRetry } from "@/lib/line-send";
import { sendLine } from "@/modules/maintenance/data/notify";

const calls: string[] = [];
/** ตอบทีละรอบตามรายการ · "net" = เน็ตล้ม · หมดรายการแล้วใช้ตัวสุดท้าย */
function line(...answers: (number | "net" | "month")[]) {
  calls.length = 0;
  vi.stubGlobal("fetch", async (_url: string, init: { headers: Record<string, string> }) => {
    calls.push(init.headers["X-Line-Retry-Key"]!);
    const a = answers[Math.min(calls.length - 1, answers.length - 1)]!;
    if (a === "net") throw new Error("ECONNRESET");
    return a === "month" ? new Response("You have reached your monthly limit.", { status: 429 }) : new Response("", { status: a });
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.lineNotificationLog.create.mockClear();
  process.env.LINE_CHANNEL_ACCESS_TOKEN = "T";
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ส่ง LINE ตรง: ลองใหม่เฉพาะที่ล้มชั่วคราว (TOR แถว 28)", () => {
  it("500 แล้ว 200: ผู้เรียกได้คำตอบหลังรอบแรก · key เดิม · ประวัติบรรทัดเดียวว่าสำเร็จ", async () => {
    line(500, 200);
    await sendLine("o", "u", "ข้อความ");
    expect(calls).toHaveLength(1);
    expect(db.lineNotificationLog.create).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toBe(calls[0]);
    expect(calls[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(db.lineNotificationLog.create.mock.calls.map((c) => c[0].data.success)).toEqual([true]);
  });

  it("เน็ตล้มตลอด: ลอง 4 ครั้งแล้วหยุด จดล้มเหลวบรรทัดเดียว", async () => {
    line("net");
    await sendLine("o", "u", "ข้อความ");
    await vi.advanceTimersByTimeAsync(600_000);
    expect(calls).toHaveLength(4);
    expect(new Set(calls).size).toBe(1);
    expect(db.lineNotificationLog.create.mock.calls.map((c) => c[0].data.success)).toEqual([false]);
    expect(console.error).toHaveBeenCalled();
  });

  it.each([400, 401, "month" as const])("%s ไม่ลองซ้ำ", async (status) => {
    line(status);
    await sendLine("o", "u", "ข้อความ");
    await vi.advanceTimersByTimeAsync(600_000);
    expect(calls).toHaveLength(1);
    expect(db.lineNotificationLog.create.mock.calls.map((c) => c[0].data.success)).toEqual([false]);
  });

  it("409 หลังเน็ตหลุด = รอบก่อนถึงแล้ว นับว่าสำเร็จ ไม่ส่งอีก", async () => {
    line("net", 409);
    await sendLine("o", "u", "ข้อความ");
    await vi.advanceTimersByTimeAsync(600_000);
    expect(calls).toHaveLength(2);
    expect(db.lineNotificationLog.create.mock.calls.map((c) => c[0].data.success)).toEqual([true]);
  });

  it("จดประวัติไม่ได้ ไม่ส่งซ้ำ ไม่ throw และมีร่องรอย", async () => {
    line(200);
    db.lineNotificationLog.create.mockRejectedValueOnce(new Error("db down"));
    await sendLine("o", "u", "ข้อความ");
    await vi.advanceTimersByTimeAsync(600_000);
    expect(calls).toHaveLength(1);
    expect(console.error).toHaveBeenCalled();
  });

  it("pushLineText (OA กลาง): รอบแรกล้มคืน false แล้วส่งต่อเอง · สองข้อความคนละ key", async () => {
    line(503, 200);
    expect(await pushLineText("U", "a")).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toHaveLength(2);
    line(200);
    expect(await pushLineWithRetry("T", "U", "a")).toBe(true);
    const first = calls[0];
    line(200);
    await pushLineWithRetry("T", "U", "a");
    expect(calls[0]).not.toBe(first);
  });
});
