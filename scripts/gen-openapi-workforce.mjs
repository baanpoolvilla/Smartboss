// สร้างเอกสาร OpenAPI ของ API ระบบบุคคล (apps/workforce-api) — TOR แถว 33
//   pnpm openapi:workforce            → docs/api/workforce-openapi.json
//   pnpm openapi:workforce --check    ล้มถ้าไฟล์ที่เก็บไว้ไม่ตรงกับโค้ดปัจจุบัน
// โครงหลัก (เส้นทาง สิทธิ์ schema ละเอียด) มาจากทะเบียนใน packages/workforce/contracts
// ที่ขาดเติมจาก controller จริง: body/query = zod ตัวเดียวกับที่ใช้ตรวจตอนรัน · response = ชนิดที่ service คืน · คำอธิบาย = คอมเมนต์เหนือฟังก์ชัน
// x-schema: "zod" = ตัวตรวจข้อมูลจริง · "typed" = อ่านจากโค้ดครบทุกช่อง · "partial" = มีบางช่องที่ยังไม่รู้ชนิด · "generic" = ยังไม่รู้รูปแบบ
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { createReader, fill, isComplete, isOpen } from "./openapi/types.mjs";
import { buildOpenApiDocument, inlineSchema } from "../packages/workforce/contracts/src/openapi.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = path.join(root, "apps/workforce-api");
const contractsDir = path.join(root, "packages/workforce/contracts");
const ts = createRequire(path.join(apiDir, "package.json"))("typescript");
const { z } = createRequire(path.join(contractsDir, "package.json"))("zod");
const BASE = "/api/workforce/v1";

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
/** ทุกอย่างที่ contracts ส่งออก (รวมตัวช่วยที่ไม่ได้อยู่ใน index) */
const contracts = {};
for (const file of walk(path.join(contractsDir, "src")).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.includes(`${path.sep}cli${path.sep}`)))
  Object.assign(contracts, await import(pathToFileURL(file).href));
const files = walk(path.join(apiDir, "src")).filter((f) => f.endsWith(".controller.ts")).sort();

// อ่านแพ็กเกจในโครงการจาก src ตรง ๆ — ไม่ต้อง build ก่อน และไม่ได้ชนิดเก่าจาก dist
const config = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(apiDir, "tsconfig.json"), ts.sys.readFile).config, ts.sys, apiDir);
const packages = Object.fromEntries(readdirSync(path.join(root, "packages/workforce")).filter((n) => existsSync(path.join(root, "packages/workforce", n, "src/index.ts"))).map((n) => [`@workforce/${n}`, [path.join(root, "packages/workforce", n, "src/index.ts")]]));
const program = ts.createProgram(files, { ...config.options, noEmit: true, composite: false, incremental: false, tsBuildInfoFile: undefined, rootDir: undefined, baseUrl: root, paths: packages });
const checker = program.getTypeChecker();
const { schemaOf, returnsOf } = createReader(ts, checker, { maxDepth: 6 });

/** ค่าจริงของ schema ที่อ้างถึงใน controller: จาก contracts หรือประกาศไว้ในไฟล์เดียวกัน */
function valueOf(identifier) {
  let symbol = checker.getSymbolAtLocation(identifier);
  if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  const declaration = symbol?.valueDeclaration;
  if (symbol && symbol.getName() in contracts) return contracts[symbol.getName()];
  if (!declaration || !ts.isVariableDeclaration(declaration) || !declaration.initializer) return undefined;
  const scope = { z };
  const visit = (node) => {
    if (ts.isIdentifier(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) && !(ts.isPropertyAssignment(node.parent) && node.parent.name === node) && !(node.text in scope)) {
      const value = valueOf(node);
      if (value !== undefined) scope[node.text] = value;
    }
    ts.forEachChild(node, visit);
  };
  visit(declaration.initializer);
  const js = ts.transpile(`(${declaration.initializer.getText()})`, { target: ts.ScriptTarget.ES2022 }).trim().replace(/;$/, "");
  return new Function(...Object.keys(scope), `return ${js}`)(...Object.values(scope));
}

