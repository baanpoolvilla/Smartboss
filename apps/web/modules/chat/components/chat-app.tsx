"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MessagesSquare } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@smartboss/ui/cn";

import { useChatStore } from "../store/chat-store";
import type { ChatFirstRows, ChatUser } from "../types";
import { createGroupChannel, startDm } from "../lib/api";
import { jumpToMessage, loadChannels, openChannel, useChatSync } from "../lib/chat-actions";
import { ChannelList } from "./channel-list";
import { ChatRoom } from "./chat-room";
import { NewChatDialog } from "./new-chat-dialog";
import { KeepLibrary } from "./keep-library";
import { whenHistorySettled } from "@/lib/back-to-close";
import { CHAT_BACKGROUNDS, CHAT_TEXT_SIZES, useChatPrefs, type ChatPrefs } from "../lib/prefs";
import { loadLocalMedia } from "../lib/local-media";
import { useChatTx } from "@/lib/area-tx/chat";

/** สีตัวอักษรที่อ่านออกบนสีฟองที่ผู้ใช้เลือก (สีเข้ม → ตัวขาว) */
function inkFor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#12260f";
  const n = parseInt(m[1]!, 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum < 0.6 ? "#ffffff" : "#1b2537";
}

/** รูปพื้นหลังที่ผู้ใช้เลือก (เก็บในเครื่อง) → object URL — ล้างทิ้งเมื่อเปลี่ยน/ปิดหน้า */
function useCustomBackground(prefs: ChatPrefs): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const enabled = prefs.background === "custom-image";
  useEffect(() => {
    if (!enabled) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    void loadLocalMedia("background").then((blob) => {
      if (cancelled || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [enabled, prefs.mediaVersion]);
  return enabled ? url : null;
}

/**
 * มือถือ (iPhone): คีย์บอร์ดขึ้นแล้ว Safari ไม่ย่อหน้าเว็บ แต่เลื่อนทั้งหน้าขึ้นไปให้เห็นช่องพิมพ์ ⇒ ห้องแชทที่สูงเต็มจอ
 * โดนดันจนหัวห้องหลุดจอ ("คีย์บอร์ดดันแชทหาย") — แบบ LINE: ระหว่างคีย์บอร์ดเปิด ให้กรอบห้องพอดีพื้นที่ที่เห็นจริง
 * (visualViewport) หัวห้องค้างบนสุด ช่องพิมพ์ติดเหนือคีย์บอร์ด รายการข้อความหดลง · คีย์บอร์ดปิด = กลับเต็มจอตามเดิม
 * (วิธีเดียวกับหน้าคอมเมนต์ใน task-detail-sheet.tsx) · Android ย่อหน้าให้เองอยู่แล้ว vv.height = innerHeight → ไม่ทำอะไร
 */
function useKeyboardFit(enabled: boolean): React.CSSProperties | undefined {
  const [fit, setFit] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!enabled || !vv) return;
    const update = () => {
      if (vv.height >= window.innerHeight - 80) return setFit(null);
      setFit({ top: Math.round(vv.offsetTop), height: Math.round(vv.height) });
    };
    const raf = requestAnimationFrame(update);
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      setFit(null);
    };
  }, [enabled]);
  if (!fit) return undefined;
  // ส่วนที่เห็นถูกเลื่อนลงมาแล้ว = ไม่มีแถบสถานะด้านบนให้หลบ (pt safe-area) อีก
  return { top: fit.top, bottom: "auto", height: fit.height, ...(fit.top > 0 ? { paddingTop: 0 } : {}) };
}

function isDesktop(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(min-width: 768px)").matches
  );
}

const MOBILE_QUERY = "(max-width: 767px)";
function subscribeMobile(onChange: () => void) {
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
/** จอมือถือ (ต่ำกว่า md) — ติดตามตอนหมุนจอ/ย่อหน้าต่างด้วย */
function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );
}

/**
 * แชทแบบ LINE — คอม: รายการห้องซ้าย + ห้องขวา · มือถือ: รายการ → กดเข้าห้องเต็มจอ
 * ห้องที่เปิดอยู่เก็บใน URL (?c=<id>) ลิงก์จากแจ้งเตือนเปิดห้องตรง ๆ ได้ และปุ่มย้อนกลับ
 * ของมือถือพากลับมารายการห้อง
 */
