/**
 * ข้อความจากเซิร์ฟเวอร์ (error ของ action / API) ตอนแสดงเป็นภาษาอังกฤษ — TOR แถว 95
 * เซิร์ฟเวอร์ยังส่งภาษาไทยเหมือนเดิม (โค้ดบางจุดเทียบข้อความ) แปลเฉพาะตอนแสดงบนจอ
 * คำแปลอยู่ messages/errors.en.json โหลดเฉพาะคนที่ใช้ภาษาอังกฤษ คนใช้ภาษาไทยไม่ต้องโหลดเพิ่ม
 * คีย์ที่มี {0} {1} = ข้อความที่แทรกค่าได้
 */
import { labelIn } from "@/lib/area-tx/labels";

type Pattern = { re: RegExp; order: number[]; en: string; weight: number };

let exact: Record<string, string> | null = null;
let patterns: Pattern[] = [];
let loading: Promise<void> | null = null;

const THAI = /[\u0E01-\u0E5B]/;
/** ข้อความไทยตายตัวในแบบต้องยาวพอ ไม่งั้น "เฉพาะ {0}" จะไปจับประโยคอื่นที่ขึ้นต้นเหมือนกัน */
const MIN_PATTERN_CHARS = 8;

export function setErrorDictionary(dictionary: Record<string, string>): void {
  exact = dictionary;
  patterns = [];
  for (const [th, en] of Object.entries(dictionary)) {
    const parts = th.split(/\{(\d)\}/);
    if (parts.length === 1) continue;
    const literals = parts.filter((_, i) => i % 2 === 0);
    const weight = literals.join("").length;
    if (weight < MIN_PATTERN_CHARS) continue;
    const source = literals.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("([\\s\\S]*?)");
    patterns.push({ re: new RegExp(`^${source}$`), order: parts.filter((_, i) => i % 2 === 1).map(Number), en, weight });
  }
  patterns.sort((a, b) => b.weight - a.weight);
}

export function loadErrorText(): Promise<void> {
  loading ??= import("@/messages/errors.en.json")
    .then((m) => setErrorDictionary(m.default as Record<string, string>))
    .catch(() => {
      loading = null; // เน็ตหลุด — ลองใหม่ครั้งหน้า ระหว่างนี้แสดงภาษาไทย
    });
  return loading;
}

/** คำอังกฤษของข้อความ · ไม่มีคำแปล = คงคำเดิม */
export function toEnglish(text: string): string {
  const label = labelIn(text, true);
  if (label !== text || !THAI.test(text)) return label;
  if (!exact) {
    void loadErrorText();
    return text;
  }
  if (Object.hasOwn(exact, text)) return exact[text]!;
  for (const p of patterns) {
    const m = p.re.exec(text);
    if (!m) continue;
    const values: Record<number, string> = {};
    p.order.forEach((n, i) => (values[n] = m[i + 1]!));
    return p.en.replace(/\{(\d)\}/g, (_, n) => {
      const v = values[Number(n)] ?? "";
      return labelIn(v, true) !== v ? labelIn(v, true) : (exact?.[v] ?? v);
    });
  }
  return text;
}

/** ใช้ตอนแสดงผลฝั่ง client เท่านั้น — หน้าภาษาไทยได้ข้อความเดิมกลับไปทุกตัวอักษร */
export function errorText<T extends string | null | undefined>(text: T): T {
  if (typeof text !== "string" || !text || typeof document === "undefined" || document.documentElement.lang !== "en") return text;
  return toEnglish(text) as T;
}

// หน้าที่ไม่มีเมนูหลัก (เข้าสู่ระบบ สมัคร LIFF) ก็ต้องมีคำแปลพร้อมก่อน error ตัวแรกจะขึ้น
if (typeof document !== "undefined" && document.documentElement.lang === "en") void loadErrorText();
