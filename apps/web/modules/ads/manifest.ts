import type { ModuleManifest } from "@/module-registry";

import { ADS_BASE, ADS_CODE } from "./constants";
import { ADS_PERMS, ALL_ADS_PERMS } from "./permissions";

/**
 * โมดูล Google Ads — ดึงข้อมูลจาก Google Ads มาเอง คิด KPI (Rule Engine) และให้ AI ในระบบวิเคราะห์
 * ส่วนคำขอปรับ + แชท "🤖 Ads Agent" + API /api/agent/ads/* เตรียมไว้ให้ n8n มาต่อภายหลัง
 *
 * ปิดใช้งานทุกบริษัทโดยดีฟอลต์ (ไม่อยู่ใน ENABLED_MODULES) เปิดที่ /admin/modules
 */
export const adsManifest: ModuleManifest = {
  id: ADS_CODE,
  name: "Google Ads",
  color: "#1A73E8",
  colorBg: "#EEF4FE",
  basePath: ADS_BASE,
  icon: "Megaphone",
  menus: [
    { label: "แดชบอร์ด", path: ADS_BASE, permission: ADS_PERMS.access, icon: "LayoutDashboard" },
    { label: "AI วิเคราะห์ผลโฆษณา", shortLabel: "AI", path: `${ADS_BASE}/analysis`, permission: ADS_PERMS.access, icon: "Sparkles" },
    { label: "คำขอปรับ", path: `${ADS_BASE}/proposals`, permission: ADS_PERMS.access, icon: "ClipboardCheck" },
    { label: "เกณฑ์ KPI และกฎ", shortLabel: "KPI", path: `${ADS_BASE}/settings/benchmarks`, permission: ADS_PERMS.settingManage, icon: "SlidersHorizontal" },
    { label: "การเชื่อมต่อ", shortLabel: "เชื่อมต่อ", path: `${ADS_BASE}/settings/connection`, permission: ADS_PERMS.admin, icon: "PlugZap" },
  ],
  permissions: ALL_ADS_PERMS,
};
