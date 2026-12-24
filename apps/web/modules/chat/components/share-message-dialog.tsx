"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { useChatStore } from "../store/chat-store";
import { isKeepChannelId, type ChatAttachment } from "../types";
import { sendMessage } from "../lib/api";
import { channelTitle } from "../lib/format";
import { ChannelAvatar } from "./channel-list";
import { ChatModal } from "./new-chat-dialog";
import { useChatTx } from "@/lib/area-tx/chat";

/** แชร์ข้อความ/รูป/ไฟล์ในแชทไปห้องอื่น (ผู้ใช้ 15/12/2569 "ขอปุ่มแชร์ ไปแชร์ดูในไหนๆ") — ส่งสำเนาเข้าห้องที่เลือก ไม่ย้ายของเดิม */
export function ShareMessageDialog({
  body,
  attachments,
  fromChannelId,
  onClose,
}: {
  body: string | null;
  attachments: ChatAttachment[];
  fromChannelId: string;
  onClose: () => void;
}) {
  const tx = useChatTx();
  const channels = useChatStore((s) => s.channels);
  const users = useChatStore((s) => s.users);
  const meId = useChatStore((s) => s.meId);
  const [query, setQuery] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const list = channels.filter((c) => !isKeepChannelId(c.id) && c.id !== fromChannelId && channelTitle(c, meId, users, tx.en).toLowerCase().includes(q));

  const share = async (channelId: string) => {
    setSending(channelId);
    try {
      const files = attachments.filter((a) => !a.expired && !!a.url);
      await sendMessage(channelId, {
        body: body || undefined,
        attachments: files.length > 0 ? files : undefined,
        clientId: `share-${crypto.randomUUID()}`,
      });
      toast.success(tx.raw("k494"));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? tx.label(err.message) : tx.raw("k495"));
    } finally {
      setSending(null);
    }
  };

  return (
    <ChatModal title={tx.raw("k496")} onClose={onClose} layer="top">
      <div className="px-3 pt-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tx.raw("k302")}
          className="w-full rounded-xl bg-(--bg-soft) px-3 py-2 text-base text-(--ink) focus:outline-none sm:text-sm"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-2">
        {list.length === 0 && <p className="px-4 py-6 text-center text-sm text-(--ink-soft)">{tx.raw("k497")}</p>}
        {list.map((c) => (
          <button
            key={c.id}
            type="button"
            disabled={sending !== null}
            onClick={() => void share(c.id)}
            className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-(--bg-soft) disabled:opacity-50"
          >
            <ChannelAvatar channel={c} meId={meId} users={users} size="h-10 w-10" />
            <span className="min-w-0 flex-1 truncate text-sm text-(--ink)">{channelTitle(c, meId, users, tx.en)}</span>
            {sending === c.id && <Loader2 className="h-4 w-4 animate-spin text-(--ink-soft)" />}
          </button>
        ))}
      </div>
    </ChatModal>
  );
}
