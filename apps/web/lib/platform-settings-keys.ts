/** โมดูลที่เลือกเปิดให้ทดลองได้ (ตรงกับ lib/billing/entitlement.ts TRIAL_GROUPS) */
export const MODULE_OPTIONS = [
  { code: "report_task", label: "งาน / Task และรายงาน" },
  { code: "hr", label: "ระบบบุคคล (รวมเงินเดือน เบิกจ่าย คนงานรายวัน)" },
  { code: "maintenance", label: "แจ้งซ่อมบำรุง" },
  { code: "chat", label: "แชทองค์กร" },
  { code: "company_files", label: "ไฟล์บริษัท" },
] as const;
const MODULE_CODES: string[] = MODULE_OPTIONS.map((m) => m.code);

/** ค่าที่ปรับจากหน้า /platform-settings ได้ · ไม่มีรหัสลับ (key/secret ยังอยู่ในไฟล์ env เท่านั้น) */
export interface SettingDef {
  key: string;
  label: string;
  type: "bool" | "number" | "text" | "string" | "taxid" | "modules";
  tor: string;
  advice: string;
  min?: number;
  max?: number; // number = ช่วงค่า · string = ความยาวสูงสุด
}

export const SETTING_DEFS: readonly SettingDef[] = [
  { key: "TOR_STRICT", label: "เปิดค่าตาม TOR ทั้งชุด", type: "bool", tor: "134, 136", advice: "เปิดตอนตรวจรับ แล้วค่อยปรับรายข้อด้านล่างตามการใช้งานจริง" },
  { key: "API_RATE_LIMIT_ENFORCE", label: "บล็อกเมื่อเกินจำนวนคำขอ", type: "bool", tor: "134", advice: "ดู log [rate-limit] ก่อนเปิด ทั้งออฟฟิศใช้ IP เดียวกันได้" },
  { key: "API_RATE_LIMIT_PER_SEC", label: "คำขอต่อวินาทีต่อ IP (0 = ปิด)", type: "number", tor: "134", advice: "TOR กำหนด 100 · ออฟฟิศใหญ่อาจต้อง 200–300", min: 0, max: 10000 },
  { key: "PLATFORM_SUPERADMIN_2FA", label: "บังคับยืนยันตัวตน 2 ชั้น (ผู้ดูแลสูงสุด)", type: "bool", tor: "136", advice: "ผูกแอป Authenticator และเก็บรหัสสำรองก่อนเปิด" },
  { key: "PLATFORM_SUPERADMIN_IDLE_MINUTES", label: "ผู้ดูแลสูงสุดว่างกี่นาทีให้ออกจากระบบ (0 = ปิด)", type: "number", tor: "135", advice: "TOR กำหนด 30", min: 0, max: 720 },
  { key: "I18N", label: "ปุ่มสลับภาษา ไทย/อังกฤษ", type: "bool", tor: "95", advice: "ตอนนี้แปลเมนูและหน้าเข้าสู่ระบบ ควรแปลให้ครบก่อนเปิดให้ลูกค้าต่างชาติ" },
  { key: "IMAGE_WEBP", label: "แปลงรูปเป็น WebP ก่อนเก็บ (ว่าง = เปิด)", type: "bool", tor: "14, 152", advice: "ปิดเฉพาะเมื่อมีระบบปลายทางที่เปิด WebP ไม่ได้" },
  { key: "CACHE_TTL_SECONDS", label: "อายุแคช Redis (วินาที, 0 = ปิด)", type: "number", tor: "13, 150", advice: "30–60 พอ · ยิ่งนาน ข้อมูลที่แก้แล้วยิ่งเห็นช้า", min: 0, max: 3600 },
  { key: "REQUESTS_SERVER_PAGE", label: "หน้าเบิกจ่ายส่งรายการจากเซิร์ฟเวอร์ทีละชุด", type: "bool", tor: "153", advice: "เปิดเมื่อใบเบิกหลายร้อยขึ้นไป · สลับแท็บจะรอโหลดแวบหนึ่ง" },
  { key: "FEED_WINDOW", label: "ฟีดรายงานโหลดเนื้อหาเฉพาะโพสต์ที่เลื่อนถึง", type: "bool", tor: "153", advice: "ลองเปิดตอนคนใช้น้อย แล้วดูตัวเลขยังไม่อ่านและการบันทึกรายงาน · ปิดได้ทันที" },
  { key: "FEED_FIRST_SCREEN", label: "หน้ารายงานส่งโพสต์ชุดแรกมากับหน้าเลย และใช้รูปย่อในฟีด", type: "bool", tor: "156", advice: "ลองเปิดแล้วเข้าห้องรายงานบนมือถือ กดรีเฟรชจะเห็นโพสต์ทันที · ลิงก์ที่ชี้โพสต์ยังเป็นโครงรอเดิม · ปิดได้ทันที" },
  { key: "QUEUE_BULL", label: "ส่งแจ้งเตือนผ่านคิว Bull", type: "bool", tor: "25–27, 81", advice: "ตั้ง REDIS_APPENDONLY=yes ใน deploy/.env ก่อน ไม่งั้นรีสตาร์ตแล้วงานค้างหาย" },
  { key: "LINE_FLEX", label: "ส่งแจ้งเตือน LINE เป็นการ์ดมีปุ่ม", type: "bool", tor: "19", advice: "ลองส่งหาตัวเองดูบนมือถือก่อนเปิด · ปุ่มขึ้นเมื่อตั้ง NEXT_PUBLIC_APP_ORIGIN เป็น https" },
  { key: "WEB_READS_VIA_API", label: "หน้าเว็บอ่านข้อมูลผ่าน API กลาง (ทยอยทำทีละโมดูล)", type: "bool", tor: "8, 63, 69", advice: "เปิดตอนตรวจรับ · ปิดไว้เร็วกว่าเมื่อทุกอย่างอยู่เครื่องเดียว · ตอนนี้ครอบบางหน้าของแจ้งซ่อม" },
  { key: "SEMANTIC_SEARCH", label: "ผู้ช่วย AI ค้นรายงานตามความหมาย", type: "bool", tor: "50, 51", advice: "มีค่า AI · เมื่อข้อมูลหลายหมื่นรายการควรย้ายไป pgvector" },
  { key: "BILLING_PRICE_PER_MONTH", label: "ค่าบริการต่อเดือน (บาท)", type: "number", tor: "21", advice: "ว่าง = ปิดหน้าค่าบริการ", min: 0, max: 1000000 },
  { key: "BILLING_YEARLY_DISCOUNT_PERCENT", label: "ส่วนลดเมื่อจ่ายรายปี (%)", type: "number", tor: "21", advice: "0 = ไม่มีส่วนลด · ใช้กับ 12 เดือนขึ้นไป · เว็บสากลนิยมให้ 15–20%", min: 0, max: 50 },
  { key: "BILLING_SELLER_NAME", label: "ชื่อนิติบุคคลผู้ออกใบเสร็จ", type: "string", tor: "21", advice: "ชื่อบริษัทที่เก็บเงินจริงตามหนังสือรับรอง (ไม่ใช่ชื่อผลิตภัณฑ์ SmartBoss) · ขึ้นในใบเสร็จ/ใบกำกับภาษี", max: 200 },
  { key: "BILLING_SELLER_ADDRESS", label: "ที่อยู่ผู้ออกใบเสร็จ", type: "string", tor: "21", advice: "ตามที่จดทะเบียน", max: 400 },
  { key: "BILLING_SELLER_TAX_ID", label: "เลขประจำตัวผู้เสียภาษี (13 หลัก)", type: "taxid", tor: "21", advice: "ของนิติบุคคลที่เก็บเงิน" },
  { key: "BILLING_SELLER_BRANCH", label: "สถานประกอบการ", type: "string", tor: "21", advice: "เว้นว่าง = สำนักงานใหญ่ · สาขาใส่เช่น สาขาที่ 00001", max: 60 },
  { key: "BILLING_SELLER_PHONE", label: "เบอร์โทรผู้ออกใบเสร็จ", type: "string", tor: "21", advice: "ไม่บังคับ", max: 40 },
  { key: "BILLING_PRODUCT_NAME", label: "ชื่อผลิตภัณฑ์ในใบเสร็จ", type: "string", tor: "21", advice: "เว้นว่าง = SmartBoss · ขึ้นเป็น \"ค่าบริการระบบ …\" และในหน้าชำระเงิน", max: 60 },
  { key: "BILLING_RECEIPT_PREFIX", label: "ตัวอักษรนำหน้าเลขที่ใบเสร็จ", type: "string", tor: "21", advice: "เว้นว่าง = RC (ผลเป็น RC2026-000001) · เปลี่ยนกลางปีเลขจะเริ่ม 000001 ของตัวอักษรชุดใหม่", max: 10 },
  { key: "BILLING_VAT_PERCENT", label: "อัตราภาษีมูลค่าเพิ่ม (%)", type: "number", tor: "21", advice: "0 = ยังไม่จด VAT (ออกใบเสร็จรับเงินธรรมดา) · จดแล้วใส่ 7 ตามอัตราที่กรมสรรพากรประกาศ — ตรวจอัตราปัจจุบันกับฝ่ายบัญชี", min: 0, max: 15 },
  { key: "BILLING_PRICE_INCLUDES_VAT", label: "ราคาที่ตั้งไว้รวม VAT แล้ว", type: "bool", tor: "21", advice: "ไม่ตั้ง/เปิด = ลูกค้าจ่ายเท่าราคาที่เห็น (แยก VAT ในใบ) · ปิด = บวก VAT เพิ่มตอนชำระ" },
  { key: "TRIAL_MODULES", label: "โมดูลที่ใช้ได้ช่วงทดลองฟรี 30 วัน", type: "modules", tor: "21", advice: "ติ๊กโมดูลที่เปิดให้ทดลอง ที่เหลือลูกค้าเห็นแต่ล็อกไว้ ปลดล็อกเมื่อจ่ายค่าบริการ · ติ๊กครบทุกข้อ = ทดลองได้ทุกโมดูล (เหมือนเดิม) · มีผลเมื่อเปิด \"บังคับค่าบริการ\" ด้านล่าง" },
  { key: "BILLING_ENFORCE", label: "บังคับค่าบริการ (ล็อกเมื่อหมดทดลอง)", type: "bool", tor: "21", advice: "เปิด = บริษัทที่สมัครเองหมดทดลองแล้วไม่จ่ายจะเข้าได้แค่หน้าค่าบริการ และช่วงทดลองใช้ได้เฉพาะโมดูลที่ติ๊กไว้ · ต้องตั้งราคาและช่องทางรับเงินก่อน ไม่งั้นไม่ทำงาน · บริษัทที่ทีมเราเปิดให้ไม่ถูกล็อก" },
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
  if (def.type === "modules") {
    // "-" = ไม่เปิดเลย · ติ๊กครบทุกข้อ/ไม่ได้ตั้ง = ทุกโมดูล (null)
    if (v === "-") return "-";
    const valid = new Set(MODULE_CODES);
    const picked = [...new Set(v.split(",").map((x) => x.trim()).filter((x) => valid.has(x)))];
    return picked.length === 0 ? undefined : picked.length === MODULE_CODES.length ? null : picked.join(",");
  }
  if (def.type === "string") return v.slice(0, def.max ?? 300);
  const t = v.replace(/[\s-]/g, "");
  if (def.type === "taxid") return /^\d{13}$/.test(t) ? t : undefined;
  return /^(0\d{9}|\d{13}|\d{15})$/.test(t) ? t : undefined;
}
