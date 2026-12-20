// สร้างเอกสาร OpenAPI ของ API ฝั่งเว็บจากไฟล์ route จริง — TOR แถว 33
//   node scripts/gen-openapi-web.mjs        → docs/api/web-openapi.json
//   node scripts/gen-openapi-web.mjs --check  ล้มถ้าไฟล์ที่เก็บไว้ไม่ตรงกับ route ปัจจุบัน
// ได้: เส้นทาง เมธอด พารามิเตอร์ใน path วิธียืนยันตัวตน คำอธิบายจากคอมเมนต์ และรูปแบบ body/response ที่อ่านจากชนิดข้อมูล TypeScript
// x-schema บอกที่มา: "typed" = จากชนิดข้อมูลในโค้ด · "fields" = รู้แค่ชื่อช่อง · "free" = รับ object ช่องใดก็ได้ · "manual" = เขียนไว้ในตัวสร้าง · "binary"/"redirect" = ไฟล์หรือเปลี่ยนหน้า · "pending" = ยังอ่านไม่ได้
// แนะนำ: ให้ route ใหม่ตรวจ body ด้วย zod เพราะได้ทั้งการตรวจข้อมูลจริงและเอกสารที่บอกข้อจำกัดครบกว่าชนิดข้อมูล
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = path.join(root, "apps/web/app/api");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const webDir = path.join(root, "apps/web");
const ts = createRequire(path.join(webDir, "package.json"))("typescript");

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : /^route\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [],
  );

const commentBefore = (src, index) => {
  const m = src.slice(0, index).match(/(?:\/\*\*?((?:(?!\*\/)[\s\S])*)\*\/|((?:^[ \t]*\/\/.*\r?\n)+))\s*$/m);
  if (!m) return "";
  return (m[1] ?? m[2]).replace(/^[ \t]*(\*|\/\/)[ \t]?/gm, "").trim();
};

const files = walk(apiDir).sort();
const config = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(webDir, "tsconfig.json"), ts.sys.readFile).config, ts.sys, webDir);
const program = ts.createProgram(files, { ...config.options, noEmit: true, incremental: false });
const checker = program.getTypeChecker();

/** ชนิดข้อมูล TypeScript → JSON Schema (ลึกไม่เกิน 4 ชั้น) */
function schemaOf(type, depth = 0, seen = new Set()) {
  const F = ts.TypeFlags;
  if (type.flags & (F.Any | F.Unknown | F.Never)) return {};
  if (type.flags & F.Null) return { type: "null" };
  if (type.isStringLiteral()) return { type: "string", enum: [type.value] };
  if (type.isNumberLiteral()) return { type: "number", enum: [type.value] };
  if (type.flags & F.BooleanLiteral) return { type: "boolean" };
  if (type.flags & F.StringLike) return { type: "string" };
  if (type.flags & F.NumberLike) return { type: "number" };
  if (type.flags & F.BooleanLike) return { type: "boolean" };
  if (type.isUnion()) {
    const parts = type.types.filter((t) => !(t.flags & F.Undefined));
    const out = [];
    for (const part of parts.map((t) => schemaOf(t, depth, seen))) {
      const same = part.enum && out.find((o) => o.enum && o.type === part.type);
      if (same) same.enum = [...new Set([...same.enum, ...part.enum])].sort();
      else if (!out.some((o) => JSON.stringify(o) === JSON.stringify(part))) out.push(part);
    }
    if (parts.every((t) => t.flags & F.BooleanLike)) return { type: "boolean" };
    return out.length === 1 ? out[0] : { anyOf: out };
  }
  const name = type.getSymbol()?.getName();
  if (name === "Date") return { type: "string", format: "date-time" };
  if (name === "Decimal") return { type: "string" };
  if (depth >= 4 || seen.has(type)) return {};
  const inner = new Set(seen).add(type);
  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    const item = checker.getTypeArguments(type)[0];
    return { type: "array", items: item ? schemaOf(item, depth + 1, inner) : {} };
  }
  if (type.getCallSignatures().length) return {};
  const properties = {};
  const required = [];
  for (const prop of checker.getPropertiesOfType(type).slice(0, 60)) {
    const t = checker.getTypeOfSymbol(prop);
    if (t.getCallSignatures().length || prop.getName().startsWith("__@")) continue;
    properties[prop.getName()] = schemaOf(t, depth + 1, inner);
    if (!(prop.flags & ts.SymbolFlags.Optional)) required.push(prop.getName());
  }
  const index = checker.getIndexTypeOfType(type, ts.IndexKind.String);
  return {
    type: "object",
    ...(Object.keys(properties).length ? { properties } : {}),
    ...(required.length ? { required } : {}),
    ...(index ? { additionalProperties: schemaOf(index, depth + 1, inner) } : {}),
  };
}

