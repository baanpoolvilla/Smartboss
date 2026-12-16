/**
 * Permission codes ของโมดูล Google Ads — ต้องตรงกับ ADS_PERMS ใน
 * packages/database/defaults.ts
 *
 * รายงาน + AI วิเคราะห์ทำใน Smartboss · คำขอปรับ Google Ads มาจาก n8n (เมื่อเชื่อมต่อแล้ว)
 */
export const ADS_PERMS = {
  /** แดชบอร์ด · ดูคำขอปรับ (คนอนุมัติ = สมาชิกกลุ่มแชท 🤖 Ads Agent ไม่ใช่ permission) */
  access: "ads.access",
  /** เกณฑ์ KPI และกฎการวิเคราะห์ — ผู้ดูแลระบบ + หัวหน้าการตลาด */
  settingManage: "ads.setting.manage",
  /** การเชื่อมต่อ n8n — ออก token · ตั้ง webhook · นโยบายคำขอปรับ · เป็นแอดมินกลุ่ม Ads Agent ตอนสร้างกลุ่ม */
  admin: "ads.admin",
} as const;

export const ALL_ADS_PERMS: string[] = Object.values(ADS_PERMS);

export const ADS_PERM_LABELS: Record<string, string> = {
  [ADS_PERMS.access]: "ดูรายงาน Google Ads ใช้ AI วิเคราะห์ และดูคำขอปรับ",
  [ADS_PERMS.settingManage]: "แก้เกณฑ์ KPI กฎการวิเคราะห์ และเป้าหมายธุรกิจ",
  [ADS_PERMS.admin]: "ตั้งค่าการเชื่อมต่อ Google Ads API / n8n และสั่งซิงค์",
};
