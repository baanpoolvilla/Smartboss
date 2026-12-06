"use client";

import type {
  ChatAlbumDTO,
  ChatAlbumItemDTO,
  ChatAttachment,
  ChatChannelDetail,
  ChatChannelSummary,
  ChatKeepCollectionDTO,
  ChatKeepItemDTO,
  ChatMessageDTO,
  ChatNoteCommentDTO,
  ChatNoteDTO,
  ChatOffToday,
  ChatReactionDTO,
  ChatUser,
} from "../types";

import { MB, fileTooLargeMessage } from "@/lib/file-limits";
async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error ?? `${res.status} ${res.statusText}`);
  return body as T;
}

function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  return fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then((r) => json<T>(r));
}

const ch = (id: string) => `/api/chat/channels/${encodeURIComponent(id)}`;

export function fetchChannels(): Promise<{ channels: ChatChannelSummary[] }> {
  return fetch("/api/chat/channels").then((r) => json(r));
}

export function fetchChannelDetail(id: string): Promise<{ channel: ChatChannelDetail }> {
  return fetch(ch(id)).then((r) => json(r));
}

export function fetchReactionUsage(): Promise<{ usage: Record<string, { n: number; last: string }> }> {
  return fetch("/api/chat/reactions").then((r) => json(r));
}

export function fetchOrgUsers(): Promise<{ users: ChatUser[]; onlineIds: string[]; off?: Record<string, ChatOffToday> }> {
  return fetch("/api/chat/users").then((r) => json(r));
}

export function fetchUnread(): Promise<{ unread: number; userId: string; mutedIds: string[] }> {
  return fetch("/api/chat/unread").then((r) => json(r));
}

export function startDm(memberId: string): Promise<{ channelId: string }> {
  return send("/api/chat/channels", "POST", { type: "dm", memberId });
}

export function createGroupChannel(name: string, memberIds: string[], opts?: { quietAdd?: boolean }): Promise<{ channelId: string }> {
  return send("/api/chat/channels", "POST", { type: "group", name, memberIds, ...(opts?.quietAdd ? { quietAdd: true } : {}) });
}

export function updateChannel(
  id: string,
  patch: { name?: string; announcementId?: string | null; pinned?: boolean; muted?: boolean; closed?: boolean }
): Promise<{ ok: true }> {
  return send(ch(id), "PATCH", patch);
}

/** ลบห้องของโปรเจกต์ (เก็บเข้าคลัง ไม่ลบข้อความ) — ผู้ดูแลโปรเจกต์ / CEO / แอดมินแชท */
export function deleteChannel(id: string): Promise<{ ok: true }> {
  return send(ch(id), "DELETE");
}

/** ตั้งรูปห้อง (ย่อรูปในเครื่องมาก่อนแล้ว) — สิทธิ์: คนสร้างกลุ่ม / แอดมินแชทสำหรับห้องที่ระบบสร้าง */
export function setChannelAvatar(id: string, file: Blob): Promise<{ ok: true }> {
  const data = new FormData();
  data.set("avatar", file, "avatar");
  return fetch(`${ch(id)}/avatar`, { method: "POST", body: data }).then((r) => json<{ ok: true }>(r));
}

export function removeChannelAvatar(id: string): Promise<{ ok: true }> {
  return send(`${ch(id)}/avatar`, "DELETE");
}

export function addChannelMembers(id: string, userIds: string[]): Promise<{ ok: true }> {
  return send(`${ch(id)}/members`, "POST", { userIds });
}

export function setChannelMemberRole(id: string, userId: string, role: "admin" | "member"): Promise<{ ok: true }> {
  return send(`${ch(id)}/members`, "PATCH", { userId, role });
}

/** userId ไม่ใส่ = ออกจากกลุ่มเอง */
export function removeChannelMember(id: string, userId?: string): Promise<{ ok: true }> {
  const qs = userId ? `?userId=${encodeURIComponent(userId)}` : "";
  return send(`${ch(id)}/members${qs}`, "DELETE");
}

export interface MessagePage {
  messages: ChatMessageDTO[];
  hasMore: boolean;
}

