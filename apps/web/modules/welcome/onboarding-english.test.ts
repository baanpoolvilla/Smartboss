import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import dictionary from "@/messages/onboarding.en.json";
import { trialMessage } from "@/lib/billing/trial-stage";
import { BUSINESS_TYPES } from "@/lib/onboarding/business-types";
import { JOIN_CUES, SIGNUP_CUES } from "@/lib/onboarding/coach-cues";
import { MODULE_GUIDES, ROLE_FIRST_DAY, tourName, tourSteps } from "@/lib/onboarding/guides";
import { rightsOf } from "@/lib/onboarding/rights";
import { makeTranslator, onboardingText, translateData } from "@/lib/onboarding/translate";

const ROOT = path.resolve(__dirname, "../..");
const THAI = /[ก-ฺเ-๛]/;
const tr = makeTranslator(dictionary);
const FILES = ["guides", "coach-cues", "next-step", "rights", "progress", "roles"];
/** ค่าที่ไม่ได้ขึ้นจอผ่านพจนานุกรมนี้: ตัวเลือก CSS และคำที่ใช้หาปุ่มบนจอ */
const SKIP_PROPS = new Set(["h", "btn", "css", "at"]);

function literals(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(path.join(ROOT, "lib/onboarding", `${file}.ts`), "utf8"), ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  (function visit(node: ts.Node) {
    if (ts.isRegularExpressionLiteral(node)) return;
    if (ts.isStringLiteralLike(node) && THAI.test(node.text)) {
      const prop = ts.isPropertyAssignment(node.parent) ? node.parent.name.getText() : "";
      if (!SKIP_PROPS.has(prop)) out.push(node.text);
      return;
    }
    if (ts.isTemplateExpression(node) && THAI.test(node.getText())) {
      out.push(node.head.text + node.templateSpans.map((s, i) => `{${i}}${s.literal.text}`).join(""));
    }
    ts.forEachChild(node, visit);
  })(source);
  return out;
}

const texts = (data: unknown): string[] => {
  if (typeof data === "string") return [data];
  if (!data || typeof data !== "object") return [];
  return Object.entries(data).flatMap(([k, v]) => (["h", "btn", "css", "at", "hEn", "btnEn", "dept"].includes(k) ? [] : texts(v)));
};
const stillThai = (data: unknown) => texts(translateData(data, tr)).filter((s) => THAI.test(s));

describe("ข้อความสอนใช้งานภาษาอังกฤษ", () => {
  it("ทุกประโยคไทยในโฟลเดอร์ onboarding มีคำอังกฤษ", () => {
    const missing = FILES.flatMap(literals).filter((s) => !(s in dictionary));
    expect([...new Set(missing)]).toEqual([]);
  });

  it("ช่องว่าง {n} ของคำแปลตรงกับต้นฉบับ", () => {
    const holes = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
    expect(Object.entries(dictionary).filter(([th, en]) => holes(th) !== holes(en))).toEqual([]);
  });

  it("บทเรียน คู่มือ และตัวนำสอนแปลครบ", () => {
    // ห้องรวมทั้งบริษัทเป็นชื่อห้องที่บันทึกไว้ หน้าจออังกฤษยังเห็นเป็นไทย คำแนะนำจึงอ้างชื่อไทย
    const left = stillThai([MODULE_GUIDES, ROLE_FIRST_DAY, SIGNUP_CUES, JOIN_CUES, tourSteps("start"), tourSteps("module:hr")]).filter((s) => !s.includes('"ห้องรวมทั้งบริษัท"'));
    expect(left).toEqual([]);
    expect(tr(tourName("module:hr"))).toBe("Set up HR");
  });

  it("ใครทำอะไรได้: แปลประโยคที่ประกอบ แต่คงชื่อแผนก", () => {
    const rights = rightsOf({ roles: ["MANAGER"], permissions: ["hr.access", "report_task.access"], modules: ["hr", "report_task"], boss: "Boss", headOf: ["ฝ่ายขาย"] });
    const en = translateData(rights, tr);
    expect(en.can).toContain("See and review the work of people in ฝ่ายขาย");
    expect([...en.can, ...en.cannot].filter((s) => THAI.test(s.replace("ฝ่ายขาย", "")))).toEqual([]);
  });

  it("ข้อความจากการ์ดขั้นต่อไปที่ประกอบจากตัวเลขและวันที่", () => {
    expect(tr("มีใบลารออนุมัติ 3 ใบ")).toBe("3 leave requests waiting for approval");
    expect(tr("ทดลองใช้ฟรี เหลือ 5 วัน · ดูราคา")).toBe("Free trial: 5 days left · See price");
    expect(tr("ถึงวันศุกร์ที่ 2 มกราคม เวลา 09:00 น.")).toBe("Until Friday 2 January at 09:00");
    // ชื่อที่บังเอิญขึ้นต้นเหมือนประโยคในพจนานุกรมต้องไม่ถูกแปลครึ่ง ๆ
    expect(tr("ตั้งค่าเครื่องพิมพ์ชั้น 2")).toBe("ตั้งค่าเครื่องพิมพ์ชั้น 2");
  });

  it("ข้อความช่วงทดลองใช้ที่ประกอบจริงแปลครบทุกขั้น", () => {
    const end = new Date("2027-01-02T02:00:00Z");
    const left = ([7, 3, 1, 0] as const).flatMap((stage) => Object.values(trialMessage(stage, end)).map(tr)).filter((s) => THAI.test(s));
    expect(left).toEqual([]);
  });

  it("ภาษาไทยได้ออบเจ็กต์เดิม", async () => {
    expect(await onboardingText(MODULE_GUIDES, false)).toBe(MODULE_GUIDES);
    expect(await onboardingText(BUSINESS_TYPES, false)).toBe(BUSINESS_TYPES);
  });

  it("คำอังกฤษที่ใช้หาปุ่ม/หัวข้อมีอยู่จริงในคำแปลของหน้าจอ", () => {
    const shown: string[] = [];
    const collect = (v: unknown) => (typeof v === "string" ? shown.push(v) : v && typeof v === "object" && Object.values(v).forEach(collect));
    for (const name of readdirSync(path.join(ROOT, "messages"))) {
      if (/(^en|\.en|^en-more)\.json$|^en(-more)?\.json$/.test(name) && !name.startsWith("onboarding")) collect(JSON.parse(readFileSync(path.join(ROOT, "messages", name), "utf8")));
    }
    collect(readFileSync(path.join(ROOT, "modules/daily_worker/i18n.ts"), "utf8"));
    const all = shown.join("\n");
    const source = ["guides", "coach-cues"].map((f) => readFileSync(path.join(ROOT, "lib/onboarding", `${f}.ts`), "utf8")).join("\n");
    // "to Clock in" ประกอบจาก "Tap 2 times to {what}" + "Clock in"
    const words = [...source.matchAll(/\b(?:hEn|btnEn): "([^"]+)"|(?:aria-label|placeholder)='([A-Za-z][^']*)'/g)].map((m) => (m[1] ?? m[2])!).filter((w) => w !== "to Clock in");
    expect(words.length).toBeGreaterThan(50);
    expect(words.filter((w) => !all.includes(w))).toEqual([]);
  });
});
