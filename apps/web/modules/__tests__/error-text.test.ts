import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { errorText, setErrorDictionary, toEnglish } from "../../lib/error-text";

const read = (file: string) => JSON.parse(readFileSync(new URL(`../../messages/${file}`, import.meta.url), "utf8")) as Record<string, string>;
const dictionary = { ...read("errors-shell2.en.json"), ...read("errors.en.json") };

test("ค่าแทรกใน errors.en.json ตรงกันทั้งสองฝั่ง และไม่มีคำแปลว่าง", () => {
  const slots = (s: string) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort().join();
  for (const [th, en] of Object.entries(dictionary)) {
    assert.ok(en.trim(), th);
    assert.equal(slots(en), slots(th), th);
  }
});

test("แปลข้อความตายตัวและข้อความที่แทรกค่า · ไม่รู้จัก = คงเดิม", () => {
  setErrorDictionary(dictionary);
  assert.equal(toEnglish("รหัสผ่านไม่ถูกต้อง"), "Incorrect password");
  assert.equal(toEnglish("บันทึกไม่สำเร็จ (รหัส 500)"), "Could not save (code 500)");
  assert.equal(toEnglish("ข้อความที่ผู้ใช้พิมพ์เอง"), "ข้อความที่ผู้ใช้พิมพ์เอง");
  assert.equal(toEnglish("เฉพาะกิจ งานเร่ง"), "เฉพาะกิจ งานเร่ง");
});

test("หน้าไม่ใช่ภาษาอังกฤษ = ได้ข้อความเดิม", () => {
  assert.equal(errorText("รหัสผ่านไม่ถูกต้อง"), "รหัสผ่านไม่ถูกต้อง");
});
