import type { ChatAttachmentKind, ChatChannelSummary, ChatUser } from "../types";
import { isApproveChannelId, isKeepChannelId } from "../types";

function timeOf(d: Date): string {
  return d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
}

/** เวลาข้างฟองข้อความ — "10:32" */
export function formatClock(iso: string): string {
  return timeOf(new Date(iso));
}

/** เวลาในรายการห้อง แบบ LINE — วันนี้ "10:32", เมื่อวาน, ในสัปดาห์นี้ "จ.", เก่ากว่านั้น "12 ก.ย." */
export function formatListTime(iso: string, en = false): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return timeOf(d);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return en ? "Yesterday" : "เมื่อวาน";
  const diffDays = (now.getTime() - d.getTime()) / 86_400_000;
  if (diffDays < 6) return d.toLocaleDateString(en ? "en-GB" : "th-TH", { weekday: "short" });
  return d.toLocaleDateString(en ? "en-GB" : "th-TH", { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "2-digit" } : {}) });
}

/**
 * ป้ายคั่นวันในห้องแชท — วันที่จริงเสมอ "ศ. 2 ต.ค. 2569" (มีปีด้วย)
 * เดิมเป็น "วันนี้" / "เมื่อวาน" — แคปหน้าจอไปแล้วดูทีหลังไม่รู้ว่าวันไหน
 */
export function formatDayLabel(iso: string, en = false): string {
  return new Date(iso).toLocaleDateString(en ? "en-GB" : "th-TH", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** วันที่ + เวลา — "ศ. 2 ต.ค. 2569 10:32" */
export function formatMessageTime(iso: string, en = false): string {
  return `${formatDayLabel(iso, en)} ${formatClock(iso)}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function attachmentLabel(kind: ChatAttachmentKind | null, en = false): string {
  switch (kind) {
    case "image":
      return en ? "Sent a photo" : "ส่งรูปภาพ";
    case "video":
      return en ? "Sent a video" : "ส่งวิดีโอ";
    case "audio":
      return en ? "Sent a voice message" : "ส่งข้อความเสียง";
    case "file":
      return en ? "Sent a file" : "ส่งไฟล์";
    case "sticker":
      return en ? "Sent a sticker" : "ส่งสติกเกอร์";
    default:
      return "";
  }
}

export function firstName(name: string | undefined): string {
  return name?.split(" ")[0] ?? "";
}

/** ชื่อห้องที่แสดง — DM ใช้ชื่ออีกฝั่ง */
export function channelTitle(channel: Pick<ChatChannelSummary, "type" | "name" | "memberIds">, meId: string, users: Record<string, ChatUser>, en = false): string {
  if (channel.type === "org") return channel.name ?? (en ? "Whole company" : "ห้องรวมทั้งบริษัท");
  if (channel.type === "dm") {
    const other = channel.memberIds.find((id) => id !== meId);
    return (other && users[other]?.name) || (en ? "Private chat" : "แชทส่วนตัว");
  }
  return channel.name ?? (en ? "Group" : "กลุ่ม");
}

/** ข้อความสั้นใต้ชื่อห้องในรายการ */
export function channelPreview(channel: ChatChannelSummary, meId: string, users: Record<string, ChatUser>, en = false): string {
  const last = channel.lastMessage;
  const keep = isKeepChannelId(channel.id);
  if (en) return channelPreviewEn(channel, meId, users);
  if (!last) return channel.type === "org" ? "ห้องสำหรับทุกคนในบริษัท" : keep ? "ส่งข้อความ รูป ไฟล์ ไว้ใช้เอง เห็นคนเดียว" : "ยังไม่มีข้อความ";
  if (last.kind === "system") return last.body ?? "";
  const who = last.authorId === meId ? "คุณ" : firstName(users[last.authorId]?.name) || "สมาชิก";
  if (last.deleted) return `${who} ยกเลิกข้อความ`;
  if (last.kind === "note") return `${who} สร้างโน้ต: ${last.body?.replace(/\s+/g, " ") ?? ""}`;
  if (last.kind === "album") return `${who} ${last.body ?? "เพิ่มรูปในอัลบั้ม"}`;
  // ห้อง "คำขออนุมัติ": "ต้น ขอเลื่อนกำหนดส่งงาน "…"" (ผู้เขียน = คนขอ)
  if (last.kind === "task" && isApproveChannelId(channel.id)) return `📅 ${who} ${last.body ?? "ขอเลื่อนกำหนดส่ง"}`;
  if (last.kind === "task") return `📋 ${last.body ?? "งานใหม่"}`;
  const text = last.body?.replace(/\s+/g, " ") || attachmentLabel(last.attachmentKind);
  // Keep Memo มีแต่ของตัวเอง — ไม่ต้องขึ้น "คุณ:"
  return (channel.type === "dm" && last.authorId !== meId) || keep ? text : `${who}: ${text}`;
}

function channelPreviewEn(channel: ChatChannelSummary, meId: string, users: Record<string, ChatUser>): string {
  const last = channel.lastMessage;
  const keep = isKeepChannelId(channel.id);
  if (!last) return channel.type === "org" ? "Room for everyone in the company" : keep ? "Keep messages, photos and files for yourself. Only you can see them." : "No messages yet";
  if (last.kind === "system") return last.body ?? "";
  const who = last.authorId === meId ? "You" : firstName(users[last.authorId]?.name) || "Member";
  if (last.deleted) return `${who} unsent a message`;
  if (last.kind === "note") return `${who} added a note: ${last.body?.replace(/\s+/g, " ") ?? ""}`;
  if (last.kind === "album") return `${who} ${last.body ?? "added photos to an album"}`;
  if (last.kind === "task" && isApproveChannelId(channel.id)) return `📅 ${who} ${last.body ?? "asks to move the due date"}`;
  if (last.kind === "task") return `📋 ${last.body ?? "New task"}`;
  const text = last.body?.replace(/\s+/g, " ") || attachmentLabel(last.attachmentKind, true);
  return (channel.type === "dm" && last.authorId !== meId) || keep ? text : `${who}: ${text}`;
}

/** true = วันเดียวกัน (ใช้คั่นวันในห้อง) */
export function sameDay(a: string, b: string): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}