function handlerOf(source, method) {
  const symbol = checker.getSymbolAtLocation(source);
  let found = symbol && checker.getExportsOfModule(symbol).find((s) => s.getName() === method);
  if (!found) return null;
  if (found.flags & ts.SymbolFlags.Alias) found = checker.getAliasedSymbol(found);
  return found.valueDeclaration ?? found.declarations?.[0] ?? null;
}

/** อ่านรูปแบบ response และ body จากตัว handler */
function inspect(handler, depth = 0) {
  const responses = {};
  let other = null;
  let body = null;
  let form = false;
  const fields = new Set();
  const bodyVars = new Set();
  const fromParam = (expr) => {
    // body ถูกส่งต่อทั้งก้อนเข้าฟังก์ชัน → ใช้ชนิดของพารามิเตอร์ที่รับ
    let at = expr;
    while (at.parent && (ts.isAwaitExpression(at.parent) || ts.isParenthesizedExpression(at.parent) || (ts.isBinaryExpression(at.parent) && at.parent.left === at) ||
      (ts.isPropertyAccessExpression(at.parent) && at.parent.name.text === "catch") || (ts.isCallExpression(at.parent) && at.parent.expression === at))) at = at.parent;
    if (!at.parent || !ts.isCallExpression(at.parent) || !at.parent.arguments.includes(at)) return;
    const type = checker.getContextualType(at);
    const schema = type ? schemaOf(type) : {};
    if (Object.keys(schema).length && (schema.properties || schema.additionalProperties)) body ??= schema;
  };
  const bodyFrom = (node) => {
    fromParam(node);
        let at = node.parent;
        while (at && (ts.isAwaitExpression(at) || ts.isParenthesizedExpression(at) || ts.isPropertyAccessExpression(at) || (ts.isCallExpression(at) && at !== node))) at = at.parent;
        if (at && ts.isAsExpression(at)) body = schemaOf(checker.getTypeFromTypeNode(at.type));
        if (at && ts.isVariableDeclaration(at)) {
          if (at.type) body = schemaOf(checker.getTypeFromTypeNode(at.type));
          bodyVars.add(at.name.getText());
          if (ts.isObjectBindingPattern(at.name)) at.name.elements.forEach((e) => fields.add((e.propertyName ?? e.name).getText()));
        }
        if (at && ts.isAsExpression(at) && ts.isVariableDeclaration(at.parent)) bodyVars.add(at.parent.name.getText());
  };
  const visit = (node) => {
    if (ts.isIdentifier(node) && bodyVars.has(node.text)) fromParam(node);
    // ตัวช่วยอ่าน body ของโมดูล เช่น readJson(req)
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^read\w*Json$/.test(node.expression.text)) bodyFrom(node);
    if (ts.isNewExpression(node) && /^(NextResponse|Response)$/.test(node.expression.getText())) other ??= "binary";
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const target = node.expression.expression.getText();
      const call = node.expression.name.text;
      if (call === "json" && /^(NextResponse|Response)$/.test(target) && node.arguments[0]) {
        const init = node.arguments[1]?.getText() ?? "";
        const status = Number(init.match(/status:\s*(\d{3})/)?.[1] ?? 200);
        const schema = schemaOf(checker.getTypeAtLocation(node.arguments[0]));
        const list = (responses[status] ??= []);
        if (!list.some((s) => JSON.stringify(s) === JSON.stringify(schema))) list.push(schema);
      } else if (call === "redirect" && /^(NextResponse|Response)$/.test(target)) {
        other ??= "redirect";
      } else if (call === "json" && /req|request/i.test(target) && !node.arguments.length) {
        bodyFrom(node);
      } else if ((call === "safeParse" || call === "parse") && /schema|^z\./i.test(target)) {
        let out = checker.getTypeAtLocation(node);
        if (call === "safeParse" && out.isUnion()) {
          const data = out.types.map((t) => t.getProperty("data")).find((p) => p && !(checker.getTypeOfSymbol(p).flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Never)));
          out = data ? checker.getTypeOfSymbol(data) : null;
        }
        if (out) body = schemaOf(out);
      } else if (call === "formData") form = true;
      else if (form && (call === "get" || call === "getAll") && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) fields.add(node.arguments[0].text);
    }
    if (ts.isPropertyAccessExpression(node) && bodyVars.has(node.expression.getText()) && !(ts.isCallExpression(node.parent) && node.parent.expression === node)) fields.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(handler);

  // route ที่ห่อด้วยตัวตรวจสิทธิ์ เช่น adsRoute(perm, async (req, session) => ข้อมูล) — response คือค่าที่ฟังก์ชันข้างในคืน
  const wrapped = handler.initializer && ts.isCallExpression(handler.initializer) && handler.initializer.arguments.at(-1);
  if (wrapped && (ts.isArrowFunction(wrapped) || ts.isFunctionExpression(wrapped)) && !Object.keys(responses).length) {
    const returned = checker.getReturnTypeOfSignature(checker.getSignatureFromDeclaration(wrapped));
    const value = checker.getAwaitedType(returned) ?? returned;
    if (!/Response/.test(checker.typeToString(value))) responses[200] = [schemaOf(value)];
  }
  // คืนผลผ่านฟังก์ชันช่วย — ตามเข้าไปหนึ่งชั้นเฉพาะโค้ดของโครงการ
  if (!Object.keys(responses).length && depth < 1) {
    const follow = (node) => {
      if (ts.isReturnStatement(node) && node.expression) {
        const call = ts.isAwaitExpression(node.expression) ? node.expression.expression : node.expression;
        if (ts.isCallExpression(call) && ts.isIdentifier(call.expression)) {
          let symbol = checker.getSymbolAtLocation(call.expression);
          if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
          const declaration = symbol?.valueDeclaration;
          if (declaration && !declaration.getSourceFile().fileName.includes("node_modules")) {
            const found = inspect(declaration, depth + 1);
            for (const [status, list] of Object.entries(found.responses)) (responses[status] ??= []).push(...list);
            other ??= found.other;
            body ??= found.body;
            found.fields.forEach((f) => fields.add(f));
          }
        }
      }
      ts.forEachChild(node, follow);
    };
    follow(handler);
  }
  return { responses, body, form, fields: [...fields].sort(), other };
}

