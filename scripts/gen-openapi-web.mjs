// สร้างเอกสาร OpenAPI ของ API ฝั่งเว็บจากไฟล์ route จริง — TOR แถว 33
//   node scripts/gen-openapi-web.mjs        → docs/api/web-openapi.json
//   node scripts/gen-openapi-web.mjs --check  ล้มถ้าไฟล์ที่เก็บไว้ไม่ตรงกับ route ปัจจุบัน
// ได้: เส้นทาง เมธอด พารามิเตอร์ใน path วิธียืนยันตัวตน คำอธิบายจากคอมเมนต์ และรูปแบบ body/response ที่อ่านจากชนิดข้อมูล TypeScript
// x-schema บอกที่มา: "typed" = จากชนิดข้อมูลในโค้ด · "inferred" = จากวิธีที่โค้ดใช้ค่า · "fields" = มีบางช่องที่รู้แค่ชื่อ · "free" = รับ object ช่องใดก็ได้ · "manual" = เขียนไว้ในตัวสร้าง · "binary"/"redirect" = ไฟล์หรือเปลี่ยนหน้า · "pending" = ยังอ่านไม่ได้
// แนะนำ: ให้ route ใหม่ตรวจ body ด้วย zod เพราะได้ทั้งการตรวจข้อมูลจริงและเอกสารที่บอกข้อจำกัดครบกว่าชนิดข้อมูล
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createReader, fill, isComplete, isOpen } from "./openapi/types.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const appDir = path.join(root, "apps/web/app");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const webDir = path.join(root, "apps/web");
const ts = createRequire(path.join(webDir, "package.json"))("typescript");

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : /^route\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [],
  );

const commentBefore = (src, index) => {
  const m = src.slice(0, index).match(/(?:\/\*\*?((?:(?!\*\/)[\s\S])*)\*\/|((?:^[ \t]*\/\/.*\r?\n)+))\s*(?![\s\S])/m);
  if (!m) return "";
  return (m[1] ?? m[2]).replace(/^[ \t]*(\*|\/\/)[ \t]?/gm, "").trim();
};

