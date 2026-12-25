// ตรวจว่าหน้าเว็บไหนยังอ่านฐานข้อมูลตรง (TOR แถว 8, 63, 69)   node scripts/data-api/check.mjs
// ไล่ทุก .tsx ฝั่งเซิร์ฟเวอร์ใต้ app/ components/ modules/ แล้วตาม import ไปดูว่าไฟล์ปลายทางแตะฐานข้อมูลไหม
// เหลือ 0 = ฝั่งหน้าเว็บอ่านผ่าน API กลางทั้งหมด · การบันทึก (server action) ไม่นับ
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../apps/web");
// ฟังก์ชันคำนวณ/จัดรูปแบบล้วน — อยู่ในไฟล์ที่แตะฐานข้อมูล แต่ตัวมันเองไม่แตะ (ตรวจแล้วว่าไม่เป็น async)
// เพิ่มชื่อที่นี่ได้เฉพาะฟังก์ชันที่ไม่อ่านฐานข้อมูลเท่านั้น
const PURE = new Set(
  `agentOnline bangkokDay bangkokToday beneficiaryLabel borrowOwedOf botChannelId canAssignAnyRole canDecide canManageOutings canSee canSeePay canSetOtAmount
categoryLabel commentImages commissionForUser currentPayPeriod currentThaiMonth displayCategory eventDay expenseHasSource filterChangeLog gradeColor gradeOf
groupBy hideBaht ipAllowed isOpen isReversalEvent isSyncing isUnlinkedOt isUnlinkedPerson kindTotals maskRequest needsOtAmount orgQuotaBytes outingNameOn
overrideDaysFor ownSalaryLocked payPeriodRange payableByHolder personKeyOf pettyAccess resolveAttendanceRange resolveDayOffDays returnStatusMeta statusOf
monthNumbers openNumbers payQueueItems seesAllRequests toListRow
summarize toGB twoFactorRequiredFor unlinkedBorrowLeft withoutSupersededLateReports`.split(/\s+/),
);
const directive = /^(\s|\/\/.*\n|\/\*[\s\S]*?\*\/)*["']use (client|server)["']/;
const read = (p) => readFileSync(p, "utf8");
const resolve = (from, spec) => {
  const base = spec.startsWith("@/") ? path.join(web, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
  return base && ([".ts", ".tsx", "/index.ts", "/index.tsx"].map((e) => base + e).find((p) => existsSync(p)) ?? null);
};
const imports = (src) => [...src.matchAll(/^import\s+(type\s+)?([^;]*?)\s+from\s+"([^"]+)";/gms)].filter((m) => !m[1]).map((m) => ({ clause: m[2], spec: m[3] }));
// ทางที่ถูกต้อง: ผ่าน API กลาง
const viaApi = (file) => /[\\/]lib[\\/]data-api[\\/](read|call|remote)\.ts$/.test(file);

const memo = new Map();
function touchesDb(file, seen = new Set()) {
  if (memo.has(file)) return memo.get(file);
  if (seen.has(file) || viaApi(file)) return false;
  seen.add(file);
  const src = read(file);
  if (directive.test(src)) return false;
  const hit = /\bprisma\.\w|with\w*Tenant\(/.test(src) || imports(src).some(({ spec }) => { const t = resolve(file, spec); return t && touchesDb(t, seen); });
  if (hit) memo.set(file, true);
  return hit;
}

const hits = [];
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) {
      if (!["node_modules", "api"].includes(f) && !f.startsWith(".next")) walk(p);
      continue;
    }
    if (!f.endsWith(".tsx") || f.endsWith(".test.tsx")) continue;
    const src = read(p);
    if (directive.test(src)) continue;
    const bad = /\bprisma\.\w/.test(src) ? ["prisma"] : [];
    for (const { clause, spec } of imports(src)) {
      const t = resolve(p, spec);
      if (!t || !t.endsWith(".ts") || viaApi(t) || !touchesDb(t)) continue;
      const names = clause.replace(/[{}]/g, "").split(",").map((x) => x.trim()).filter((x) => x && !x.startsWith("type ")).map((x) => x.split(/\s+as\s+/).pop());
      bad.push(...names.filter((n) => !PURE.has(n) && new RegExp(`\\b${n}\\(`).test(src)));
    }
    if (bad.length) hits.push(`${path.relative(web, p).replace(/\\/g, "/")}: ${bad.join(" ")}`);
  }
};
for (const d of ["app", "components", "modules"]) walk(path.join(web, d));
console.log(`หน้า/เลย์เอาต์/ชิ้นส่วนที่ยังอ่านชั้นข้อมูลตรง: ${hits.length}`);
for (const h of hits) console.log(` - ${h}`);
process.exit(hits.length ? 1 : 0);
