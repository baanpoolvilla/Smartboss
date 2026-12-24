"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";

import { cleanWoTags, MAX_WO_TAG_LENGTH, MAX_WO_TAGS } from "@/modules/maintenance/lib/wo-tags";

const CHIP = "inline-flex max-w-[160px] items-center gap-1 rounded-full bg-(--bg-soft) px-2 py-0.5 text-[11px] font-medium text-(--ink-soft) ring-1 ring-inset ring-(--line)";

/** ป้ายแท็กสีกลาง อ่านอย่างเดียว — ไม่มีแท็ก = ไม่แสดงอะไร */
export function WoTagChips({ tags, className = "" }: { tags?: string[]; className?: string }) {
  if (!tags || tags.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-1 ${className}`} data-testid="wo-tags">
      {tags.map((t) => (
        <span key={t} className={CHIP} title={t}>
          <span className="truncate">{t}</span>
        </span>
      ))}
    </div>
  );
}

/** ช่องแท็กในฟอร์ม ส่งเป็นช่อง "tags" หลายค่า · ช่องพิมพ์ชื่อเดียวกัน ข้อความที่ยังไม่กด Enter จึงถูกบันทึกด้วย */
export function WoTagsInput({ defaultTags = [], suggestions = [] }: { defaultTags?: string[]; suggestions?: string[] }) {
  const tx = useTranslations("maint");
  const [tags, setTags] = useState(() => cleanWoTags(defaultTags));
  const [text, setText] = useState("");
  const [opened, setOpened] = useState(false);
  const q = text.trim().toLowerCase();
  const used = new Set(tags.map((t) => t.toLowerCase()));
  const options = suggestions.filter((s) => !used.has(s.toLowerCase()) && (!q || s.toLowerCase().includes(q))).slice(0, 8);
  const add = (value: string) => {
    setTags((list) => cleanWoTags([...list, value]));
    setText("");
  };

  return (
    <div
      className="flex min-w-0 flex-col gap-1.5"
      // เปิดแล้วเปิดค้าง ไม่หุบตอนโฟกัสออก — ปุ่มบันทึกด้านล่างจะขยับหนีจังหวะกดแล้วกดไม่ติด
      onFocus={() => setOpened(true)}
    >
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-(--radius) border border-(--line) bg-(--bg) px-2.5 py-1.5 focus-within:border-(--brand-navy)">
        {tags.map((t) => (
          <span key={t} className={CHIP}>
            <input type="hidden" name="tags" value={t} />
            <span className="truncate">{t}</span>
            <button
              type="button"
              aria-label={tx("m1072", { p0: t })}
              onClick={() => setTags((list) => list.filter((x) => x !== t))}
              className="-mr-1 shrink-0 rounded-full p-0.5 hover:text-(--ink)"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        {tags.length < MAX_WO_TAGS ? (
          <input
            name="tags"
            value={text}
            maxLength={MAX_WO_TAG_LENGTH}
            autoComplete="off"
            enterKeyHint="done"
            aria-label={tx.raw("m1073")}
            placeholder={tags.length === 0 ? tx.raw("m1074") : ""}
            data-testid="wo-tags-input"
            onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setText(e.target.value))}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                // Enter = เพิ่มแท็ก ไม่ใช่ส่งฟอร์ม
                e.preventDefault();
                if (text.trim()) add(text);
              } else if (e.key === "Backspace" && !text) setTags((list) => list.slice(0, -1));
            }}
            className="h-6 min-w-24 flex-1 bg-transparent text-sm text-(--ink) outline-none placeholder:text-(--ink-faint)"
          />
        ) : (
          <span className="text-[11px] text-(--ink-soft)">{tx("m1075", { p0: String(MAX_WO_TAGS) })}</span>
        )}
      </div>
      {opened && suggestions.length > 0 && tags.length < MAX_WO_TAGS && (
        <div className="flex min-h-6 flex-wrap items-center gap-1" data-testid="wo-tags-suggest">
          <span className="text-[11px] text-(--ink-soft)">{tx.raw("m1076")}</span>
          {options.map((s) => (
            <button
              key={s}
              type="button"
              // ไม่ให้ช่องพิมพ์เสียโฟกัสก่อนกดติด
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(s)}
              className={`${CHIP} hover:text-(--ink)`}
            >
              <span className="truncate">{s}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