/** รูปแบบที่อ่านจากชนิดข้อมูลไม่ได้ (body เป็น JSON อิสระ หรือส่งต่อจากบริการภายนอก) — เขียนจากโค้ดของ route · แก้ route แล้วแก้ตรงนี้ด้วย */
const str = { type: "string" };
const num = { type: "number" };
const obj = (properties, required = []) => ({ type: "object", properties, ...(required.length ? { required } : {}) });
const anyJson = { description: "JSON ใด ๆ ตามชนิดของ store" };
const storeBody = { anyOf: [obj({ data: anyJson, expectedVersion: num }, ["data"]), obj({ patch: { type: "object", additionalProperties: true }, baseVersion: num }, ["patch", "baseVersion"])] };
const MANUAL = {
  "put /api/ads/settings": { request: obj({ primaryGoal: { type: "string", enum: ["lead", "sales"] }, minClicksToJudge: num, minBudgetUtilToScale: num, budgetLostIsLimit: num, rankLostIsLimit: num, wastedTermMinClicks: num, targetCpa: num, avgLeadValue: num, businessContext: str, emailRecipients: { anyOf: [str, { type: "array", items: str }] } }, ["primaryGoal"]) },
  "post /api/agent/ads/heartbeat": { request: { ...obj({ version: str, workflow: str, note: str }), additionalProperties: true } },
  "get /api/report-task/store/{key}": { response: { anyOf: [anyJson, obj({ deltas: { type: "array", items: {} } }, ["deltas"])] } },
  "put /api/report-task/store/{key}": { request: storeBody },
  "post /api/report-task/store/{key}": { request: storeBody },
  "get /api/report-task/holidays": { response: { type: "array", items: obj({ date: { type: "string", format: "date" }, localName: str, name: str, countryCode: str }, ["date", "name"]) } },
  "get /api/report-task/holidays/countries": { response: { type: "array", items: obj({ countryCode: str, name: str }, ["countryCode", "name"]) } },
  "get /api/ads/ai-reports/{id}": { response: { type: "object", additionalProperties: true, description: "แถวรายงาน AI (getAiReport)" } },
};

