"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, Check, ChevronRight, Download, ImagePlus, Music, Palette, Play, Sticker as StickerIcon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@smartboss/ui/cn";

import {
  enablePush,
  onInstallAvailable,
  promptInstall,
  pushSupport,
  type PushSupport,
} from "@/lib/push-client";
import {
  CHAT_BACKGROUNDS,
  CHAT_TEXT_SIZES,
  playChatSound,
  preloadCustomSound,
  setChatPrefs,
  unlockChatAudio,
  useChatPrefs,
  type ChatSound,
  type ChatTextSize,
} from "../lib/prefs";
import { ChatModal } from "./new-chat-dialog";
import { deleteLocalMedia, saveLocalMedia } from "../lib/local-media";
import { compressImage } from "../lib/image-compress";

import { MB, fileTooLargeMessage } from "@/lib/file-limits";
import { PasteDropFiles } from "@/components/annotate/paste-drop-files";
import { StickerManager } from "@/components/sticker-manager";
import { useStickers } from "@/lib/stickers-client";
import { useChatTx } from "@/lib/area-tx/chat";
const SOUNDS: { id: ChatSound; label: string }[] = [
  { id: "ding", label: "ติ๊ง" },
  { id: "pop", label: "ป๊อป" },
  { id: "bell", label: "กระดิ่ง" },
  { id: "none", label: "ปิดเสียง" },
];

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-b border-(--line) px-4 py-4 last:border-b-0">
      <h4 className="mb-3 text-[12px] font-semibold tracking-wide text-(--ink-soft)">
        {title}
      </h4>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Toggle({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3">
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-(--ink)">{label}</span>
        {hint && (
          <span className="block text-[12px] text-(--ink-soft)">{hint}</span>
        )}
      </span>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={cn(
          "relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-(--chat-accent)/40",
          checked ? "bg-(--chat-accent)" : "bg-(--line)",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-5.5" : "translate-x-0.5",
          )}
        />
      </span>
    </label>
  );
}

/**
 * ตั้งค่าแชท — เสียง, แจ้งเตือน, หน้าตา (จำไว้ต่อเครื่อง)
 * scope "system" = เปิดจากกระดิ่ง (ทุกคน รวมคนที่ไม่มีสิทธิ์แชท) — เหลือแค่เสียง/แจ้งเตือน
 * เสียงชุดเดียวกันใช้ทั้งแชทและแจ้งเตือนของทุกโมดูล (components/shell/system-notify.tsx)
 */
