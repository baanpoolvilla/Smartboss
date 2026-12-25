"use client";

import { LOCALE_COOKIE, type Locale } from "@/lib/i18n-locale";

/** สลับภาษา — จำในเครื่องนี้ 1 ปี แล้วโหลดหน้าใหม่ */
export function LanguageSwitch({ locale }: { locale: Locale }) {
  return (
    <div className="flex gap-2">
      {(["th", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={l === locale}
          onClick={() => {
            document.cookie = `${LOCALE_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
            window.location.reload();
          }}
          className={`rounded-full border px-4 py-2 text-sm ${l === locale ? "border-(--brand-navy) bg-(--brand-navy) font-semibold text-white" : "border-(--line) text-(--ink)"}`}
        >
          {l === "th" ? "ไทย" : "English"}
        </button>
      ))}
    </div>
  );
}
