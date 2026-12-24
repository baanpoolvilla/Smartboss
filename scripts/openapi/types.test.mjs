// node --test scripts/openapi/types.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createReader, fill, isComplete, isOpen, union } from "./types.mjs";

const ts = createRequire(new URL("../../package.json", import.meta.url))("typescript");

/** อ่านโค้ดตัวอย่างหนึ่งไฟล์ แล้วคืนตัวอ่านกับฟังก์ชันที่ชื่อ handler */
function read(code) {
  const name = "/sample.ts";
  const host = ts.createCompilerHost({});
  const { getSourceFile, fileExists } = host;
  host.getSourceFile = (file, ...rest) => (file === name ? ts.createSourceFile(name, code, ts.ScriptTarget.ES2022, true) : getSourceFile(file, ...rest));
  host.fileExists = (file) => file === name || fileExists(file);
  const program = ts.createProgram([name], { strict: true, target: ts.ScriptTarget.ES2022, lib: ["lib.es2022.d.ts", "lib.dom.d.ts"] }, host);
  const handler = program.getSourceFile(name).statements.find((s) => s.name?.text === "handler");
  return { ...createReader(ts, program.getTypeChecker()), handler };
}

test("response: ตามเข้าไปหารูปแบบเมื่อชนิดที่ประกาศกว้าง", () => {
  const { returnsOf, handler } = read(`
    async function load(): Promise<Record<string, unknown>> { const rows = [{ id: "a", days: 1, at: null as Date | null }]; return { items: rows.map((r) => ({ id: r.id, days: r.days, at: r.at })) }; }
    async function handler(): Promise<Record<string, unknown>> { return load(); }`);
  const s = returnsOf(handler, 0);
  assert.ok(isComplete(s));
  assert.deepEqual(s.properties.items.items.properties, { id: { type: "string" }, days: { type: "number" }, at: { anyOf: [{ type: "null" }, { type: "string", format: "date-time" }] } });
});

test("body: รู้ชนิดจากวิธีใช้ค่า และไม่เดาสิ่งที่ปฏิเสธ", () => {
  const { parameterSchema, handler } = read(`
    function handler(body: any) {
      const name = String(body.name ?? "");
      const on = body.on === true;
      if (body.action === "ask" || body.action === "clear") return name;
      const ids = Array.isArray(body.ids) ? body.ids.filter((x: unknown): x is string => typeof x === "string") : [];
      const before = !Array.isArray(body.before) ? body.before : null;
      return [on, ids, before];
    }`);
  const { properties } = parameterSchema(handler, 0);
  assert.deepEqual(properties.name, { type: "string" });
  assert.deepEqual(properties.on, { type: "boolean" });
  assert.deepEqual(properties.action, { type: "string", description: "ค่าที่โค้ดตรวจ: ask | clear" });
  assert.deepEqual(properties.ids, { type: "array", items: { type: "string" } });
  assert.ok(isOpen(properties.before));
});

test("fill เติมเฉพาะช่องที่ยังไม่รู้ · union รวม object เป็นอันเดียว", () => {
  assert.deepEqual(fill({ type: "object", properties: { a: { type: "string" }, b: {} } }, { type: "object", properties: { a: { type: "number" }, b: { type: "number" } } }).properties, { a: { type: "string" }, b: { type: "number" } });
  const both = union([{ type: "object", properties: { ok: { type: "boolean" }, id: { type: "string" } }, required: ["ok", "id"] }, { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] }]);
  assert.deepEqual(both.required, ["ok"]);
});

for (const name of ["web", "workforce"]) {
  const doc = JSON.parse(readFileSync(new URL(`../../docs/api/${name}-openapi.json`, import.meta.url), "utf8"));
  const ops = Object.entries(doc.paths).flatMap(([path, item]) => Object.entries(item).map(([method, op]) => ({ key: `${method} ${path}`, op })));

  test(`${name}: ทุกรายการมีคำอธิบาย และรูปแบบข้อมูลเข้า/ออก`, () => {
    const poor = ops.filter(({ op }) => !op.summary || /^(GET|POST|PUT|PATCH|DELETE) \/\S*$/.test(op.summary) || ["pending", "generic", "partial", "fields"].some((k) => k === op["x-schema"].request || k === op["x-schema"].response));
    assert.deepEqual(poor.map((o) => o.key), []);
  });

  test(`${name}: พารามิเตอร์ในเส้นทางครบ ไม่ซ้ำ และ operationId ไม่ซ้ำ`, () => {
    for (const { key, op } of ops) {
      const names = (op.parameters ?? []).map((p) => `${p.in} ${p.name}`);
      assert.equal(new Set(names).size, names.length, key);
      for (const [, param] of key.matchAll(/\{(\w+)\}/g)) assert.ok(names.includes(`path ${param}`), key);
    }
    const ids = ops.flatMap(({ op }) => op.operationId ?? []);
    assert.equal(new Set(ids).size, ids.length);
  });
}
