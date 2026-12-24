// TOR แถว 105: รับ webhook จาก LINE เฉพาะที่ลายเซ็นถูก
import { createHmac } from "node:crypto";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { POST } from "@/app/api/webhooks/line/route";

const SECRET = "channel-secret";
const BODY = JSON.stringify({ destination: "Uxxx", events: [{ type: "message", source: { userId: "Usecret" }, message: { type: "text", text: "ข้อความลับ" } }] });
const sign = (body: string, secret = SECRET) => createHmac("sha256", secret).update(body).digest("base64");
const call = (body: string, signature?: string) =>
  POST(new Request("http://x/api/webhooks/line", { method: "POST", body, headers: signature === undefined ? {} : { "x-line-signature": signature } }) as unknown as NextRequest);

beforeEach(() => void (process.env.LINE_CHANNEL_SECRET = SECRET));
afterEach(() => {
  delete process.env.LINE_CHANNEL_SECRET;
  vi.restoreAllMocks();
});

it("ลายเซ็นถูก = 200 และจดแค่ชนิดเหตุการณ์", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  expect((await call(BODY, sign(BODY))).status).toBe(200);
  expect(log.mock.calls).toEqual([["[line-webhook]", "message"]]);
});

it("ปุ่ม Verify ของ LINE (events ว่าง) = 200", async () => {
  const body = '{"destination":"U","events":[]}';
  expect((await call(body, sign(body))).status).toBe(200);
});

it("ไม่มีลายเซ็น / รหัสผิด / ตัวคำขอถูกแก้ / ลายเซ็นสั้นหรือไม่ใช่ base64 = 401", async () => {
  expect((await call(BODY)).status).toBe(401);
  expect((await call(BODY, sign(BODY, "other"))).status).toBe(401);
  expect((await call(BODY + " ", sign(BODY))).status).toBe(401);
  expect((await call(BODY, "AAAA")).status).toBe(401);
  expect((await call(BODY, "!!!")).status).toBe(401);
});

it("ไม่ตั้งรหัส = 404 แม้ลายเซ็นคิดจากรหัสว่าง · JSON เสีย = 400", async () => {
  expect((await call("{", sign("{"))).status).toBe(400);
  process.env.LINE_CHANNEL_SECRET = " ";
  expect((await call(BODY, sign(BODY, ""))).status).toBe(404);
});
