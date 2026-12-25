"use client";

import { memo, Suspense, use, useEffect, useMemo, useState } from "react";
import { BellOff, Bookmark, Building2, CalendarCheck, Clock, Lock, MoreHorizontal, Pin, Search, Settings, SquarePen, Users } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@smartboss/ui/cn";

import { useChatStore } from "../store/chat-store";
import { CLOCK_CHANNEL_PREFIX, isAdsBotChannelId, isApproveChannelId, isKeepChannelId, type ChatChannelSummary, type ChatFirstRows, type ChatUser } from "../types";
import { channelPreview, channelTitle, formatListTime } from "../lib/format";
import { updateChannel } from "../lib/api";
import { collapseGroups, pickGroupRoom, type ChannelListItem } from "../lib/project-group-rooms";
import { ChatAvatar, OffBadge } from "./chat-avatar";
import { PushBanner } from "./push-banner";
import { ChatSettings } from "./chat-settings";

import { NewMentionsScroll } from "@/components/new-mentions-scroll";
import { useChatTx } from "@/lib/area-tx/chat";
type Tab = "all" | "dm" | "group" | "unread";

const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "ทั้งหมด" },
  { id: "dm", label: "ส่วนตัว" },
  { id: "group", label: "กลุ่ม" },
  { id: "unread", label: "ยังไม่อ่าน" },
];

const ORG_COLOR = { bg: "#DCFCE7", text: "#15803D" };

