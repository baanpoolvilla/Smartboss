import type { LineInboxStatus } from "../constants";

export interface GroupRow {
  id: string;
  name: string;
  partnerName: string;
  status: LineInboxStatus;
  assigneeId: string | null;
  lastMessageAt: string;
  lastPreview: string;
  releasedAt: string | null;
}

export interface ListData {
  groups: GroupRow[];
  counts: Record<string, number>;
  staff: { id: string; name: string }[];
  quick: { id: string; title: string; text: string }[];
  canManage: boolean;
  usage: { used: number; limit: number };
}

export interface Message {
  id: string;
  direction: "in" | "out";
  senderName: string;
  kind: string;
  text: string;
  fileUrl: string | null;
  previewUrl: string | null;
  fileName: string | null;
  fileStatus: string | null;
  stickerId: string | null;
  sendStatus: string | null;
  sendError: string | null;
  unsentAt: string | null;
  createdAt: string;
}

export interface Detail {
  group: GroupRow & { partnerContact: string; partnerNote: string; memberCount: number; claimedAt: string; connected: boolean; freeReply: boolean };
  members: string[];
  messages: Message[];
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new Error(body?.error ?? "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง");
  return body;
}

export const json = (method: string, data: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
