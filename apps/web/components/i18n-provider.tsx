"use client";

/**
 * เลือกพจนานุกรมตามภาษา — ไทย (ค่าปกติ) อยู่ในชุดหลัก · อังกฤษแยกชุด โหลดเฉพาะคนที่เลือกอังกฤษ
 */
import dynamic from "next/dynamic";
import type { ReactNode } from "react";

import { I18nProviderTh } from "@/components/i18n-provider-th";
import type { Locale } from "@/lib/i18n-locale";

const I18nProviderEn = dynamic(() => import("@/components/i18n-provider-en").then((m) => m.I18nProviderEn));

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const Provider = locale === "en" ? I18nProviderEn : I18nProviderTh;
  return <Provider>{children}</Provider>;
}