export function ChatApp({ currentUser, first }: { currentUser: ChatUser; first?: Promise<ChatFirstRows | null> }) {
  const tx = useChatTx();
  useChatSync(currentUser.id);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlChannel = searchParams.get("c");
  /** ลิงก์ "ไปดูต้นทาง" จากหน้างาน — ชี้ข้อความในห้อง */
  const urlMessage = searchParams.get("m");

  const channels = useChatStore((s) => s.channels);
  const loaded = useChatStore((s) => s.channelsLoaded);
  const channelsFromCache = useChatStore((s) => s.channelsFromCache);
  const activeChannelId = useChatStore((s) => s.activeChannelId);
  const setActive = useChatStore((s) => s.setActive);
  const users = useChatStore((s) => s.users);
  const onlineIds = useChatStore((s) => s.onlineIds);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);
  const openKeep = useCallback(() => setKeepOpen(true), []);
  const isMobile = useIsMobile();
  const keyboardFit = useKeyboardFit(isMobile && Boolean(activeChannelId));
  const prefs = useChatPrefs();
  // ตั้งค่าหน้าตาของผู้ใช้ → ตัวแปรสีของแชท (ใช้ทั้งในหน้าและในห้องที่ถูกวาดออกไปที่ <body> บนมือถือ)
  const bgImage = useCustomBackground(prefs);
  const roomBg =
    prefs.background === "custom-color"
      ? prefs.bgColor
      : prefs.background === "custom-image"
        ? "#e8eef5"
        : CHAT_BACKGROUNDS[prefs.background].color;
  const themeStyle = {
    "--chat-room-bg": roomBg,
    "--chat-text-size": `${CHAT_TEXT_SIZES[prefs.textSize].px}px`,
    // รูปจางลงนิดหน่อย — ข้อความระบบ/เวลาที่วางบนรูปจะได้ยังอ่านออก
    "--chat-room-image": bgImage ? `linear-gradient(rgba(255,255,255,.3), rgba(255,255,255,.3)), url("${bgImage}")` : "none",
    ...(prefs.bubbleColor ? { "--chat-bubble-me": prefs.bubbleColor, "--chat-bubble-me-ink": inkFor(prefs.bubbleColor) } : {}),
  } as React.CSSProperties;
  /** จำนวนยังไม่อ่านตอนเปิดห้อง (ก่อนถูกล้าง) — ใช้วางเส้น "ยังไม่ได้อ่าน" */
  const [initialUnread, setInitialUnread] = useState<Record<string, number>>(
    {},
  );
  const openedRef = useRef<string | null>(null);
  /** มือถือ: ห้องนี้เปิดจากรายการในหน้านี้เอง (push) — ปุ่มย้อนกลับถึงจะ router.back() ได้ */
  const pushedFromListRef = useRef(false);

  const navigateTo = useCallback(
    (id: string | null) => {
      const url = id ? `${pathname}?c=${encodeURIComponent(id)}` : pathname;
      // มือถือ push (ย้อนกลับ = กลับรายการ) · คอม replace (สลับห้องไม่ต้องสะสมประวัติ)
      if (id && !isDesktop() && !urlChannel) {
        pushedFromListRef.current = true;
        window.history.pushState(null, "", url);
      } else window.history.replaceState(null, "", url);
    },
    [pathname, urlChannel],
  );

  // สลับห้องเปลี่ยนแค่ URL ด้วย History API (Next ซิงก์ useSearchParams ให้) ไม่ใช้ router.push/replace:
  // หน้านี้เป็น force-dynamic ⇒ router ต้องถามเซิร์ฟเวอร์ใหม่ทุกครั้ง และบางครั้งคำสั่งถูกกลืน กดแล้วค้างจนต้องรีเฟรช (25/12/2569)
  // ส่ง null เป็น state เสมอ — ส่ง history.state เดิมกลับไป Next จะไม่ซิงก์

  // URL → ห้องที่เปิด
  useEffect(() => {
    if (!urlChannel) {
      openedRef.current = null;
      pushedFromListRef.current = false;
      // ห้องที่ค้างจากรอบก่อน (ออกไปหน้ารายงานแล้วกดแท็บแชทกลับมา) — ไม่งั้นมือถือเปิดห้องเดิมทับรายการทันที
      // แล้วย้อนกลับเด้งไปหน้ารายงาน เลือกแชทคนอื่นไม่ได้
      if (useChatStore.getState().activeChannelId) setActive(null);
      return;
    }
    if (openedRef.current === urlChannel) {
      if (urlMessage) void jumpToMessage(urlChannel, urlMessage);
      return;
    }
    openedRef.current = urlChannel;
    const unread =
      useChatStore.getState().channels.find((c) => c.id === urlChannel)
        ?.unreadCount ?? 0;
    setInitialUnread((m) => ({ ...m, [urlChannel]: unread }));
    void openChannel(urlChannel).then(() => {
      if (urlMessage) void jumpToMessage(urlChannel, urlMessage);
    });
  }, [urlChannel, urlMessage, setActive]);

  // คอม: ไม่ได้ระบุห้อง → เปิดห้องบนสุดให้เลย (มือถือให้เห็นรายการก่อน)
  useEffect(() => {
    if (!urlChannel && loaded && channels.length > 0 && isDesktop())
      navigateTo(channels[0]!.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  const select = useCallback(
    async (id: string) => {
      if (id.startsWith("new-dm:")) {
        try {
          const { channelId } = await startDm(id.slice("new-dm:".length));
          await loadChannels();
          navigateTo(channelId);
        } catch (err) {
          toast.error(err instanceof Error ? tx.label(err.message) : tx.raw("k133"));
        }
        return;
      }
      navigateTo(id);
    },
    [navigateTo],
  );

  // ห้องในหัวข้อโปรเจกต์ → สลับไปห้องอื่นของหัวข้อ (dropdown ใต้ชื่อ) — แทนที่ URL ไม่สะสมประวัติ
  // มือถือ: ย้อนกลับแล้วยังกลับไปรายการแชท (pushedFromListRef คงเดิม)
  const switchRoom = useCallback(
    (id: string) => window.history.replaceState(null, "", `${pathname}?c=${encodeURIComponent(id)}`),
    [pathname],
  );

  const back = () => {
    // ย้อนกลับในประวัติเฉพาะตอนเปิดห้องจากรายการในหน้านี้ — เปิดจากลิงก์/แจ้งเตือน/หน้าอื่น
    // ย้อนกลับแล้วต้องไปรายการแชท ไม่ใช่เด้งออกไปหน้าก่อนหน้า (เช่น หน้ารายงาน)
    if (!isDesktop() && pushedFromListRef.current) {
      pushedFromListRef.current = false;
      router.back();
    } else navigateTo(null);
  };

  const activeChannel = channels.find((c) => c.id === activeChannelId) ?? null;
  // ถูกนำออกจากห้อง/ห้องถูกลบระหว่างเปิดอยู่
  useEffect(() => {
    // รายการจากเครื่องยังไม่มีห้องใหม่ ๆ (เปิดจากแจ้งเตือนห้องที่เพิ่งถูกเพิ่มเข้า) — รอรายการจริงก่อนตัดสิน
    if (
      loaded &&
      !channelsFromCache &&
      activeChannelId &&
      !channels.some((c) => c.id === activeChannelId)
    ) {
      const t = setTimeout(() => {
        if (
          !useChatStore
            .getState()
            .channels.some((c) => c.id === activeChannelId)
        ) {
          toast.message(tx.raw("k134"));
          navigateTo(null);
        }
      }, 1500);
      return () => clearTimeout(t);
    }
  }, [loaded, channelsFromCache, activeChannelId, channels, navigateTo]);

  return (
    <div style={themeStyle} className="chat-ui flex h-full min-h-0 overflow-hidden bg-(--bg) md:rounded-2xl md:border md:border-(--line)">
      <div
        className={cn(
          "h-full min-h-0 w-full border-(--line) md:w-80 md:shrink-0 md:border-r lg:w-96",
          activeChannel ? "hidden md:block" : "block",
        )}
      >
        <ChannelList onSelect={select} onStartNew={() => setDialogOpen(true)} onOpenKeep={openKeep} first={first} firstMeId={currentUser.id} />
      </div>

      {/* มือถือ: เข้าห้องแล้วเต็มจอแบบ LINE — ทับแถบบนและเมนูล่างของระบบ (เมนูล่าง z-40)
          วาดออกไปที่ <body> (portal) เพราะกรอบของหน้า (AppScaffold fill = fixed z-0) ขังลำดับชั้นไว้
          ถ้าวาดอยู่ข้างใน ต่อให้ตั้ง z สูงแค่ไหน เมนูล่างของระบบก็ยังทับห้องแชท */}
      {activeChannel && isMobile ? (
        createPortal(
          <div style={{ ...themeStyle, ...keyboardFit }} className="chat-ui fixed inset-0 z-[45] flex h-dvh bg-(--bg) pt-[env(safe-area-inset-top)]">
            <ChatRoom
              key={activeChannel.id}
              channel={activeChannel}
              initialUnread={initialUnread[activeChannel.id] ?? 0}
              onBack={back}
              onOpenKeep={openKeep}
              onSwitchRoom={switchRoom}
            />
          </div>,
          document.body,
        )
      ) : (
        <div
          className={cn(
            "h-full min-h-0 min-w-0 flex-1",
            activeChannel ? "flex" : "hidden md:flex",
          )}
        >
          {activeChannel ? (
            <ChatRoom
              key={activeChannel.id}
              channel={activeChannel}
              initialUnread={initialUnread[activeChannel.id] ?? 0}
              onBack={back}
              onOpenKeep={openKeep}
              onSwitchRoom={switchRoom}
            />
          ) : (
            <div className="chat-room-surface flex flex-1 flex-col items-center justify-center gap-3 bg-(--chat-room-bg) text-(--ink-soft)">
              <MessagesSquare className="h-12 w-12 opacity-40" />
              <p className="text-sm">
                {urlChannel && !loaded
                  ? tx.raw("k12")
                  : tx.raw("k135")}
              </p>
            </div>
          )}
        </div>
      )}

      {keepOpen && (
        <KeepLibrary
          onClose={() => setKeepOpen(false)}
          onOpenMemo={() => {
            setKeepOpen(false);
            navigateTo(`keep-${currentUser.id}`);
          }}
          onJumpToSource={(channelId, messageId) => {
            // ห้องที่ออกไปแล้ว/ถูกลบ — ไม่มีในรายการห้องของเรา เข้าไปดูไม่ได้
            if (!useChatStore.getState().channels.some((c) => c.id === channelId)) {
              toast.message(tx.raw("k134"));
              return;
            }
            setKeepOpen(false);
            // ปิดเมนู + ปิด Keep = ถอยประวัติ 2 ช่อง (back-to-close) ซึ่งทำงานทีหลังแบบ async
            // ถ้าเปลี่ยนห้องก่อนมันถอยเสร็จ การถอยจะลบการเปลี่ยนห้องทิ้ง ("กดแล้วไม่ไปไหน")
            whenHistorySettled(() => {
              navigateTo(channelId);
              void (async () => {
                // รอห้องเปิดและโหลดหน้าล่าสุดเสร็จก่อน (effect URL → ห้อง) ค่อยกระโดด
                // ไม่งั้นหน้าล่าสุดที่โหลดเสร็จทีหลังจะทับหน้าที่กระโดดไป
                for (let i = 0; i < 50; i++) {
                  const s = useChatStore.getState();
                  const room = s.rooms[channelId];
                  if (s.activeChannelId === channelId && room && !room.fromCache) break;
                  await new Promise((r) => setTimeout(r, 100));
                }
                await jumpToMessage(channelId, messageId);
              })();
            });
          }}
        />
      )}

      {dialogOpen && (
        <NewChatDialog
          users={Object.values(users).sort((a, b) =>
            a.name.localeCompare(b.name, "th"),
          )}
          meId={currentUser.id}
          onlineIds={onlineIds}
          onClose={() => setDialogOpen(false)}
          onStartDm={(userId) => {
            setDialogOpen(false);
            void select(`new-dm:${userId}`);
          }}
          onCreateGroup={async (name, memberIds) => {
            try {
              const { channelId } = await createGroupChannel(name, memberIds);
              setDialogOpen(false);
              await loadChannels();
              navigateTo(channelId);
            } catch (err) {
              toast.error(
                err instanceof Error ? tx.label(err.message) : tx.raw("k136"),
              );
            }
          }}
        />
      )}
    </div>
  );
}
