/**
 * ค่าคำแปลฝั่ง server ของ next-intl — ต้องมีไฟล์นี้ ไม่งั้น server component ที่เรียก use<ส่วน>Tx()
 * จะล้มด้วย "Couldn't find next-intl config file" (หน้าเป็น 500 · เจอจริงบนเครื่องจริง 24/12/2569)
 */
import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";

import { LOCALE_COOKIE, messagesFor, resolveLocale } from "@/lib/i18n";

export default getRequestConfig(async () => {
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return { locale, messages: messagesFor(locale), timeZone: "Asia/Bangkok" };
});