/** คำอธิบายที่เขียนไว้ใต้ export const dynamic/runtime */
const commentAfterConfig = (src) => {
  const m = src.match(/^export const (?:dynamic|runtime|maxDuration)\b.*\n(?:export const .*\n|\s*\n)*\/\*\*(?:(?!\*\/)[\s\S])*\*\//m);
  return m ? commentBefore(m[0], m[0].length) : "";
};

/** route ที่ไม่ใช่ API หรือยังทำไม่เสร็จ — ไม่ใส่ในเอกสาร */
const SKIP = {
  "manifest.webmanifest": "ไฟล์ตั้งค่าแอปของเบราว์เซอร์",
  "api/report-task/form-lab": "ตัวอย่างทดลอง ใช้บน localhost เท่านั้น (ตอบ 404 บนเว็บจริง)",
};
/** route ที่ git ยังไม่รู้จัก = งานที่ยังทำไม่เสร็จหรือของทดลองในเครื่อง — พอ commit แล้ว --check จะล้มจนกว่าจะสร้างเอกสารใหม่ */
const drafts = (() => {
  try {
    const list = execFileSync("git", ["-c", "core.quotepath=off", "ls-files", "apps/web/app"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const tracked = new Set(list.split("\n").map((f) => path.join(root, f)));
    return new Set(tracked.size > 1 ? walk(appDir).filter((f) => !tracked.has(f)) : []);
  } catch {
    return new Set();
  }
})();
const segmentsOf = (file) => path.relative(appDir, path.dirname(file)).split(path.sep).filter((s) => s && !s.startsWith("("));
const files = walk(appDir).filter((file) => !(segmentsOf(file).join("/") in SKIP) && !drafts.has(file)).sort();
const config = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(webDir, "tsconfig.json"), ts.sys.readFile).config, ts.sys, webDir);
const program = ts.createProgram(files, { ...config.options, noEmit: true, incremental: false });
const checker = program.getTypeChecker();

const { schemaOf, exprSchema, usageSchema, parameterSchema, queryNames } = createReader(ts, checker);
const brief = createReader(ts, checker, { maxDepth: 2 });

/** ชุดข้อมูลของ /api/data/{name} — ชื่อ พารามิเตอร์ และผลลัพธ์ จากทะเบียนจริง (lib/data-api/registry.ts) */
function datasets() {
  const exported = (rel, name) => {
    const source = program.getSourceFile(path.join(webDir, rel).split(path.sep).join("/"));
    const symbol = checker.getExportsOfModule(checker.getSymbolAtLocation(source)).find((s) => s.getName() === name);
    return checker.getPropertiesOfType(checker.getTypeOfSymbol(symbol));
  };
  const signatureOf = (prop) => checker.getTypeOfSymbol(prop).getCallSignatures()[0];
  const args = new Map();
  for (const [prefix, rel, name] of [["call.", "lib/data-api/calls.ts", "calls"], ["account.call.", "lib/data-api/more-calls.ts", "authCalls"]])
    for (const prop of exported(rel, name))
      args.set(prefix + prop.getName(), signatureOf(prop).getParameters().slice(1).map((p) => {
        const type = checker.getTypeOfSymbol(p);
        const optional = Boolean(p.valueDeclaration?.questionToken || p.valueDeclaration?.initializer);
        return { name: p.getName(), required: !optional, schema: brief.schemaOf(type) };
      }));
  return Object.fromEntries(exported("lib/data-api/registry.ts", "loaders").map((prop) => {
    const name = prop.getName();
    const signature = signatureOf(prop);
    const returned = checker.getReturnTypeOfSignature(signature);
    const query = args.has(name) ? null : parameterSchema(signature.getDeclaration(), 1).properties;
    return [name, {
      ...(args.get(name)?.length ? { args: args.get(name) } : {}),
      ...(query && Object.keys(query).length ? { query: Object.keys(query).sort() } : {}),
      response: brief.schemaOf(checker.getAwaitedType(returned) ?? returned),
    }];
  }).sort(([a], [b]) => (a < b ? -1 : 1)));
}

function handlerOf(source, method) {
  const symbol = checker.getSymbolAtLocation(source);
  let found = symbol && checker.getExportsOfModule(symbol).find((s) => s.getName() === method);
  if (!found) return null;
  if (found.flags & ts.SymbolFlags.Alias) found = checker.getAliasedSymbol(found);
  const declaration = found.valueDeclaration ?? found.declarations?.[0] ?? null;
  // export const POST = handle — ใช้ตัวฟังก์ชันจริง
  if (declaration?.initializer && ts.isIdentifier(declaration.initializer)) return checker.getSymbolAtLocation(declaration.initializer)?.valueDeclaration ?? declaration;
  return declaration;
}

/** อ่านรูปแบบ response และ body จากตัว handler */
function inspect(handler, depth = 0) {
  const responses = {};
  let other = null;
  let body = null;
  let form = false;
  const fields = new Set();
  // สิ่งที่รู้จากวิธีใช้ค่า (ช่องที่ชนิดข้อมูลบอกไม่ได้)
  let used = {};
  const learn = (schema) => {
    if (!isOpen(schema)) used = fill(used, schema);
  };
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
    learn(usageSchema(node));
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
        const schema = exprSchema(node.arguments[0]);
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
      else if (form && (call === "get" || call === "getAll") && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
        const name = node.arguments[0].text;
        const schema = usageSchema(node);
        fields.add(name);
        learn({ type: "object", properties: { [name]: call === "getAll" && schema.type !== "array" ? { type: "array", items: schema } : schema } });
      }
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
            learn(found.used);
          }
        }
      }
      ts.forEachChild(node, follow);
    };
    follow(handler);
  }
  return { responses, body, form, fields: [...fields].sort(), used, other };
}