const decoratorsOf = (node) => (ts.getDecorators(node) ?? []).flatMap((d) => (ts.isCallExpression(d.expression) ? [{ name: d.expression.expression.getText(), args: [...d.expression.arguments] }] : []));
const commentOf = (node) => ts.getJSDocCommentsAndTags(node).filter(ts.isJSDoc).map((d) => ts.getTextOfJSDocComment(d.comment) ?? "").join("\n").trim();
const zodOf = (args) => {
  const pipe = args.find((a) => ts.isCallExpression(a) && a.expression.getText() === "zodPipe");
  return pipe && valueOf(pipe.arguments[0]);
};

/** handler ทุกตัวของ controller → { "get /path": … } */
const handlers = new Map();
for (const file of files) {
  const source = program.getSourceFile(file) ?? program.getSourceFile(file.split(path.sep).join("/"));
  ts.forEachChild(source, (node) => {
    if (!ts.isClassDeclaration(node)) return;
    const controller = decoratorsOf(node).find((d) => d.name === "Controller");
    if (!controller) return;
    const prefix = controller.args[0]?.text ?? "";
    for (const member of node.members.filter(ts.isMethodDeclaration)) {
      const found = decoratorsOf(member);
      const verb = found.find((d) => /^(Get|Post|Patch|Delete|Put)$/.test(d.name));
      if (!verb) continue;
      const route = `/${[prefix, verb.args[0]?.text ?? ""].filter((p) => p && p !== "/").join("/")}`.replace(/\/:([A-Za-z0-9_]+)/g, "/{$1}");
      const query = [];
      const headers = [];
      let body;
      for (const parameter of member.parameters) {
        const optional = Boolean(parameter.questionToken || parameter.initializer) || /\bundefined\b/.test(parameter.type?.getText() ?? "");
        for (const d of decoratorsOf(parameter)) {
          if (d.name === "Body") body = zodOf(d.args);
          if (d.name === "Query") {
            const schema = zodOf(d.args);
            if (schema) query.push(schema);
            else if (d.args[0]?.text) query.push({ name: d.args[0].text, required: !optional, text: member.body?.getText() ?? "", variable: parameter.name.getText() });
          }
          if (d.name === "Headers" && d.args[0]?.text) headers.push({ name: d.args[0].text, required: !optional });
        }
      }
      handlers.set(`${verb.name.toLowerCase()} ${route}`, { member, body, query, headers, comment: commentOf(member), source: path.relative(root, file).split(path.sep).join("/") });
    }
  });
}

/** query ที่รับทีละช่อง: ชนิดดูจากตัวตรวจที่ controller เรียก */
function queryShape({ name, text, variable }) {
  const used = (name) => new RegExp(`\\b${name}\\(\\s*${variable}\\b`).test(text);
  if (used("requireUuid")) return { type: "string", format: "uuid" };
  if (used("requireMonth")) return { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$", description: "YYYY-MM" };
  if (used("requireDate")) return { type: "string", format: "date" };
  if (used("requireYear") || used("Number")) return { type: "integer" };
  if (/_id$/.test(name)) return { type: "string", format: "uuid" };
  if (/^(from|to|date|as_of)$/.test(name)) return { type: "string", format: "date", description: "YYYY-MM-DD" };
  return { type: "string" };
}

/** ชนิดจากโค้ดใช้ { type: "null" } แบบ JSON Schema — OpenAPI 3.0 ใช้ nullable */
function toOpenApi30(s) {
  if (Array.isArray(s)) return s.map(toOpenApi30);
  if (!s || typeof s !== "object") return s;
  const { anyOf, ...rest } = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === "enum" || k === "required" ? v : toOpenApi30(v)]));
  if (rest.type === "null") return { nullable: true, enum: [null] };
  if (!anyOf) return rest;
  const some = anyOf.filter((x) => !(x.nullable && x.enum?.length === 1 && x.enum[0] === null));
  const nullable = some.length < anyOf.length ? { nullable: true } : {};
  return some.length === 1 ? { ...rest, ...some[0], ...nullable } : { ...rest, anyOf: some, ...nullable };
}

function responseOf(member) {
  const signature = checker.getSignatureFromDeclaration(member);
  const returned = checker.getReturnTypeOfSignature(signature);
  const declared = schemaOf(checker.getAwaitedType(returned) ?? returned);
  return isComplete(declared) ? declared : fill(declared, returnsOf(member, 0));
}

