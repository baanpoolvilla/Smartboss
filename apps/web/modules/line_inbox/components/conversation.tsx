"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Info, Paperclip, Send, Smile } from "lucide-react";
import { cn } from "@smartboss/ui/cn";
import { Button } from "@smartboss/ui/components/button";

import { SENDABLE_STICKERS, stickerImageUrl } from "../constants";
import { api, type Detail, type ListData, type Message } from "./api";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";

export function Conversation({ detail, quick, onBack, onPanel, onChanged }: { detail: Detail; quick: ListData["quick"]; onBack: () => void; onPanel: () => void; onChanged: () => void }) {
  const tx = useOfficeUiTx();
  const { group, messages } = detail;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stickers, setStickers] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  // ส่งไม่สำเร็จแล้วกดส่งอีกครั้งด้วยเนื้อหาเดิม = คีย์เดิม ไม่เกิดข้อความซ้ำ
  const pending = useRef<{ sig: string; key: string } | null>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function send(sig: string, fill: (form: FormData) => void | Promise<void>): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      if (pending.current?.sig !== sig) pending.current = { sig, key: crypto.randomUUID() };
      const form = new FormData();
      form.set("clientKey", pending.current.key);
      await fill(form);
      const result = await api<{ status: string; error: string | null }>(`/api/line-inbox/${group.id}/messages`, { method: "POST", body: form });
      onChanged();
      if (result.status === "failed") {
        setError(result.error ?? tx.raw("k586"));
        return false;
      }
      pending.current = null;
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const sendText = async () => {
    const value = text.trim();
    if (value && (await send(`t:${value}`, (f) => f.set("text", value)))) setText("");
  };

  const sendFile = (file: File) => send(`f:${file.name}:${file.size}:${file.lastModified}`, (form) => form.set("file", file));

  return (
    <>
      <header className="flex items-center gap-2 border-b border-(--line) p-2">
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onBack} aria-label={tx.raw("k381")}>
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-(--ink)">{group.partnerName || group.name || tx.raw("k587")}</p>
          <p className="truncate text-xs text-(--ink-soft)">{group.name}</p>
        </div>
        <Button variant="ghost" size="icon" className="xl:hidden" onClick={onPanel} aria-label={tx.raw("k588")}>
          <Info className="h-5 w-5" />
        </Button>
      </header>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {messages.map((m) => (
          <Bubble key={m.id} m={m} />
        ))}
        <div ref={bottom} />
      </div>

      {!group.connected ? (
        <p className="border-t border-(--line) p-3 text-sm text-(--ink-soft)">{tx.raw("k589")}</p>
      ) : (
        <div className="space-y-2 border-t border-(--line) p-2">
          {error && <p className="text-sm text-(--danger)">{errorText(error)}</p>}
          <p className="text-xs text-(--ink-soft)">
            {group.freeReply ? tx.raw("k590") : tx("k591", { p0: String(Math.max(1, group.memberCount)) })}
          </p>
          {quick.length > 0 && (
            <select
              className="h-9 w-full rounded-lg border border-(--line) bg-(--bg) px-2 text-sm text-(--ink)"
              value=""
              aria-label={tx.raw("k592")}
              onChange={(e) => {
                const picked = quick.find((x) => x.id === e.target.value);
                if (picked) setText((t) => (t ? `${t}\n${picked.text}` : picked.text));
              }}
            >
              <option value="">{tx.raw("k593")}</option>
              {quick.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          )}
          {stickers && (
            <div className="flex flex-wrap gap-1">
              {SENDABLE_STICKERS.map((s) => (
                <button
                  key={s.stickerId}
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await send(`s:${s.stickerId}`, (f) => {
                        f.set("stickerId", s.stickerId);
                        f.set("packageId", s.packageId);
                      })
                    )
                      setStickers(false);
                  }}
                >
                  <img src={stickerImageUrl(s.stickerId)} alt={tx.raw("k594")} className="h-14 w-14 object-contain" />
                </button>
              ))}
            </div>
          )}
          <div className="flex items-end gap-1">
            <input
              ref={picker}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void sendFile(file);
              }}
            />
            <Button variant="ghost" size="icon" disabled={busy} onClick={() => picker.current?.click()} aria-label={tx.raw("k595")}>
              <Paperclip className="h-5 w-5" />
            </Button>
            <Button variant="ghost" size="icon" disabled={busy} onClick={() => setStickers((v) => !v)} aria-label={tx.raw("k594")}>
              <Smile className="h-5 w-5" />
            </Button>
            <textarea
              className="max-h-40 min-h-10 min-w-0 flex-1 resize-none rounded-lg border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink)"
              rows={Math.min(6, text.split("\n").length)}
              value={text}
              maxLength={5000}
              placeholder={tx.raw("k596")}
              aria-label={tx.raw("k597")}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                  e.preventDefault();
                  void sendText();
                }
              }}
            />
            <Button size="icon" disabled={busy || !text.trim()} onClick={() => void sendText()} aria-label={tx.raw("k397")}>
              <Send className="h-5 w-5" />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function Bubble({ m }: { m: Message }) {
  const tx = useOfficeUiTx();
  const mine = m.direction === "out";
  const time = new Date(m.createdAt).toLocaleString(tx.en ? "en-GB" : "th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
      <span className="text-xs text-(--ink-soft)">
        {m.senderName || (mine ? "" : tx.raw("k598"))} · {time}
      </span>
      <div className={cn("max-w-[85%] rounded-xl border border-(--line) px-3 py-2 text-sm break-words whitespace-pre-wrap text-(--ink)", mine ? "bg-(--bg-soft)" : "bg-(--bg)")}>
        <Body m={m} />
      </div>
      {m.sendStatus === "failed" && <span className="text-xs text-(--danger)">{tx.raw("k599")}{errorText(m.sendError)}</span>}
      {m.sendStatus === "sending" && <span className="text-xs text-(--ink-soft)">{tx.raw("k600")}</span>}
    </div>
  );
}

function Body({ m }: { m: Message }) {
  const tx = useOfficeUiTx();
  if (m.unsentAt) return <em className="text-(--ink-soft)">{tx.raw("k601")}</em>;
  if (m.kind === "text") return <>{m.text}</>;
  if (m.kind === "sticker") return m.stickerId ? <img src={stickerImageUrl(m.stickerId)} alt={tx.raw("k594")} className="h-24 w-24 object-contain" /> : <>{tx.raw("k594")}</>;
  if (m.kind === "other") return <em className="text-(--ink-soft)">{tx.raw("k602")}</em>;
  if (!m.fileUrl) {
    return (
      <em className="text-(--ink-soft)">
        {m.fileStatus === "pending" ? tx.raw("k603") : m.fileStatus === "too_big" ? tx.raw("k604") : tx.raw("k605")}
      </em>
    );
  }
  const name = m.fileName ?? "รูปภาพ";
  if (m.kind === "image") {
    return (
      <a href={m.fileUrl} target="_blank" rel="noreferrer">
        <img src={m.previewUrl ?? m.fileUrl} alt={name} className="max-h-64 rounded-lg" />
      </a>
    );
  }
  return (
    <a className="underline" href={`${m.fileUrl}?name=${encodeURIComponent(name)}`} target="_blank" rel="noreferrer">
      {name}
    </a>
  );
}