export function ChatSettings({
  onClose,
  scope = "chat",
}: {
  onClose: () => void;
  scope?: "chat" | "system";
}) {
  const tx = useChatTx();
  const prefs = useChatPrefs();
  const soundInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);

  // ไฟล์ส่วนตัวเก็บในเครื่องนี้เท่านั้น (local-media.ts) — ไม่ขึ้นเซิร์ฟเวอร์ คนอื่นไม่เห็น
  async function onSoundFile(file: File) {
    if (!file.type.startsWith("audio/")) return toast.error(tx.raw("k169"));
    if (file.size > MB) return toast.error(fileTooLargeMessage(file, MB));
    try {
      await saveLocalMedia("sound", file);
      setChatPrefs({ sound: "custom", customSoundName: file.name.slice(0, 60), mediaVersion: prefs.mediaVersion + 1 });
      unlockChatAudio();
      preloadCustomSound();
      setTimeout(() => playChatSound("custom"), 250);
      toast.success(tx.raw("k170"));
    } catch {
      toast.error(tx.raw("k171"));
    }
  }

  async function onImageFile(file: File) {
    if (!file.type.startsWith("image/")) return toast.error(tx.raw("k172"));
    try {
      const { full } = await compressImage(file);
      if (full.size > 5 * MB) return toast.error(fileTooLargeMessage({ name: file.name, size: full.size }, 5 * MB));
      await saveLocalMedia("background", full);
      setChatPrefs({ background: "custom-image", mediaVersion: prefs.mediaVersion + 1 });
      toast.success(tx.raw("k173"));
    } catch {
      toast.error(tx.raw("k174"));
    }
  }
  const [support, setSupport] = useState<PushSupport | null>(null);
  const stickerSet = useStickers();
  const [stickersOpen, setStickersOpen] = useState(false);
  const [canInstall, setCanInstall] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => onInstallAvailable(setCanInstall), []);
  useEffect(() => {
    // อ่านจาก API ของเบราว์เซอร์ได้หลังโหลดหน้าเท่านั้น
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupport(pushSupport());
  }, []);

  const pushLabel =
    support === "granted"
      ? tx.raw("k175")
      : support === "denied"
        ? tx.raw("k176")
        : support === "ios-needs-install"
          ? tx.raw("k177")
          : support === "unsupported"
            ? tx.raw("k178")
            : tx.raw("k179");

  return (
    <ChatModal
      title={scope === "system" ? tx.raw("k180") : tx.raw("k125")}
      onClose={onClose}
    >
      <PasteDropFiles label={tx.raw("k181")}>
      <Section title={tx.raw("k182")}>
        <div className="flex items-start gap-3">
          <Bell className="mt-0.5 h-5 w-5 shrink-0 text-(--chat-accent-strong)" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-(--ink)">{tx.raw("k183")}</p>
            <p className="text-[12px] text-(--ink-soft)">{pushLabel}</p>
          </div>
          {support === "default" && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const r = await enablePush().catch((err: unknown) => ({
                  ok: false,
                  reason: tx("k184", { p0: String((err as Error)?.message ?? String(err)) }),
                }));
                setBusy(false);
                setSupport(pushSupport());
                if (r.ok) toast.success(tx.raw("k185"));
                else toast.error(r.reason ?? tx.raw("k186"));
              }}
              className="shrink-0 rounded-full bg-(--chat-accent) px-3 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-60"
            >
              {busy ? tx.raw("k187") : tx.raw("k188")}
            </button>
          )}
          {support === "granted" && (
            <Check
              className="h-5 w-5 shrink-0 text-(--chat-accent)"
              aria-label={tx.raw("k189")}
            />
          )}
        </div>

        <Toggle
          id="chat-pref-toast"
          label={tx.raw("k190")}
          hint={tx.raw("k191")}
          checked={prefs.toast}
          onChange={(v) => setChatPrefs({ toast: v })}
        />
      </Section>

      <Section title={tx.raw("k192")}>
        <input
          ref={soundInput}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onSoundFile(f);
            e.target.value = "";
          }}
        />
        <div className="grid grid-cols-5 gap-1.5">
          {SOUNDS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                unlockChatAudio();
                setChatPrefs({ sound: s.id });
                // หน่วงนิดให้ AudioContext ปลดล็อกเสร็จก่อนเล่น
                setTimeout(() => playChatSound(s.id), 60);
              }}
              aria-pressed={prefs.sound === s.id}
              className={cn(
                "flex flex-col items-center gap-1 rounded-xl border py-2.5 text-[12.5px]",
                prefs.sound === s.id
                  ? "border-(--chat-accent) bg-(--chat-accent-soft) font-semibold text-(--chat-accent-strong)"
                  : "border-(--line) text-(--ink-soft)",
              )}
            >
              {s.id !== "none" && <Play className="h-3.5 w-3.5" />}
              {tx.label(s.label)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              if (!prefs.customSoundName) {
                soundInput.current?.click();
                return;
              }
              unlockChatAudio();
              setChatPrefs({ sound: "custom" });
              setTimeout(() => playChatSound("custom"), 60);
            }}
            aria-pressed={prefs.sound === "custom"}
            className={cn(
              "flex flex-col items-center gap-1 rounded-xl border py-2.5 text-[12.5px]",
              prefs.sound === "custom"
                ? "border-(--chat-accent) bg-(--chat-accent-soft) font-semibold text-(--chat-accent-strong)"
                : "border-dashed border-(--line) text-(--ink-soft)",
            )}
          >
            <Music className="h-3.5 w-3.5" />{tx.raw("k193")}</button>
        </div>
        {prefs.customSoundName && (
          <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-(--ink-soft)">
            <span className="truncate">{tx.raw("k194")}{prefs.customSoundName}</span>
            <button type="button" onClick={() => soundInput.current?.click()} className="font-medium text-(--chat-accent-strong) hover:underline">{tx.raw("k195")}</button>
            <button
              type="button"
              onClick={() => {
                void deleteLocalMedia("sound");
                setChatPrefs({ customSoundName: null, sound: prefs.sound === "custom" ? "ding" : prefs.sound });
              }}
              className="text-(--danger) hover:underline"
            >{tx.raw("k47")}</button>
          </p>
        )}
        {prefs.sound !== "none" && (
          <label
            htmlFor="chat-pref-volume"
            className="flex items-center gap-3 text-sm text-(--ink)"
          >{tx.raw("k196")}<input
              id="chat-pref-volume"
              type="range"
              min={0.1}
              max={1}
              step={0.1}
              value={prefs.volume}
              onChange={(e) => setChatPrefs({ volume: Number(e.target.value) })}
              onPointerUp={() => {
                unlockChatAudio();
                setTimeout(() => playChatSound(), 60);
              }}
              className="flex-1 accent-(--chat-accent)"
            />
          </label>
        )}
        <p className="text-[12px] leading-relaxed text-(--ink-soft)">{tx.raw("k197")}</p>
      </Section>

      {scope === "chat" && (
        <Section title={tx.raw("k198")}>
          <div>
            <p className="mb-2 text-sm text-(--ink)">{tx.raw("k199")}</p>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(CHAT_TEXT_SIZES) as ChatTextSize[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setChatPrefs({ textSize: k })}
                  aria-pressed={prefs.textSize === k}
                  className={cn(
                    "rounded-xl border py-2",
                    prefs.textSize === k
                      ? "border-(--chat-accent) bg-(--chat-accent-soft) font-semibold text-(--chat-accent-strong)"
                      : "border-(--line) text-(--ink-soft)",
                  )}
                  style={{ fontSize: CHAT_TEXT_SIZES[k].px }}
                >
                  {tx.label(CHAT_TEXT_SIZES[k].label)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm text-(--ink)">{tx.raw("k200")}</p>
            <input
              ref={imageInput}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onImageFile(f);
                e.target.value = "";
              }}
            />
            <div className="flex flex-wrap gap-3">
              {(Object.keys(CHAT_BACKGROUNDS) as (keyof typeof CHAT_BACKGROUNDS)[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setChatPrefs({ background: k })}
                  aria-pressed={prefs.background === k}
                  className="flex flex-col items-center gap-1 text-[11.5px] text-(--ink-soft)"
                >
                  <span
                    className={cn(
                      "flex h-11 w-11 items-center justify-center rounded-full border-2",
                      prefs.background === k
                        ? "border-(--chat-accent)"
                        : "border-(--line)",
                    )}
                    style={{ backgroundColor: CHAT_BACKGROUNDS[k].color }}
                  >
                    {prefs.background === k && (
                      <Check className="h-4 w-4 text-(--chat-accent-strong)" />
                    )}
                  </span>
                  {tx.label(CHAT_BACKGROUNDS[k].label)}
                </button>
              ))}
              {/* สีที่เลือกเอง */}
              <label className="flex cursor-pointer flex-col items-center gap-1 text-[11.5px] text-(--ink-soft)">
                <span
                  className={cn(
                    "relative flex h-11 w-11 items-center justify-center rounded-full border-2",
                    prefs.background === "custom-color" ? "border-(--chat-accent)" : "border-dashed border-(--line)",
                  )}
                  style={{ backgroundColor: prefs.background === "custom-color" ? prefs.bgColor : undefined }}
                >
                  {prefs.background === "custom-color" ? (
                    <Check className="h-4 w-4 text-(--chat-accent-strong)" />
                  ) : (
                    <Palette className="h-4 w-4" />
                  )}
                  <input
                    type="color"
                    value={prefs.bgColor}
                    onChange={(e) => setChatPrefs({ background: "custom-color", bgColor: e.target.value })}
                    className="absolute inset-0 cursor-pointer opacity-0"
                    aria-label={tx.raw("k201")}
                  />
                </span>{tx.raw("k202")}</label>
              {/* รูปจากเครื่อง */}
              <button
                type="button"
                onClick={() => imageInput.current?.click()}
                aria-pressed={prefs.background === "custom-image"}
                className="flex flex-col items-center gap-1 text-[11.5px] text-(--ink-soft)"
              >
                <span
                  className={cn(
                    "flex h-11 w-11 items-center justify-center rounded-full border-2",
                    prefs.background === "custom-image" ? "border-(--chat-accent) bg-(--chat-accent-soft)" : "border-dashed border-(--line)",
                  )}
                >
                  {prefs.background === "custom-image" ? (
                    <Check className="h-4 w-4 text-(--chat-accent-strong)" />
                  ) : (
                    <ImagePlus className="h-4 w-4" />
                  )}
                </span>
                {prefs.background === "custom-image" ? tx.raw("k203") : tx.raw("k204")}
              </button>
            </div>
            {prefs.background === "custom-image" && (
              <button
                type="button"
                onClick={() => {
                  void deleteLocalMedia("background");
                  setChatPrefs({ background: "blue" });
                }}
                className="mt-2 text-[12px] text-(--danger) hover:underline"
              >{tx.raw("k205")}</button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <p className="flex-1 text-sm text-(--ink)">{tx.raw("k206")}</p>
            <label
              className="relative h-8 w-14 cursor-pointer overflow-hidden rounded-full border border-(--line)"
              style={{ backgroundColor: prefs.bubbleColor ?? "#c9f2b1" }}
            >
              <input
                type="color"
                value={prefs.bubbleColor ?? "#c9f2b1"}
                onChange={(e) => setChatPrefs({ bubbleColor: e.target.value })}
                className="absolute inset-0 cursor-pointer opacity-0"
                aria-label={tx.raw("k207")}
              />
            </label>
            {prefs.bubbleColor && (
              <button type="button" onClick={() => setChatPrefs({ bubbleColor: null })} className="text-[12px] text-(--ink-soft) hover:underline">{tx.raw("k208")}</button>
            )}
          </div>
          <p className="text-[12px] text-(--ink-soft)">{tx.raw("k209")}</p>
          <Toggle
            id="chat-pref-enter"
            label={tx.raw("k210")}
            hint={
              prefs.enterToSend
                ? tx.raw("k211")
                : tx.raw("k212")
            }
            checked={prefs.enterToSend}
            onChange={(v) => setChatPrefs({ enterToSend: v })}
          />
        </Section>
      )}

      {scope === "chat" && stickerSet.canManage && (
        <Section title={tx.raw("k213")}>
          <button
            type="button"
            onClick={() => setStickersOpen(true)}
            className="flex w-full items-center gap-3 rounded-xl border border-(--line) px-3 py-2.5 text-left hover:bg-(--bg-soft)"
          >
            <StickerIcon className="h-5 w-5 text-(--chat-accent-strong)" />
            <span className="flex-1 text-sm text-(--ink)">{tx.raw("k214")}<span className="block text-xs text-(--ink-soft)">
                {stickerSet.stickers.length}{tx.raw("k215")}{stickerSet.packs.length}{tx.raw("k216")}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-(--ink-soft)" />
          </button>
        </Section>
      )}

      {canInstall && (
        <Section title={tx.raw("k217")}>
          <button
            type="button"
            onClick={() => void promptInstall()}
            className="flex w-full items-center gap-3 rounded-xl border border-(--line) px-3 py-2.5 text-left hover:bg-(--bg-soft)"
          >
            <Download className="h-5 w-5 text-(--chat-accent-strong)" />
            <span className="flex-1 text-sm text-(--ink)">{tx.raw("k218")}</span>
          </button>
        </Section>
      )}
      </PasteDropFiles>
      {stickersOpen && (
        <ChatModal title={tx.raw("k219")} onClose={() => setStickersOpen(false)} layer="top">
          <StickerManager />
        </ChatModal>
      )}
    </ChatModal>
  );
}
