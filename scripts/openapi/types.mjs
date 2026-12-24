// อ่านรูปแบบข้อมูลจากโค้ด TypeScript → JSON Schema — ใช้ร่วมกันโดย gen-openapi-web.mjs และ gen-openapi-workforce.mjs (TOR แถว 33)
//   schemaOf(type)   จากชนิดข้อมูล
//   exprSchema(expr) จากนิพจน์ที่คืนค่า — ตามเข้าไปในฟังก์ชันเมื่อชนิดที่ประกาศกว้างเกินไป (Record<string, unknown>)
//   usageSchema(ref) จากวิธีที่โค้ดใช้ค่าที่รับเข้ามา (typeof x === "string", Number(x), x === true ฯลฯ)

const isObject = (s) => s?.type === "object";
/** ยังไม่รู้รูปแบบ — additionalProperties: true ใช้เฉพาะที่คนเขียนบอกเองว่าเป็น JSON อิสระ */
export const isOpen = (s) => !s || !Object.keys(s).filter((k) => k !== "description").length || (isObject(s) && !s.properties && (!s.additionalProperties || (s.additionalProperties !== true && !Object.keys(s.additionalProperties).length)));

/** รู้ครบทุกช่องหรือไม่ (ไม่มีช่องที่เป็น "อะไรก็ได้") */
export const isComplete = (s) => {
  if (isOpen(s)) return false;
  if (s.anyOf) return s.anyOf.every(isComplete);
  if (s.type === "array") return isComplete(s.items);
  if (s.properties) return Object.values(s.properties).every(isComplete);
  return true;
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isNull = (s) => s?.type === "null";

/** เติมช่องที่ a ไม่รู้ด้วย b */
export function fill(a, b) {
  if (isOpen(a)) return isOpen(b) && Object.keys(a ?? {}).length ? a : (b ?? {});
  if (isOpen(b)) return a;
  if (a.anyOf) {
    const rest = b.anyOf ? b.anyOf.filter((s) => !isNull(s)) : [b];
    const match = (s) => rest.find((x) => x.type && x.type === s.type) ?? (rest.length === 1 ? rest[0] : null);
    return { ...a, anyOf: a.anyOf.map((s) => (isNull(s) || !match(s) ? s : fill(s, match(s)))) };
  }
  if (a.type === "array" && b.type === "array") return { ...a, items: fill(a.items, b.items) };
  if (isObject(a) && isObject(b) && b.properties) {
    const properties = { ...a.properties };
    for (const [name, s] of Object.entries(b.properties)) properties[name] = name in properties ? fill(properties[name], s) : s;
    const { additionalProperties, ...rest } = a;
    return { ...rest, properties, ...(a.properties || !b.required ? {} : { required: b.required }), ...(isOpen(additionalProperties) ? {} : { additionalProperties }) };
  }
  return a;
}

/** string ที่ไม่ได้จำกัดค่า (compared = ค่าที่โค้ดเทียบไว้) */
const isPlain = (s) => s.type === "string" && !s.enum && !s.format;

/** ค่าที่เป็นไปได้หลายแบบ — object รวมเป็นอันเดียว ช่องที่มีไม่ครบทุกแบบถือว่าไม่บังคับ */
export function union(list) {
  const out = [];
  let flat = list.flatMap((x) => x.anyOf ?? [x]);
  // ไฟล์: object ที่เห็นคือช่องของ File เอง (name, size, type) ไม่ใช่อีกรูปแบบหนึ่ง
  if (flat.some((s) => s.format === "binary")) flat = flat.filter((s) => !isObject(s));
  for (const s of flat) {
    const i = out.findIndex((o) => same(o, s) || (isPlain(o) && isPlain(s)) || (isObject(o) && isObject(s)) || (o.type === "array" && s.type === "array") || (o.enum && s.enum && o.type === s.type));
    if (i < 0) out.push(s);
    else if (!same(out[i], s)) out[i] = mergeSame(out[i], s);
  }
  if (out.some((s) => !isOpen(s))) for (let i = out.length - 1; i >= 0; i--) if (isOpen(out[i])) out.splice(i, 1);
  return out.length === 0 ? {} : out.length === 1 ? out[0] : { anyOf: out };
}

function mergeSame(a, b) {
  if (isPlain(a)) return a.compared || b.compared ? { type: "string", compared: [...new Set([...(a.compared ?? []), ...(b.compared ?? [])])] } : a;
  if (a.enum && b.enum) return { ...a, enum: [...new Set([...a.enum, ...b.enum])].sort() };
  if (a.type === "array") return { type: "array", items: union([a.items ?? {}, b.items ?? {}]) };
  if (isOpen(a)) return b;
  if (isOpen(b)) return a;
  const properties = { ...a.properties };
  for (const [name, s] of Object.entries(b.properties ?? {})) properties[name] = name in properties ? union([properties[name], s]) : s;
  const required = (a.required ?? []).filter((r) => b.required?.includes(r));
  const additionalProperties = a.additionalProperties ?? b.additionalProperties;
  return { type: "object", properties, ...(required.length ? { required } : {}), ...(additionalProperties ? { additionalProperties } : {}) };
}

export function createReader(ts, checker, { maxDepth = 4 } = {}) {
  const F = ts.TypeFlags;

  /** ชนิดข้อมูล TypeScript → JSON Schema (ลึกไม่เกิน maxDepth ชั้น) */
  function schemaOf(type, depth = 0, seen = new Set()) {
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
        const twin = part.enum && out.find((o) => o.enum && o.type === part.type);
        if (twin) twin.enum = [...new Set([...twin.enum, ...part.enum])].sort();
        else if (!out.some((o) => same(o, part))) out.push(part);
      }
      if (parts.length && parts.every((t) => t.flags & F.BooleanLike)) return { type: "boolean" };
      return out.length === 0 ? {} : out.length === 1 ? out[0] : { anyOf: out };
    }
    const name = type.getSymbol()?.getName();
    if (name === "Date") return { type: "string", format: "date-time" };
    if (name === "Decimal") return { type: "string" };
    if (name === "File" || name === "Blob") return { type: "string", format: "binary" };
    if (depth >= maxDepth || seen.has(type)) return {};
    const inner = new Set(seen).add(type);
    if (checker.isArrayType(type) || checker.isTupleType(type)) {
      const item = checker.getTypeArguments(type)[0];
      return { type: "array", items: item ? schemaOf(item, depth + 1, inner) : {} };
    }
    if (type.getCallSignatures().length) return {};
    // คลาสที่กำหนดรูปแบบตอนส่งออกเอง (Money, LocalDate)
    const toJson = type.getProperty("toJSON");
    const sent = toJson && checker.getTypeOfSymbol(toJson).getCallSignatures()[0];
    if (sent) return schemaOf(checker.getReturnTypeOfSignature(sent), depth, inner);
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

  const symbolOf = (node) => {
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return symbol;
  };
  const unwrap = (node) => {
    while (ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) node = node.expression;
    return node;
  };
  /** ตัวฟังก์ชันที่ถูกเรียก (เฉพาะโค้ดของโครงการ) */
  function functionOf(call) {
    let d = checker.getResolvedSignature(call)?.getDeclaration();
    if (!d) return null;
    if (d.getSourceFile().fileName.includes("node_modules")) return null;
    if (!d.body && ts.isVariableDeclaration(d.parent ?? {}) && d.parent.initializer) d = d.parent.initializer;
    return d.body ? d : null;
  }

  function returnsOf(fn, depth) {
    if (!ts.isBlock(fn.body)) return exprSchema(fn.body, depth);
    const found = [];
    const visit = (node) => {
      if (ts.isReturnStatement(node) && node.expression) found.push(exprSchema(node.expression, depth));
      if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
    };
    visit(fn.body);
    return union(found);
  }

  /** นิพจน์ → JSON Schema: ใช้ชนิดก่อน ถ้ายังมีช่องที่ไม่รู้ค่อยไล่ตามโค้ด */
  function exprSchema(input, depth = 0) {
    const node = unwrap(input);
    const type = checker.getTypeAtLocation(node);
    const typed = schemaOf(checker.getAwaitedType(type) ?? type);
    if (isComplete(typed) || depth > 12) return typed;
    return fill(typed, structure(node, depth + 1));
  }

  function structure(node, depth) {
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return exprSchema(node.expression, depth);
    if (ts.isConditionalExpression(node)) return union([exprSchema(node.whenTrue, depth), exprSchema(node.whenFalse, depth)]);
    if (ts.isBinaryExpression(node) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(node.operatorToken.kind))
      return union([exprSchema(node.left, depth), exprSchema(node.right, depth)]);
    if (ts.isArrayLiteralExpression(node)) return { type: "array", items: union(node.elements.map((e) => exprSchema(e, depth))) };
    if (ts.isObjectLiteralExpression(node)) {
      const properties = {};
      const required = new Set();
      for (const p of node.properties) {
        if (ts.isSpreadAssignment(p)) {
          const s = exprSchema(p.expression, depth);
          Object.assign(properties, s.properties);
          (s.required ?? []).forEach((r) => required.add(r));
        } else if (ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name)) {
          properties[p.name.text] = exprSchema(p.initializer, depth);
          required.add(p.name.text);
        } else if (ts.isShorthandPropertyAssignment(p)) {
          properties[p.name.text] = fill(schemaOf(checker.getTypeAtLocation(p.name)), valueOf(checker.getShorthandAssignmentValueSymbol(p), depth));
          required.add(p.name.text);
        }
      }
      return { type: "object", properties, ...(required.size ? { required: [...required] } : {}) };
    }
    if (ts.isIdentifier(node)) return valueOf(symbolOf(node), depth);
    if (ts.isPropertyAccessExpression(node)) {
      const base = exprSchema(node.expression, depth);
      return base.properties?.[node.name.text] ?? {};
    }
    if (ts.isCallExpression(node)) {
      const method = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : null;
      const callback = [...node.arguments].reverse().find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
      if (method === "map" && callback) return { type: "array", items: returnsOf(callback, depth) };
      if (method === "map" && node.arguments[0]) {
        const d = symbolOf(node.arguments[0])?.valueDeclaration;
        return { type: "array", items: d?.body ? returnsOf(d, depth) : {} };
      }
      if (method && /^(filter|slice|sort|toSorted|reverse|concat)$/.test(method)) return exprSchema(node.expression.expression, depth);
      if (node.expression.getText() === "Promise.all" && node.arguments[0]) return exprSchema(node.arguments[0], depth);
      // ตัวครอบ transaction เช่น uow.run(async (uow) => …) — ผลคือสิ่งที่ฟังก์ชันข้างในคืน
      if (callback) return returnsOf(callback, depth);
      const fn = functionOf(node);
      if (fn) return returnsOf(fn, depth);
    }
    return {};
  }

  /** ค่าของตัวแปร: ค่าเริ่มต้น + สิ่งที่ push เข้าไป */
  function valueOf(symbol, depth) {
    const d = symbol?.valueDeclaration;
    if (!d || !ts.isVariableDeclaration(d)) return {};
    const parts = d.initializer ? [exprSchema(d.initializer, depth)] : [];
    if (d.initializer && ts.isArrayLiteralExpression(d.initializer)) {
      const visit = (node) => {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "push" && node.arguments[0] && !ts.isSpreadElement(node.arguments[0]) && symbolOf(node.expression.expression) === symbol)
          parts.push({ type: "array", items: exprSchema(node.arguments[0], depth) });
        ts.forEachChild(node, visit);
      };
      visit(d.parent.parent.parent);
    }
    return union(parts);
  }

  // ── รูปแบบของค่าที่รับเข้ามา อ่านจากวิธีใช้ ──
  const evidence = (list) => {
    // ค่าที่โค้ดเทียบไว้อาจไม่ใช่ทุกค่าที่รับได้ จึงบอกเป็นคำอธิบาย ไม่ใช่ enum ที่บังคับ
    const known = list.filter((s) => s && Object.keys(s).length);
    const values = [...new Set(known.flatMap((s) => s.compared ?? []))];
    const merged = union(known.map(({ compared: _c, ...s }) => s));
    return values.length ? { ...merged, compared: values } : merged;
  };
  /** เก็บงาน: แปลง compared เป็นคำอธิบาย */
  const finish = (s) => {
    if (!s || typeof s !== "object") return s;
    if (Array.isArray(s)) return s.map(finish);
    const { compared, ...rest } = s;
    const out = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, k === "required" || k === "enum" ? v : finish(v)]));
    return Array.isArray(compared) ? { ...out, description: `ค่าที่โค้ดตรวจ: ${compared.sort().join(" | ")}` } : out;
  };

  const usesOf = (symbol, scope, depth, busy) => {
    if (!symbol || !scope || depth > 8 || busy.has(symbol)) return {};
    const next = new Set(busy).add(symbol);
    const found = [];
    const visit = (node) => {
      if (ts.isIdentifier(node) && node.text === symbol.name && !ts.isParameter(node.parent) && !(ts.isVariableDeclaration(node.parent) && node.parent.name === node)) {
        const here = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
        if (here === symbol) found.push(classify(node, depth + 1, next));
      }
      ts.forEachChild(node, visit);
    };
    visit(scope);
    return evidence(found);
  };
  const bindingUses = (name, scope, depth, busy) => {
    if (ts.isIdentifier(name)) return usesOf(checker.getSymbolAtLocation(name), scope, depth, busy);
    if (!ts.isObjectBindingPattern(name)) return {};
    return { type: "object", properties: Object.fromEntries(name.elements.filter((e) => !e.dotDotDotToken).map((e) => [(e.propertyName ?? e.name).getText(), bindingUses(e.name, scope, depth, busy)])) };
  };
  const enclosing = (node) => {
    while (node.parent && !ts.isFunctionLike(node)) node = node.parent;
    return node;
  };
  const predicateOf = (fn) => {
    const signature = fn && checker.getTypeAtLocation(fn).getCallSignatures()[0];
    const predicate = signature && checker.getTypePredicateOfSignature(signature);
    return predicate?.type ? schemaOf(predicate.type) : null;
  };
  const useful = (type) => {
    const s = type ? schemaOf(type) : {};
    return isOpen(s) ? null : s;
  };

  /** จุดอ้างถึงหนึ่งจุด → รู้อะไรเกี่ยวกับค่านั้นบ้าง */
  function classify(node, depth, busy) {
    const p = node.parent;
    if (!p) return {};
    if (ts.isParenthesizedExpression(p) || ts.isNonNullExpression(p) || ts.isAwaitExpression(p)) return classify(p, depth, busy);
    if (ts.isAsExpression(p)) {
      const cast = useful(checker.getTypeFromTypeNode(p.type));
      return cast && isComplete(cast) ? cast : evidence([cast, classify(p, depth, busy)]);
    }
    if (ts.isTypeOfExpression(p)) {
      const other = ts.isBinaryExpression(p.parent) ? p.parent.right : null;
      return other && ts.isStringLiteral(other) && ["string", "number", "boolean"].includes(other.text) ? { type: other.text } : {};
    }
    if (ts.isBinaryExpression(p)) {
      const K = ts.SyntaxKind;
      const op = p.operatorToken.kind;
      const other = p.left === node ? p.right : p.left;
      if ([K.EqualsEqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsToken].includes(op)) {
        if (ts.isStringLiteral(other)) return other.text ? { type: "string", compared: [other.text] } : {};
        if (ts.isNumericLiteral(other)) return { type: "number" };
        if (other.kind === K.TrueKeyword || other.kind === K.FalseKeyword) return { type: "boolean" };
        return {};
      }
      if (op === K.InstanceOfKeyword && p.left === node && /^(File|Blob)$/.test(p.right.getText())) return { type: "string", format: "binary" };
      if ([K.QuestionQuestionToken, K.BarBarToken].includes(op) || (op === K.AmpersandAmpersandToken && p.right === node)) return classify(p, depth, busy);
      return {};
    }
    if (ts.isSwitchStatement(p)) {
      const values = p.caseBlock.clauses.flatMap((c) => (ts.isCaseClause(c) && ts.isStringLiteral(c.expression) ? [c.expression.text] : []));
      return values.length ? { type: "string", compared: values } : {};
    }
    if (ts.isConditionalExpression(p)) return p.condition === node ? {} : classify(p, depth, busy);
    if (ts.isVariableDeclaration(p) && p.initializer === node) {
      const declared = p.type && useful(checker.getTypeFromTypeNode(p.type));
      return declared && isComplete(declared) ? declared : evidence([declared, bindingUses(p.name, enclosing(p), depth, busy)]);
    }
    if (ts.isForOfStatement(p) && p.expression === node) {
      const v = p.initializer.declarations?.[0];
      return { type: "array", items: v ? bindingUses(v.name, p.statement, depth, busy) : {} };
    }
    if (ts.isElementAccessExpression(p) && p.expression === node && ts.isStringLiteral(p.argumentExpression))
      return { type: "object", properties: { [p.argumentExpression.text]: classify(p, depth, busy) } };
    if (ts.isPropertyAccessExpression(p) && p.expression === node) {
      const name = p.name.text;
      const call = ts.isCallExpression(p.parent) && p.parent.expression === p ? p.parent : null;
      if (call && name === "catch") return classify(call, depth, busy);
      if (call && /^(filter|map|flatMap|some|every|forEach|find|join|reduce|push)$/.test(name)) {
        const fn = call.arguments[0];
        const guard = name === "filter" || name === "every" || name === "some" ? predicateOf(fn) : null;
        const own = fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && fn.parameters[0] ? bindingUses(fn.parameters[0].name, fn.body, depth, busy) : {};
        const after = name === "filter" ? classify(call, depth, busy) : {};
        return { type: "array", items: evidence([guard, guard && isComplete(guard) ? {} : own, guard && isComplete(guard) ? {} : (after.items ?? {})]) };
      }
      if (call && name === "slice") return classify(call, depth, busy);
      if (call && /^(trim|toLowerCase|toUpperCase|replace|replaceAll|startsWith|endsWith|split|normalize|match|padStart)$/.test(name)) return { type: "string" };
      if (call || name === "length") return {};
      return { type: "object", properties: { [name]: classify(p, depth, busy) } };
    }
    if ((ts.isCallExpression(p) || ts.isNewExpression(p)) && p.arguments?.includes(node)) return argument(p, node, null, depth, busy);
    if ((ts.isPropertyAssignment(p) && p.initializer === node) || ts.isShorthandPropertyAssignment(p)) {
      const contextual = ts.isPropertyAssignment(p) ? useful(checker.getContextualType(node)) : null;
      if (contextual && isComplete(contextual)) return contextual;
      const call = p.parent.parent;
      return ts.isCallExpression(call) && call.arguments.includes(p.parent) ? argument(call, p.parent, p.name.getText(), depth, busy) : (contextual ?? {});
    }
    return {};
  }

  /** ค่าถูกส่งเข้าฟังก์ชัน: ใช้ชนิดของพารามิเตอร์ ถ้ากว้างไปให้ดูว่าข้างในใช้อย่างไร */
  function argument(call, arg, field, depth, busy) {
    const callee = call.expression.getText();
    if (!field) {
      if (callee === "String") return { type: "string" };
      if (callee === "Number") return { type: "number" };
      // เรียกดูทั้งก้อน ไม่ได้บอกรูปแบบ
      if (/^(Object\.(entries|keys|values|assign)|JSON\.stringify)$/.test(callee)) return {};
      if (callee === "Boolean") return { type: "boolean" };
      if (callee === "Array.isArray") return ts.isPrefixUnaryExpression(call.parent) ? {} : { type: "array", items: {} };
    }
    const signature = checker.getResolvedSignature(call);
    const at = call.arguments.indexOf(arg);
    const predicate = signature && checker.getTypePredicateOfSignature(signature);
    if (!field && predicate?.type && predicate.parameterIndex === at) return schemaOf(predicate.type);
    const parameter = signature?.getParameters()[at];
    let declared = parameter ? useful(checker.getTypeOfSymbolAtLocation(parameter, call)) : null;
    if (field) declared = declared?.properties?.[field] ?? null;
    if (declared && isComplete(declared)) return declared;
    const fn = functionOf(call);
    const name = fn?.parameters[at]?.name;
    let used = name ? bindingUses(name, fn.body, depth, busy) : {};
    if (field) used = used.properties?.[field] ?? {};
    return evidence([declared, used]);
  }

  const usageSchema = (node) => finish(classify(node, 0, new Set()));

  /** ชื่อ query ที่ handler อ่านจาก URLSearchParams (ตามเข้าไปในฟังก์ชันที่รับต่อ) */
  function queryNames(handler, depth = 0, out = new Map()) {
    const isParams = (e) => checker.getTypeAtLocation(e).getSymbol()?.getName() === "URLSearchParams";
    const visit = (node) => {
      if (ts.isCallExpression(node)) {
        if (ts.isPropertyAccessExpression(node.expression) && /^(get|getAll|has)$/.test(node.expression.name.text) && node.arguments[0] && ts.isStringLiteral(node.arguments[0]) && isParams(node.expression.expression)) {
          const name = node.arguments[0].text;
          const many = node.expression.name.text === "getAll";
          const { type: _t, ...hint } = usageSchema(node);
          const schema = many ? { type: "array", items: { type: "string" } } : { type: "string", ...(hint.description ? { description: hint.description } : {}) };
          if (!out.has(name) || schema.description) out.set(name, schema);
        } else if (depth < 2 && node.arguments.some(isParams)) {
          const fn = functionOf(node);
          if (fn) queryNames(fn, depth + 1, out);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(handler);
    return out;
  }

  /** รูปแบบของพารามิเตอร์ตัวหนึ่งของฟังก์ชัน อ่านจากวิธีใช้ข้างใน */
  const parameterSchema = (fn, index) => (fn?.body && fn.parameters[index] ? finish(bindingUses(fn.parameters[index].name, fn.body, 0, new Set())) : {});

  return { schemaOf, exprSchema, returnsOf, usageSchema, parameterSchema, queryNames };
}
