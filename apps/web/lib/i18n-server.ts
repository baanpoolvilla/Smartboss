import { cookies } from "next/headers";
import { createTranslator } from "next-intl";

import { LOCALE_COOKIE, messagesFor, resolveLocale } from "@/lib/i18n";

/** ตัวแปลสำหรับ server component แบบ async — ปิด I18N อยู่ = ไทยเสมอ */
export async function getTx(namespace: string) {
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = createTranslator({ locale, messages: messagesFor(locale) as unknown as Record<string, never>, namespace: namespace as never });
  return Object.assign(t, { en: locale === "en" }) as unknown as Tx;
}

export interface Tx {
  (key: string, values?: Record<string, string | number>): string;
  raw(key: string): string;
  /** กำลังแสดงภาษาอังกฤษอยู่ — ส่งให้ตัวช่วยเขียนวันที่ */
  en: boolean;
}
