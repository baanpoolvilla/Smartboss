// ย้ายส่วนดึงข้อมูลของหน้าเว็บไปเป็น loader หลัง API กลาง (TOR แถว 8, 63, 69)
//   LOADER=modules/<m>/data/page-loaders.ts START='<regex>' node scripts/data-api/move.mjs <ไฟล์หน้า> <ชื่อ loader> <ชื่อฟังก์ชัน>
// - ย้ายคำสั่งตั้งแต่ "คำสั่งเริ่ม" (ค่าเริ่มต้น: const session = await requireOrg()) ถึงก่อน return ตัวแรก
// - คงไว้ในหน้า: await params/searchParams, headers(), ceoTitle(), JSX, ฟังก์ชันลูกศร และคำสั่งที่พึ่งของเหล่านั้น
// - พารามิเตอร์ของ loader หาจากตัวแปรที่ได้จาก await params/searchParams เอง
// - redirect()/notFound() ในส่วนที่ย้ายกลายเป็นค่าที่คืนให้หน้าจัดการ
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../apps/web");
const ts = createRequire(path.join(web, "package.json"))("typescript");
const [file, loaderName, fnName] = process.argv.slice(2);
const pagePath = path.join(web, file);
const loaderRel = process.env.LOADER || "modules/maintenance/data/page-loaders.ts";
const loaderPath = path.join(web, loaderRel);
const startRe = new RegExp(process.env.START || "const session = await requireOrg\\(\\)");
const exportName = process.env.EXPORT || `${loaderName.split(".")[0]}Loaders`;
const raw = readFileSync(pagePath, "utf8");
const crlf = raw.includes("\r\n");
const src = raw.replace(/\r\n/g, "\n");
const source = ts.createSourceFile(pagePath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const page = source.statements.find((s) => ts.isFunctionDeclaration(s) && s.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword));
if (!page) throw new Error("ไม่พบ default function");
const body = page.body.statements;
const text = (n) => src.slice(n.getFullStart(), n.end);
const start = body.findIndex((s) => startRe.test(s.getText()));
const end = body.findIndex((s, i) => i > start && ts.isReturnStatement(s));
if (start < 0 || end < 0) throw new Error("หาช่วงย้ายไม่พบ");
const middle = body.slice(start + 1, end);
const hasJsx = (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n) || !!ts.forEachChild(n, (c) => hasJsx(c) || undefined);
if (middle.some((s) => ts.isIfStatement(s) && /\breturn\s*\(?\s*</.test(s.getText()))) throw new Error("มี return หน้าจอกลางทาง ต้องย้ายด้วยมือ");

const names = (node, out = []) => {
  if (ts.isIdentifier(node)) out.push(node.text);
  else if (ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node)) node.elements.forEach((e) => ts.isOmittedExpression(e) || names(e.name, out));
  return out;
};
const declOf = (s) => (ts.isVariableStatement(s) ? s.declarationList.declarations.flatMap((d) => names(d.name)) : []);
const isParamStmt = (s) => ts.isVariableStatement(s) && /await\s+(searchParams|params)\b/.test(s.getText());
const isFn = (s) => ts.isVariableStatement(s) && s.declarationList.declarations.some((d) => d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)));

const paramNames = body.slice(0, end).filter(isParamStmt).flatMap(declOf).filter((n) => /^\w+$/.test(n));
const pathParamNames = body.slice(0, end).filter((s) => isParamStmt(s) && /await\s+params\b/.test(s.getText())).flatMap(declOf);

