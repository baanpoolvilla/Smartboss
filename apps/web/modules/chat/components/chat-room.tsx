"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Bookmark, ChevronDown, ChevronUp, Info, Loader2, Lock, Megaphone, Phone, Search, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@smartboss/ui/cn";

import { useChatStore, type RoomMessage } from "../store/chat-store";
import type { ChatAttachment, ChatChannelSummary, ChatMessageDTO } from "../types";
import { isApproveChannelId, isKeepChannelId } from "../types";
import * as api from "../lib/api";
import { attachmentLabel, channelTitle, formatDayLabel, formatClock, formatMessageTime } from "../lib/format";
import { jumpToMessage, loadChannels, loadDetail } from "../lib/chat-actions";
import { ChannelAvatar } from "./channel-list";
import { ChatAvatar } from "./chat-avatar";
import { Composer, type ComposerHandle } from "./composer";
import { Lightbox, type LightboxItem } from "./lightbox";
import { AlbumPicker } from "./album-picker";
import { ChatTaskHost, requestCreateTask } from "./chat-task";
import { MessageList } from "./message-list";
import { ChatModal } from "./new-chat-dialog";
import { RoomInfo } from "./room-info";
import { OPEN_ALBUM_EVENT, type OpenAlbumDetail } from "./album-card";
import { NoteEditor, NoteViewer, useNoteParam } from "./notes";
import { useBackToClose } from "@/lib/back-to-close";
import { startCall, useCallStore } from "../lib/call-controller";
import { GroupOtherRoomsBar, GroupRoomPicker } from "./group-room-picker";
import { rememberGroupRoom } from "../lib/project-group-rooms";
import { useChatTx } from "@/lib/area-tx/chat";

