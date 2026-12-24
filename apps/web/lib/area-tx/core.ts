/**
 * ตัวแปลแยกตามส่วนของระบบ (TOR แถว 95) — ข้อความอยู่ที่ messages/<ส่วน>.th.json / .en.json
 * ไฟล์ภาษาไปกับโค้ดของหน้าที่ใช้เท่านั้น ไม่ได้ส่งไปกับทุกหน้าเหมือนชุดใน lib/i18n.ts (ข้อความเยอะ หน้าอื่นจะได้ไม่หนักขึ้น)
 * ไม่ใส่ "use client" ในโฟลเดอร์นี้ — component ฝั่ง server ที่ไม่ใช่ async ต้องเรียก hook ได้ด้วย
 * ปิด I18N อยู่ = locale เป็นไทยเสมอ หน้าจอเหมือนเดิมทุกตัวอักษร
 */
import { createTranslator, useLocale } from "next-intl";
import { labelIn } from "./labels";

export { labelIn };

export interface AreaTx {
  (key: string, values?: Record<string, string | number>): string;
  raw(key: string): string;
  /** ป้ายที่เป็นค่าคงที่ในโค้ด (สถานะ ชื่อแท็บ) — แปลตอนแสดง ค่าที่บันทึก/เทียบยังเป็นไทย */
  label<T extends string | null | undefined>(text: T): T;
  /** กำลังแสดงภาษาอังกฤษอยู่ — ส่งให้ตัวช่วยเขียนวันที่ */
  en: boolean;
}

type Bag = Record<string, string>;

/** ป้ายสำหรับโค้ดนอก React (toast ใน store) — เรียกตอนเกิดเหตุการณ์เท่านั้น ห้ามใช้ตอนวาดหน้า (ฝั่ง server ไม่รู้ภาษา) */
export function labelNow(text: string): string {
  return labelIn(text, typeof document !== "undefined" && document.documentElement.lang === "en");
}

/** คืน hook ของส่วนนั้น · ตัวแปลเป็นตัวเดิมเสมอต่อภาษา ใส่ใน dependency ได้ไม่ทำให้ effect วิ่งซ้ำ */
export function areaTx(area: string, th: Record<string, Bag>, en: Record<string, Bag>): () => AreaTx {
  const made = new Map<string, AreaTx>();
  return function useAreaTx() {
    const locale = useLocale() === "en" ? "en" : "th";
    let tx = made.get(locale);
    if (!tx) {
      const messages = (locale === "en" ? en : th)[area]!;
      const t = createTranslator({ locale, messages: messages as Record<string, never> }) as unknown as (key: string, values?: Record<string, string | number>) => string;
      tx = Object.assign((key: string, values?: Record<string, string | number>) => t(key, values), {
        raw: (key: string) => messages[key] ?? key,
        label: <T extends string | null | undefined>(text: T) => labelIn(text, locale === "en"),
        en: locale === "en",
      });
      made.set(locale, tx);
    }
    return tx;
  };
}
