"use client";

import { PickedThumbs, usePickedPhotos } from "@/modules/maintenance/components/picked-photos";
import { useState } from "react";
import { Paperclip, Play } from "lucide-react";
import { isVideoUrl, videoMime, WO_MEDIA_ACCEPT } from "@/modules/maintenance/lib/wo-media";
import { ReportImageLightbox } from "@/modules/report_task/components/report-feed/report-image-lightbox";
import { useTranslations } from "next-intl";

/**
 * แถวรูปเลื่อนแนวนอน + แตะเพื่อดูเต็มจอ
 * ตรงกับ SizedBox(height:150) + ListView.horizontal + _showFullImage ของเดิม
 */
export function PhotoStrip({
  urls,
  size = 150,
  viewerUrls,
  viewerStart = 0,
}: {
  urls: string[];
  size?: number;
  /** รูปทั้งชุดในหน้าดูรูป เมื่อ urls เป็นแค่บางรูปของชุด (คอมเมนต์ใบงานวางรูปทีละอันเพื่อใส่ปุ่มลบ) — ไม่ส่ง = ดูเฉพาะ urls เหมือนเดิม
   *  "จอใหญ่ไม่สามารถกดเลื่อนดูภาพได้ ต้องกดเข้ากดออกทีละภาพ" (2/12/2569) */
  viewerUrls?: string[];
  /** ตำแหน่งของ urls[0] ใน viewerUrls */
  viewerStart?: number;
}) {
  const tx = useTranslations("maint");
  const [open, setOpen] = useState<number | null>(null);
  if (urls.length === 0) return null;

  return (
    <>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {urls.map((url, i) => (
          <button
            key={`${url}-${i}`}
            type="button"
            onClick={() => setOpen(i)}
            className="shrink-0 overflow-hidden rounded-(--radius) border border-(--line)"
            style={{ width: size, height: size }}
          >
            {isVideoUrl(url) ? (
              <span className="relative block h-full w-full bg-black">
                <video src={`${url}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                <span className="absolute inset-0 flex items-center justify-center text-white"><Play className="h-9 w-9 drop-shadow" aria-label={tx.raw("m141")} /></span>
              </span>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={tx("k43", { p0: String(i + 1) })} className="h-full w-full object-cover" />
            )}
          </button>
        ))}
      </div>

      {/* หน้าดูรูปตัวเดียวกับงาน — ปุ่ม/ท่าทางชุดเดียวกัน (ซูม คัดลอกลิงก์ วาดบนรูป ดาวน์โหลด ปัดปิด)
          "การกดดูภาพ ใน task กับ แจ้งซ่อมทำงานได้ไม่เหมือนกัน" — ตัวนี้วางที่ body เอง แถบหัวใบงานไม่ทับ */}
      {open !== null && (
        <ReportImageLightbox
          images={(viewerUrls ?? urls).map((url, i) => ({ id: `${url}-${i}`, url, name: tx("k44", { p0: String(i + 1) }), mime: isVideoUrl(url) ? videoMime(url) : "image/jpeg" }))}
          index={viewerUrls ? viewerStart + open : open}
          onIndexChange={(i) => setOpen(viewerUrls ? i - viewerStart : i)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/** พรีวิวไฟล์ที่เพิ่งเลือกในฟอร์ม (Image.memory + ปุ่มกากบาทลบ) */
export function FilePreviewInput({
  name,
  label: labelProp,
  accept = "image/*",
  multiple = true,
  attachStyle = false,
  editable = false,
  videos = false,
}: {
  name: string;
  label?: string;
  accept?: string;
  multiple?: boolean;
  /** ปุ่มเส้นประแบบหน้าสร้างงาน แทนช่องเลือกไฟล์ของเบราว์เซอร์ — ไม่ส่ง = แบบเดิม */
  attachStyle?: boolean;
  /** มีปุ่มวาด/เขียนบนรูปที่เลือก */
  editable?: boolean;
  /** รับไฟล์วิดีโอด้วย (ใบแจ้งซ่อม) */
  videos?: boolean;
}) {
  const tx = useTranslations("maint");
  const label = labelProp ?? tx.raw("attachDefault");
  const picked = usePickedPhotos(multiple ? Infinity : 1);

  return (
    // min-w-0: อยู่ในแถว flex (ไอคอนคลิป + ช่องนี้) — ไม่ใส่ แถบพรีวิวรูปดันความกว้างทั้งหน้าเกินจอมือถือ
    // หน้าเลื่อนไปทางขวา และกล่อง/ปุ่มที่ตรึงกับขอบจอ (เลือกบ้าน → ตกลง) หลุดขอบ
    <div className="flex min-w-0 flex-col gap-2">
      <PickedThumbs photos={picked.photos} onRemove={picked.remove} {...(editable ? { onEdit: (i: number) => void picked.edit(i), onRevert: picked.revert } : {})} />
      <label className="flex flex-col gap-1.5">
        <span className={attachStyle ? "text-xs text-(--ink-soft)" : "text-sm font-medium text-(--ink)"}>
          {label}
          {picked.count > 0 && ` (${picked.count})`}
        </span>
        {attachStyle && (
          <span className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-(--line) px-3 py-1.5 text-sm text-(--ink-soft) hover:border-(--app) hover:text-(--ink)">
            <Paperclip className="h-4 w-4" aria-hidden="true" />{videos ? tx.raw("m142") : tx.raw("k45")}</span>
        )}
        <input
          type="file"
          name={name}
          accept={videos ? WO_MEDIA_ACCEPT : accept}
          multiple={multiple}
          ref={picked.inputRef}
          onChange={picked.onPick}
          className={attachStyle ? "sr-only" : "text-sm text-(--ink) file:mr-3 file:rounded-(--radius) file:border file:border-(--line) file:bg-(--bg-soft) file:px-3 file:py-1.5 file:text-sm"}
        />
      </label>
      {attachStyle && <p className="hidden text-[11px] text-(--ink-soft) sm:block">{tx.raw("k46")}</p>}
    </div>
  );
}
