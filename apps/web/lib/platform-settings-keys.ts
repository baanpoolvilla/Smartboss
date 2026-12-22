/** ค่าที่ปรับจากหน้า /platform-settings ได้ · ไม่มีรหัสลับ (key/secret ยังอยู่ในไฟล์ env เท่านั้น) */
export interface SettingDef {
  key: string;
  label: string;
  type: "bool" | "number" | "text";
  tor: string;
  advice: string;
  min?: number;
  max?: number;
}

export const SETTING_DEFS: readonly SettingDef[] = [
  { key: "TOR_STRICT", label: "เปิดค่าตาม TOR ทั้งชุด", type: "bool", tor: "134–136", advice: "เปิดตอนตรวจรับ แล้วค่อยปรับรายข้อด้านล่างตามการใช้งานจริง" },
  { key: "API_RATE_LIMIT_ENFORCE", label: "บล็อกเมื่อเกินจำนวนคำขอ", type: "bool", tor: "134", advice: "ดู log [rate-limit] ก่อนเปิด ทั้งออฟฟิศใช้ IP เดียวกันได้" },
  { key: "API_RATE_LIMIT_PER_SEC", label: "คำขอต่อวินาทีต่อ IP (0 = ปิด)", type: "number", tor: "134", advice: "TOR กำหนด 100 · ออฟฟิศใหญ่อาจต้อง 200–300", min: 0, max: 10000 },
  { key: "PLATFORM_SUPERADMIN_2FA", label: "บังคับยืนยันตัวตน 2 ชั้น (ผู้ดูแลสูงสุด)", type: "bool", tor: "136", advice: "ผูกแอป Authenticator และเก็บรหัสสำรองก่อนเปิด" },
  { key: "PLATFORM_SUPERADMIN_IDLE_MINUTES", label: "ผู้ดูแลสูงสุดว่างกี่นาทีให้ออกจากระบบ (0 = ปิด)", type: "number", tor: "135", advice: "TOR กำหนด 30", min: 0, max: 720 },
  { key: "I18N", label: "ปุ่มสลับภาษา ไทย/อังกฤษ", type: "bool", tor: "95", advice: "ตอนนี้แปลเมนูและหน้าเข้าสู่ระบบ ควรแปลให้ครบก่อนเปิดให้ลูกค้าต่างชาติ" },
  { key: "IMAGE_WEBP", label: "แปลงรูปเป็น WebP ก่อนเก็บ (ว่าง = เปิด)", type: "bool", tor: "14, 152", advice: "ปิดเฉพาะเมื่อมีระบบปลายทางที่เปิด WebP ไม่ได้" },
  { key: "CACHE_TTL_SECONDS", label: "อายุแคช Redis (วินาที, 0 = ปิด)", type: "number", tor: "13, 150", advice: "30–60 พอ · ยิ่งนาน ข้อมูลที่แก้แล้วยิ่งเห็นช้า", min: 0, max: 3600 },
  { key: "REQUESTS_SERVER_PAGE", label: "หน้าเบิกจ่ายส่งรายการจากเซิร์ฟเวอร์ทีละชุด", type: "bool", tor: "153", advice: "เปิดเมื่อใบเบิกหลายร้อยขึ้นไป · สลับแท็บจะรอโหลดแวบหนึ่ง" },
  { key: "QUEUE_BULL", label: "ส่งแจ้งเตือนผ่านคิว Bull", type: "bool", tor: "25–27, 81", advice: "ตั้ง Redis ให้เก็บลงดิสก์ก่อน (deploy/extras/compose.queue.yml) ไม่งั้นรีสตาร์ตแล้วงานค้างหาย" },
  { key: "WEB_READS_VIA_API", label: "หน้าเว็บอ่านข้อมูลผ่าน API กลาง (ทยอยทำทีละโมดูล)", type: "bool", tor: "8, 63, 69", advice: "เปิดตอนตรวจรับ · ปิดไว้เร็วกว่าเมื่อทุกอย่างอยู่เครื่องเดียว · ตอนนี้ครอบบางหน้าของแจ้งซ่อม" },
  { key: "SEMANTIC_SEARCH", label: "ผู้ช่วย AI ค้นรายงานตามความหมาย", type: "bool", tor: "50, 51", advice: "มีค่า AI · เมื่อข้อมูลหลายหมื่นรายการควรย้ายไป pgvector" },
  { key: "BILLING_PRICE_PER_MONTH", label: "ค่าบริการต่อเดือน (บาท)", type: "number", tor: "21", advice: "ว่าง = ปิดหน้าค่าบริการ", min: 0, max: 1000000 },
  { key: "BILLING_YEARLY_DISCOUNT_PERCENT", label: "ส่วนลดเมื่อจ่ายรายปี (%)", type: "number", tor: "21", advice: "0 = ไม่มีส่วนลด · ใช้กับ 12 เดือนขึ้นไป · เว็บสากลนิยมให้ 15–20%", min: 0, max: 50 },
  { key: "BILLING_PROMPTPAY_ID", label: "พร้อมเพย์รับเงิน (เบอร์/เลขผู้เสียภาษี)", type: "text", tor: "21", advice: "ควรใช้บัญชีบริษัท ไม่ใช่บัญชีส่วนตัว" },
];

/** ค่าที่รับได้ — null = ลบค่า (กลับไปใช้ env/ค่าปกติ) · undefined = ไม่ถูกต้อง */
export function normalizeSetting(def: SettingDef, raw: string): string | null | undefined {
  const v = raw.trim();
  if (!v) return null;
  if (def.type === "bool") return v === "1" || v === "0" ? v : undefined;
  if (def.type === "number") {
    const n = Number(v);
    return Number.isFinite(n) && n >= (def.min ?? 0) && n <= (def.max ?? Number.MAX_SAFE_INTEGER) ? String(n) : undefined;
  }
  const t = v.replace(/[\s-]/g, "");
  return /^(0\d{9}|\d{13}|\d{15})$/.test(t) ? t : undefined;
}