const document = buildOpenApiDocument();
document.components.securitySchemes.deviceSignature = { type: "apiKey", in: "header", name: "x-device-signature", description: "ลายเซ็นของเครื่องสแกน — ส่งคู่กับ x-device-id และ x-device-timestamp" };
/** ช่องที่เก็บเป็น JSON ในฐานข้อมูล ชนิดในโค้ดเป็น unknown — เขียนจากโค้ดที่บันทึก */
const obj = (properties) => ({ type: "object", properties });
const list = (properties) => obj({ items: { type: "array", items: obj(properties) } });
const risk = { details: { type: "object", additionalProperties: true, description: "ตัวเลขที่ใช้ตัดสิน เช่น allowed_radius_m, distance_from_site_m, capture_age_seconds" } };
const MANUAL_FIELDS = {
  "get /raw-time-events": list({ template_slot: { type: "integer" }, match_score: { type: "number" } }),
  "get /attendance-risk-assessments": list(risk),
  "post /attendance-risk-assessments/{assessmentId}/review": obj(risk),
  "get /payroll-runs/{runId}/employees": list({ warnings: { type: "array", items: obj({ code: { type: "string", enum: ["FORMULA_ERROR", "MISSING_MANUAL_AMOUNT", "NEGATIVE_NET_PAY", "ZERO_GROSS"] }, detail: { type: "string" }, itemCode: { type: "string" } }) } }),
  "get /payroll-runs/{runId}/employees/{employmentId}/trace": list({ steps: { type: "array", items: obj({ node: { type: "string" }, detail: { type: "object", additionalProperties: true }, result: { type: "string" } }) } }),
  "get /statutory-rule-sets": list({ parameters: { type: "object", additionalProperties: true, description: "ค่าของชุดกฎ เช่น เพดานค่าจ้างและอัตรา" } }),
};

