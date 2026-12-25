"use client";

/**
 * พจนานุกรมอยู่ในชุด JavaScript ของเบราว์เซอร์ (โหลดครั้งเดียวแล้วแคช) ไม่ส่งไปกับทุกหน้า
 * (25/12/2569 วัดโหลด: ส่งไปกับหน้าราว 300 KB ต่อครั้ง กิน CPU ของเว็บตอนคนใช้พร้อมกันมาก)
 *
 * ต้องเป็น client component: ถ้าเรียก NextIntlClientProvider จาก server component ตรง ๆ
 * next-intl จะหาไฟล์ตั้งค่าของปลั๊กอินเอง
 */
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";

import { clientMessages } from "@/lib/i18n-client-th";

export function I18nProviderTh({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="th" messages={clientMessages} timeZone="Asia/Bangkok">
      {children}
    </NextIntlClientProvider>
  );
}