const relNames = new Set(source.statements.filter(ts.isImportDeclaration).filter((i) => /^["']\./.test(i.moduleSpecifier.getText())).flatMap((i) => [i.importClause?.name?.text, ...(i.importClause?.namedBindings && ts.isNamedImports(i.importClause.namedBindings) ? i.importClause.namedBindings.elements.map((e) => e.name.text) : [])]).filter(Boolean));
const keep = [];
const moved = [];
const keptNames = [];
for (const s of middle) {
  const own = declOf(s);
  const stay = isParamStmt(s) || /\bheaders\(\)|await ceoTitle\(|await getTx\(/.test(s.getText()) || hasJsx(s) || isFn(s) || [...relNames].some((n) => new RegExp(`(?<![\\w$])(?<![\\w$)\\]]\\.)${n}\\b`).test(s.getText())) ||
    keptNames.some((n) => new RegExp(`(?<![\\w$])(?<![\\w$)\\]]\\.)${n}\\b(?!:)`).test(s.getText()));
  (stay ? keep : moved).push(s);
  if (stay) keptNames.push(...own.filter((n) => /^\w+$/.test(n)));
}
if (process.env.DEBUG) for (const s of middle) console.log(keep.includes(s) ? "KEEP " : "MOVE ", s.getText().split("\n")[0].slice(0, 90));
const beforeCall = keep.filter(isParamStmt);
const afterCall = keep.filter((s) => !isParamStmt(s));
const declared = moved.flatMap(declOf);
const used = new Set();
const visit = (n) => {
  if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isJsxAttribute(n.parent) && n.parent.name === n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n)) used.add(n.text);
  ts.forEachChild(n, visit);
};
[...keep, ...body.slice(end), ...body.slice(0, start).filter((s) => !isParamStmt(s))].forEach(visit);
const returned = declared.filter((n) => used.has(n) && /^\w+$/.test(n));
const pageNeedsSession = [...keep, ...body.slice(end)].some((n) => /(?<![\w$])(?<![\w$)\]]\.)session\b/.test(n.getText()));
const loaderParams = [...new Set(paramNames)].filter((n) => moved.some((s) => new RegExp(`(?<![\\w$])(?<![\\w$)\\]]\\.)${n}\\b`).test(s.getText())));

// ----- loader -----
let block = moved.map(text).join("");
block = block.replace(/\bredirect\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\);/g, "return { redirect: $1 };").replace(/\bnotFound\(\);/g, "return { notFound: true as const };");
let preamble = "";
for (const p of loaderParams) preamble += `  const ${p} = params.${p}${pathParamNames.includes(p) ? ' ?? ""' : ""};\n`;
if (/\bceo\b/.test(block) && !/const ceo =/.test(block) && !loaderParams.includes("ceo")) preamble += "  const ceo = await ceoTitle(session.orgId);\n";
const loader = `async function ${fnName}(session: OrgSession, params: Params) {\n${preamble}${block.replace(/^\n+/, "")}\n  return { ${returned.join(", ")} };\n}\n`;

// ----- หน้าเว็บ -----
const hasRedirect = /return \{ redirect:/.test(loader);
const hasNotFound = /notFound: true/.test(loader);
const usesLet = moved.some((s) => ts.isVariableStatement(s) && (s.declarationList.flags & ts.NodeFlags.Let) && declOf(s).some((n) => returned.includes(n)));
const call =
  `  const _data = await readData("${loaderName}", { ${loaderParams.join(", ")} });\n` +
  (hasRedirect ? `  if ("redirect" in _data) redirect(_data.redirect as string);\n` : "") +
  (hasNotFound ? `  if ("notFound" in _data) notFound();\n` : "") +
  `  ${usesLet ? "let" : "const"} { ${returned.join(", ")} } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;\n`;
let out =
  src.slice(0, body[start].getFullStart()) + "\n" +
  (pageNeedsSession ? "  const session = await requireOrg();\n" : "") +
  beforeCall.map(text).join("") + call + afterCall.map(text).join("") +
  src.slice(body[end].getFullStart());
const addImports = [];
if (!/from "@\/lib\/data-api\/read"/.test(out)) addImports.push('import { readData } from "@/lib/data-api/read";');
const nav = (hasRedirect ? ["redirect"] : []).concat(hasNotFound ? ["notFound"] : []);
const navMatch = out.match(/import \{([^}]*)\} from "next\/navigation";/);
if (nav.length) {
  if (navMatch) {
    const have = navMatch[1].split(",").map((x) => x.trim()).filter(Boolean);
    out = out.replace(navMatch[0], `import { ${[...new Set([...have, ...nav])].join(", ")} } from "next/navigation";`);
  } else addImports.push(`import { ${nav.join(", ")} } from "next/navigation";`);
}
if (pageNeedsSession && !/import \{[^}]*\brequireOrg\b/.test(out)) addImports.push('import { requireOrg } from "@smartboss/auth";');
if (addImports.length) {
  const firstImport = out.search(/^import /m);
  out = (firstImport < 0 ? "" : out.slice(0, firstImport)) + addImports.join("\n") + "\n" + out.slice(firstImport < 0 ? 0 : firstImport);
}