export function ChannelAvatar({
  channel,
  meId,
  users,
  online,
  size = "h-12 w-12",
}: {
  channel: Pick<ChatChannelSummary, "id" | "type" | "name" | "memberIds" | "departmentId"> & { avatarUrl?: string | null };
  meId: string;
  users: Record<string, ChatUser>;
  online?: boolean;
  size?: string;
}) {
  const tx = useChatTx();
  // คนที่หยุดวันนี้: ป้าย OFF อยู่ตำแหน่งเดียวกับจุดเขียว — ขึ้นป้ายแทน ไม่ซ้อนกัน
  const dmOtherId = channel.type === "dm" ? (channel.memberIds.find((id) => id !== meId) ?? channel.id) : "";
  const off = useChatStore((s) => Boolean(dmOtherId && s.offIds[dmOtherId]));
  if (channel.type === "dm") {
    const otherId = dmOtherId;
    const other = users[otherId];
    return (
      <div className="relative shrink-0">
        <ChatAvatar name={other?.name ?? "?"} src={other?.avatarUrl} colorKey={otherId} className={size} />
        {online && !off && <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-(--bg) bg-[#22c55e]" aria-label={tx.raw("k108")} />}
        <OffBadge userId={otherId} />
      </div>
    );
  }
  // ห้อง "ระบบลงเวลา" ของแต่ละคน — รูปนาฬิกาของระบบเสมอ (สีเดียวกับปุ่มลงเวลา) ให้รู้ว่าไม่ใช่กลุ่มคน
  if (channel.id.startsWith(CLOCK_CHANNEL_PREFIX)) {
    return (
      <div
        className={cn("flex shrink-0 items-center justify-center rounded-full text-white", size)}
        style={{ background: "linear-gradient(155deg,#6fcf63,#3a9a2f)" }}
        title={tx.raw("k109")}
      >
        <Clock className="h-[50%] w-[50%]" />
      </div>
    );
  }
  // ห้อง "คำขออนุมัติ" (ผู้ใช้ 18/11/2569) — รูปปฏิทินสีส้มของระบบเสมอ แยกจากห้องลงเวลา
  if (isApproveChannelId(channel.id)) {
    return (
      <div className={cn("flex shrink-0 items-center justify-center rounded-full bg-[#ea7a1f] text-white", size)} title={tx.raw("k110")}>
        <CalendarCheck className="h-[50%] w-[50%]" />
      </div>
    );
  }
  // ห้องบอท Ads Agent (การ์ดอนุมัติคำขอปรับ Google Ads) — หุ่นยนต์บนพื้นสีโมดูล Google Ads
  if (isAdsBotChannelId(channel.id)) {
    return (
      <div className={cn("flex shrink-0 items-center justify-center rounded-full bg-[#E8F0FE] text-[1.35em] leading-none", size)} title="Ads Agent">
        <span aria-hidden>🤖</span>
      </div>
    );
  }
  // ห้อง Keep Memo (แชทกับตัวเอง) — ไอคอนบุ๊กมาร์กสีเขียวเสมอ
  if (isKeepChannelId(channel.id)) {
    return (
      <div className={cn("flex shrink-0 items-center justify-center rounded-full bg-[#1fa463] text-white", size)} title="Keep Memo">
        <Bookmark className="h-[48%] w-[48%] fill-white" />
      </div>
    );
  }
  // รูปที่คนสร้างกลุ่ม / แอดมินแชทตั้งไว้ (room-info.tsx)
  if (channel.avatarUrl) {
    return <ChatAvatar name={channel.name ?? tx.raw("k111")} src={channel.avatarUrl} colorKey={channel.id} className={size} />;
  }
  const Icon = channel.type === "org" ? Building2 : Users;
  const color = channel.type === "org" ? ORG_COLOR : undefined;
  return (
    <div
      className={cn("flex shrink-0 items-center justify-center rounded-full", size)}
      style={color ? { backgroundColor: color.bg, color: color.text } : { backgroundColor: "#E0E7FF", color: "#4338CA" }}
    >
      <Icon className="h-[45%] w-[45%]" />
    </div>
  );
}

const ChannelRow = memo(function ChannelRow({
  channel,
  active,
  meId,
  users,
  online,
  onSelect,
}: {
  channel: ChatChannelSummary;
  active: boolean;
  meId: string;
  users: Record<string, ChatUser>;
  online: boolean;
  onSelect: (id: string) => void;
}) {
  const tx = useChatTx();
  const [menu, setMenu] = useState(false);
  const setPrefsLocal = useChatStore((s) => s.setPrefsLocal);
  const title = channelTitle(channel, meId, users, tx.en);
  const unread = channel.unreadCount > 0;
  const memberCount = channel.type === "group" && !isKeepChannelId(channel.id) ? channel.memberIds.length : null;

  const togglePref = (key: "pinned" | "muted") => {
    const value = !channel[key];
    setPrefsLocal(channel.id, { [key]: value });
    setMenu(false);
    updateChannel(channel.id, { [key]: value }).catch(() => {
      setPrefsLocal(channel.id, { [key]: !value });
      toast.error(tx.raw("k6"));
    });
  };

  return (
    // ห้องที่มีคนแท็กเรา — ปุ่ม "NEW MENTIONS" (NewMentionsScroll) พามาที่นี่ตอนเลื่อนหลุดจอ
    <div className="group relative" data-mention-row={channel.mentionCount > 0 && !active ? "" : undefined}>
      <button
        type="button"
        onClick={() => onSelect(channel.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu(true);
        }}
        className={cn(
          "flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors",
          active ? "bg-(--chat-accent-soft)" : "hover:bg-(--bg-soft)"
        )}
      >
        <ChannelAvatar channel={channel} meId={meId} users={users} online={online} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={cn("truncate text-[14.5px] text-(--ink)", unread ? "font-semibold" : "font-medium")}>{title}</span>
            {memberCount != null && <span className="shrink-0 text-[12px] text-(--ink-soft)">({memberCount})</span>}
            {channel.muted && <BellOff className="h-3.5 w-3.5 shrink-0 text-(--ink-soft)" aria-label={tx.raw("k112")} />}
            {channel.closed && <Lock className="h-3.5 w-3.5 shrink-0 text-(--ink-soft)" aria-label={tx.raw("k113")} />}
            <span className="ml-auto shrink-0 pl-1 text-[11px] text-(--ink-soft)" suppressHydrationWarning>{formatListTime(channel.activityAt, tx.en)}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span className={cn("min-w-0 flex-1 truncate text-[12.5px]", unread ? "text-(--ink)" : "text-(--ink-soft)")}>
              {channelPreview(channel, meId, users, tx.en)}
            </span>
            {channel.pinned && <Pin className="h-3.5 w-3.5 shrink-0 rotate-45 text-(--ink-soft)" aria-label={tx.raw("k114")} />}
            {channel.mentionCount > 0 && (
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-(--chat-mention) text-[11px] font-bold text-white" aria-label={tx.raw("k115")}>
                @
              </span>
            )}
            {unread && (
              <span
                className={cn(
                  "flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold text-white tabular-nums",
                  channel.muted ? "bg-(--ink-soft)/60" : "bg-(--chat-accent)"
                )}
              >
                {channel.unreadCount > 99 ? "99+" : channel.unreadCount}
              </span>
            )}
          </div>
        </div>
      </button>

      <button
        type="button"
        onClick={() => setMenu(true)}
        className="absolute right-2 top-2 hidden h-7 w-7 items-center justify-center rounded-full bg-(--bg) text-(--ink-soft) shadow-sm ring-1 ring-(--line) group-hover:flex"
        aria-label={tx.raw("k116")}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {menu && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
          <div className="absolute right-2 top-9 z-40 w-44 rounded-xl border border-(--line) bg-(--bg) p-1 shadow-xl">
            <button type="button" onClick={() => togglePref("pinned")} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-(--bg-soft)">
              <Pin className="h-4 w-4 text-(--ink-soft)" /> {channel.pinned ? tx.raw("k117") : tx.raw("k118")}
            </button>
            <button type="button" onClick={() => togglePref("muted")} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-(--bg-soft)">
              <BellOff className="h-4 w-4 text-(--ink-soft)" /> {channel.muted ? tx.raw("k119") : tx.raw("k120")}
            </button>
          </div>
        </>
      )}
    </div>
  );
});

/**
 * แถวของหัวข้อโปรเจกต์ — ห้องรวม + ห้องของแต่ละโปรเจกต์ในหัวข้อ ยุบเป็นแถวเดียว (ผู้ใช้ 30/11/2569)
 * เลขยังไม่อ่าน = รวมทุกห้อง · บรรทัดล่างบอกว่าห้องไหนพูดล่าสุด · กดแล้วเปิดห้องที่มีข้อความใหม่ก่อน
 */
const GroupRow = memo(function GroupRow({
  item,
  active,
  meId,
  users,
  onSelect,
}: {
  item: Extract<ChannelListItem, { kind: "group" }>;
  active: boolean;
  meId: string;
  users: Record<string, ChatUser>;
  onSelect: (id: string) => void;
}) {
  const tx = useChatTx();
  const ref = item.latest.projectGroup!;
  const unread = item.rooms.reduce((n, r) => n + r.unreadCount, 0);
  const mentions = item.rooms.reduce((n, r) => n + r.mentionCount, 0);
  // เลขสีเทาเมื่อทุกห้องที่มีข้อความใหม่ปิดเสียงไว้ (แบบแถวห้องเดี่ยว)
  const allMuted = item.rooms.filter((r) => r.unreadCount > 0).every((r) => r.muted);
  const preview = channelPreview(item.latest, meId, users, tx.en);
  return (
    <div className="group relative" data-mention-row={mentions > 0 && !active ? "" : undefined}>
      <button
        type="button"
        onClick={() => {
          const room = pickGroupRoom(item.rooms);
          if (room) onSelect(room.id);
        }}
        className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors", active ? "bg-(--chat-accent-soft)" : "hover:bg-(--bg-soft)")}
      >
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#E0E7FF] text-[1.4em] leading-none" aria-hidden>
          {ref.icon || "📁"}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={cn("truncate text-[14.5px] text-(--ink)", unread ? "font-semibold" : "font-medium")}>{ref.name}</span>
            <span className="shrink-0 text-[12px] text-(--ink-soft)">({item.rooms.length}{tx.raw("k121")}</span>
            <span className="ml-auto shrink-0 pl-1 text-[11px] text-(--ink-soft)" suppressHydrationWarning>{formatListTime(item.latest.activityAt, tx.en)}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span className={cn("min-w-0 flex-1 truncate text-[12.5px]", unread ? "text-(--ink)" : "text-(--ink-soft)")}>
              <span className="font-medium">{ref.room}</span> · {preview}
            </span>
            {mentions > 0 && (
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-(--chat-mention) text-[11px] font-bold text-white" aria-label={tx.raw("k115")}>
                @
              </span>
            )}
            {unread > 0 && (
              <span className={cn("flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold text-white tabular-nums", allMuted ? "bg-(--ink-soft)/60" : "bg-(--chat-accent)")}>
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </div>
        </div>
      </button>
    </div>
  );
});

function RowsSkeleton() {
  return (
    <div className="space-y-1 px-3 py-2">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 py-2">
          <div className="h-12 w-12 animate-pulse rounded-full bg-(--bg-soft)" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/2 animate-pulse rounded bg-(--bg-soft)" />
            <div className="h-3 w-3/4 animate-pulse rounded bg-(--bg-soft)" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** แถวห้องชุดแรกจากเซิร์ฟเวอร์ — แสดงระหว่างรอรายการจริงเท่านั้น (TOR แถว 156) */
function FirstRows({ first, meId, onSelect }: { first: Promise<ChatFirstRows | null>; meId: string; onSelect: (id: string) => void }) {
  const data = use(first);
  // รายการจริงมาถึงก่อนรายชื่อคน → ใช้ชื่อชุดนี้ไปก่อน ไม่งั้นชื่อกระพริบเป็น "แชทส่วนตัว"
  useEffect(() => {
    if (data) useChatStore.setState((s) => (Object.keys(s.users).length ? s : { users: data.users }));
  }, [data]);
  if (!data?.items.length) return <RowsSkeleton />;
  return data.items.map((item) =>
    item.kind === "group" ? (
      <GroupRow key={`group:${item.groupId}`} item={item} active={false} meId={meId} users={data.users} onSelect={onSelect} />
    ) : (
      <ChannelRow key={item.channel.id} channel={item.channel} active={false} meId={meId} users={data.users} online={false} onSelect={onSelect} />
    ),
  );
}

export function ChannelList({
  onSelect,
  onStartNew,
  onOpenKeep,
  first,
  firstMeId = "",
}: {
  /** แถวชุดแรกที่มากับหน้า + id ของเรา (ตอนนั้น store ยังว่าง) */
  first?: Promise<ChatFirstRows | null>;
  firstMeId?: string;
  onSelect: (id: string) => void;
  onStartNew: () => void;
  /** เปิดคลัง Keep (ปุ่ม 🔖 บนหัวรายการ) */
  onOpenKeep?: () => void;
}) {
  const tx = useChatTx();
  const channels = useChatStore((s) => s.channels);
  const loaded = useChatStore((s) => s.channelsLoaded);
  const activeChannelId = useChatStore((s) => s.activeChannelId);
  const users = useChatStore((s) => s.users);
  const onlineIds = useChatStore((s) => s.onlineIds);
  const offIds = useChatStore((s) => s.offIds);
  const meId = useChatStore((s) => s.meId);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);

  const q = query.trim().toLowerCase();
  // ห้องในหัวข้อโปรเจกต์เดียวกันยุบเป็นแถวเดียว (ผู้ใช้ 30/11/2569) — ห้องอื่นเหมือนเดิมทุกอย่าง
  const filtered = useMemo(
    () =>
      collapseGroups(channels).filter((item) => {
        if (item.kind === "group") {
          if (tab === "dm") return false;
          if (tab === "unread" && !item.rooms.some((r) => r.unreadCount > 0)) return false;
          const ref = item.latest.projectGroup!;
          if (q && ![ref.name, ...item.rooms.map((r) => r.projectGroup?.room ?? "")].some((t) => t.toLowerCase().includes(q))) return false;
          return true;
        }
        const c = item.channel;
        // Keep Memo (แชทกับตัวเอง) อยู่แท็บ "ส่วนตัว" ไม่ใช่ "กลุ่ม"
        const personal = c.type === "dm" || isKeepChannelId(c.id);
        if (tab === "dm" && !personal) return false;
        if (tab === "group" && personal) return false;
        if (tab === "unread" && c.unreadCount === 0) return false;
        if (q && !channelTitle(c, meId, users, tx.en).toLowerCase().includes(q)) return false;
        return true;
      }),
    [channels, tab, q, meId, users]
  );

  // ค้นหาชื่อคนที่ยังไม่เคยคุยด้วย → กดแล้วเริ่มแชทได้เลย
  const peopleMatches = useMemo(() => {
    if (!q) return [];
    const dmWith = new Set(channels.filter((c) => c.type === "dm").flatMap((c) => c.memberIds));
    return Object.values(users)
      .filter((u) => u.id !== meId && !dmWith.has(u.id) && u.name.toLowerCase().includes(q))
      .slice(0, 8);
  }, [q, users, channels, meId]);

  const unreadTotal = channels.reduce((n, c) => n + (c.muted ? 0 : c.unreadCount), 0);

  return (
    <div className="flex h-full min-h-0 flex-col bg-(--bg)">
      <div className="flex items-center gap-2 px-4 pb-2 pt-3">
        <h2 className="text-lg font-bold text-(--ink)">{tx.raw("k122")}</h2>
        {unreadTotal > 0 && <span className="rounded-full bg-(--chat-accent) px-2 text-[11px] font-semibold text-white">{unreadTotal > 99 ? "99+" : unreadTotal}</span>}
        {onOpenKeep && (
          <button
            type="button"
            onClick={onOpenKeep}
            className="ml-auto flex h-9 w-9 items-center justify-center rounded-full text-(--ink) hover:bg-(--bg-soft)"
            aria-label={tx.raw("k123")}
            title={tx.raw("k124")}
          >
            <Bookmark className="h-5 w-5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className={cn("flex h-9 w-9 items-center justify-center rounded-full text-(--ink) hover:bg-(--bg-soft)", !onOpenKeep && "ml-auto")}
          aria-label={tx.raw("k125")}
          title={tx.raw("k126")}
        >
          <Settings className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={onStartNew}
          className="flex h-9 w-9 items-center justify-center rounded-full text-(--ink) hover:bg-(--bg-soft)"
          aria-label={tx.raw("k127")}
          title={tx.raw("k127")}
        >
          <SquarePen className="h-5 w-5" />
        </button>
      </div>

      <div className="px-3">
        <label className="flex items-center gap-2 rounded-xl bg-(--bg-soft) px-3 py-2">
          <Search className="h-4 w-4 text-(--ink-soft)" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tx.raw("k128")}
            className="min-w-0 flex-1 bg-transparent text-base text-(--ink) placeholder:text-(--ink-soft) focus:outline-none sm:text-sm"
          />
        </label>
      </div>

      <div className="flex gap-1.5 overflow-x-auto px-3 py-2.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "shrink-0 rounded-full px-3 py-1 text-[12.5px] transition-colors",
              tab === t.id ? "bg-(--chat-accent) font-semibold text-white" : "bg-(--bg-soft) text-(--ink-soft) hover:text-(--ink)"
            )}
          >
            {tx.label(t.label)}
          </button>
        ))}
      </div>

      {settingsOpen && <ChatSettings onClose={() => setSettingsOpen(false)} />}

      <NewMentionsScroll className="min-h-0 flex-1 overflow-y-auto">
        {!loaded &&
          (first && tab === "all" && !q ? (
            <Suspense fallback={<RowsSkeleton />}>
              <FirstRows first={first} meId={firstMeId} onSelect={onSelect} />
            </Suspense>
          ) : (
            <RowsSkeleton />
          ))}
        {loaded && filtered.length === 0 && peopleMatches.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-(--ink-soft)">{q ? tx.raw("k129") : tab === "unread" ? tx.raw("k130") : tx.raw("k131")}</p>
        )}
        {filtered.map((item) => {
          if (item.kind === "group") {
            return (
              <GroupRow
                key={`group:${item.groupId}`}
                item={item}
                active={item.rooms.some((r) => r.id === activeChannelId)}
                meId={meId}
                users={users}
                onSelect={onSelect}
              />
            );
          }
          const c = item.channel;
          const otherId = c.type === "dm" ? c.memberIds.find((id) => id !== meId) : undefined;
          return (
            <ChannelRow
              key={c.id}
              channel={c}
              active={c.id === activeChannelId}
              meId={meId}
              users={users}
              online={Boolean(otherId && onlineIds[otherId])}
              onSelect={onSelect}
            />
          );
        })}
        {peopleMatches.length > 0 && (
          <>
            <p className="px-4 pb-1 pt-3 text-[11.5px] font-semibold text-(--ink-soft)">{tx.raw("k132")}</p>
            {peopleMatches.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => {
                  setQuery("");
                  onSelect(`new-dm:${u.id}`);
                }}
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-(--bg-soft)"
              >
                <div className="relative">
                  <ChatAvatar name={u.name} src={u.avatarUrl} colorKey={u.id} className="h-10 w-10" />
                  {onlineIds[u.id] && !offIds[u.id] && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-(--bg) bg-[#22c55e]" />}
                  <OffBadge userId={u.id} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-(--ink)">{u.name}</p>
                  {u.departmentName && <p className="truncate text-[12px] text-(--ink-soft)">{u.departmentName}</p>}
                </div>
              </button>
            ))}
          </>
        )}
      </NewMentionsScroll>
      {/* อยู่ใต้รายการ: การ์ดมาทีหลังแล้วรายการแค่สั้นลงจากด้านล่าง ไม่ดันแถวห้องลง (CLS — TOR แถว 158) */}
      <PushBanner />
    </div>
  );
}
