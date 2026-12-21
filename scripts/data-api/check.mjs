// ตรวจว่าหน้าเว็บไหนยังอ่านฐานข้อมูลตรง (TOR แถว 8, 63, 69)   node scripts/data-api/check.mjs [--list]
// นับ page.tsx / layout.tsx ใต้ app/ ที่ import ชั้นข้อมูล หรือเรียก Prisma — เหลือ 0 = ฝั่งหน้าเว็บเสร็จ
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../apps/web");
const DATA = [
  /from "@smartboss\/database"/, /with\w*Tenant\b/, /\/lib\/db"/, /\/lib\/data"/, /modules\/[\w-]+\/data\//, /modules\/[\w-]+\/lib\/db\//,
  /\/lib\/(performance|score-period-config|cache)"/, /@\/lib\/[\w-]*store[\w-]*"/, /\bprisma\./,
];
const OK = [/lib\/data-api\/read/]; // ไปทางเดียวกัน = ผ่าน readData
const hits = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = path.join(d, f);
    if (statSync(p).isDirectory()) { if (f !== "node_modules" && f !== ".next") walk(p); continue; }
    if (!/^(page|layout)\.tsx$/.test(f)) continue;
    const s = readFileSync(p, "utf8");
    const bad = DATA.filter((r) => r.test(s)).map(String);
    if (bad.length) hits.push({ file: path.relative(web, p).replace(/\\/g, "/"), bad, viaApi: OK.some((r) => r.test(s)) });
  }
};
walk(path.join(web, "app"));
const direct = hits;
console.log(`หน้า/เลย์เอาต์ที่ยังอ่านชั้นข้อมูลตรง: ${direct.length}`);
if (process.argv.includes("--list") || direct.length) for (const h of direct) console.log(` ${h.viaApi ? "~" : "-"} ${h.file}  ${h.bad.length} จุด`);
process.exit(direct.length ? 1 : 0);