export function fetchMessages(channelId: string, opts: { after?: string; before?: string; around?: string } = {}): Promise<MessagePage> {
  const qs = new URLSearchParams();
  if (opts.after) qs.set("after", opts.after);
  if (opts.before) qs.set("before", opts.before);
  if (opts.around) qs.set("around", opts.around);
  const s = qs.toString();
  return fetch(`${ch(channelId)}/messages${s ? `?${s}` : ""}`).then((r) => json(r));
}

export function searchChannelMessages(channelId: string, q: string): Promise<MessagePage> {
  return fetch(`${ch(channelId)}/messages?q=${encodeURIComponent(q)}`).then((r) => json(r));
}

export function fetchChannelMedia(channelId: string, kind: "media" | "file" | "link", before?: string): Promise<MessagePage> {
  const qs = new URLSearchParams({ kind });
  if (before) qs.set("before", before);
  return fetch(`${ch(channelId)}/media?${qs}`).then((r) => json(r));
}

export function sendMessage(
  channelId: string,
  input: { body?: string; attachments?: ChatAttachment[]; replyToId?: string; mentions?: string[]; clientId: string }
): Promise<{ message: ChatMessageDTO }> {
  return send(`${ch(channelId)}/messages`, "POST", input);
}

export function editMessage(channelId: string, messageId: string, body: string): Promise<{ message: ChatMessageDTO }> {
  return send(`${ch(channelId)}/messages/${encodeURIComponent(messageId)}`, "PATCH", { body });
}

export function deleteMessage(channelId: string, messageId: string): Promise<{ ok: true }> {
  return send(`${ch(channelId)}/messages/${encodeURIComponent(messageId)}`, "DELETE");
}

export function toggleReaction(channelId: string, messageId: string, emoji: string): Promise<{ reactions: ChatReactionDTO[] }> {
  return send(`${ch(channelId)}/messages/${encodeURIComponent(messageId)}/reactions`, "POST", { emoji });
}

export function markChannelRead(channelId: string): Promise<{ lastReadSeq: string | null }> {
  return send(`${ch(channelId)}/read`, "POST");
}

export function sendTyping(channelId: string): Promise<unknown> {
  return fetch(`${ch(channelId)}/typing`, { method: "POST" }).catch(() => undefined);
}