// ----- ไฟล์ loader: สร้างถ้ายังไม่มี -----
if (!existsSync(loaderPath)) {
  mkdirSync(path.dirname(loaderPath), { recursive: true });
  writeFileSync(loaderPath, `import "server-only";\nimport { hasPermission, type OrgSession } from "@smartboss/auth";\nimport { prisma } from "@smartboss/database";\n\n/**\n * ข้อมูลของหน้าเว็บ — หน้าเรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)\n * ทุกฟังก์ชันตรวจสิทธิ์เอง และคืน redirect/notFound ให้หน้าเว็บจัดการ\n */\ntype Params = Record<string, string | undefined>;\n\nexport const ${exportName} = {\n};\n`);
}
let loaderFile = readFileSync(loaderPath, "utf8").replace(/\r\n/g, "\n");
const already = new Set([...loaderFile.matchAll(/import (?:type )?\{([^}]*)\}/g)].flatMap((m) => m[1].split(",").map((x) => x.trim().replace(/^type /, "").split(" as ").pop())));
for (const m of loaderFile.matchAll(/import (?:type )?(\w+) from/g)) already.add(m[1]);
const extra = [];
for (const imp of source.statements.filter(ts.isImportDeclaration)) {
  const spec = imp.moduleSpecifier.getText();
  if (/^["']\./.test(spec)) continue;
  const clause = imp.importClause;
  if (!clause) continue;
  const want = [];
  if (clause.name && new RegExp(`\\b${clause.name.text}\\b`).test(loader) && !already.has(clause.name.text)) extra.push(`import ${clause.name.text} from ${spec};`);
  const named = clause.namedBindings;
  if (named && ts.isNamedImports(named)) for (const e of named.elements) if (new RegExp(`\\b${e.name.text}\\b`).test(loader) && !already.has(e.name.text)) want.push(e.getText());
  if (want.length) extra.push(`import ${clause.isTypeOnly ? "type " : ""}{ ${want.join(", ")} } from ${spec};`);
}
if (/ceoTitle\(/.test(loader) && !already.has("ceoTitle") && !extra.some((e) => e.includes("ceoTitle"))) extra.push('import { ceoTitle } from "@/lib/ceo-title";');
const locals = source.statements.filter((s) => (ts.isVariableStatement(s) || ts.isFunctionDeclaration(s) || ts.isTypeAliasDeclaration(s)) && s !== page && !s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
const helpers = locals.filter((s) => {
  const name = ts.isVariableStatement(s) ? s.declarationList.declarations[0].name.getText() : s.name.text;
  return new RegExp(`\\b${name}\\b`).test(loader) && !loaderFile.includes(`function ${name}(`) && !new RegExp(`const ${name}\\b`).test(loaderFile);
});
const marker = "type Params = Record<string, string | undefined>;\n";
loaderFile = loaderFile.replace(marker, marker + helpers.map(text).join(""));
if (extra.length) loaderFile = loaderFile.replace(/(import \{ prisma \} from "@smartboss\/database";\n)/, "$1" + extra.join("\n") + "\n");
const exportRe = new RegExp(`export const ${exportName} = \\{\\n`);
if (!exportRe.test(loaderFile)) throw new Error(`ไม่พบ export ${exportName} ใน ${loaderRel}`);
loaderFile = loaderFile.replace(exportRe, () => `${loader}\nexport const ${exportName} = {\n  "${loaderName}": ${fnName},\n`);
writeFileSync(loaderPath, loaderFile);
writeFileSync(pagePath, crlf ? out.replace(/\n/g, "\r\n") : out);
console.log(`${file}: ย้าย ${moved.length} คงในหน้า ${keep.length} · พารามิเตอร์ [${loaderParams.join(", ")}] · ส่งกลับ ${returned.length}`);
