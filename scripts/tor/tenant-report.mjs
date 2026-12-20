#!/usr/bin/env node
// ตรวจทุกตารางว่าแยกข้อมูลรายบริษัทอย่างไร — TOR แถว 7
//   node --env-file=.env scripts/tor/tenant-report.mjs [ไฟล์ผลลัพธ์]
// อ่านโครงสร้างตารางอย่างเดียว (information_schema / pg_catalog) ไม่อ่านข้อมูล
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const require = createRequire(new URL("../../packages/database/package.json", import.meta.url));
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

// ตารางกลางที่ไม่มีรหัสบริษัทโดยตั้งใจ — ตารางใหม่ที่ไม่อยู่ในนี้จะทำให้สคริปต์ล้ม ต้องมาอธิบายก่อน
const EXPECTED_GLOBAL = {
  "core.organizations": "ตัวบริษัทเอง",
  "core.platform_settings": "ค่าตั้งของผู้ให้บริการระบบ ไม่ใช่ข้อมูลของบริษัทใด",
  "workforce.tenants": "ตัวบริษัทเองฝั่งระบบบุคคล",
  "core.modules": "รายชื่อโมดูลของแพลตฟอร์ม ใช้ร่วมทุกบริษัท",
  "core.permissions": "รายชื่อสิทธิ์ของแพลตฟอร์ม ใช้ร่วมทุกบริษัท",
  "core.email_codes": "รหัสยืนยันอีเมลตอนสมัคร ยังไม่มีบริษัท",
  "core.user_emoji_recent": "ค่าของผู้ใช้รายคน (ผู้ใช้สังกัดบริษัทเดียว)",
  "core.user_tour_progress": "ค่าของผู้ใช้รายคน (ผู้ใช้สังกัดบริษัทเดียว)",
  "workforce.schema_migrations": "ประวัติเวอร์ชันฐานข้อมูล ไม่มีข้อมูลบริษัท",
};

const rows = await prisma.$queryRawUnsafe(`
  SELECT n.nspname AS schema, c.relname AS name, c.relrowsecurity AS rls,
    EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND NOT a.attisdropped AND a.attname IN ('org_id','tenant_id')) AS own,
    COALESCE((SELECT array_agg(DISTINCT fn.nspname || '.' || fc.relname) FROM pg_constraint k
      JOIN pg_class fc ON fc.oid = k.confrelid JOIN pg_namespace fn ON fn.oid = fc.relnamespace
      WHERE k.conrelid = c.oid AND k.contype = 'f' AND k.confrelid <> c.oid), '{}') AS parents
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r','p') AND NOT c.relispartition
    AND n.nspname NOT IN ('pg_catalog','information_schema','public') AND n.nspname NOT LIKE 'pg\\_%'
  ORDER BY 1, 2`);
await prisma.$disconnect();

const tables = new Map(rows.map((r) => [`${r.schema}.${r.name}`, r]));
// ตารางลูก = ไม่มีคอลัมน์เอง แต่ชี้ (ต่อกันกี่ชั้นก็ได้) ไปหาตารางที่มี
const via = (key, seen = new Set()) => {
  const t = tables.get(key);
  if (!t || seen.has(key)) return null;
  seen.add(key);
  for (const p of t.parents) {
    if (p === "core.organizations" || tables.get(p)?.own) return p;
    const up = via(p, seen);
    if (up) return `${p} → ${up}`;
  }
  return null;
};
const groups = { own: [], parent: [], none: [] };
for (const [key, t] of tables) {
  if (t.own) groups.own.push({ key, t });
  else {
    const path = via(key);
    (path ? groups.parent : groups.none).push({ key, t, path });
  }
}
const rls = groups.own.filter((x) => x.t.rls).length;
const out = [
  "# รายงานการแยกข้อมูลรายบริษัท (TOR แถว 7)",
  "",
  `สร้างจากโครงสร้างฐานข้อมูลจริงด้วย \`scripts/tor/tenant-report.mjs\` เมื่อ ${new Date().toISOString().slice(0, 10)}`,
  "",
  "| กลุ่ม | จำนวนตาราง |",
  "|---|---|",
  `| มีรหัสบริษัทในตาราง (org_id / tenant_id) | ${groups.own.length} (ในนี้เปิด Row Level Security ${rls}) |`,
  `| ไม่มีเอง แต่ผูกกับตารางที่มีผ่าน foreign key | ${groups.parent.length} |`,
  `| ไม่มีทั้งสองอย่าง | ${groups.none.length} |`,
  `| รวม | ${tables.size} |`,
  "",
  "## ตารางที่ไม่มีรหัสบริษัทและไม่ผูกกับตารางที่มี",
  "",
  "| ตาราง | เหตุผล |",
  "|---|---|",
  ...groups.none.map((x) => `| \`${x.key}\` | ${EXPECTED_GLOBAL[x.key] ?? "**ยังไม่ได้อธิบาย**"} |`),
  "",
  "## ตารางที่แยกผ่านตารางแม่",
  "การผูกด้วย foreign key ไม่ได้กรองข้อมูลให้เอง โค้ดต้องกรองผ่านตารางแม่ทุกครั้ง",
  "",
  "| ตาราง | ผ่าน |",
  "|---|---|",
  ...groups.parent.map((x) => `| \`${x.key}\` | ${x.path} |`),
  "",
  "## ตารางที่มีรหัสบริษัทเอง",
  "",
  "| ตาราง | Row Level Security |",
  "|---|---|",
  ...groups.own.map((x) => `| \`${x.key}\` | ${x.t.rls ? "เปิด" : "ไม่เปิด (กรองในแอป)"} |`),
  "",
].join("\n");
writeFileSync(process.argv[2] ?? "docs/tor-tenant-isolation.md", out);
console.log(`ตารางทั้งหมด ${tables.size} · มีเอง ${groups.own.length} (RLS ${rls}) · ผ่านแม่ ${groups.parent.length} · ไม่มี ${groups.none.length}`);
const unexplained = groups.none.filter((x) => !EXPECTED_GLOBAL[x.key]).map((x) => x.key);
if (unexplained.length) {
  console.error(`ตารางที่ยังไม่ได้อธิบาย: ${unexplained.join(", ")}`);
  process.exit(1);
}
