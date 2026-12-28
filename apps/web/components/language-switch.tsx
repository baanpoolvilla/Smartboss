"use client";

import { LOCALE_COOKIE, type Locale } from "@/lib/i18n-locale";

/** สลับภาษา — จำในเครื่องนี้ 1 ปี แล้วโหลดหน้าใหม่ */
export function LanguageSwitch({ locale, compact = false }: { locale: Locale; compact?: boolean }) {
  return (
    <div className={compact ? "absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] flex gap-1" : "flex gap-2"}>
      {(["th", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={l === locale}
          aria-label={l === "th" ? "ไทย" : "English"}
          onClick={() => {
            document.cookie = `${LOCALE_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
            window.location.reload();
          }}
          className={`rounded-full border ${compact ? "px-2.5 py-1 text-xs" : "px-4 py-2 text-sm"} ${l === locale ? "border-(--brand-navy) bg-(--brand-navy) font-semibold text-white" : "border-(--line) text-(--ink)"}`}
        >
          {compact ? l.toUpperCase() : l === "th" ? "ไทย" : "English"}
        </button>
      ))}
    </div>
  );
}
