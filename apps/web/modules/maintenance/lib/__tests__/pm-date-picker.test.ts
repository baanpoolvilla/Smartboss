// ปฏิทินเลือกวัน PM (ฟอร์มเพิ่มแผน — "เลือกวันเองจากปฏิทิน") เรนเดอร์จริงแล้วเช็ก HTML
import assert from "node:assert/strict";
import test from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";

// tsx รันเทสต์ด้วย JSX แบบเก่า (React.createElement) — Next ใช้แบบอัตโนมัติ จึงไม่ต้องมีตัวนี้ในโค้ดจริง
(globalThis as { React?: typeof React }).React = React;

import { messagesFor } from "../../../../lib/i18n";
import { PmDatePicker, mdShort } from "../../components/pm-date-picker";
import { cleanFixedDates, firstLockedRound } from "../pm-schedule";

const noop = () => undefined;
const render = (value: string[], today = "2026-12-21") => renderToStaticMarkup(
  // ครอบแบบเดียวกับ app/layout.tsx — ข้อความมาจากไฟล์ภาษา (I18N ปิด = ไทย)
  createElement(NextIntlClientProvider, { locale: "th", messages: messagesFor("th"), timeZone: "Asia/Bangkok", children: createElement(PmDatePicker, { value, onChange: noop, today }) }),
);

test("เปิดมาที่เดือนปัจจุบัน (พ.ศ.) และมีครบ 31 วันของ ธ.ค.", () => {
  const html = render([]);
  assert.match(html, /ธันวาคม 2569/);
  for (const d of [1, 15, 31]) assert.match(html, new RegExp(`aria-label="${d} ธันวาคม"`));
  assert.doesNotMatch(html, /aria-label="32 ธันวาคม"/);
});

test("ยังไม่เลือก: บอกวิธีใช้ ไม่มีป้ายวัน ไม่มีปุ่มล้าง", () => {
  const html = render([]);
  assert.match(html, /ยังไม่ได้เลือก/);
  assert.match(html, /0 วัน/);
  assert.doesNotMatch(html, /ล้างทั้งหมด/);
});

test("วันที่เลือก (ธ.ค.): วงกลมกรมท่าเข้ม aria-pressed=true · วันอื่นไม่ใช่ · มีป้ายและปุ่มล้าง", () => {
  const html = render(["12-05", "12-25", "03-10"]);
  assert.match(html, /aria-pressed="true"[^>]*aria-label="5 ธันวาคม"/);
  assert.match(html, /aria-pressed="true"[^>]*aria-label="25 ธันวาคม"/);
  assert.match(html, /aria-pressed="false"[^>]*aria-label="6 ธันวาคม"/);
  // ไม่ใช้สีเขียวเป็นสถานะเลือก (เขียว = เสร็จ)
  assert.doesNotMatch(html, /brand-green/);
  assert.match(html, /bg-\(--brand-navy\)/);
  // ป้ายรายการ: ทั้ง 3 วัน (รวมเดือนที่ไม่ได้เปิดอยู่) + จำนวน
  assert.match(html, /3 วัน · ซ้ำทุกปี/);
  assert.match(html, /5 ธ\.ค\./);
  assert.match(html, /25 ธ\.ค\./);
  assert.match(html, /10 มี\.ค\./);
  assert.match(html, /ล้างทั้งหมด/);
});

test("วันนี้มีกรอบ (ถ้าไม่ได้ถูกเลือก) และเลือกวันนี้แล้วเป็นวงกลมเข้ม", () => {
  assert.match(render([]), /border border-\(--ink-soft\)[^>]*aria-label="21 ธันวาคม"|aria-label="21 ธันวาคม"/);
  assert.match(render(["12-21"]), /aria-pressed="true"[^>]*aria-label="21 ธันวาคม"/);
});

test("ป้ายวัน: mdShort และการเรียง/ตัดซ้ำของ cleanFixedDates", () => {
  assert.equal(mdShort("03-05"), "5 มี.ค.");
  assert.equal(mdShort("12-31"), "31 ธ.ค.");
  assert.deepEqual(cleanFixedDates(["12-05", "01-20", "12-05", "02-30", "13-01", "abc"]), ["01-20", "12-05"]);
});

test("รอบแรก = วันที่เลือกวันแรกตั้งแต่วันนี้เป็นต้นไป (ข้ามปีได้)", () => {
  const today = new Date("2026-12-21T00:00:00.000Z");
  const first = (picked: string[]) => firstLockedRound(cleanFixedDates(picked), today).toISOString().slice(0, 10);
  assert.equal(first(["12-25", "03-10"]), "2026-12-25");
  assert.equal(first(["12-21", "03-10"]), "2026-12-21"); // วันนี้นับ
  assert.equal(first(["01-05", "03-10"]), "2027-01-05"); // ปีหน้า
  assert.equal(first(["12-20"]), "2027-12-20"); // วันเดียวที่ผ่านไปแล้ว → ปีหน้า
});
