import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { messagesFor, navWord, resolveLocale, translateModules } from "../../lib/i18n";

const modulesDir = join(dirname(fileURLToPath(import.meta.url)), "..");

test("ปิดอยู่ = ไทยเสมอ · เปิดแล้วจึงอ่านจาก cookie", () => {
  assert.equal(resolveLocale("en", {}), "th");
  assert.equal(resolveLocale("en", { I18N: "1" }), "en");
  assert.equal(resolveLocale("xx", { I18N: "1" }), "th");
  const mods = [{ name: "ระบบบุคคล", menus: [{ label: "ลงเวลา", shortLabel: "ผิดปกติ" }] }];
  assert.equal(translateModules("th", mods), mods);
  assert.deepEqual(translateModules("en", mods), [{ name: "HR", menus: [{ label: "Clock in", shortLabel: "Exceptions" }] }]);
});

test("ทุกคำในเมนูของทุกโมดูลมีคำแปล และข้อความ UI ครบทั้งสองภาษา", () => {
  const missing = new Set<string>();
  for (const dir of readdirSync(modulesDir)) {
    const file = join(modulesDir, dir, "manifest.ts");
    if (!existsSync(file)) continue;
    for (const m of readFileSync(file, "utf8").matchAll(/\b(?:name|label|shortLabel|group): *"([^"]*[ก-๙][^"]*)"/g)) {
      if (navWord("en", m[1]!) === m[1]) missing.add(m[1]!);
    }
  }
  assert.deepEqual([...missing], []);
  assert.deepEqual(Object.keys(messagesFor("en").ui).sort(), Object.keys(messagesFor("th").ui).sort());
});

test("th.json กับ en.json มีคีย์ชุดเดียวกันทุกชั้น", () => {
  const keys = (o: object, prefix = ""): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? keys(v, `${prefix}${k}.`) : [prefix + k])).sort();
  assert.deepEqual(keys(messagesFor("en")), keys(messagesFor("th")));
});

test("พจนานุกรมฝั่ง client (ฝังในชุด JavaScript) ตรงกับชุดฝั่ง server ยกเว้น people.page", async () => {
  for (const locale of ["th", "en"] as const) {
    const { clientMessages } = locale === "th" ? await import("../../lib/i18n-client-th") : await import("../../lib/i18n-client-en");
    const all = messagesFor(locale);
    assert.deepStrictEqual(clientMessages, { ...all, people: { ui: all.people.ui } });
  }
});