function SearchBar({ channelId, onClose }: { channelId: string; onClose: () => void }) {
  const tx = useChatTx();
  const users = useChatStore((s) => s.users);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ term: string; messages: ChatMessageDTO[] } | null>(null);
  const term = q.trim();
  // ผลลัพธ์ของคำที่พิมพ์อยู่ตอนนี้เท่านั้น — พิมพ์ต่อระหว่างรอ จะไม่เห็นผลของคำเก่า
  const results = term && found?.term === term ? found.messages : null;
  const loading = Boolean(term) && found?.term !== term;

  useEffect(() => {
    if (!term) return;
    const t = setTimeout(() => {
      api
        .searchChannelMessages(channelId, term)
        .then((r) => setFound({ term, messages: r.messages }))
        .catch(() => setFound({ term, messages: [] }));
    }, 300);
    return () => clearTimeout(t);
  }, [term, channelId]);

  return (
    <div className="relative border-b border-(--line) bg-(--bg) px-3 py-2">
      <div className="flex items-center gap-2 rounded-xl bg-(--bg-soft) px-3 py-1.5">
        <Search className="h-4 w-4 text-(--ink-soft)" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx.raw("k139")} className="min-w-0 flex-1 bg-transparent text-base focus:outline-none sm:text-sm" />
        {loading && <Loader2 className="h-4 w-4 animate-spin text-(--ink-soft)" />}
        <button type="button" onClick={onClose} className="rounded-full p-0.5 text-(--ink-soft) hover:bg-(--line)" aria-label={tx.raw("k140")}>
          <X className="h-4 w-4" />
        </button>
      </div>
      {results && (
        <div className="absolute inset-x-3 top-full z-30 mt-1 max-h-[60vh] overflow-y-auto rounded-xl border border-(--line) bg-(--bg) py-1 shadow-xl">
          {results.length === 0 && <p className="px-4 py-6 text-center text-sm text-(--ink-soft)">{tx.raw("k141")}</p>}
          {results.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                void jumpToMessage(channelId, m.id);
                onClose();
              }}
              className="flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-(--bg-soft)"
            >
              <ChatAvatar name={users[m.authorId]?.name ?? "?"} src={users[m.authorId]?.avatarUrl} colorKey={m.authorId} className="h-8 w-8" />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="truncate text-[13px] font-medium text-(--ink)">{users[m.authorId]?.name ?? tx.raw("k142")}</span>
                  <span className="shrink-0 text-[11px] text-(--ink-soft)">
                    {formatDayLabel(m.createdAt, tx.en)} {formatClock(m.createdAt)}
                  </span>
                </span>
                <span className="line-clamp-2 text-[12.5px] text-(--ink-soft)">{m.body}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AnnouncementBar({ channelId, canManage, channelType }: { channelId: string; canManage: boolean; channelType: string }) {
  const tx = useChatTx();
  const announcement = useChatStore((s) => s.details[channelId]?.announcement);
  const users = useChatStore((s) => s.users);
  const [expanded, setExpanded] = useState(false);
  if (!announcement) return null;
  const canUnpin = canManage || channelType === "dm";
  return (
    <div className="flex items-start gap-2.5 border-b border-(--line) bg-(--bg) px-3 py-2">
      <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-(--chat-accent)" />
      <button type="button" onClick={() => void jumpToMessage(channelId, announcement.id)} className="min-w-0 flex-1 text-left">
        <p className="text-[11px] font-semibold text-(--chat-accent-strong)">{tx.raw("k143")}{users[announcement.authorId]?.name ?? tx.raw("k142")}</p>
        <p className={cn("text-[13px] text-(--ink)", expanded ? "whitespace-pre-wrap" : "truncate")}>
          {announcement.body || attachmentLabel(announcement.attachments[0]?.kind ?? null, tx.en)}
        </p>
      </button>
      <button type="button" onClick={() => setExpanded((v) => !v)} className="rounded-full p-1 text-(--ink-soft) hover:bg-(--bg-soft)" aria-label={expanded ? tx.raw("k144") : tx.raw("k145")}>
        {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>
      {canUnpin && (
        <button
          type="button"
          onClick={() => api.updateChannel(channelId, { announcementId: null }).catch(() => toast.error(tx.raw("k146")))}
          className="rounded-full p-1 text-(--ink-soft) hover:bg-(--bg-soft)"
          aria-label={tx.raw("k147")}
          title={tx.raw("k147")}
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function ChatRoom({
  channel,
  initialUnread,
  onBack,
  onOpenKeep,
  onSwitchRoom,
}: {
  channel: ChatChannelSummary;
  initialUnread: number;
  onBack: () => void;
  /** ห้อง Keep Memo: ปุ่ม 🔖 บนหัวห้องเปิดคลัง Keep */
  onOpenKeep?: () => void;
  /** ห้องในหัวข้อโปรเจกต์: สลับไปห้องอื่นของหัวข้อเดียวกัน (dropdown ใต้ชื่อหัวข้อ) */
  onSwitchRoom?: (id: string) => void;
}) {
  const tx = useChatTx();
  const users = useChatStore((s) => s.users);
  const onlineIds = useChatStore((s) => s.onlineIds);
  const meId = useChatStore((s) => s.meId);
  const detail = useChatStore((s) => s.details[channel.id]);
  const typing = useChatStore((s) => s.typing[channel.id]);
  const [replyTo, setReplyTo] = useState<RoomMessage | null>(null);
  const [lightbox, setLightbox] = useState<{ items: LightboxItem[]; index: number } | null>(null);
  const [saveToAlbum, setSaveToAlbum] = useState<LightboxItem | null>(null);
  const [readers, setReaders] = useState<RoomMessage | null>(null);
  const [searching, setSearching] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  useBackToClose(infoOpen, () => setInfoOpen(false));
  // กดการ์ดอัลบั้มในแชท → เปิดแผงข้อมูลห้องที่แท็บอัลบั้ม ตรงอัลบั้มนั้น (album-card.tsx)
  const [albumRequest, setAlbumRequest] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<OpenAlbumDetail>).detail;
      if (d?.channelId !== channel.id) return;
      setAlbumRequest((prev) => ({ id: d.albumId, n: (prev?.n ?? 0) + 1 }));
      setInfoOpen(true);
    };
    window.addEventListener(OPEN_ALBUM_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_ALBUM_EVENT, onOpen);
  }, [channel.id]);
  const [dragging, setDragging] = useState(false);
  const [creatingNote, setCreatingNote] = useState(false);
  const { noteId, close: closeNote } = useNoteParam(channel.id);
  const composerRef = useRef<ComposerHandle>(null);
  const dragDepth = useRef(0);

  const group = channel.projectGroup && onSwitchRoom ? channel.projectGroup : null;
  // เปิดห้องไหนของหัวข้อ → จำไว้ กดแถวหัวข้อในรายการครั้งหน้าเปิดห้องเดิม
  useEffect(() => {
    if (channel.projectGroup) rememberGroupRoom(channel.projectGroup.id, channel.id);
  }, [channel.projectGroup, channel.id]);
  const title = group ? group.name : channelTitle(channel, meId, users, tx.en);
  const otherId = channel.type === "dm" ? channel.memberIds.find((id) => id !== meId) : undefined;
  const callsEnabled = useCallStore((s) => s.enabled);
  const callBusy = useCallStore((s) => s.phase !== "idle" && s.phase !== "ended");
  const typingCount = Object.keys(typing ?? {}).length;
  const subtitle =
    channel.type === "dm"
      ? typingCount > 0
        ? tx.raw("k148")
        : otherId && onlineIds[otherId]
          ? tx.raw("k108")
          : (users[otherId ?? ""]?.departmentName ?? "")
      : channel.type === "org"
        ? tx("k149", { p0: String(Object.keys(users).length) })
        : isKeepChannelId(channel.id)
          ? tx.raw("k150")
          : tx("k152", { p0: String(channel.memberIds.length), p1: String(channel.departmentId ? tx.raw("k151") : "") });

  const mentionable = useMemo(() => {
    if (channel.type === "org") return Object.values(users);
    return channel.memberIds.map((id) => users[id]).filter((u): u is NonNullable<typeof u> => Boolean(u));
  }, [channel.type, channel.memberIds, users]);

  const onOpenMedia = useCallback((items: ChatAttachment[], index: number) => setLightbox({ items, index }), []);
  const onShowReaders = useCallback((m: RoomMessage) => {
    if (channel.type !== "dm") setReaders(m);
  }, [channel.type]);

  const readerList = useMemo(() => {
    if (!readers?.seq || !detail) return { read: [], unread: [] as string[] };
    const seq = BigInt(readers.seq);
    const pool = channel.type === "org" ? Object.keys(users) : channel.memberIds;
    const read: string[] = [];
    const unread: string[] = [];
    for (const id of pool) {
      if (id === meId) continue;
      const r = detail.readSeqs[id];
      if (r && BigInt(r) >= seq) read.push(id);
      else unread.push(id);
    }
    return { read, unread };
  }, [readers, detail, channel.type, channel.memberIds, users, meId]);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1">
      <div
        className="relative flex min-w-0 flex-1 flex-col"
        onDragEnter={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          dragDepth.current++;
          setDragging(true);
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          const files = Array.from(e.dataTransfer.files);
          if (files.length > 0) composerRef.current?.addFiles(files);
        }}
      >
        <header className="relative flex items-center gap-2 border-b border-(--line) bg-(--bg) px-2 py-2 sm:px-3">
          <button type="button" onClick={onBack} className="rounded-full p-2 text-(--ink) hover:bg-(--bg-soft) md:hidden" aria-label={tx.raw("k153")}>
            <ArrowLeft className="h-5 w-5" />
          </button>
          {group ? (
            // หัวข้อโปรเจกต์: ชื่อหัวข้อ + dropdown เลือกห้องใต้ชื่อ (ผู้ใช้ 30/11/2569) — ปุ่มซ้อนปุ่มไม่ได้ จึงแยกจากปุ่มข้อมูลห้อง
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setInfoOpen(true)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E0E7FF] text-[1.25em] leading-none"
                aria-label={tx.raw("k154")}
              >
                <span aria-hidden>{group.icon || "📁"}</span>
              </button>
              <span className="min-w-0">
                <button type="button" onClick={() => setInfoOpen(true)} className="block max-w-full truncate text-left text-[15px] font-semibold text-(--ink)">
                  {title}
                </button>
                <span className="flex min-w-0 items-center gap-2">
                  <GroupRoomPicker channel={channel} onSwitch={onSwitchRoom!} />
                  <span className="shrink-0 text-[12px] text-(--ink-soft)">{channel.memberIds.length}{tx.raw("k155")}</span>
                </span>
              </span>
            </div>
          ) : (
          <button type="button" onClick={() => setInfoOpen(true)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
            <ChannelAvatar channel={channel} meId={meId} users={users} online={Boolean(otherId && onlineIds[otherId])} size="h-10 w-10" />
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold text-(--ink)">{title}</span>
              <span className={cn("block truncate text-[12px]", subtitle === tx.raw("k108") || subtitle === tx.raw("k148") ? "text-(--chat-accent-strong)" : "text-(--ink-soft)")}>
                {subtitle}
              </span>
            </span>
          </button>
          )}
          {callsEnabled && otherId && (
            <button
              type="button"
              onClick={() => void startCall(channel.id, { id: otherId, name: title })}
              disabled={callBusy}
              className="rounded-full p-2 text-(--ink-soft) hover:bg-(--bg-soft) disabled:opacity-40"
              aria-label={tx.raw("k156")}
              title={tx.raw("k156")}
            >
              <Phone className="h-5 w-5" />
            </button>
          )}
          {onOpenKeep && isKeepChannelId(channel.id) && (
            <button type="button" onClick={onOpenKeep} className="rounded-full p-2 text-[#1fa463] hover:bg-(--bg-soft)" aria-label={tx.raw("k157")} title={tx.raw("k158")}>
              <Bookmark className="h-5 w-5" />
            </button>
          )}
          <button type="button" onClick={() => setSearching((v) => !v)} className="rounded-full p-2 text-(--ink-soft) hover:bg-(--bg-soft)" aria-label={tx.raw("k159")} title={tx.raw("k159")}>
            <Search className="h-5 w-5" />
          </button>
          <button type="button" onClick={() => setInfoOpen((v) => !v)} className="rounded-full p-2 text-(--ink-soft) hover:bg-(--bg-soft)" aria-label={tx.raw("k154")} title={tx.raw("k154")}>
            <Info className="h-5 w-5" />
          </button>
        </header>

        {group && <GroupOtherRoomsBar channel={channel} onSwitch={onSwitchRoom!} />}
        {searching && <SearchBar channelId={channel.id} onClose={() => setSearching(false)} />}
        <AnnouncementBar channelId={channel.id} canManage={detail?.canManage ?? false} channelType={channel.type} />

        <MessageList
          channelId={channel.id}
          channelType={channel.type}
          canManage={detail?.canManage ?? false}
          initialUnread={initialUnread}
          onReply={setReplyTo}
          onOpenMedia={onOpenMedia}
          onShowReaders={onShowReaders}
        />

        {/* ห้องของโปรเจกต์ที่ปิดแล้ว (งานจบ) — อ่านย้อนหลังได้ ส่งใหม่ไม่ได้ (ผู้ใช้ 20/10/2569) */}
        {detail?.closed ? (
          <ClosedRoomBar channelId={channel.id} canReopen={detail.canClose ?? false} />
        ) : isApproveChannelId(channel.id) ? (
          // ห้อง "คำขออนุมัติ" — ข้อความจากระบบ ตอบกลับไม่ได้ (กดปุ่มบนการ์ดแทน)
          <div className="border-t border-(--line) px-4 py-3 text-center text-xs text-(--ink-soft)">{tx.raw("k160")}</div>
        ) : (
          <Composer
            ref={composerRef}
            channelId={channel.id}
            channelType={channel.type}
            mentionable={mentionable}
            meId={meId}
            users={users}
            replyTo={replyTo}
            onCancelReply={() => setReplyTo(null)}
            onCreateNote={() => setCreatingNote(true)}
            onCreateTask={() => requestCreateTask({ channelId: channel.id })}
          />
        )}
        <ChatTaskHost channel={channel} />

        {dragging && (
          <div className="pointer-events-none absolute inset-2 z-40 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-(--chat-accent) bg-(--chat-accent-soft)/90 text-(--chat-accent-strong)">
            <Upload className="h-8 w-8" />
            <p className="text-sm font-semibold">{tx.raw("k161")}</p>
          </div>
        )}
      </div>

      {infoOpen && (
        <div className="fixed inset-0 z-50 lg:static lg:z-auto lg:w-80 lg:shrink-0 lg:border-l lg:border-(--line)">
          <RoomInfo
            channel={channel}
            onClose={() => setInfoOpen(false)}
            onOpenMedia={onOpenMedia}
            onLeft={onBack}
            onCreateNote={() => setCreatingNote(true)}
            openAlbum={albumRequest}
          />
        </div>
      )}

      {creatingNote && (
        <NoteEditor
          channelId={channel.id}
          onClose={() => setCreatingNote(false)}
          // แบบ LINE: โพสต์แล้วการ์ดขึ้นท้ายห้องทันที (ห้องเลื่อนลงให้เองเพราะเป็นข้อความของเรา)
          onSaved={(_id, message) => {
            if (message) useChatStore.getState().receiveMessage(message, false);
            // มือถือ/จอแคบ ข้อมูลห้องทับห้องแชทอยู่ — ปิดให้เห็นการ์ด (คอมอยู่ข้าง ๆ เห็นอยู่แล้ว)
            if (!window.matchMedia("(min-width: 1024px)").matches) setInfoOpen(false);
          }}
        />
      )}
      {noteId && !creatingNote && <NoteViewer key={noteId} noteId={noteId} onClose={closeNote} onOpenMedia={onOpenMedia} />}

      {lightbox && (
        <Lightbox
          items={lightbox.items}
          index={lightbox.index}
          onClose={() => setLightbox(null)}
          onSaveToAlbum={lightbox.items.some((a) => a.messageId) ? setSaveToAlbum : undefined}
          onEditImage={(file) => composerRef.current?.addFiles([file])}
          // ใต้รูป: ใครส่ง เมื่อไร และข้อความที่ส่งมากับรูป (แบบ Discord)
          infoFor={(it) => {
            const m = it.messageId ? useChatStore.getState().rooms[channel.id]?.items.find((x) => x.id === it.messageId) : undefined;
            if (!m) return null;
            const author = users[m.authorId];
            return {
              name: author?.name ?? tx.raw("k142"),
              avatarUrl: author?.avatarUrl,
              colorKey: m.authorId,
              when: formatMessageTime(m.createdAt, tx.en),
              text: m.body,
            };
          }}
        />
      )}
      {saveToAlbum && (
        <AlbumPicker
          channelId={channel.id}
          items={[
            {
              url: saveToAlbum.url,
              thumbUrl: saveToAlbum.thumbUrl,
              name: saveToAlbum.name,
              width: saveToAlbum.width,
              height: saveToAlbum.height,
              sourceMessageId: saveToAlbum.messageId,
            },
          ]}
          onClose={() => setSaveToAlbum(null)}
        />
      )}

      {readers && (
        <ChatModal title={tx.raw("k162")} onClose={() => setReaders(null)}>
          <div className="py-2">
            <p className="px-4 pb-1 pt-2 text-[12px] font-semibold text-(--ink-soft)">{tx.raw("k163")}{readerList.read.length}</p>
            {readerList.read.map((id) => (
              <div key={id} className="flex items-center gap-3 px-4 py-1.5">
                <ChatAvatar name={users[id]?.name ?? "?"} src={users[id]?.avatarUrl} colorKey={id} className="h-8 w-8" />
                <span className="text-sm text-(--ink)">{users[id]?.name ?? tx.raw("k142")}</span>
              </div>
            ))}
            {readerList.unread.length > 0 && channel.type !== "org" && (
              <>
                <p className="px-4 pb-1 pt-3 text-[12px] font-semibold text-(--ink-soft)">{tx.raw("k164")}{readerList.unread.length}</p>
                {readerList.unread.map((id) => (
                  <div key={id} className="flex items-center gap-3 px-4 py-1.5 opacity-60">
                    <ChatAvatar name={users[id]?.name ?? "?"} src={users[id]?.avatarUrl} colorKey={id} className="h-8 w-8" />
                    <span className="text-sm text-(--ink)">{users[id]?.name ?? tx.raw("k142")}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        </ChatModal>
      )}
    </div>
  );
}

/** แทนช่องพิมพ์ในห้องที่ปิดแล้ว — คนที่ปิดได้ (ผู้ดูแลโปรเจกต์/แอดมินห้อง) เปิดกลับได้ทันที */
export function ClosedRoomBar({ channelId, canReopen }: { channelId: string; canReopen: boolean }) {
  const tx = useChatTx();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-(--line) bg-(--bg-soft) px-4 py-3 text-sm text-(--ink-soft)">
      <Lock className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">{tx.raw("k165")}</span>
      {canReopen && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api.updateChannel(channelId, { closed: false });
              toast.success(tx.raw("k166"));
              void loadDetail(channelId);
              void loadChannels();
            } catch (err) {
              toast.error(err instanceof Error ? tx.label(err.message) : tx.raw("k167"));
            } finally {
              setBusy(false);
            }
          }}
          className="shrink-0 cursor-pointer rounded-lg border border-(--line) bg-(--bg) px-3 py-1.5 text-xs font-semibold text-(--ink) hover:bg-(--bg-soft) disabled:opacity-50"
        >{tx.raw("k168")}</button>
      )}
    </div>
  );
}
