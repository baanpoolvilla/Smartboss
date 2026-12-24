// TOR แถว 19: แจ้งเตือน LINE แบบการ์ด — ปิดสวิตช์ = เหมือนเดิมทุกตัวอักษร · การ์ดถูกปฏิเสธ = ข้อความธรรมดาหนึ่งครั้ง ไม่ส่งซ้ำ
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ logs: [] as { success: boolean; error: string | null }[] }));
vi.mock("@smartboss/database", () => ({
  prisma: {
    $transaction: async (fn: any) => fn({ $executeRaw: async () => 0, notification: { findFirst: async () => null, create: async () => ({}) } }),
    lineConfig: { findUnique: async () => ({ enabled: true, channelAccessToken: "tok" }) },
    user: { findFirst: async () => ({ lineUserId: "U1" }), findUnique: async () => ({ lineUserId: "U1" }), findMany: async () => [] },
    lineNotificationLog: { create: async ({ data }: any) => void h.logs.push({ success: data.success, error: data.error }) },
  },
}));
vi.mock("@smartboss/database/cross-org", () => ({ crossOrg: (_r: string, fn: () => unknown) => fn() }));
vi.mock("@/lib/notify-push", () => ({ announceNotification: async () => {} }));
vi.mock("@/lib/notification-prefs", () => ({ wantsTopic: async () => true, getNotificationPrefs: async () => ({}) }));

import { appLink, fallbackRetryKey, lineMessages } from "@/lib/line-flex";
import { postLineOnce } from "@/lib/line-send";
import { TransientSendError } from "@/lib/push-retry";
import { pushLineText } from "@/lib/line";
import { runSendJob, type LineJob } from "@/lib/send-jobs";
import { notifyUser } from "@/modules/maintenance/data/notify";