const missing = [];
const stale = [];
/** ชื่อช่องชั้นบนสุด (รายการ = ช่องของแต่ละแถวด้วย) */
const shape = (s) => {
  const keys = (x) => (x?.anyOf ?? [x]).flatMap((v) => Object.keys(v?.properties ?? {})).sort().join();
  return `${keys(s)}|${keys(s.properties?.items?.items)}`;
};
const ids = new Set();
for (const [fullPath, item] of Object.entries(document.paths)) {
  for (const [method, op] of Object.entries(item)) {
    const handler = handlers.get(`${method} ${fullPath.slice(BASE.length)}`);
    if (!handler) {
      missing.push(`${method} ${fullPath}`);
      continue;
    }
    op["x-source"] = handler.source;
    // operationId ต้องไม่ซ้ำทั้งเอกสาร — ชื่อฟังก์ชันเดียวกันคนละ controller ให้ใช้เส้นทางแทน
    if (ids.has(op.operationId)) op.operationId = `${method}_${fullPath.slice(BASE.length + 1).replace(/[^A-Za-z0-9]+/g, "_").replace(/_$/, "")}`;
    ids.add(op.operationId);
    if (handler.comment) {
      if (/^(GET|POST|PATCH|DELETE) \//.test(op.summary)) op.summary = handler.comment.split("\n")[0].trim();
      op.description = handler.comment;
    }
    if (decoratorsOf(handler.member).some((d) => d.name === "DeviceAuthenticated")) op.security = [{ deviceSignature: [] }];

    const known = new Set(op.parameters.map((p) => p.name));
    const add = (parameter) => !known.has(parameter.name) && op.parameters.push(parameter);
    for (const q of handler.query) {
      if (q.name) {
        const { description, ...schema } = queryShape(q);
        add({ name: q.name, in: "query", required: q.required, ...(description ? { description } : {}), schema });
      } else {
        const schema = inlineSchema(q);
        for (const [name, property] of Object.entries(schema.properties ?? {})) add({ name, in: "query", required: (schema.required ?? []).includes(name), schema: property });
      }
    }
    for (const h of handler.headers) add({ name: h.name, in: "header", required: h.required, schema: { type: "string" } });

    const takesBody = handler.member.parameters.some((p) => decoratorsOf(p).some((d) => d.name === "Body"));
    if (takesBody && !op.requestBody && handler.body) op.requestBody = { required: true, content: { "application/json": { schema: inlineSchema(handler.body) } } };
    const request = !takesBody ? "none" : op.requestBody ? "zod" : "generic";

    const status = Object.keys(op.responses).find((s) => s < "300");
    const content = op.responses[status].content["application/json"];
    let response = "zod";
    // response ในทะเบียนเขียนด้วยมือ — ถ้าชื่อช่องไม่ตรงกับที่โค้ดคืนจริง ให้เชื่อโค้ด
    const actual = isOpen(content.schema) ? null : responseOf(handler.member);
    if (actual && isComplete(actual) && shape(actual) !== shape(content.schema)) {
      stale.push(`${method} ${fullPath.slice(BASE.length)}`);
      content.schema = actual;
      response = "typed";
    }
    // ช่องที่ทะเบียนบอกไว้แต่โค้ดไม่เคยส่ง (เช่น next_cursor ของรายการที่ไม่แบ่งหน้า)
    if (response === "zod" && actual?.properties && content.schema.properties) {
      const extra = Object.keys(content.schema.properties).filter((k) => !(k in actual.properties));
      if (extra.length) {
        stale.push(`${method} ${fullPath.slice(BASE.length)}`);
        extra.forEach((k) => delete content.schema.properties[k]);
        content.schema.required = content.schema.required?.filter((k) => !extra.includes(k));
      }
    }
    if (isOpen(content.schema)) {
      content.schema = responseOf(handler.member);
      const byHand = MANUAL_FIELDS[`${method} ${fullPath.slice(BASE.length)}`];
      if (byHand) content.schema = fill(content.schema, byHand);
      response = isComplete(content.schema) ? "typed" : isOpen(content.schema) ? "generic" : "partial";
    }
    if (response !== "zod") content.schema = toOpenApi30(content.schema);
    op["x-schema"] = { request, response };
  }
}

const ops = Object.values(document.paths).flatMap((p) => Object.values(p));
const tally = (side) => ops.reduce((n, o) => ({ ...n, [o["x-schema"]?.[side] ?? "unknown"]: (n[o["x-schema"]?.[side] ?? "unknown"] ?? 0) + 1 }), {});
const coverage = { operations: ops.length, request: tally("request"), response: tally("response"), withoutSummary: ops.filter((o) => /^(GET|POST|PATCH|DELETE) \//.test(o.summary)).length };
const { paths, ...head } = document;
head.info.description = [
  "API ระบบบุคคลของ SmartBoss: ลงเวลา การลา OT เงินเดือน และเครื่องสแกน",
  "",
  "**เข้าใช้** `Authorization: Bearer <access token ของ SmartBoss>` — สิทธิ์ที่ต้องมีอยู่ใน `x-required-permissions` ของแต่ละรายการ",
  "**เครื่องสแกน** (`/device-ingestion/*`) ใช้ลายเซ็นของเครื่อง: `x-device-id`, `x-device-timestamp`, `x-device-signature` และเรียกผ่าน device gateway ซึ่งจำกัด 100 คำขอ/วินาที/IP (เกินได้ 429 พร้อม `Retry-After`)",
  "**คำสั่งที่บันทึกข้อมูล** ส่ง `Idempotency-Key` เป็น UUID — ส่งซ้ำด้วยคีย์เดิมได้ผลเดิม ไม่บันทึกสองครั้ง",
  "**รายการที่แบ่งหน้า** ส่ง `cursor` จาก `next_cursor` ของหน้าก่อน (`null` = หมดแล้ว)",
  "**ข้อผิดพลาด** เป็น `application/problem+json` — ดู `code` และ `request_id` · ข้อมูลของบริษัทอื่นตอบ 404",
].join("\n");
const text = JSON.stringify({ ...head, "x-coverage": coverage, paths }, null, 2) + "\n";
const out = path.join(root, "docs/api/workforce-openapi.json");
if (missing.length) console.error(`อยู่ในทะเบียนแต่ไม่พบใน controller: ${missing.join(", ")}`);
if (stale.length) console.log(`response ในทะเบียนไม่ตรงกับโค้ด ใช้ของโค้ดแทน: ${stale.join(", ")}`);
if (process.argv.includes("--check")) {
  if (!existsSync(out) || readFileSync(out, "utf8").replace(/\r\n/g, "\n") !== text) {
    console.error("workforce-openapi.json ไม่ตรงกับโค้ด — รัน pnpm openapi:workforce");
    process.exit(1);
  }
} else {
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, text);
}
console.log(JSON.stringify(coverage));
