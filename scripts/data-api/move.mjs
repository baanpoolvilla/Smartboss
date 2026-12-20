// ย้ายส่วนดึงข้อมูลของหน้าเว็บไปเป็น loader หลัง API กลาง (TOR แถว 8, 63, 69)
//   node scripts/data-api/move.mjs <ไฟล์หน้า> <ชื่อ loader> <ชื่อฟังก์ชัน> [พารามิเตอร์ที่ loader ต้องใช้ คั่นด้วย ,]
// ย้ายคำสั่งตั้งแต่หลัง `const session = await requireOrg()` ถึงก่อน return ไปไว้ใน modules/maintenance/data/page-loaders.ts
// คำสั่งที่ใช้ headers()/ceoTitle() คงไว้ในหน้า · redirect/notFound เปลี่ยนเป็นค่าที่คืนให้หน้าจัดการ
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../apps/web");
const ts = createRequire(path.join(web, "package.json"))("typescript");
const [file, loaderName, fnName, paramList = ""] = process.argv.slice(2);
const params = paramList.split(",").filter(Boolean);
const pagePath = path.join(web, file);
const loaderPath = path.join(web, "modules/maintenance/data/page-loaders.ts");
const raw = readFileSync(pagePath, "utf8");
const crlf = raw.includes("\r\n");
const src = raw.replace(/\r\n/g, "\n");
const source = ts.createSourceFile(pagePath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const page = source.statements.find((s) => ts.isFunctionDeclaration(s) && s.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword));
const body = page.body.statements;
const text = (n) => src.slice(n.getFullStart(), n.end);
const start = body.findIndex((s) => /const session = await requireOrg\(\)/.test(s.getText()));
const end = body.findIndex((s, i) => i > start && ts.isReturnStatement(s));
if (start < 0 || end < 0) throw new Error("หาช่วงย้ายไม่พบ");
if (body.slice(start + 1, end).some((s) => /return\s*\(?\s*</.test(s.getText()))) throw new Error("มี return หน้าจอกลางทาง ต้องย้ายด้วยมือ");
const keep = [];
const moved = [];
// คงไว้ในหน้า: ของที่ต้องใช้คำขอของเบราว์เซอร์ · JSX และฟังก์ชัน (ส่งผ่าน API ไม่ได้) · และคำสั่งที่พึ่งของเหล่านั้น
const hasJsx = (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n) || !!ts.forEachChild(n, (c) => hasJsx(c) || undefined);
const isFn = (s) => ts.isVariableStatement(s) && s.declarationList.declarations.some((d) => d.initializer && ts.isArrowFunction(d.initializer));
const extraKeep = (process.env.KEEP || "").split(",").filter(Boolean);
const keptNames = [];
for (const s of body.slice(start + 1, end)) {
  const own = ts.isVariableStatement(s) ? s.declarationList.declarations.map((d) => d.name.getText()) : [];
  const stay = /\bheaders\(\)|await ceoTitle\(\)|await searchParams|await params\b/.test(s.getText()) || hasJsx(s) || isFn(s) ||
    own.some((n) => extraKeep.includes(n)) || keptNames.some((n) => new RegExp(`(?<![.\\w])${n}\\b(?!:)`).test(s.getText()));
  (stay ? keep : moved).push(s);
  if (stay) keptNames.push(...own.filter((n) => /^\w+$/.test(n)));
}

const names = (node, out = []) => {
  if (ts.isIdentifier(node)) out.push(node.text);
  else if (ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node)) node.elements.forEach((e) => ts.isOmittedExpression(e) || names(e.name, out));
  return out;
};
const declared = [...moved.filter(ts.isVariableStatement).flatMap((s) => s.declarationList.declarations.flatMap((d) => names(d.name)))];

const used = new Set();
const visit = (n) => {
  if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isJsxAttribute(n.parent) && n.parent.name === n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n)) used.add(n.text);
  ts.forEachChild(n, visit);
};
[...keep, ...body.slice(end)].forEach(visit);
const returned = declared.filter((n) => used.has(n));

// โค้ดใน loader
let block = moved.map(text).join("");
block = block.replace(/\bredirect\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\);/g, "return { redirect: $1 };").replace(/\bnotFound\(\);/g, "return { notFound: true as const };");
const needs = (re) => re.test(block);
let preamble = "";
for (const p of params) preamble += `  const ${p} = params.${p}${needs(new RegExp(`\\b${p}\\b`)) ? "" : ""};\n`;
if (needs(/\bceo\b/) && !/const ceo =/.test(block)) preamble += "  const ceo = await ceoTitle(session.orgId);\n";
const loader = `async function ${fnName}(session: OrgSession, params: Params) {\n${preamble}${block.replace(/^\n+/, "")}\n  return { ${returned.join(", ")} };\n}\n`;