/** รูปแบบที่อ่านจากชนิดข้อมูลไม่ได้ (body เป็น JSON อิสระ หรือส่งต่อจากบริการภายนอก) — เขียนจากโค้ดของ route · แก้ route แล้วแก้ตรงนี้ด้วย */
const str = { type: "string" };
const num = { type: "number" };
const obj = (properties, required = []) => ({ type: "object", properties, ...(required.length ? { required } : {}) });
const anyJson = { description: "JSON ใด ๆ ตามชนิดของ store" };
const storeBody = { anyOf: [obj({ data: anyJson, expectedVersion: num }, ["data"]), obj({ patch: { type: "object", additionalProperties: true }, baseVersion: num }, ["patch", "baseVersion"])] };
const any = { type: "object", additionalProperties: true };
const day = { type: "string", format: "date" };
const idNumber = { type: "string", pattern: "^\\d{1,19}$" };
const micros = { type: "number", description: "หน่วยเงิน × 1,000,000 — ส่งแทนช่องที่ไม่มี _micros ได้" };
const share = { type: "number", description: "เศษส่วน 0–1" };
const adsMetrics = { date: day, impressions: num, clicks: num, cost: num, cost_micros: micros, conversions: num };
const adsRows = (properties, required) => ({ request: obj({ customer_id: str, rows: { type: "array", maxItems: 5000, items: obj({ ...properties, ...adsMetrics }, required) } }, ["customer_id", "rows"]) });
const dataset = {
  response: { description: "ผลลัพธ์ตามชุดข้อมูล ดู x-datasets · ค่าที่ JSON ไม่มีชนิดส่งเป็น { \"$t\": ชนิด, \"v\": ค่า }: d = วันที่ (มิลลิวินาที), c = ทศนิยม, n = BigInt, m = Map, s = Set, u = undefined" },
};
const MANUAL = {
  "get /api/data/{name}": dataset,
  "get /api/auth/google": { redirect: true },
  "get /hr/log/export": { query: ["from", "to", "cat", "actor", "emp", "q", "checkins", "n"] },
  "post /api/data/{name}": { ...dataset, type: "application/x-www-form-urlencoded", request: { type: "object", additionalProperties: str, description: "พารามิเตอร์ชุดเดียวกับ query ของ GET (ใช้เมื่อยาวเกิน URL)" } },
  "post /api/webhooks/stripe": { request: { ...obj({ type: { type: "string", description: "checkout.session.completed | checkout.session.async_payment_succeeded | checkout.session.async_payment_failed | checkout.session.expired (ชนิดอื่นตอบ 200 แล้วข้าม)" }, data: obj({ object: { ...obj({ id: str, payment_status: str, amount_total: { type: "integer", description: "สตางค์" }, currency: str, metadata: obj({ payment_id: str, org_id: str }, ["payment_id", "org_id"]) }), additionalProperties: true } }, ["object"]) }, ["type", "data"]), additionalProperties: true, description: "Event ของ Stripe · ต้องมีหัว Stripe-Signature" } },
  "post /api/webhooks/line": { request: obj({ destination: str, events: { type: "array", items: { ...obj({ type: { type: "string", description: "message | follow | unfollow | join | leave ฯลฯ" } }, ["type"]), additionalProperties: true } } }, ["events"]) },
  "post /api/agent/ads/ingest/campaigns": adsRows({ campaign_id: idNumber, name: str, status: str, channel_type: str, daily_budget: num, daily_budget_micros: micros, conversions_value: num, search_impr_share: share, search_budget_lost_is: share, search_rank_lost_is: share, top_impr_pct: share, abs_top_impr_pct: share }, ["campaign_id"]),
  "post /api/agent/ads/ingest/ad-groups": adsRows({ ad_group_id: idNumber, campaign_id: idNumber, name: str, status: str, conversions_value: num, top_impr_pct: share, abs_top_impr_pct: share }, ["ad_group_id", "campaign_id"]),
  "post /api/agent/ads/ingest/keywords": adsRows({ criterion_id: idNumber, ad_group_id: idNumber, text: str, match_type: str }, ["criterion_id", "ad_group_id", "date"]),
  "post /api/agent/ads/ingest/search-terms": adsRows({ search_term: str, ad_group_id: idNumber }, ["search_term", "ad_group_id", "date"]),
  "post /api/agent/ads/proposals": { request: obj({ before: { ...any, description: "ค่าเดิม เช่น { amount } หรือ { cpc_bid } — บังคับเมื่อปรับงบ/bid" }, proposed: { ...any, description: "ค่าใหม่ เช่น { amount }, { cpc_bid } หรือ { level, keywords: [{ text, match_type }] }" }, evidence: { type: "array", maxItems: 12, items: obj({ label: str, value: str }) } }) },
  "post /api/agent/ads/proposals/{id}/result": { request: obj({ result: { ...any, description: "ผลจาก Google Ads" } }) },
  "post /api/agent/ads/proposals/{id}/measurement": { request: obj({ metrics: any }) },
  "post /api/report-task/boss-brief": { request: obj({ on: { type: "boolean" } }) },
  "put /api/ads/settings": { request: obj({ primaryGoal: { type: "string", enum: ["lead", "sales"] }, minClicksToJudge: num, minBudgetUtilToScale: num, budgetLostIsLimit: num, rankLostIsLimit: num, wastedTermMinClicks: num, targetCpa: num, avgLeadValue: num, businessContext: str, emailRecipients: { anyOf: [str, { type: "array", items: str }] } }, ["primaryGoal"]) },
  "post /api/agent/ads/heartbeat": { request: { ...obj({ version: str, workflow: str, note: str }), additionalProperties: true } },
  "get /api/report-task/store/{key}": { response: { anyOf: [anyJson, obj({ deltas: { type: "array", items: {} } }, ["deltas"])] } },
  "get /api/report-task/feed-window": { query: ["topic", "before", "limit", "ids", "index", "since"], response: { ...obj({ posts: { type: "array", items: { ...obj({ id: str }, ["id"]), additionalProperties: true } }, next: { type: ["string", "null"], description: "ส่งกลับมาเป็น before เพื่อขอชุดที่เก่ากว่า" }, total: num, rest: any, missing: { type: "array", items: str, description: "มีเฉพาะตอนขอด้วย ids" }, feed: { ...any, description: "index=1: ห้อง/อัลบั้มครบ และทุกโพสต์แบบย่อ" }, empty: { type: "boolean", description: "index=1: ยังไม่มีฟีด" }, deltas: { type: "array", items: any, description: "since: ส่วนที่เปลี่ยนทีละรุ่น (204 = ไม่มีอะไรเปลี่ยน)" }, reset: { type: "boolean", description: "since: ขาดช่วง ให้ขอ index ใหม่" } }), description: "ใช้ได้เมื่อเปิด FEED_WINDOW=1 (ปิดอยู่ = 404) · ช่องที่ได้ขึ้นกับวิธีขอ" } },
  "put /api/report-task/feed-window": { request: obj({ lists: { type: "object", description: "ชื่อรายการ เช่น posts → { add, edit: [{ base, mine }], remove }", additionalProperties: obj({ add: { type: "array", items: { ...obj({ id: str }, ["id"]), additionalProperties: true } }, edit: { type: "array", items: obj({ base: any, mine: any }, ["base", "mine"]) }, remove: { type: "array", items: { ...obj({ id: str }, ["id"]), additionalProperties: true } } }) }, set: { type: "object", additionalProperties: obj({ base: {}, mine: {} }) } }), response: obj({ ok: { type: "boolean" }, version: num, changed: { type: "boolean", description: "false = ไม่มีอะไรให้บันทึก รุ่นที่ได้เป็นของคนอื่น" }, skipped: { type: "array", items: obj({ list: str, id: str, why: { type: "string", enum: ["gone", "exists"] } }) } }, ["ok", "version", "changed"]) },
  "put /api/report-task/store/{key}": { request: storeBody },
  "post /api/report-task/store/{key}": { request: storeBody },
  "get /api/report-task/holidays": { response: { type: "array", items: obj({ date: { type: "string", format: "date" }, localName: str, name: str, countryCode: str }, ["date", "name"]) } },
  "get /api/report-task/holidays/countries": { response: { type: "array", items: obj({ countryCode: str, name: str }, ["countryCode", "name"]) } },
  "get /api/ads/ai-reports/{id}": { response: { type: "object", additionalProperties: true, description: "แถวรายงาน AI (getAiReport)" } },
};

