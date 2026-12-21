"use client";

import { useState, useTransition } from "react";
import { X, ImagePlus, Pencil } from "lucide-react";
import { toast } from "sonner";
import { fileForEditing, openAnnotator } from "@/lib/annotate/annotate";
import { compressImage } from "@/lib/image-compress";
import { useRouter } from "next/navigation";
import { PhotoStrip } from "./photos";
import { isVideoUrl, WO_MEDIA_ACCEPT } from "@/modules/maintenance/lib/wo-media";
import { useTranslations } from "next-intl";

/** แถวรูปของ PR/PO + ปุ่ม ✕ ลบรูปที่แนบไว้ (ถามยืนยันก่อน) */
export function PoRemovablePhotos({
  urls,
  onRemove,
  onAdd,
  onReplace,
}: {
  urls: string[];
  onRemove: (url: string) => Promise<void>;
  onAdd?: (formData: FormData) => Promise<void>;
  /** ส่งมา = มีปุ่มปากกาวาดบนรูปที่บันทึกแล้ว (แทนรูปเดิมตำแหน่งเดิม) */
  onReplace?: (url: string, formData: FormData) => Promise<void>;
}) {
  const tx = useTranslations("maint");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [gone, setGone] = useState<string[]>([]);
  const shown = urls.filter((u) => !gone.includes(u));
  const edit = async (url: string) => {
    try {
      const drawn = await openAnnotator(await fileForEditing(url));
      if (!drawn || !onReplace) return;
      if (!window.confirm("บันทึกรูปที่แก้แทนรูปเดิม?")) return;
      const fd = new FormData();
      fd.append("image", await compressImage(drawn));
      start(async () => {
        await onReplace(url, fd);
        router.refresh();
      });
    } catch {
      toast.error("เปิดรูปนี้เพื่อแก้ไขไม่ได้");
    }
  };
  return (
    <div className="flex flex-wrap gap-2">
      {shown.map((u) => (
        <div key={u} className="relative">
          <PhotoStrip urls={[u]} viewerUrls={shown} viewerStart={shown.indexOf(u)} />
          <button
            type="button"
            disabled={pending}
            title={tx.raw("k15")}
            aria-label={tx.raw("k16")}
            onClick={() => {
              if (!window.confirm(tx.raw("k17"))) return;
              start(async () => {
                await onRemove(u);
                setGone((g) => [...g, u]);
              });
            }}
            className="absolute right-1 top-1 rounded-full bg-black/65 p-1 text-white hover:bg-red-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          {onReplace && !isVideoUrl(u) && (
            <button type="button" disabled={pending} title="วาด/เขียนบนรูป" aria-label="วาด/เขียนบนรูป" onClick={() => void edit(u)} className="absolute bottom-1 right-1 rounded-full bg-black/65 p-1.5 text-white">
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ))}
      {onAdd && (
        <label
          className={`flex h-[150px] w-[110px] cursor-pointer flex-col items-center justify-center gap-1 rounded-(--radius) border border-dashed border-(--line) text-xs text-(--ink-soft) hover:bg-(--bg-soft) ${pending ? "opacity-50" : ""}`}
        >
          <ImagePlus className="h-6 w-6" />{tx.raw("k18")}<input
            type="file"
            accept={onReplace ? WO_MEDIA_ACCEPT : "image/*"}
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
