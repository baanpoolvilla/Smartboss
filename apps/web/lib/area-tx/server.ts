import { cookies } from "next/headers";
import { createTranslator } from "next-intl";

import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n";
import { areaMessages, type AreaName } from "@/lib/i18n-areas";
import type { AreaTx } from "./core";
import { labelIn } from "./labels";

const made = new Map<string, AreaTx>();

/** ตัวแปลแบบเดียวกับ use<ส่วน>Tx แต่ใช้ใน server component — ปิด I18N อยู่ = ไทยเสมอ */
export async function getAreaTx(area: AreaName): Promise<AreaTx> {
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const id = `${locale}:${area}`;
  let tx = made.get(id);
  if (!tx) {
    const messages = areaMessages(locale, area);
    const t = createTranslator({ locale, messages: messages as Record<string, never> }) as unknown as (key: string, values?: Record<string, string | number>) => string;
    tx = Object.assign((key: string, values?: Record<string, string | number>) => t(key, values), {
      raw: (key: string) => messages[key] ?? key,
      label: <T extends string | null | undefined>(text: T) => labelIn(text, locale === "en"),
      en: locale === "en",
    });
    made.set(id, tx);
  }
  return tx;
}
