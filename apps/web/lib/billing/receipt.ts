import { billingAmount } from "./rules";

/**
 * ใบเสร็จรับเงิน / ใบกำกับภาษีค่าบริการ (TOR แถว 21) — ฟังก์ชันล้วน ทดสอบได้
 * ผู้ขาย = นิติบุคคลที่เก็บเงินจริง (ไม่ใช่ชื่อผลิตภัณฑ์) ตั้งที่หน้าตั้งค่าแพลตฟอร์ม
 * ⚠ แบบฟอร์มและข้อความตามมาตรา 86/4 ให้ฝ่ายบัญชี/ที่ปรึกษาภาษีของผู้ขายยืนยันก่อนใช้จริง
 */
type Env = Record<string, string | undefined>;

export interface SellerInfo {
  name: string;
  address: string;
  taxId: string;
  branch: string;
  phone: string;
  /** ชื่อรายการที่ขึ้นในใบ เช่น "SmartBoss" */
  productName: string;
  prefix: string;
}

export function sellerInfo(env: Env = process.env): SellerInfo {
  const t = (k: string) => env[k]?.trim() ?? "";
  return {
    name: t("BILLING_SELLER_NAME"),
    address: t("BILLING_SELLER_ADDRESS"),
    taxId: t("BILLING_SELLER_TAX_ID").replace(/\D/g, ""),
    branch: t("BILLING_SELLER_BRANCH") || "สำนักงานใหญ่",
    phone: t("BILLING_SELLER_PHONE"),
    productName: t("BILLING_PRODUCT_NAME") || "SmartBoss",
    prefix: (t("BILLING_RECEIPT_PREFIX") || "RC").replace(/[^A-Za-z0-9-]/g, "").slice(0, 10) || "RC",
  };
}

export interface VatSettings {
  /** 0 = ไม่จดทะเบียน VAT (ออกใบเสร็จธรรมดา) */
  percent: number;
  /** true = ราคาที่ตั้งไว้รวม VAT แล้ว (ลูกค้าจ่ายเท่าราคา) · false = บวก VAT เพิ่มตอนชำระ */
  includesVat: boolean;
}

export function vatSettings(env: Env = process.env): VatSettings {
  const n = Number(env.BILLING_VAT_PERCENT);
  return { percent: Number.isFinite(n) && n > 0 && n <= 15 ? n : 0, includesVat: env.BILLING_PRICE_INCLUDES_VAT !== "0" };
}

/** ข้อมูลผู้ขายที่ยังขาด (ภาษาคน) — ว่าง = พร้อมออกเอกสาร */
export function sellerMissing(s: SellerInfo): string[] {
  const out: string[] = [];
  if (!s.name) out.push("ชื่อนิติบุคคลผู้ขาย");
  if (!s.address) out.push("ที่อยู่");
  if (s.taxId.length !== 13) out.push("เลขประจำตัวผู้เสียภาษี 13 หลัก");
  return out;
}

/** ยอดที่ลูกค้าต้องจ่ายจริง (บาท) — ทุกที่ที่เรียกเก็บเงิน (QR สลิป บัตร) ใช้ตัวนี้ตัวเดียว */
export function payableTotal(pricePerMonth: number, months: number, discountPercent: number, vat: VatSettings): number {
  const base = billingAmount(pricePerMonth, months, discountPercent);
  return vat.percent > 0 && !vat.includesVat ? Math.round(base * (100 + vat.percent)) / 100 : base;
}

/** แยก VAT ออกจากยอดรวม (ยอดรวมรวม VAT แล้วเสมอ) */
export function splitVat(total: number, percent: number): { subtotal: number; vat: number; total: number } {
  if (percent <= 0) return { subtotal: total, vat: 0, total };
  const vat = Math.round((total * percent) / (100 + percent) * 100) / 100;
  return { subtotal: Math.round((total - vat) * 100) / 100, vat, total };
}

export interface BuyerProfile {
  name: string;
  /** บริษัทไทย = 13 หลัก · ต่างประเทศ = Tax ID / VAT ID ของประเทศนั้น (อิสระ) */
  taxId: string;
  branch: string;
  address: string;
  /** ระบุเฉพาะผู้ซื้อต่างประเทศ (เว้น = ไทย) */
  country?: string;
}

const THAI_COUNTRY = /^(ไทย|ประเทศไทย|thailand|th)?$/i;

export function normalizeBuyerProfile(raw: Record<string, unknown>): { ok: true; value: BuyerProfile } | { ok: false; error: string } {
  const t = (k: string, max: number) => String(raw[k] ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const name = t("name", 200);
  const country = t("country", 60);
  const foreign = !THAI_COUNTRY.test(country);
  // ไทย: ตัวเลข 13 หลัก · ต่างประเทศ: รับตัวอักษร/ตัวเลข/ขีด/จุด/เว้นวรรค (เช่น GB123456789, 12-3456789)
  const taxId = foreign ? String(raw.taxId ?? "").replace(/[^A-Za-z0-9 .\-/]/g, "").trim().slice(0, 40) : String(raw.taxId ?? "").replace(/\D/g, "");
  const address = t("address", 400);
  if (!name) return { ok: false, error: "กรอกชื่อบริษัท/ชื่อผู้ซื้อ" };
  if (!foreign && taxId && taxId.length !== 13) return { ok: false, error: "เลขประจำตัวผู้เสียภาษีต้องมี 13 หลัก" };
  if (!address) return { ok: false, error: "กรอกที่อยู่" };
  return { ok: true, value: { name, taxId, branch: foreign ? t("branch", 60) : t("branch", 60) || "สำนักงานใหญ่", address, ...(foreign ? { country } : {}) } };
}

/** เลขที่ใบ: <prefix><ปี ค.ศ.>-<ลำดับ 6 หลัก> ต่อจากเลขล่าสุดของปีนั้น · ขึ้นปีใหม่เริ่ม 000001 */
export function nextReceiptNo(prefix: string, year: number, lastOfYear: string | null): string {
  const m = lastOfYear ? /-(\d+)$/.exec(lastOfYear) : null;
  return `${prefix}${year}-${String((m ? Number(m[1]) : 0) + 1).padStart(6, "0")}`;
}

export interface ReceiptData {
  no: string;
  issuedAt: string;
  seller: SellerInfo;
  buyer: BuyerProfile | null;
  buyerOrgName: string;
  itemName: string;
  months: number;
  from: string;
  to: string;
  discountPercent: number;
  vatPercent: number;
  subtotal: number;
  vat: number;
  total: number;
  via: "gateway" | "transfer";
}

export function buildReceipt(a: {
  no: string;
  issuedAt: Date;
  seller: SellerInfo;
  buyer: BuyerProfile | null;
  buyerOrgName: string;
  months: number;
  from: Date;
  to: Date;
  total: number;
  discountPercent: number;
  vatPercent: number;
  via: string | null;
}): ReceiptData {
  const parts = splitVat(a.total, a.vatPercent);
  return {
    no: a.no,
    issuedAt: a.issuedAt.toISOString(),
    seller: a.seller,
    buyer: a.buyer,
    buyerOrgName: a.buyerOrgName,
    itemName: `ค่าบริการระบบ ${a.seller.productName}`,
    months: a.months,
    from: a.from.toISOString(),
    to: a.to.toISOString(),
    discountPercent: a.months >= 12 ? a.discountPercent : 0,
    vatPercent: a.vatPercent,
    ...parts,
    via: a.via === "gateway" ? "gateway" : "transfer",
  };
}
