/**
 * คำอังกฤษของข้อความสอนใช้งาน (TOR แถว 95) — guides / coach-cues / การ์ดขั้นต่อไป / "ใครทำอะไรได้"
 * แปลตอนแสดงเท่านั้น: ข้อมูลในโค้ดและที่ API ส่งออกยังเป็นไทย · ภาษาไทยไม่โหลดพจนานุกรม และได้ออบเจ็กต์เดิมกลับไป
 * ใช้ได้ทั้งฝั่ง server และ client
 */
export type Translate = (text: string) => string;

/** ชื่อช่องที่เป็นข้อความบนจอ — ช่องอื่น (href, h, btn, css, id, code) ไม่แตะ */
const FIELDS = new Set(["title", "body", "why", "text", "summary", "name", "desc", "label", "ok", "left", "note", "message", "action", "intro", "can", "cannot"]);

/** ค่าในช่องว่างของประโยคที่แปลต่อได้ — ค่าอื่น (ชื่อคน ชื่อแผนก) คงไว้ตามที่บันทึก */
const CAPTURABLE = new Set(["เห็น", "เห็นและตรวจ", "หัวหน้า", "ผู้ดูแลระบบ", "ใกล้หมดช่วงใช้ฟรี"]);

const WEEKDAYS: Record<string, string> = { อาทิตย์: "Sunday", จันทร์: "Monday", อังคาร: "Tuesday", พุธ: "Wednesday", พฤหัสบดี: "Thursday", ศุกร์: "Friday", เสาร์: "Saturday" };
const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** วันเวลาที่ lib/billing/trial-stage.ts ประกอบมา */
const THAI_WHEN = /^วัน(\S+?)ที่ (\d{1,2}) (\S+) เวลา (\d{2}:\d{2}) น\.$/;

/** ประโยคจาก lib/billing/trial-stage.ts — ไม่ได้อยู่ในโฟลเดอร์ onboarding แต่ขึ้นบนการ์ดเดียวกัน */
export const TRIAL_TEXT: Record<string, string> = {
  "หมดช่วงใช้ฟรีแล้ว": "Your free trial has ended",
  "ทีมยังใช้ได้ถึง{0} จ่ายก่อนเวลานี้เพื่อใช้ต่อ ข้อมูลอยู่ครบ": "Your team can still use it until {0}. Pay before then to keep going; all data is kept",
  "ใช้ฟรีได้อีกไม่ถึง 1 วัน": "Less than 1 day of free trial left",
  "หมด{0} จ่ายวันนี้ ทีมใช้ต่อได้ไม่สะดุด": "Ends {0}. Pay today so your team carries on without a break",
  "ใช้ฟรีได้อีก {0} วัน": "{0} days of free trial left",
  "ถึง{0}": "Until {0}",
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function makeTranslator(dictionary: Record<string, string>): Translate {
  const all: Record<string, string> = { ...TRIAL_TEXT, ...dictionary };
  const patterns = Object.entries(all)
    .filter(([th]) => /\{\d\}/.test(th))
    .map(([th, en]) => ({
      literal: th.replace(/\{\d\}/g, "").length,
      order: [...th.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1])),
      re: new RegExp(`^${th.split(/\{\d\}/).map(escape).join("([\\s\\S]*?)")}$`),
      en,
    }))
    // ประโยคที่มีตัวอักษรคงที่ยาวกว่าเจาะจงกว่า ลองก่อน
    .sort((a, b) => b.literal - a.literal);

  const exact = (s: string) => (Object.hasOwn(all, s) ? all[s]! : undefined);
  /** null = ค่านี้ทำให้ประโยคใช้ไม่ได้ (ข้อความไทยที่ไม่รู้จักในประโยคสั้น) */
  const capture = (value: string, short: boolean): string | null => {
    if (/^\d[\d,.]*$/.test(value) || value === "") return value;
    const when = THAI_WHEN.exec(value);
    if (when) {
      const month = MONTHS.indexOf(when[3]!);
      if (month >= 0) return `${WEEKDAYS[when[1]!] ?? ""} ${when[2]} ${MONTHS_EN[month]} at ${when[4]}`.trim();
    }
    if (CAPTURABLE.has(value)) return exact(value) ?? value;
    const nested = matchPattern(value);
    if (nested !== undefined) return nested;
    // ประโยคสั้นอย่าง "ตั้งค่า{0}" รับเฉพาะค่าที่เป็นคำในพจนานุกรม ไม่งั้นจะไปจับข้อความอื่นที่ขึ้นต้นเหมือนกัน
    if (short) return exact(value) ?? null;
    return value;
  };
  function matchPattern(s: string): string | undefined {
    for (const p of patterns) {
      const m = p.re.exec(s);
      if (!m) continue;
      const values = m.slice(1).map((v) => capture(v, p.literal < 8));
      if (values.some((v) => v === null)) continue;
      return p.en.replace(/\{(\d)\}/g, (_, n: string) => values[p.order.indexOf(Number(n))] ?? "");
    }
    return undefined;
  }

  return (text) => {
    const hit = exact(text);
    if (hit !== undefined) return hit;
    // รายการที่ต่อกันด้วย " · " (เช่น ลงเวลา · ขอลา) — ทุกชิ้นต้องรู้จัก
    const parts = text.split(" · ");
    if (parts.length > 1 && parts.every((p) => exact(p) !== undefined)) return parts.map((p) => exact(p)!).join(" · ");
    return matchPattern(text) ?? text;
  };
}

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;

/** สำเนาของข้อมูลที่ช่องข้อความถูกแปลแล้ว · `keep` = ช่องที่เป็นข้อความของผู้ใช้ ห้ามแปล */
export function translateData<T>(data: T, tr: Translate, keep: string[] = []): T {
  const walk = (v: unknown, show: boolean): unknown => {
    if (typeof v === "string") return show ? tr(v) : v;
    if (Array.isArray(v)) return v.map((x) => walk(x, show));
    if (!plain(v)) return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, keep.includes(k) ? x : walk(x, FIELDS.has(k))]));
  };
  return walk(data, false) as T;
}

let loading: Promise<Translate> | null = null;
export const loadTranslator = (): Promise<Translate> =>
  (loading ??= import("@/messages/onboarding.en.json").then(
    (m) => makeTranslator(m.default as Record<string, string>),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  ));

/** ฝั่ง server: ไทย = ของเดิม */
export async function onboardingText<T>(data: T, en: boolean, keep?: string[]): Promise<T> {
  return en ? translateData(data, await loadTranslator(), keep) : data;
}