/** คำอธิบายของ route ที่ไม่มีคอมเมนต์ในโค้ด */
const SUMMARY = {
  "get /api/ai-assistant": "ประวัติคุยกับผู้ช่วย AI ของฉัน และสถานะเปิดใช้",
  "post /api/ai-assistant": "ถามผู้ช่วย AI (action = ask) หรือล้างประวัติ (action = clear)",
  "post /api/ai-settings": "บันทึกตั้งค่า AI ตาม action: settings, rooms, billing, test, sync",
  "get /api/auth/google": "เริ่มเข้าสู่ระบบด้วย Google — พาไปหน้าของ Google",
  "get /api/auth/google/callback": "Google พากลับมาหลังยืนยันตัวตน — ตั้ง cookie แล้วพาเข้าเว็บ",
  "post /api/auth/login": "เข้าสู่ระบบด้วยอีเมลและรหัสผ่าน — ตั้ง cookie sb_access และ sb_refresh",
  "post /api/auth/logout": "ออกจากระบบ — ล้าง cookie",
  "get /api/auth/me": "ข้อมูลผู้ใช้ที่เข้าสู่ระบบอยู่",
  "post /api/auth/refresh": "ต่ออายุ session ด้วย refresh token",
  "post /api/auth/reset": "ลืมรหัสผ่าน — ขอรหัสยืนยันทางอีเมล และตั้งรหัสผ่านใหม่",
  "post /api/auth/signup": "สมัครใช้งานและสร้างบริษัทใหม่",
  "delete /api/chat/notes/{noteId}/comments/{commentId}": "ลบคอมเมนต์ของโน้ต",
  "get /api/data/{name}": "อ่านข้อมูลหน้าเว็บทีละชุดตามชื่อ — เรียกได้เฉพาะเซิร์ฟเวอร์ของเว็บเอง",
  "post /api/maintenance/receipt-read": "อ่านยอดและร้านจากรูปใบเสร็จด้วย AI (รูปไม่เกิน 10 MB · 30 ครั้งต่อ 10 นาทีต่อคน)",
  "get /api/agent/ads/search-terms": "คำค้นหาจริงของลูกค้า ให้ AI หาคำที่เสียเงินเปล่า",
  "put /api/me/emoji-recent": "บันทึกอิโมจิที่ใช้ล่าสุดของฉัน",
  "put /api/notifications/preferences": "บันทึกตั้งค่าแจ้งเตือนของฉัน",
  "get /api/report-task/boss-brief": "สรุปรายงานด้วย AI ที่มีอยู่ และการตั้งค่า",
  "post /api/report-task/boss-brief": "ถามต่อจากสรุป (ask) สรุปช่วงวัน (range) ตั้งค่า (settings) เลือกห้อง (toggleRoom)",
  "get /api/report-task/google-calendar/events": "กิจกรรมจากปฏิทิน Google ที่ต่อไว้ ในช่วง timeMin–timeMax",
  "post /api/report-task/google-calendar/link": "ต่อปฏิทิน Google ด้วยลิงก์ iCal",
  "patch /api/report-task/google-calendar/link": "แก้การแสดงผลของปฏิทินที่ต่อไว้",
  "delete /api/report-task/google-calendar/link": "เลิกต่อปฏิทิน",
};

