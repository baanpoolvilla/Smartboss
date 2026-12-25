/**
 * หลายภาษา (ไทย / อังกฤษ) ด้วย next-intl — TOR แถว 95
 * ปิดจนกว่าจะตั้ง I18N=1 เพราะยังแปลเฉพาะเมนูและหน้าเข้าสู่ระบบ · ปิดอยู่ = ไทยเหมือนเดิมทุกตัวอักษร
 */
import en from "../messages/en.json";
import th from "../messages/th.json";
import enMore from "../messages/en-more.json";
import thMore from "../messages/th-more.json";
import navEn from "../messages/nav-en.json";
import peopleEn from "../messages/people.en.json";
import peopleTh from "../messages/people.th.json";
import { LOCALE_COOKIE, type Locale } from "./i18n-locale";

export { LOCALE_COOKIE, type Locale };

export const i18nEnabled = (env: Record<string, string | undefined> = process.env) => env.I18N === "1";

export function resolveLocale(cookie: string | undefined, env: Record<string, string | undefined> = process.env): Locale {
  return i18nEnabled(env) && cookie === "en" ? "en" : "th";
}

// ชุดที่แปลเพิ่มอยู่ไฟล์ *-more.json (คีย์ขึ้นต้น m ไม่ชนกับ k ของไฟล์หลัก)
// people.*.json = ระบบบุคคล เงินเดือน คนงาน หลังบ้าน บัญชี (ui = หน้าจอฝั่ง client · page = หน้าฝั่ง server)
const thAll = { ...th, ...thMore, ...peopleTh, maint: { ...th.maint, ...thMore.maint } };
const enAll = { ...en, ...enMore, ...peopleEn, maint: { ...en.maint, ...enMore.maint } };

export const messagesFor = (locale: Locale) => (locale === "en" ? enAll : thAll);

/** คำในเมนู (มาจาก manifest เป็นภาษาไทย) → ภาษาที่เลือก · ไม่มีคำแปล = คงคำเดิม */
export function navWord(locale: Locale, word: string): string {
  return locale === "en" ? ((navEn as Record<string, string>)[word] ?? word) : word;
}

export function translateModules<
  M extends { name: string; menus: { label: string; shortLabel?: string; group?: string }[] },
>(locale: Locale, modules: M[]): M[] {
  if (locale === "th") return modules;
  return modules.map((m) => ({
    ...m,
    name: navWord(locale, m.name),
    menus: m.menus.map((x) => ({
      ...x,
      label: navWord(locale, x.label),
      ...(x.shortLabel ? { shortLabel: navWord(locale, x.shortLabel) } : {}),
      ...(x.group ? { group: navWord(locale, x.group) } : {}),
    })),
  }));
}
