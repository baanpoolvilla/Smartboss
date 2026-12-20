"use client";

/**
 * ต้องห่อเป็น client component: ถ้าเรียก NextIntlClientProvider จาก server component ตรง ๆ
 * next-intl จะหาไฟล์ตั้งค่าของปลั๊กอิน (ซึ่งเราไม่ได้ใช้) แล้วทุกหน้าล้ม
 */
import { NextIntlClientProvider } from "next-intl";
import type { ComponentProps } from "react";

export function I18nProvider(props: ComponentProps<typeof NextIntlClientProvider>) {
  return <NextIntlClientProvider {...props} />;
}