const paths = {};
const sets = datasets();
for (const file of files) {
  const src = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const segs = segmentsOf(file);
  const params = [];
  const route = "/" + segs.map((s) => s.replace(/^\[(?:\.\.\.)?(.+?)\]$/, (_, n) => (params.push(n), `{${n}}`))).join("/");
  const group = (segs[0] === "api" ? segs[1] : segs[0]) ?? "root";
  const security = route.startsWith("/api/cron/") ? [{ cronSecret: [] }]
    : route.startsWith("/api/agent/") ? [{ agentToken: [] }]
    : route.startsWith("/api/auth/") || route.startsWith("/api/webhooks/") ? []
    : route.startsWith("/api/data/") ? [{ sessionCookie: [], internalKey: [] }]
    : [{ sessionCookie: [] }];
  for (const method of METHODS) {
    const m = src.match(new RegExp(`export\\s+(?:(?:async\\s+)?function\\s+${method}\\b|const\\s+${method}\\b|\\{[^}]*\\b${method}\\b[^}]*\\})`));
    if (!m) continue;
    // คอมเมนต์ติดตัวฟังก์ชัน → คอมเมนต์หัวไฟล์ (เหนือ export const dynamic/runtime) → ข้อความใน SUMMARY
    const head = src.search(/^export const (dynamic|runtime|maxDuration)\b/m);
    const doc = commentBefore(src, m.index) || SUMMARY[`${method.toLowerCase()} ${route}`] || (head > 0 ? commentBefore(src, head) : "") || commentAfterConfig(src);
    (paths[route] ??= {})[method.toLowerCase()] = {
      tags: [group],
      summary: doc.split("\n")[0].replace(/^(GET|POST|PUT|PATCH|DELETE) \/\S*(?:\s+—\s*)?/, "") || SUMMARY[`${method.toLowerCase()} ${route}`] || `${method} ${route}`,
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
    const found = handler ? inspect(handler) : { responses: {}, body: null, form: false, fields: [], used: {}, other: null };
    const op = paths[route][method.toLowerCase()];
    for (const [status, list] of Object.entries(found.responses)) {
      op.responses[status] = {
        description: op.responses[status]?.description ?? (Number(status) < 300 ? "สำเร็จ" : "ข้อผิดพลาด"),
        content: { "application/json": { schema: list.length === 1 ? list[0] : { anyOf: list } } },
      };
    }
    const manual = MANUAL[`${method.toLowerCase()} ${route}`];
    const query = manual?.query ? manual.query.map((name) => [name, { type: "string" }]) : handler ? [...queryNames(handler)].sort(([a], [b]) => (a < b ? -1 : 1)) : [];
    if (query.length) op.parameters = [...(op.parameters ?? []), ...query.map(([name, { description, ...schema }]) => ({ name, in: "query", required: false, ...(description ? { description } : {}), schema }))];
    const typedBody = found.body && Object.keys(found.body).length;
    const takesBody = typedBody || found.form || found.fields.length || /\.(json|formData|text|arrayBuffer)\(\)|\bread\w*Json\(|\b(PUT|put\w*)\(\s*(req|request)\b/.test(handler?.getText() ?? "") && method !== "GET";
    let inferred = false;
    // ลำดับที่เชื่อ: ชนิดข้อมูล → วิธีที่โค้ดใช้ → เติมด้วยมือเฉพาะช่องที่ยังไม่รู้
    let schema = {};
    let derived = false;
    if (method !== "GET" && takesBody) {
      const names = found.fields.length ? { type: "object", properties: Object.fromEntries(found.fields.map((f) => [f, {}])) } : {};
      schema = fill(typedBody ? found.body : names, found.used);
      derived = isComplete(schema);
      if (!derived && manual?.request) schema = isOpen(schema) ? manual.request : { ...fill(schema, manual.request), ...(manual.request.required ? { required: manual.request.required } : {}) };
      if (!isOpen(schema) || typedBody) op.requestBody = { content: { [manual?.type ?? (found.form ? "multipart/form-data" : "application/json")]: { schema } } };
    }
    // schema ว่างเปล่า (any/unknown) หรือ object ที่ไม่มีช่อง = ยังไม่ได้บอกอะไร ไม่นับว่ามีรูปแบบ
    const useful = (s) => (s.anyOf ? s.anyOf.every(useful) : !isOpen(s));
    const ok = Object.entries(found.responses).filter(([status]) => Number(status) < 300).flatMap(([, list]) => list);
    const known = ok.length && ok.every(useful) ? "typed" : (ok.length ? "pending" : (found.other ?? "pending"));
    const bodyKind = method === "GET" || !takesBody ? "none"
      : manual?.request && !derived ? "manual"
      : typedBody && !isOpen(found.body) ? "typed"
      : derived ? "inferred"
      : isOpen(schema) ? (typedBody ? "free" : "pending")
      : "fields";
    op["x-schema"] = { request: bodyKind, response: known };
    if (manual?.response && known !== "typed") {
      op.responses[200] = { description: "สำเร็จ", content: { "application/json": { schema: manual.response } } };
      op["x-schema"].response = "manual";
    }
    if (manual?.redirect) op["x-schema"].response = "redirect";
    if (op["x-schema"].response === "binary") {
      const media = [...new Set((src.match(/(?:text|application|image)\/(?:csv|event-stream|html|pdf|json|octet-stream|png|webp)/g) ?? []))].filter((t) => t !== "application/json" || !/\.json\(/.test(src));
      if (/status:\s*204/.test(handler.getText())) {
        delete op.responses[200];
        op.responses[204] = { description: "สำเร็จ ไม่มีเนื้อหา" };
      } else op.responses[200].content = Object.fromEntries((media.length ? media : ["application/octet-stream"]).map((t) => [t, { schema: { type: "string", ...(t.startsWith("text/") ? {} : { format: "binary" }) } }]));
    }
    if (op["x-schema"].response === "redirect") {
      delete op.responses[200];
      op.responses[307] = { description: "พาไปหน้าอื่น (Location)" };
    }
    if (route === "/api/data/{name}") {
      op.parameters[0].schema.enum = Object.keys(sets);
      op.parameters[0].description = "ชื่อชุดข้อมูล · call.* และ account.call.* ส่งอาร์กิวเมนต์เรียงลำดับเป็น JSON array ใน args";
      if (method === "GET") op["x-datasets"] = sets;
    }
  }
}

// GET ส่งงานเป็น JSON สำเร็จรูป (new Response) รูปแบบเดียวกับ tasks ที่ PUT รับ
const tasksApi = paths["/api/report-task/tasks"];
const taskList = tasksApi?.put?.requestBody?.content["application/json"].schema.properties?.tasks;
if (tasksApi?.get && taskList) {
  tasksApi.get.responses[200].content = { "application/json": { schema: taskList } };
  tasksApi.get["x-schema"].response = "typed";
}

const ops = Object.values(paths).flatMap((p) => Object.values(p));
const count = (side, kind) => ops.filter((o) => o["x-schema"][side] === kind).length;
const coverage = {
  operations: ops.length,
  response: { typed: count("response", "typed"), manual: count("response", "manual"), binary: count("response", "binary"), redirect: count("response", "redirect"), pending: count("response", "pending") },
  request: { typed: count("request", "typed"), inferred: count("request", "inferred"), manual: count("request", "manual"), fields: count("request", "fields"), free: count("request", "free"), pending: count("request", "pending"), none: count("request", "none") },
};
const spec = {
  openapi: "3.1.0",
  info: {
    title: "SmartBoss Web API",
    version: "1.0.0",
    description: [
      "API ของเว็บ SmartBoss · API ระบบบุคคลอยู่ใน workforce-openapi.json",
      "",
      "**ผู้ใช้เว็บ** เข้าสู่ระบบที่ `POST /api/auth/login` ได้ cookie `sb_access` (ต่ออายุที่ `POST /api/auth/refresh`)",
      "**ระบบโฆษณา (n8n)** `/api/agent/*` ใช้ `Authorization: Bearer sbads_…` — ออกที่หน้า Google Ads › การเชื่อมต่อ n8n · ตัวอย่างการใช้ใน docs/ads-n8n-api.md",
      "**งานตั้งเวลา** `/api/cron/*` ใช้ `Authorization: Bearer <CRON_SECRET>`",
      "**เพดาน** 100 คำขอ/วินาที/IP — เกินได้ 429 พร้อม `Retry-After`",
      "**ข้อผิดพลาด** ตอบเป็น JSON มีข้อความใน `error`",
      "**ที่มาของ schema** ดู `x-schema`: typed = ชนิดในโค้ด, inferred = จากวิธีที่โค้ดใช้ค่า, manual = เขียนมือ",
    ].join("\n"),
  },
  "x-coverage": coverage,
  components: {
    securitySchemes: {
      sessionCookie: { type: "apiKey", in: "cookie", name: "sb_access" },
      cronSecret: { type: "http", scheme: "bearer" },
      agentToken: { type: "http", scheme: "bearer" },
      internalKey: { type: "apiKey", in: "header", name: "x-sb-internal", description: "รหัสภายใน — เรียกได้เฉพาะเซิร์ฟเวอร์ของเว็บเอง" },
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
if (drafts.size) console.log(`ข้าม ${drafts.size} route ที่ยังไม่อยู่ใน git: ${[...drafts].map((f) => segmentsOf(f).join("/")).join(", ")}`);
console.log(`${Object.keys(paths).length} paths, ${Object.values(paths).reduce((n, p) => n + Object.keys(p).length, 0)} operations`);
