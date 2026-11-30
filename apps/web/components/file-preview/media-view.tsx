"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { extOfName, previewApi } from "@/lib/doc-preview";

/**
 * วิดีโอ / เสียง — ตัวเล่นของเบราว์เซอร์ก่อน
 * วิดีโอที่เล่นไม่ได้ (HEVC จาก iPhone บน Chrome/Windows, avi, wmv) → ให้เซิร์ฟเวอร์แปลงเป็น MP4 (&video=1)
 * บางเครื่องเปิด HEVC ได้แต่ไม่มีภาพ (มีแต่เสียง) — ถือว่าเล่นไม่ได้เหมือนกัน
 */
const SERVER_FIRST = new Set(["avi", "wmv", "mkv", "3gp"]);

export function VideoView({ url, onFail }: { url: string; onFail: () => void }) {
  const ext = extOfName(url.split(/[?#]/)[0] ?? "");
  const [src, setSrc] = useState(SERVER_FIRST.has(ext) ? previewApi(url, "video") : url);
  const [converting, setConverting] = useState(SERVER_FIRST.has(ext));
  const usingServer = src !== url;

  const fallback = () => {
    if (usingServer) onFail();
    else {
      setConverting(true);
      setSrc(previewApi(url, "video"));
    }
  };

  return (
    <div className="relative flex h-full items-center justify-center p-2 sm:p-6">
      <video
        key={src}
        src={src}
        controls
        autoPlay={!usingServer}
        playsInline
        preload="metadata"
        className="max-h-full max-w-full rounded bg-black"
        data-testid="file-preview-video"
        data-source={usingServer ? "converted" : "original"}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (v.videoWidth === 0 && !usingServer) fallback();
          else setConverting(false);
        }}
        onError={fallback}
      />
      {converting && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-neutral-900/80 text-center text-white">
          <Loader2 className="h-7 w-7 animate-spin" />
          <p className="mt-3 px-6 text-sm">กำลังแปลงวิดีโอให้เล่นในเบราว์เซอร์นี้ได้… วิดีโอยาวอาจใช้เวลาสักครู่</p>
        </div>
      )}
    </div>
  );
}

export function AudioView({ url, name, onFail }: { url: string; name: string; onFail: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-white">
      <p className="max-w-full truncate text-base font-semibold">{name}</p>
      <audio src={url} controls autoPlay className="w-full max-w-md" data-testid="file-preview-audio" onError={onFail} />
    </div>
  );
}

/**
 * <video> ที่เล่นไม่ได้แล้วสลับไปใช้ไฟล์ที่เซิร์ฟเวอร์แปลง (HEVC จาก iPhone บน Chrome/Windows)
 * ใช้กับตัวเล่นวิดีโอในแชทที่ไม่ได้ผ่านหน้าดูไฟล์
 */
export function PlayableVideo({ url, className, onClick }: { url: string; className?: string; onClick?: (e: React.MouseEvent) => void }) {
  const [server, setServer] = useState(false);
  const [failed, setFailed] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const toServer = () => {
    if (server) setFailed(true);
    else {
      setServer(true);
      setWaiting(true);
    }
  };
  if (failed) {
    return (
      <div className="rounded-xl bg-black/60 px-5 py-4 text-center text-sm text-white" onClick={onClick}>
        เบราว์เซอร์นี้เล่นวิดีโอนี้ไม่ได้ — กดดาวน์โหลดเพื่อเปิดในเครื่อง
      </div>
    );
  }
  return (
    <div className="relative flex max-h-full max-w-full items-center justify-center" onClick={onClick}>
      <video
        key={server ? "server" : "original"}
        src={server ? previewApi(url, "video") : url}
        controls
        autoPlay
        playsInline
        className={className}
        data-testid="chat-video"
        data-source={server ? "converted" : "original"}
        onLoadedMetadata={(e) => {
          if (e.currentTarget.videoWidth === 0 && !server) toServer();
          else setWaiting(false);
        }}
        onError={toServer}
      />
      {waiting && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/70 text-center text-white">
          <Loader2 className="h-7 w-7 animate-spin" />
          <p className="mt-3 px-6 text-sm">กำลังแปลงวิดีโอให้เล่นได้…</p>
        </div>
      )}
    </div>
  );
}
