"use client";

import { useTranslations } from "next-intl";

/** เปิดหน้าต่างพิมพ์ของเบราว์เซอร์ — เลือก "บันทึกเป็น PDF" ได้จากหน้าต่างเดียวกัน */
export function PrintButton() {
  const t = useTranslations("common");
  return (
    <button type="button" onClick={() => window.print()} className="rounded-full bg-(--ink) px-4 py-1.5 text-sm font-semibold text-(--bg)">
      {t("print")}
    </button>
  );
}
