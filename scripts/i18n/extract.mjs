// ย้ายข้อความไทยในหน้าจอเข้าไฟล์ภาษา (TOR แถว 95)
//   node scripts/i18n/extract.mjs list <ns> <ไฟล์...>              → พิมพ์รายการข้อความพร้อมเลข
//   node scripts/i18n/extract.mjs apply <ns> <คำแปล.txt> <ไฟล์...>  → แก้โค้ด + เขียน messages/th.json, en.json
// คำแปล.txt บรรทัดละ "เลข|English" · ตัวแปรในข้อความคือ {p0} {p1} · "เลข|-" = ไม่แปล (เช่นค่าที่เป็นข้อมูล)
// ข้อความไทยเดิมถูกเก็บลง th.json ตามตัวอักษร ⇒ ปิด I18N อยู่ หน้าจอเหมือนเดิม
// ข้อความที่อยู่นอก component (ค่าคงที่/ฟังก์ชันช่วย) เครื่องมือไม่แตะ และพิมพ์บอกให้แก้มือ
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../apps/web");
const ts = createRequire(path.join(web, "package.json"))("typescript");
const THAI = /[\u0E01-\u0E3A\u0E40-\u0E5B]/;
const argv = process.argv.slice(2);
const makeAsync = argv.includes("--async");
const [mode, ns, ...rest] = argv.filter((a) => a !== "--async");
const translations = new Map();
if (mode === "apply") {
  for (const line of readFileSync(rest.shift(), "utf8").split(/\r?\n/)) {
    const m = line.match(/^(\d+)\|(.*)$/);
    if (m) translations.set(Number(m[1]), m[2]);
  }
}
const readJson = (f) => JSON.parse(readFileSync(path.join(web, f), "utf8"));
const th = readJson("messages/th.json");
const en = readJson("messages/en.json");
const bag = { th: (th[ns] ??= {}), en: (en[ns] ??= {}) };
let keyNo = Object.keys(bag.th).filter((k) => /^k\d+$/.test(k)).length;

const jsxValue = (raw) => {
  const lines = raw.split(/\r\n|\n|\r/);
  let out = "";
  let last = -1;
  lines.forEach((l, i) => /[^ \t]/.test(l) && (last = i));
  lines.forEach((line, i) => {
    let t = line.replace(/\t/g, " ");
    if (i !== 0) t = t.replace(/^ +/, "");
    if (i !== lines.length - 1) t = t.replace(/ +$/, "");
    if (t) out += t + (i !== last ? " " : "");
  });
  return out.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, "\u00a0").replace(/&middot;/g, "·");
};

/** สตริงที่เป็นข้อมูล/โค้ด ไม่ใช่ข้อความบนจอ */
function isData(node) {
  const p = node.parent;
  // ค่าเริ่มต้นของพารามิเตอร์ถูกคำนวณก่อนประกาศตัวแปล
  if (ts.isBindingElement(p) && p.initializer === node && ts.isParameter(p.parent.parent)) return true;
  if (ts.isLiteralTypeNode(p) || ts.isImportDeclaration(p) || ts.isCaseClause(p)) return true;
  if ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p)) && p.name === node) return true;
  if (ts.isElementAccessExpression(p)) return true;
  if (ts.isBinaryExpression(p) && /^(===|!==|==|!=)$/.test(p.operatorToken.getText())) return true;
  if (ts.isJsxAttribute(p) && /^(value|defaultValue|className|name|key|id|data-.*|href|type)$/.test(p.name.getText())) return true;
  if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression) && /^(includes|startsWith|endsWith|indexOf|split|replace|match|test|log|warn|error)$/.test(p.expression.name.text)) return p.expression.expression.getText() !== "toast";
  return false;
}

const isAsync = (fn) => !!fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
const fnName = (at) => at.name?.text ?? (ts.isVariableDeclaration(at.parent) ? at.parent.name.getText() : "");

/** ฟังก์ชันที่จะประกาศตัวแปล: client = component/hook ชั้นนอกสุด · server = ฟังก์ชัน async ชั้นนอกสุด หรือ component ชั้นนอกสุด */
function ownerOf(node, client) {
  let component = null;
  let asyncFn = null;
  for (let at = node.parent; at; at = at.parent) {
    if (!(ts.isFunctionDeclaration(at) || ts.isArrowFunction(at) || ts.isFunctionExpression(at))) continue;
    if (!at.body || !ts.isBlock(at.body)) continue;
    const name = fnName(at);
    if (/^([A-Z]|use[A-Z])/.test(name) && !/^[A-Z_0-9]+$/.test(name)) component = at;
    if (isAsync(at)) asyncFn = at;
  }
  return client ? component : (asyncFn ?? component);
}

