"use client";

import { useState, useTransition } from "react";
import { X } from "lucide-react";
import { PhotoStrip } from "./photos";

/** แถวรูปของ PR/PO + ปุ่ม ✕ ลบรูปที่แนบไว้ (ถามยืนยันก่อน) */
export function PoRemovablePhotos({
  urls,
  onRemove,
}: {
  urls: string[];
  onRemove: (url: string) => Promise<void>;
}) {
  const [pending, start] = useTransition();
  const [gone, setGone] = useState<string[]>([]);
  const shown = urls.filter((u) => !gone.includes(u));
  return (
    <div className="flex flex-wrap gap-2">
      {shown.map((u) => (
        <div key={u} className="relative">
          <PhotoStrip urls={[u]} viewerUrls={shown} viewerStart={shown.indexOf(u)} />
          <button
            type="button"
            disabled={pending}
            title="ลบรูปนี้"
            aria-label="ลบรูปนี้"
            onClick={() => {
              if (!window.confirm("ลบรูปนี้ออกจากใบนี้?")) return;
              start(async () => {
                await onRemove(u);
                setGone((g) => [...g, u]);
              });
            }}
            className="absolute right-1 top-1 rounded-full bg-black/65 p-1 text-white hover:bg-red-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