const ENV = ["LINE_FLEX", "NEXT_PUBLIC_APP_ORIGIN", "LINE_CHANNEL_ACCESS_TOKEN", "QUEUE_BULL"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
type Sent = { body: any; key: string | undefined };
/** LINE ปลอม: ตอบตามลำดับ แล้วจดว่าส่งอะไรไปบ้าง */
function fakeLine(...statuses: (number | "down")[]) {
  const sent: Sent[] = [];
  const fetcher = vi.fn(async (_url: unknown, init: any) => {
    sent.push({ body: JSON.parse(init.body), key: init.headers["X-Line-Retry-Key"] });
    const status = statuses[sent.length - 1] ?? 200;
    if (status === "down") throw new Error("network");
    return new Response("{}", { status });
  });
  return { sent, fetcher: fetcher as unknown as typeof fetch };
}
const URL_OK = "https://app.example.com/maintenance/work-orders/1";
/** รันงาน LINE แบบที่ตัวส่งในคิวรัน */
const run = (id: string, data: LineJob) =>
  runSendJob({ name: "line", data: { id, ...data }, timestamp: Date.now(), attemptsMade: 0, opts: {} }, async () => {});
const kinds = (sent: Sent[]) => sent.map((s) => s.body.messages[0].type);

beforeEach(() => {
  h.logs.length = 0;
  for (const k of ENV) delete process.env[k];
  process.env.LINE_FLEX = "1";
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
});

describe("รูปการ์ด", () => {
  it("ปิดสวิตช์ = ข้อความธรรมดาแบบเดิมเป๊ะ และ 400 ไม่ส่งซ้ำ", async () => {
    delete process.env.LINE_FLEX;
    const { sent, fetcher } = fakeLine(400);
    await postLineOnce("t", "U", "หัวข้อ\nเนื้อ", "k", fetcher, URL_OK);
    expect(sent).toEqual([{ key: "k", body: { to: "U", messages: [{ type: "text", text: "หัวข้อ\nเนื้อ" }] } }]);
  });

  it("เปิด = หัวข้อ เนื้อหา ปุ่มเดียว และ altText เท่าข้อความเดิม", () => {
    const [m] = lineMessages("ใบงานใหม่\nแอร์ไม่เย็น\nบ้าน A", URL_OK) as any[];
    expect(m.altText).toBe("ใบงานใหม่\nแอร์ไม่เย็น\nบ้าน A");
    expect(m.contents.body.contents.map((c: any) => c.text)).toEqual(["ใบงานใหม่", "แอร์ไม่เย็น\nบ้าน A"]);
    expect(m.contents.footer.contents).toHaveLength(1);
    expect(m.contents.footer.contents[0].action).toEqual({ type: "uri", label: "เปิดดู", uri: URL_OK });
  });

  it("ไม่มี https = ไม่มีปุ่ม · บรรทัดเดียว = ไม่มีกล่องข้อความว่าง (LINE ปฏิเสธ text ว่าง)", () => {
    for (const url of [null, "http://localhost:3000/x", "javascript:alert(1)", `https://a.co/${"x".repeat(1000)}`]) {
      const [m] = lineMessages("หัวข้อ", url) as any[];
      expect(m.type).toBe("flex");
      expect(m.contents.footer).toBeUndefined();
      expect(m.contents.body.contents).toHaveLength(1);
    }
  });

  it("altText ไม่เกิน 400 และไม่ผ่ากลางอิโมจิ", () => {
    const text = `${"ก".repeat(398)}😀${"ข".repeat(50)}`;
    const [m] = lineMessages(text, URL_OK) as any[];
    expect(m.altText.length).toBeLessThanOrEqual(400);
    expect(m.altText).toBe(`${"ก".repeat(398)}…`);
  });

  it("ข้อความยาวแต่ไม่มีปุ่มให้อ่านต่อ หรือว่างเปล่า = ข้อความธรรมดาเต็ม ๆ", () => {
    const long = `หัวข้อ\n${"ก".repeat(1500)}`;
    expect(lineMessages(long, null)).toEqual([{ type: "text", text: long }]);
    expect((lineMessages(long, URL_OK)[0] as any).contents.body.contents[1].text.length).toBeLessThanOrEqual(1000);
    expect(lineMessages("  ", URL_OK)[0]!.type).toBe("text");
  });

  it("ลิงก์: ต้องตั้งโดเมน https และเป็นหน้าในเว็บเท่านั้น", () => {
    const env = { NEXT_PUBLIC_APP_ORIGIN: "https://app.example.com/" };
    expect(appLink("/requests/1", env)).toBe("https://app.example.com/requests/1");
    expect(appLink("//evil.com", env)).toBeNull();
    expect(appLink("https://evil.com", env)).toBeNull();
    expect(appLink(null, env)).toBeNull();
    expect(appLink("/x", {})).toBeNull();
    expect(appLink("/x", { NEXT_PUBLIC_APP_ORIGIN: "http://localhost:3000" })).toBeNull();
  });
});

describe("การส่ง", () => {
  it("LINE ไม่รับการ์ด (400) = ส่งข้อความเดิมหนึ่งครั้ง ด้วยรหัสกันซ้ำคนละตัวแต่คงที่", async () => {
    const { sent, fetcher } = fakeLine(400, 200);
    expect(await postLineOnce("t", "U", "a\nb", "k", fetcher, URL_OK)).toMatchObject({ ok: true });
    expect(kinds(sent)).toEqual(["flex", "text"]);
    expect(sent[1]!.body.messages).toEqual([{ type: "text", text: "a\nb" }]);
    expect(sent.map((s) => s.key)).toEqual(["k", fallbackRetryKey("k")]);
    expect(fallbackRetryKey("k")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("ข้อความธรรมดาก็ไม่รับ = จบ ไม่วน", async () => {
    const { sent, fetcher } = fakeLine(400, 400);
    expect(await postLineOnce("t", "U", "a", "k", fetcher)).toMatchObject({ ok: false });
    expect(sent).toHaveLength(2);
  });

  it("เน็ตหลุด/LINE ล่ม/ส่งถี่ไป = ไม่ส่งข้อความแทน ให้คิวลองการ์ดเดิมใหม่", async () => {
    for (const status of ["down", 500, 429] as const) {
      const { sent, fetcher } = fakeLine(status);
      await expect(postLineOnce("t", "U", "a", "k", fetcher)).rejects.toBeInstanceOf(TransientSendError);
      expect(kinds(sent)).toEqual(["flex"]);
    }
  });

  it("ข้อความแทนล้มชั่วคราว: รอบหน้าใช้รหัสเดิมทั้งคู่ · LINE ตอบ 409 = ถึงแล้ว", async () => {
    const first = fakeLine(400, 500);
    await expect(postLineOnce("t", "U", "a", "k", first.fetcher)).rejects.toBeInstanceOf(TransientSendError);
    const second = fakeLine(400, 409);
    expect(await postLineOnce("t", "U", "a", "k", second.fetcher)).toMatchObject({ ok: true });
    expect(second.sent.map((s) => s.key)).toEqual(first.sent.map((s) => s.key));
  });

  it("งานในคิว: ส่งสองครั้งแต่บันทึกประวัติแถวเดียว · งานเก่าที่ไม่มี url ยังส่งได้", async () => {
    const { sent, fetcher } = fakeLine(400, 200, 200);
    vi.stubGlobal("fetch", fetcher);
    await run("j1", { to: "org", orgId: "o", userId: "u", message: "a", url: URL_OK });
    expect(h.logs).toEqual([{ success: true, error: null }]);
    await run("j2", { to: "org", orgId: "o", userId: "u", message: "a" });
    expect(kinds(sent)).toEqual(["flex", "text", "flex"]);
    expect(h.logs).toHaveLength(2);
  });

  it("ทางตรง (ปิดคิว): แจ้งเตือนใบงานมีปุ่มไปหน้าที่เกี่ยวข้อง และตกเป็นข้อความได้", async () => {
    process.env.NEXT_PUBLIC_APP_ORIGIN = "https://app.example.com";
    const { sent, fetcher } = fakeLine(400, 200);
    vi.stubGlobal("fetch", fetcher);
    await notifyUser("o", "u", { title: "ใบงานใหม่", type: "work_order", referenceId: "wo1", line: "ใบงานใหม่\nแอร์" });
    expect(kinds(sent)).toEqual(["flex", "text"]);
    expect(sent[0]!.body.messages[0].contents.footer.contents[0].action.uri).toMatch(/^https:\/\/app\.example\.com\/.*wo1/);
    expect(h.logs).toHaveLength(1);
  });

  it("ทางตรงของ OA กลาง (แจ้งความปลอดภัยบัญชี)", async () => {
    process.env.LINE_CHANNEL_ACCESS_TOKEN = "tok";
    const { sent, fetcher } = fakeLine(400, 200);
    vi.stubGlobal("fetch", fetcher);
    expect(await pushLineText("U", "a", URL_OK)).toBe(true);
    expect(kinds(sent)).toEqual(["flex", "text"]);
  });
});
