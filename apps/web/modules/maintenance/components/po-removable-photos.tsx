"use client";

import { useState, useTransition } from "react";
import { X, ImagePlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { PhotoStrip } from "./photos";

/** แถวรูปของ PR/PO + ปุ่ม ✕ ลบรูปที่แนบไว้ (ถามยืนยันก่อน) */
export function PoRemovablePhotos({
  urls,
  onRemove,
  onAdd,
}: {
  urls: string[];
  onRemove: (url: string) => Promise<void>;
  onAdd?: (formData: FormData) => Promise<void>;
}) {
  const router = useRouter();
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
      {onAdd && (
        <label
          className={`flex h-[150px] w-[110px] cursor-pointer flex-col items-center justify-center gap-1 rounded-(--radius) border border-dashed border-(--line) text-xs text-(--ink-soft) hover:bg-(--bg-soft) ${pending ? "opacity-50" : ""}`}
        >
          <ImagePlus className="h-6 w-6" />
          เพิ่มรูป
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            disabled={pending}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (files.length === 0) return;
              const fd = new FormData();
              files.forEach((f) => fd.append("images", f));
              start(async () => {
                await onAdd(fd);
                router.refresh();
              });
            }}
          />
        </label>
      )}
    </div>
  );
}
