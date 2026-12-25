/**
 * ชื่อคุกกี้ภาษาและชนิดภาษา — แยกจาก lib/i18n.ts เพราะไฟล์นั้นพาพจนานุกรมทั้งสองภาษามาด้วย
 * หน้าจอฝั่ง client ("use client") ให้ import จากไฟล์นี้
 */
export const LOCALE_COOKIE = "sb_lang";
export type Locale = "th" | "en";
