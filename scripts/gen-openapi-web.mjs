// สร้างเอกสาร OpenAPI ของ API ฝั่งเว็บจากไฟล์ route จริง — TOR แถว 33
//   node scripts/gen-openapi-web.mjs        → docs/api/web-openapi.json
//   node scripts/gen-openapi-web.mjs --check  ล้มถ้าไฟล์ที่เก็บไว้ไม่ตรงกับ route ปัจจุบัน
// ได้: เส้นทาง เมธอด พารามิเตอร์ใน path วิธียืนยันตัวตน และคำอธิบายจากคอมเมนต์ · ยังไม่มี schema ของ body/response
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = path.join(root, "apps/web/app/api");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : /^route\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [],
  );

const commentBefore = (src, index) => {
  const m = src.slice(0, index).match(/(?:\/\*\*?((?:(?!\*\/)[\s\S])*)\*\/|((?:^[ \t]*\/\/.*\r?\n)+))\s*$/m);
  if (!m) return "";
  return (m[1] ?? m[2]).replace(/^[ \t]*(\*|\/\/)[ \t]?/gm, "").trim();
};

const paths = {};
for (const file of walk(apiDir).sort()) {
  const src = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const segs = path.relative(apiDir, path.dirname(file)).split(path.sep).filter((s) => s && !s.startsWith("("));
  const params = [];
  const route = "/api/" + segs.map((s) => s.replace(/^\[(?:\.\.\.)?(.+?)\]$/, (_, n) => (params.push(n), `{${n}}`))).join("/");
  const group = segs[0] ?? "root";
  const security = route.startsWith("/api/cron/") ? [{ cronSecret: [] }]
    : route.startsWith("/api/agent/") ? [{ agentToken: [] }]
    : route.startsWith("/api/auth/") || route.startsWith("/api/webhooks/") ? []
    : [{ sessionCookie: [] }];
  for (const method of METHODS) {
    const m = src.match(new RegExp(`export\\s+(?:(?:async\\s+)?function\\s+${method}\\b|const\\s+${method}\\b|\\{[^}]*\\b${method}\\b[^}]*\\})`));
    if (!m) continue;
    const doc = commentBefore(src, m.index);
    (paths[route] ??= {})[method.toLowerCase()] = {
      tags: [group],
      summary: doc.split("\n")[0] || `${method} ${route}`,
      ...(doc ? { description: doc } : {}),
      "x-source": path.relative(root, file).split(path.sep).join("/"),
      security,
      ...(params.length ? { parameters: params.map((name) => ({ name, in: "path", required: true, schema: { type: "string" } })) } : {}),
      responses: { 200: { description: "สำเร็จ" }, ...(security.length ? { 401: { description: "ไม่ได้รับอนุญาต" } } : {}), 429: { description: "คำขอถี่เกินไป (เมื่อเปิดบังคับ)" } },
    };
  }
}

const spec = {
  openapi: "3.1.0",
  info: { title: "SmartBoss Web API", version: "1.0.0" },
  components: {
    securitySchemes: {
      sessionCookie: { type: "apiKey", in: "cookie", name: "sb_access" },
      cronSecret: { type: "http", scheme: "bearer" },
      agentToken: { type: "http", scheme: "bearer" },
    },
  },
  paths,
};
const out = path.join(root, "docs/api/web-openapi.json");
const text = JSON.stringify(spec, null, 2) + "\n";
if (process.argv.includes("--check")) {
  if (readFileSync(out, "utf8").replace(/\r\n/g, "\n") !== text) {
    console.error("web-openapi.json ไม่ตรงกับ route — รัน node scripts/gen-openapi-web.mjs");
    process.exit(1);
  }
} else {
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, text);
}
console.log(`${Object.keys(paths).length} paths, ${Object.values(paths).reduce((n, p) => n + Object.keys(p).length, 0)} operations`);
