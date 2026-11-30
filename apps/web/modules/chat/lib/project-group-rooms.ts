import type { ChatChannelSummary } from "../types";

/*
 * ห้องในหัวข้อโปรเจกต์ (ผู้ใช้ 30/11/2569) — รายการแชทรวมห้องของหัวข้อเดียวกันเป็นแถวเดียว
 * ในห้องมี dropdown ใต้ชื่อหัวข้อให้เลือกห้อง (ห้องรวม + ห้องละ 1 โปรเจกต์) · แต่ละคนเห็นเฉพาะห้องที่ตัวเองเป็นสมาชิก
 */

/** ห้องของหัวข้อนี้ที่เราอยู่ — ห้องรวมบนสุด · ยังไม่อ่านขึ้นก่อน · ล่าสุดก่อน · โปรเจกต์ที่ปิดแล้วไว้ท้าย */
export function groupRooms(channels: ChatChannelSummary[], groupId: string): ChatChannelSummary[] {
  return channels
    .filter((c) => c.projectGroup?.id === groupId)
    .sort(
      (a, b) =>
        Number(!!b.projectGroup?.general) - Number(!!a.projectGroup?.general) ||
        Number(!!a.projectGroup?.done) - Number(!!b.projectGroup?.done) ||
        Number(b.unreadCount > 0) - Number(a.unreadCount > 0) ||
        b.activityAt.localeCompare(a.activityAt),
    );
}

const LAST_KEY = "chat-group-last-room";

function readLast(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) || "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

/** จำว่าเปิดห้องไหนของหัวข้อล่าสุด (เครื่องนี้) — กดแถวหัวข้อครั้งหน้าเปิดห้องเดิม */
export function rememberGroupRoom(groupId: string, channelId: string) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({ ...readLast(), [groupId]: channelId }));
  } catch {
    // เบราว์เซอร์ไม่ให้เก็บ — ไม่เป็นไร ครั้งหน้าเลือกห้องล่าสุดแทน
  }
}

/** กดแถวหัวข้อแล้วเปิดห้องไหน: ห้องที่มีข้อความใหม่ล่าสุด → ห้องที่เปิดครั้งก่อน → ห้องที่มีความเคลื่อนไหวล่าสุด */
export function pickGroupRoom(rooms: ChatChannelSummary[]): ChatChannelSummary | undefined {
  if (!rooms.length) return undefined;
  const withUnread = rooms.filter((r) => r.unreadCount > 0).sort((a, b) => b.activityAt.localeCompare(a.activityAt));
  if (withUnread[0]) return withUnread[0];
  const last = readLast()[rooms[0]!.projectGroup!.id];
  return rooms.find((r) => r.id === last) ?? [...rooms].sort((a, b) => b.activityAt.localeCompare(a.activityAt))[0];
}

export type ChannelListItem =
  | { kind: "channel"; channel: ChatChannelSummary }
  | { kind: "group"; groupId: string; rooms: ChatChannelSummary[]; latest: ChatChannelSummary };

/** แปลงรายการห้องเป็นรายการที่แสดง — ห้องในหัวข้อเดียวกันยุบเป็นแถวเดียว (ตำแหน่งตามห้องที่ล่าสุดของหัวข้อ) */
export function collapseGroups(channels: ChatChannelSummary[]): ChannelListItem[] {
  const out: ChannelListItem[] = [];
  const seen = new Set<string>();
  for (const c of channels) {
    const gid = c.projectGroup?.id;
    if (!gid) {
      out.push({ kind: "channel", channel: c });
      continue;
    }
    if (seen.has(gid)) continue;
    seen.add(gid);
    const rooms = groupRooms(channels, gid);
    const latest = [...rooms].sort((a, b) => b.activityAt.localeCompare(a.activityAt))[0] ?? c;
    out.push({ kind: "group", groupId: gid, rooms, latest });
  }
  return out;
}