/** อัปโหลดพร้อมรายงานความคืบหน้า (fetch ยังบอกความคืบหน้าขาอัปไม่ได้ จึงใช้ XHR) */
export function uploadAttachment(
  file: File,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal
): Promise<ChatAttachment> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/chat/uploads");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      const body = xhr.response ?? {};
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as ChatAttachment);
      else
        reject(
          Object.assign(new Error(body?.error ?? (xhr.status === 413 ? fileTooLargeMessage(file, 25 * MB) : "อัปโหลดไม่สำเร็จ")), {
            status: xhr.status,
            retryAfter: typeof body?.retryAfter === "number" ? body.retryAfter : undefined,
          })
        );
    };
    xhr.onerror = () => reject(new Error("อัปโหลดไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่"));
    xhr.onabort = () => reject(new DOMException("ยกเลิกแล้ว", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort());
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

// ─── อัลบั้ม ───────────────────────────────────────────────────────────────
const album = (id: string) => `/api/chat/albums/${encodeURIComponent(id)}`;

export function fetchAlbums(channelId: string): Promise<{ albums: ChatAlbumDTO[] }> {
  return fetch(`${ch(channelId)}/albums`).then((r) => json(r));
}

export function createAlbum(channelId: string, name: string): Promise<{ id: string }> {
  return send(`${ch(channelId)}/albums`, "POST", { name });
}

export function fetchAlbum(albumId: string): Promise<{ album: ChatAlbumDTO; items: ChatAlbumItemDTO[]; canManage: boolean }> {
  return fetch(album(albumId)).then((r) => json(r));
}

export function renameAlbum(albumId: string, name: string): Promise<{ ok: true }> {
  return send(album(albumId), "PATCH", { name });
}

export function deleteAlbum(albumId: string): Promise<{ ok: true }> {
  return send(album(albumId), "DELETE");
}

export interface AlbumItemInput {
  url: string;
  thumbUrl?: string;
  name?: string;
  width?: number;
  height?: number;
  sourceMessageId?: string;
}

export function addAlbumItems(albumId: string, items: AlbumItemInput[]): Promise<{ added: number }> {
  return send(`${album(albumId)}/items`, "POST", { items });
}

export function removeAlbumItem(albumId: string, itemId: string): Promise<{ ok: true }> {
  return send(`${album(albumId)}/items/${encodeURIComponent(itemId)}`, "DELETE");
}

// ─── โน้ต ────────────────────────────────────────────────────────────────

const note = (id: string) => `/api/chat/notes/${encodeURIComponent(id)}`;

export function fetchNotes(channelId: string): Promise<{ notes: ChatNoteDTO[] }> {
  return fetch(`${ch(channelId)}/notes`).then((r) => json(r));
}

export function createNote(channelId: string, body: string, attachments: ChatAttachment[]): Promise<{ id: string; message: ChatMessageDTO }> {
  return send(`${ch(channelId)}/notes`, "POST", { body, attachments });
}

export function fetchNote(noteId: string): Promise<{ note: ChatNoteDTO; comments: ChatNoteCommentDTO[] }> {
  return fetch(note(noteId)).then((r) => json(r));
}

export function updateNote(noteId: string, body: string, attachments: ChatAttachment[]): Promise<{ ok: true }> {
  return send(note(noteId), "PATCH", { body, attachments });
}

export function deleteNote(noteId: string): Promise<{ ok: true }> {
  return send(note(noteId), "DELETE");
}

export function addNoteComment(noteId: string, body: string): Promise<{ comment: ChatNoteCommentDTO }> {
  return send(`${note(noteId)}/comments`, "POST", { body });
}

export function editNoteComment(noteId: string, commentId: string, body: string): Promise<{ comment: ChatNoteCommentDTO }> {
  return send(`${note(noteId)}/comments/${encodeURIComponent(commentId)}`, "PATCH", { body });
}

export function deleteNoteComment(noteId: string, commentId: string): Promise<{ ok: true }> {
  return send(`${note(noteId)}/comments/${encodeURIComponent(commentId)}`, "DELETE");
}

export function toggleNoteLike(noteId: string): Promise<{ likeUserIds: string[] }> {
  return send(`${note(noteId)}/like`, "POST");
}

// ─── Keep (แบบ LINE) ────────────────────────────────────────────────────────

export interface KeepListResponse {
  items: ChatKeepItemDTO[];
  hasMore: boolean;
  usedBytes: number;
  quotaBytes: number;
  collections: ChatKeepCollectionDTO[];
}

export function fetchKeep(opts: { tab?: string; q?: string; collection?: string; before?: string } = {}): Promise<KeepListResponse> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(opts)) if (v) qs.set(k, v);
  const s = qs.toString();
  return fetch(`/api/chat/keep${s ? `?${s}` : ""}`, { cache: "no-store" }).then((r) => json(r));
}

/** ปุ่ม "Keep" ที่ข้อความ — added = 0 แปลว่าเก็บไว้แล้วก่อนหน้านี้ */
export function keepMessage(channelId: string, messageId: string): Promise<{ added: number }> {
  return send("/api/chat/keep", "POST", { channelId, messageId });
}

export function deleteKeepItem(id: string): Promise<{ ok: true }> {
  return send(`/api/chat/keep/${encodeURIComponent(id)}`, "DELETE");
}

export function setKeepItemCollections(id: string, collectionIds: string[]): Promise<{ collectionIds: string[] }> {
  return send(`/api/chat/keep/${encodeURIComponent(id)}`, "PATCH", { collectionIds });
}

export function createKeepCollection(name: string): Promise<ChatKeepCollectionDTO> {
  return send("/api/chat/keep/collections", "POST", { name });
}

export function renameKeepCollection(id: string, name: string): Promise<{ ok: true }> {
  return send(`/api/chat/keep/collections/${encodeURIComponent(id)}`, "PATCH", { name });
}

export function deleteKeepCollection(id: string): Promise<{ ok: true }> {
  return send(`/api/chat/keep/collections/${encodeURIComponent(id)}`, "DELETE");
}