let n = 0;
const skipped = [];
for (const file of rest) {
  const full = path.join(web, file);
  const src = readFileSync(full, "utf8");
  const source = ts.createSourceFile(full, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const client = /^\s*(\/\/.*\s*|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(src);
  const edits = [];
  const owners = new Set();

  const usable = (node) => {
    const owner = ownerOf(node, client);
    // server component ที่ยังไม่ async เติม async ให้ได้เมื่อระบุ --async (ต้องไม่มีหน้า client เรียกใช้ไฟล์นี้)
    if (!owner || (!client && !isAsync(owner) && !makeAsync)) {
      skipped.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${!owner ? "นอกฟังก์ชันที่ใช้ได้" : "server component ไม่ async"} ${node.getText().trim().slice(0, 70)}`);
      return null;
    }
    return owner;
  };

  /** คืนโค้ดของโหนดหลังแทนข้อความข้างใน (รองรับ template ซ้อน) */
  const codeOf = (node) => {
    const inner = [];
    collect(node, inner);
    let text = src.slice(node.getStart(), node.getEnd());
    for (const e of inner.sort((a, b) => b.start - a.start)) text = text.slice(0, e.start - node.getStart()) + e.text + text.slice(e.end - node.getStart());
    return text;
  };

  const emit = (node, message, values, start, end, wrap) => {
    const owner = usable(node);
    if (!owner) return false;
    const no = ++n;
    if (mode === "list") {
      console.log(`${no}|${message.replace(/\n/g, "\\n")}`);
      return true;
    }
    const english = translations.get(no);
    if (english === "-") return false;
    if (english === undefined) throw new Error(`ไม่มีคำแปลข้อ ${no}: ${message}`);
    const key = `k${++keyNo}`;
    // ข้อความที่มีตัวแปรผ่าน ICU จึงต้องหนีอักขระพิเศษ · ไม่มีตัวแปรใช้ raw
    bag.th[key] = message;
    bag.en[key] = english.replace(/\\n/g, "\n");
    const call = values ? `tx("${key}", { ${values} })` : `tx.raw("${key}")`;
    owners.add(owner);
    edits.push({ start, end, text: wrap ? `{${call}}` : call });
    return true;
  };

  function collect(node, out) {
    const visit = (child) => {
      const before = edits.length;
      if (ts.isJsxText(child)) {
        const value = jsxValue(src.slice(child.pos, child.end));
        if (THAI.test(value)) emit(child, value, null, child.pos, child.end, true);
      } else if ((ts.isStringLiteral(child) || ts.isNoSubstitutionTemplateLiteral(child)) && THAI.test(child.text) && !isData(child)) {
        emit(child, child.text, null, child.getStart(), child.getEnd(), ts.isJsxAttribute(child.parent));
      } else if (ts.isTemplateExpression(child) && THAI.test(child.head.text + child.templateSpans.map((s) => s.literal.text).join("")) && !isData(child)) {
        const escape = (s) => s.replace(/'/g, "''").replace(/[{}<]/g, "'$&'");
        let message = escape(child.head.text);
        const values = [];
        child.templateSpans.forEach((span, i) => {
          message += `{p${i}}` + escape(span.literal.text);
          values.push(`p${i}: String(${codeOf(span.expression)})`);
        });
        emit(child, message, values.join(", "), child.getStart(), child.getEnd(), ts.isJsxAttribute(child.parent));
      } else {
        ts.forEachChild(child, visit);
        return;
      }
      // แทนแล้วทั้งโหนด — ของข้างในจัดการใน codeOf แล้ว
      if (edits.length > before) out.push(edits[edits.length - 1]);
    };
    ts.forEachChild(node, visit);
  }
  const top = [];
  collect(source, top);
  if (mode === "list" || !top.length) continue;

  for (const owner of owners) {
    const line = client ? `\n  const tx = useTranslations("${ns}");` : `\n  const tx = await getTx("${ns}");`;
    top.push({ start: owner.body.getStart() + 1, end: owner.body.getStart() + 1, text: line });
    if (!client && !isAsync(owner)) {
      const at = ts.isFunctionDeclaration(owner) ? src.indexOf("function", owner.getStart()) : owner.getStart();
      top.push({ start: at, end: at, text: "async " });
    }
  }
  let out = src;
  for (const e of top.sort((a, b) => b.start - a.start || b.end - a.end)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  const statement = client ? 'import { useTranslations } from "next-intl";' : 'import { getTx } from "@/lib/i18n-server";';
  if (!out.includes(statement)) {
    const lastImport = [...ts.createSourceFile(full, out, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX).statements].filter(ts.isImportDeclaration).pop();
    // ไฟล์ที่ไม่มี import อื่น: ต้องวางหลัง "use client" เสมอ
    const directive = out.match(/["']use client["'];?/);
    const at = lastImport ? lastImport.end : directive ? directive.index + directive[0].length : 0;
    out = out.slice(0, at) + "\n" + statement + out.slice(at);
  }
  writeFileSync(full, src.includes("\r\n") ? out.replace(/\r?\n/g, "\r\n") : out);
}
if (mode === "apply") {
  writeFileSync(path.join(web, "messages/th.json"), JSON.stringify(th, null, 2) + "\n");
  writeFileSync(path.join(web, "messages/en.json"), JSON.stringify(en, null, 2) + "\n");
}
console.error(`${n} ข้อความ · ข้าม ${skipped.length}`);
for (const s of skipped) console.error("  " + s);
