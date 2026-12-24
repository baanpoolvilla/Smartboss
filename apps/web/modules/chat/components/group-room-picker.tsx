"use client";

import { useEffect, useMemo, useState } from "react";
import { BellRing, Check, ChevronDown, Hash, Search } from "lucide-react";
import { cn } from "@smartboss/ui/cn";

import { useChatStore } from "../store/chat-store";
import { channelPreview } from "../lib/format";
import { groupRooms } from "../lib/project-group-rooms";
import type { ChatChannelSummary } from "../types";
import { useChatTx } from "@/lib/area-tx/chat";

/*
 * หัวข้อโปรเจกต์ในห้องแชท (ผู้ใช้ 30/11/2569): ใต้ชื่อหัวข้อเป็น dropdown เลือกห้อง (ห้องรวม + ห้องละ 1 โปรเจกต์)
 * เลขแดงบนปุ่ม = ห้องอื่นในหัวข้อยังมีข้อความที่ยังไม่อ่าน · เปิด dropdown แล้วไม่โฟกัสช่องค้นหาเอง (มือถือคีย์บอร์ดจะเด้ง)
 */

function RoomMark({ room, className }: { room: ChatChannelSummary; className?: string }) {
  const ref = room.projectGroup;
  if (ref?.general) return <Hash className={cn("h-3.5 w-3.5", className)} aria-hidden />;
  if (ref?.done) return <Check className={cn("h-3.5 w-3.5", className)} aria-hidden />;
  return <span className={cn("h-2 w-2 rounded-full bg-(--chat-accent)", className)} aria-hidden />;
}

function Badge({ n, className }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <span className={cn("flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-(--chat-accent) px-1.5 text-[11px] font-semibold text-white tabular-nums", className)}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

export function GroupRoomPicker({ channel, onSwitch }: { channel: ChatChannelSummary; onSwitch: (id: string) => void }) {
  const tx = useChatTx();
  const channels = useChatStore((s) => s.channels);
  const users = useChatStore((s) => s.users);
  const meId = useChatStore((s) => s.meId);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const groupId = channel.projectGroup!.id;
  const rooms = useMemo(() => groupRooms(channels, groupId), [channels, groupId]);
  const othersUnread = rooms.filter((r) => r.id !== channel.id).reduce((n, r) => n + r.unreadCount, 0);
  const shown = rooms.filter((r) => !q.trim() || (r.projectGroup?.room ?? "").toLowerCase().includes(q.trim().toLowerCase()));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const pick = (id: string) => {
    setOpen(false);
    setQ("");
    if (id !== channel.id) onSwitch(id);
  };

  return (
    <>
      <button
        type="button"
        data-group-room-pick
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="mt-0.5 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-(--line) bg-(--bg-soft) px-2 py-0.5 text-[12.5px] font-semibold text-(--ink) hover:border-(--chat-accent)"
      >
        <RoomMark room={channel} className="shrink-0 text-(--ink-soft)" />
        <span className="truncate">{channel.projectGroup!.room}</span>
        <Badge n={othersUnread} />
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-(--ink-soft) transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-2 top-full z-40 mt-1 flex max-h-[min(60vh,460px)] flex-col rounded-xl border border-(--line) bg-(--bg) p-1.5 shadow-xl sm:inset-x-auto sm:left-14 sm:w-[340px]">
            <span className="shrink-0 px-2 pb-1 pt-0.5 text-[11.5px] text-(--ink-soft)">{tx.raw("k257")}{rooms.length}{tx.raw("k258")}</span>
            {rooms.length > 6 && (
              <label className="mb-1 flex h-9 shrink-0 items-center gap-2 rounded-lg border border-(--line) bg-(--bg-soft) px-2.5">
                <Search className="h-4 w-4 text-(--ink-soft)" />
                <input
                  id="chat-group-room-search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={tx.raw("k259")}
                  className="min-w-0 flex-1 bg-transparent text-base text-(--ink) placeholder:text-(--ink-soft) focus:outline-none sm:text-[13px]"
                />
              </label>
            )}
            <div className="grid min-h-0 gap-0.5 overflow-y-auto overscroll-contain">
              {shown.length === 0 && <span className="px-2.5 py-3 text-[12.5px] text-(--ink-soft)">{tx.raw("k260")}{q}&quot;</span>}
              {shown.map((r) => {
                const sel = r.id === channel.id;
                const n = sel ? 0 : r.unreadCount;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => pick(r.id)}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-(--bg-soft)",
                      sel && "bg-(--chat-accent-soft) hover:bg-(--chat-accent-soft)",
                      r.projectGroup?.done && !sel && "opacity-70",
                    )}
                  >
                    <span className="grid w-4 shrink-0 place-items-center text-(--ink-soft)">
                      <RoomMark room={r} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-[13.5px] text-(--ink)", n > 0 ? "font-bold" : "font-semibold")}>{r.projectGroup?.room}</span>
                      <span className="block truncate text-[11.5px] text-(--ink-soft)">
                        {r.projectGroup?.done ? tx.raw("k261") : ""}
                        {r.lastMessage ? channelPreview(r, meId, users, tx.en) : tx.raw("k262")}
                      </span>
                    </span>
                    <Badge n={n} />
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** แถบใต้หัวห้อง: ห้องอื่นในหัวข้อมีข้อความใหม่ — กดชื่อห้องไปได้เลย (บรรทัดเดียว ยาวเลื่อนข้าง) */
export function GroupOtherRoomsBar({ channel, onSwitch }: { channel: ChatChannelSummary; onSwitch: (id: string) => void }) {
  const tx = useChatTx();
  const channels = useChatStore((s) => s.channels);
  const groupId = channel.projectGroup!.id;
  const others = useMemo(() => groupRooms(channels, groupId).filter((r) => r.id !== channel.id && r.unreadCount > 0), [channels, groupId, channel.id]);
  if (!others.length) return null;
  return (
    <div className="flex items-center gap-x-2.5 overflow-x-auto whitespace-nowrap border-b border-(--line) bg-(--chat-accent-soft) px-3 py-1.5 text-[12.5px]">
      <span className="flex shrink-0 items-center gap-1 text-(--chat-accent-strong)">
        <BellRing className="h-3.5 w-3.5" />{tx.raw("k263")}</span>
      {others.map((r) => (
        <button key={r.id} type="button" onClick={() => onSwitch(r.id)} className="shrink-0 font-semibold text-(--chat-accent-strong) underline-offset-2 hover:underline">
          {r.projectGroup?.room} ({r.unreadCount > 99 ? "99+" : r.unreadCount})
        </button>
      ))}
    </div>
  );
}
