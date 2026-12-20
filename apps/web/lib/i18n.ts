/**
 * หลายภาษา (ไทย / อังกฤษ) ด้วย next-intl — TOR แถว 95
 * ปิดจนกว่าจะตั้ง I18N=1 เพราะยังแปลเฉพาะเมนูและหน้าเข้าสู่ระบบ · ปิดอยู่ = ไทยเหมือนเดิมทุกตัวอักษร
 */
import en from "../messages/en.json";
import th from "../messages/th.json";
import navEn from "../messages/nav-en.json";

export const LOCALE_COOKIE = "sb_lang";
export type Locale = "th" | "en";

export const i18nEnabled = (env: Record<string, string | undefined> = process.env) => env.I18N === "1";

export function resolveLocale(cookie: string | undefined, env: Record<string, string | undefined> = process.env): Locale {
  return i18nEnabled(env) && cookie === "en" ? "en" : "th";
}

export const messagesFor = (locale: Locale) => (locale === "en" ? en : th);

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
