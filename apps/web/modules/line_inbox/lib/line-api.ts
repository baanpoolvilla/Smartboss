import "server-only";

import { lineToken } from "./env";

/** LINE Messaging API เท่าที่แชทกลุ่มใช้ — ส่งข้อความดิบ (ไม่แปลงเป็นการ์ดแบบแจ้งเตือนพนักงาน) */
const API = "https://api.line.me/v2/bot";
const DATA_API = "https://api-data.line.me/v2/bot";

export type LineOutMessage =
  | { type: "text"; text: string }
  | { type: "sticker"; packageId: string; stickerId: string }
  | { type: "image"; originalContentUrl: string; previewImageUrl: string };

export interface SendResult {
  ok: boolean;
  /** 0 = เน็ตล้ม/หมดเวลา — ไม่รู้ว่าถึงหรือไม่ */
  status: number;
  monthlyLimit?: boolean;
}

async function post(path: string, body: unknown, retryKey?: string): Promise<SendResult> {
  try {
    const res = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${lineToken()}`, ...(retryKey ? { "x-line-retry-key": retryKey } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    // 409 = LINE รับคำขอ retry key นี้ไปแล้ว
    if (res.ok || (retryKey && res.status === 409)) return { ok: true, status: res.status };
    const monthlyLimit = res.status === 429 && /monthly limit/i.test(await res.text().catch(() => ""));
    return { ok: false, status: res.status, monthlyLimit };
  } catch {
    return { ok: false, status: 0 };
  }
}

export const replyMessage = (replyToken: string, message: LineOutMessage) => post("/message/reply", { replyToken, messages: [message] });
export const pushMessage = (to: string, message: LineOutMessage, retryKey: string) => post("/message/push", { to, messages: [message] }, retryKey);

async function get<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${lineToken()}` }, signal: AbortSignal.timeout(5000), cache: "no-store" });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

const id = encodeURIComponent;
export const groupName = async (groupId: string) => (await get<{ groupName?: string }>(`/group/${id(groupId)}/summary`))?.groupName ?? "";
export const groupMemberCount = async (groupId: string) => (await get<{ count?: number }>(`/group/${id(groupId)}/members/count`))?.count ?? 0;
export const memberName = async (groupId: string, userId: string) => (await get<{ displayName?: string }>(`/group/${id(groupId)}/member/${id(userId)}`))?.displayName ?? "";

export const MAX_INBOUND_BYTES = 20 * 1024 * 1024;

/** ไฟล์ที่คนในกลุ่มส่งมา — ตัดทิ้งทันทีเมื่อเกินเพดาน ไม่โหลดทั้งก้อนก่อน */
export async function downloadContent(messageId: string): Promise<{ ok: true; data: Buffer } | { ok: false; reason: "too_big" | "failed" }> {
  try {
    const res = await fetch(`${DATA_API}/message/${id(messageId)}/content`, {
      headers: { authorization: `Bearer ${lineToken()}` },
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    if (!res.ok || !res.body) return { ok: false, reason: "failed" };
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_INBOUND_BYTES) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "too_big" };
      }
      chunks.push(value);
    }
    return { ok: true, data: Buffer.concat(chunks) };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