// หน้าเว็บ
const hasRedirect = /return \{ redirect:/.test(loader);
const hasNotFound = /notFound: true/.test(loader);
const call = `  const data = await readData("${loaderName}", { ${params.join(", ")} });\n` +
  (hasRedirect ? `  if ("redirect" in data) redirect(data.redirect as string);\n` : "") +
  (hasNotFound ? `  if ("notFound" in data) notFound();\n` : "") +
  `  const { ${returned.join(", ")} } = data as Exclude<typeof data, { redirect: unknown } | { notFound: unknown }>;\n`;
const needsSession = [...keep, ...body.slice(end)].some((n) => /(?<![.\w])session\b/.test(n.getText()));
let out = src.slice(0, body[start].getFullStart()) + "\n" + (needsSession ? "  const session = await requireOrg();\n" : "") + call + keep.map(text).join("") + src.slice(body[end].getFullStart());
out = out.replace(/(import [^\n]*from "next\/navigation";\n)/, `$1import { readData } from "@/lib/data-api/read";\n`);

// import ของ loader: เอาจากหน้าเดิมเฉพาะชื่อที่ loader ใช้
const imports = source.statements.filter(ts.isImportDeclaration);
let loaderFile = readFileSync(loaderPath, "utf8").replace(/\r\n/g, "\n");
const already = new Set([...loaderFile.matchAll(/import \{([^}]*)\}/g)].flatMap((m) => m[1].split(",").map((x) => x.trim().replace(/^type /, "").split(" as ").pop())));
const extra = [];
for (const imp of imports) {
  const named = imp.importClause?.namedBindings;
  if (/^"\./.test(imp.moduleSpecifier.getText())) continue;
  if (!named || !ts.isNamedImports(named)) continue;
  const want = named.elements.filter((e) => new RegExp(`\\b${e.name.text}\\b`).test(loader) && !already.has(e.name.text));
  if (want.length) extra.push(`import { ${want.map((e) => e.getText()).join(", ")} } from ${imp.moduleSpecifier.getText()};`);
}
if (/ceoTitle\(/.test(loader) && !already.has("ceoTitle") && !extra.some((e) => e.includes("ceoTitle"))) extra.push('import { ceoTitle } from "@/lib/ceo-title";');
const locals = source.statements.filter((s) => (ts.isVariableStatement(s) || ts.isFunctionDeclaration(s) || ts.isTypeAliasDeclaration(s)) && s !== page && !s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
const helpers = locals.filter((s) => {
  const name = ts.isVariableStatement(s) ? s.declarationList.declarations[0].name.getText() : s.name.text;
  return new RegExp(`\\b${name}\\b`).test(loader) && !loaderFile.includes(` ${name} `) && !loaderFile.includes(`function ${name}(`);
});
const marker = "type Params = Record<string, string | undefined>;\n";
loaderFile = loaderFile.replace(marker, marker + helpers.map(text).join(""));
if (extra.length) loaderFile = loaderFile.replace('import { prisma } from "@smartboss/database";\n', 'import { prisma } from "@smartboss/database";\n' + extra.join("\n") + "\n");
loaderFile = loaderFile.replace("export const maintenanceLoaders = {\n", `${loader}\nexport const maintenanceLoaders = {\n  "${loaderName}": ${fnName},\n`).replace(/(\n)(export const maintenanceLoaders)/, "$1$2");
// ตัด import ที่หน้าเว็บไม่ใช้แล้ว
const after = ts.createSourceFile(pagePath, out, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const rest = after.statements.filter((s) => !ts.isImportDeclaration(s)).map((s) => s.getText()).join("\n");
for (const imp of after.statements.filter(ts.isImportDeclaration).reverse()) {
  const named = imp.importClause?.namedBindings;
  if (!named || !ts.isNamedImports(named) || imp.importClause.name) continue;
  const left = named.elements.filter((e) => new RegExp(`\\b${e.name.text}\\b`).test(rest));
  if (left.length === named.elements.length) continue;
  const line = left.length ? `import ${imp.importClause.isTypeOnly ? "type " : ""}{ ${left.map((e) => e.getText()).join(", ")} } from ${imp.moduleSpecifier.getText()};` : "";
  out = out.slice(0, imp.getStart()) + line + out.slice(line ? imp.end : imp.end + 1);
}
writeFileSync(loaderPath, loaderFile);
writeFileSync(pagePath, crlf ? out.replace(/\n/g, "\r\n") : out);
console.log(`ย้าย ${moved.length} คำสั่ง คงในหน้า ${keep.length} · ส่งกลับ: ${returned.join(", ")}`);