const paths = {};
for (const file of files) {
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
      responses: {
        200: { description: "สำเร็จ" },
        ...(security.length ? { 401: { description: "ไม่ได้รับอนุญาต" } } : {}),
        429: { description: "คำขอถี่เกินไป (เมื่อเปิดบังคับ)" },
      },
    };

    const source = program.getSourceFile(file) ?? program.getSourceFile(file.split(path.sep).join("/"));
    const handler = source && handlerOf(source, method);
    const found = handler ? inspect(handler) : { responses: {}, body: null, form: false, fields: [], other: null };
    const op = paths[route][method.toLowerCase()];
    for (const [status, list] of Object.entries(found.responses)) {
      op.responses[status] = {
        description: op.responses[status]?.description ?? (Number(status) < 300 ? "สำเร็จ" : "ข้อผิดพลาด"),
        content: { "application/json": { schema: list.length === 1 ? list[0] : { anyOf: list } } },
      };
    }
    const typedBody = found.body && Object.keys(found.body).length;
    const takesBody = typedBody || found.form || found.fields.length || /\.(json|formData|text|arrayBuffer)\(\)|\bread\w*Json\(|\b(PUT|put\w*)\(\s*(req|request)\b/.test(handler?.getText() ?? "") && method !== "GET";
    if (method !== "GET" && (typedBody || found.fields.length)) {
      const schema = typedBody ? found.body : { type: "object", properties: Object.fromEntries(found.fields.map((f) => [f, {}])) };
      op.requestBody = { content: { [found.form ? "multipart/form-data" : "application/json"]: { schema } } };
    }
    // schema ว่างเปล่า (any/unknown) หรือ object ที่ไม่มีช่อง = ยังไม่ได้บอกอะไร ไม่นับว่ามีรูปแบบ
    const useful = (s) => (s.anyOf ? s.anyOf.every(useful) : Object.keys(s).length > 0 && !(s.type === "object" && !s.properties && !s.additionalProperties));
    const ok = Object.entries(found.responses).filter(([status]) => Number(status) < 300).flatMap(([, list]) => list);
    const known = ok.length && ok.every(useful) ? "typed" : (found.other ?? "pending");
    // object เปิด (รับช่องใดก็ได้) บอกตามจริงว่า "free" ไม่นับเป็น typed
    const open = typedBody && found.body.type === "object" && !found.body.properties;
    const bodyKind = method === "GET" || !takesBody ? "none" : open ? "free" : typedBody ? "typed" : found.fields.length ? "fields" : "pending";
    op["x-schema"] = { request: bodyKind, response: known };
    const manual = MANUAL[`${method.toLowerCase()} ${route}`];
    if (manual?.request && bodyKind === "pending") {
      op.requestBody = { content: { "application/json": { schema: manual.request } } };
      op["x-schema"].request = "manual";
    }
    if (manual?.response && known === "pending") {
      op.responses[200] = { description: "สำเร็จ", content: { "application/json": { schema: manual.response } } };
      op["x-schema"].response = "manual";
    }
  }
}

const ops = Object.values(paths).flatMap((p) => Object.values(p));
const count = (side, kind) => ops.filter((o) => o["x-schema"][side] === kind).length;
const coverage = {
  operations: ops.length,
  response: { typed: count("response", "typed"), manual: count("response", "manual"), binary: count("response", "binary"), redirect: count("response", "redirect"), pending: count("response", "pending") },
  request: { typed: count("request", "typed"), manual: count("request", "manual"), fields: count("request", "fields"), free: count("request", "free"), pending: count("request", "pending"), none: count("request", "none") },
};
const spec = {
  openapi: "3.1.0",
  info: { title: "SmartBoss Web API", version: "1.0.0" },
  "x-coverage": coverage,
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
console.log(JSON.stringify(coverage));
console.log(`${Object.keys(paths).length} paths, ${Object.values(paths).reduce((n, p) => n + Object.keys(p).length, 0)} operations`);
