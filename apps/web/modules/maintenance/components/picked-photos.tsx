"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { Pencil, Undo2, X } from "lucide-react";
import { openAnnotator } from "@/lib/annotate/annotate";
import { compressImage } from "@/lib/image-compress";
import { useTranslations } from "next-intl";

/**
 * รูปที่เลือกไว้ในฟอร์ม — เห็นทีละรูป ลบทีละรูปได้ และเลือกเพิ่มแล้วรูปเดิมไม่หาย
 * (ผู้ใช้ 14/12/2569 "ใส่รูปผิดเลือกลบออกไม่ได้ ต้องใส่ใหม่ทั้งหมด")
 *
 * ช่องหลัก (inputRef = ช่องแกลเลอรีแบบ multiple) ถือรายการเต็มเสมอ ค่าจึงไปกับการกดบันทึกเหมือนเดิม
 * ช่องอื่น (กล้อง) เลือกแล้วย้ายรูปเข้าช่องหลักและล้างตัวเอง ไม่ส่งซ้ำ
 */
export interface PickedPhoto {
  file: File;
  url: string;
  /** รูปก่อนวาด — มีค่า = กดย้อนกลับเป็นรูปเดิมได้ */
  original?: File;
}

const keyOf = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

export function usePickedPhotos(limit = Infinity) {
  const main = useRef<HTMLInputElement | null>(null);
  const list = useRef<PickedPhoto[]>([]);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);

  function write(input: HTMLInputElement, items: PickedPhoto[]) {
    try {
      const dt = new DataTransfer();
      for (const p of items) dt.items.add(p.file);
      input.files = dt.files;
    } catch {
      // เบราว์เซอร์เก่าตั้งไฟล์ในช่องไม่ได้ — ใช้ของที่ช่องถืออยู่ตามเดิม
    }
  }

  // กล่องที่ปิดแล้วเปิดใหม่ได้ช่องเปล่า — ใส่รายการที่เลือกไว้กลับ ไม่งั้นเห็นรูปแต่ไม่ถูกส่ง
  const inputRef = useCallback((node: HTMLInputElement | null) => {
    main.current = node;
    if (node && list.current.length > 0) write(node, list.current);
  }, []);

  function commit(next: PickedPhoto[]) {
    list.current = next;
    setPhotos(next);
    if (!main.current) return;
    write(main.current, next);
    // ตัวนับอื่นในฟอร์ม (หัว "ตัวเลือกขั้นสูง · รูป N") ต้องอ่านใหม่ — ลบรูปไม่เกิดเหตุการณ์ change
    main.current.form?.dispatchEvent(new Event("picked-photos"));
  }

  /** ต่อท้ายของเดิม · รูปเดียวกันที่ส่งมาซ้ำ (เช่น วางรูปแล้วช่องส่งรายการเต็มกลับมา) นับครั้งเดียว */
  function add(files: File[]) {
    const seen = new Set(list.current.map((p) => keyOf(p.file)));
    const added = files.filter((f) => !seen.has(keyOf(f))).map((file) => ({ file, url: URL.createObjectURL(file) }));
    commit([...list.current, ...added].slice(0, limit));
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const files = Array.from(input.files ?? []);
    if (input !== main.current) input.value = "";
    add(files);
  }

  function remove(index: number) {
    const gone = list.current[index];
    if (gone) URL.revokeObjectURL(gone.url);
    commit(list.current.filter((_, i) => i !== index));
  }

  /** สลับไฟล์ของรูปเดิม (ลำดับเท่าเดิม) */
  function swap(index: number, file: File, original?: File) {
    const old = list.current[index];
    if (!old) return;
    URL.revokeObjectURL(old.url);
    commit(list.current.map((p, i) => (i === index ? { file, url: URL.createObjectURL(file), original } : p)));
  }

  /** เปิดหน้าต่างวาด/เขียนบนรูป — กดยกเลิกในหน้าต่าง = ไม่เปลี่ยน */
  async function edit(index: number) {
    const cur = list.current[index];
    if (!cur) return;
    const drawn = await openAnnotator(cur.file);
    if (!drawn) return;
    const at = list.current.indexOf(cur);
    if (at >= 0) swap(at, await compressImage(drawn), cur.original ?? cur.file);
  }

  function revert(index: number) {
    const cur = list.current[index];
    if (cur?.original) swap(index, cur.original);
  }

  /** ช่องถูกล้าง (เช่น ไฟล์ใหญ่เกิน) — ใส่รายการเดิมกลับ */
  function restore() {
    commit(list.current);
  }

  // บันทึกแล้วฟอร์มล้างช่องเอง — รายการรูปต้องล้างตาม ไม่งั้นรูปเก่าติดไปกับการบันทึกครั้งถัดไป
  useEffect(() => {
    const form = main.current?.form;
    if (!form) return;
    const reset = () => {
      list.current = [];
      setPhotos([]);
    };
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  });

  return { inputRef, photos, count: photos.length, add, onPick, remove, restore, edit, revert };
}

/** แถวรูปย่อ มีปุ่มกากบาทลบทีละรูป */
export function PickedThumbs({
  photos,
  onRemove,
  size = 100,
  onEdit,
  onRevert,
}: {
  photos: PickedPhoto[];
  onRemove: (index: number) => void;
  size?: number;
  /** ส่งมา = มีปุ่มปากกาวาดบนรูป (ไม่ส่ง = เหมือนเดิม) */
  onEdit?: (index: number) => void;
  onRevert?: (index: number) => void;
}) {
  const tx = useTranslations("maint");
  if (photos.length === 0) return null;
  return (
    <ul className="flex gap-2 overflow-x-auto py-1">
      {photos.map((p, i) => (
        <li key={p.url} className="relative shrink-0" style={{ width: size, height: size }}>
          {p.file.type.startsWith("video/") ? (
            <video src={`${p.url}#t=0.1`} muted playsInline controls preload="metadata" aria-label={tx("m143", { p0: String(i + 1) })} className="h-full w-full rounded-(--radius) border border-(--line) bg-black object-cover" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.url} alt={tx("k7", { p0: String(i + 1) })} className="h-full w-full rounded-(--radius) border border-(--line) object-cover" />
          )}
          <button
            type="button"
            onClick={() => onRemove(i)}
            aria-label={tx("k8", { p0: String(i + 1) })}
            title={tx.raw("k9")}
            className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
          {onEdit && p.file.type.startsWith("image/") && p.file.type !== "image/gif" && (
            <button type="button" onClick={() => onEdit(i)} aria-label={tx("m144", { p0: String(i + 1) })} title={tx.raw("m145")} className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white">
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {onRevert && p.original && (
            <button type="button" onClick={() => onRevert(i)} aria-label={tx("m146", { p0: String(i + 1) })} title={tx.raw("m147")} className="absolute bottom-1 left-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white">
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
