// TOR แถว 153: แบ่งหน้าฝั่งเซิร์ฟเวอร์ต้องได้ผลเท่าการกรองในเบราว์เซอร์แบบเดิมทุกแท็บ/เดือน/ตัวกรอง/คำค้น
import assert from "node:assert/strict";
import test from "node:test";

import { filterRows, fromQuery, isMonthly, summarize, tabCounts, toQuery, type ListFilter } from "../requests/lib/list-page";
import type { ListRow } from "../requests/components/request-list";
import { canLoadMore } from "../requests/components/use-scroll-paging";

let seed = 7;
const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
const pick = <T,>(list: T[]) => list[rand(list.length)]!;
const rows = Array.from({ length: 600 }, (_, i) => ({
  id: String(i), code: `RQ-${i}`, kind: pick(["ot", "expense", "advance"]), title: pick(["ค่าน้ำมัน", "OT ดึก", "ซื้อของ"]), meta: pick(["บ้าน A", ""]),
  beneficiaryName: pick(["สมชาย", "มาลี"]), beneficiaryKind: pick(["staff", "worker", "vendor"]), beneficiaryLabel: "", createdByName: pick(["ก", "ข"]),
  workDate: `2026-${pick(["10", "11", "12"])}-${String(1 + rand(28)).padStart(2, "0")}`, amount: rand(5000), amountHidden: rand(9) === 0,
  status: { label: "", tone: "slate" }, waitingMe: rand(5) === 0, toPay: rand(5) === 0, mine: rand(3) === 0, open: rand(2) === 0,
})) as unknown as ListRow[];

/** ตรรกะเดิมในหน้าจอ ก่อนแยกออกมา — เก็บไว้เป็นตัวเทียบ */
function original(f: ListFilter) {
  const needle = f.q.trim().toLowerCase();
  const monthly = (f.tab === "all" || f.tab === "mine") && !f.q.trim();
  const list = rows.filter(
    (r) =>
      !(monthly && !r.workDate.startsWith(f.viewMonth)) && !(f.tab === "me" && !r.waitingMe) && !(f.tab === "pay" && !r.toPay) &&
      !(f.tab === "mine" && !r.mine) && !(f.tab === "open" && !r.open) && !(f.kinds.length > 0 && !f.kinds.includes(r.kind)) &&
      !(f.who && r.beneficiaryKind !== f.who) && !(needle && ![r.code, r.title, r.beneficiaryName, r.createdByName, r.meta].some((s) => s.toLowerCase().includes(needle))),
  );
  return monthly ? [...list].sort((a, b) => b.workDate.localeCompare(a.workDate)) : list;
}

test("ทุกชุดตัวกรอง: ต่อทุกหน้าเข้าด้วยกัน = รายการเดิม · ยอดรวมตรง", () => {
  let cases = 0;
  for (const tab of ["me", "pay", "mine", "open", "all"] as const)
    for (const viewMonth of ["2026-10", "2026-12", "2027-01"])
      for (const kinds of [[], ["ot"], ["ot", "advance"]] as ListFilter["kinds"][])
        for (const who of [null, "worker"] as ListFilter["who"][])
          for (const q of ["", "น้ำมัน", "rq-1", "ไม่มีแน่"]) {
            const f: ListFilter = { tab, viewMonth, kinds, who, q };
            const expected = original(f);
            const back = fromQuery(Object.fromEntries(new URLSearchParams(toQuery(f, 80))), { tab: "all", viewMonth: "2000-01" });
            assert.deepEqual(back, { filter: f, limit: 80 });
            const shown = filterRows(rows, back.filter);
            assert.deepEqual(shown.map((r) => r.id), expected.map((r) => r.id));
            const s = summarize(shown);
            assert.equal(s.total, expected.length);
            assert.equal(s.sum, expected.reduce((t, r) => t + (r.amountHidden ? 0 : r.amount), 0));
            assert.equal(s.hidden, expected.filter((r) => r.amountHidden).length);
            for (const [d, v] of Object.entries(s.days)) assert.equal(v.count, expected.filter((r) => r.workDate === d).length);
            cases++;
          }
  assert.equal(cases, 360);
  assert.equal(tabCounts(rows).me, rows.filter((r) => r.waitingMe).length);
});

// ช่วงวันที่สร้างใบ (21/12/2569): กรองตามวันที่สร้าง รวมปลายสองข้าง ใช้ได้ทุกแท็บ และไม่ผูกกับเดือนที่ดูอยู่
const dated = rows.map((r, i) => ({ ...r, createdDate: `2026-12-${String(1 + (i % 28)).padStart(2, "0")}` })) as ListRow[];
const base: ListFilter = { tab: "all", viewMonth: "2026-10", kinds: [], who: null, q: "" };

test("ช่วงวันที่สร้าง: ได้เฉพาะใบในช่วง (รวมวันต้น-ปลาย) และข้ามตัวกรองเดือน", () => {
  const f: ListFilter = { ...base, from: "2026-12-05", to: "2026-12-10" };
  const shown = filterRows(dated, f);
  assert.ok(shown.length > 0);
  assert.ok(shown.every((r) => r.createdDate >= "2026-12-05" && r.createdDate <= "2026-12-10"));
  assert.equal(shown.length, dated.filter((r) => r.createdDate >= "2026-12-05" && r.createdDate <= "2026-12-10").length);
  // ใส่ช่วงแล้วไม่ใช่มุมมองรายเดือน (viewMonth = ต.ค. แต่ยังเห็นใบเดือน ธ.ค.)
  assert.equal(isMonthly(f), false);
  assert.equal(isMonthly(base), true);
});

test("ช่วงวันที่สร้าง: ใส่ด้านเดียวได้ · ไม่ใส่เลย = เหมือนเดิมทุกอย่าง", () => {
  const onlyFrom = filterRows(dated, { ...base, from: "2026-12-20" });
  assert.ok(onlyFrom.every((r) => r.createdDate >= "2026-12-20"));
  const onlyTo = filterRows(dated, { ...base, to: "2026-12-03" });
  assert.ok(onlyTo.every((r) => r.createdDate <= "2026-12-03"));
  assert.deepEqual(filterRows(dated, base).map((r) => r.id), original(base).map((r) => r.id));
});

test("ช่วงวันที่สร้าง: ผ่าน query แล้วกลับมาเท่าเดิม · ค่าเพี้ยนถูกทิ้ง", () => {
  const f: ListFilter = { ...base, from: "2026-12-05", to: "2026-12-10" };
  const back = fromQuery(Object.fromEntries(new URLSearchParams(toQuery(f, 40))), { tab: "all", viewMonth: "2000-01" });
  assert.deepEqual(back.filter, f);
  const bad = fromQuery({ tab: "all", m: "2026-12", from: "ไม่ใช่วันที่", to: "2026-13" }, { tab: "all", viewMonth: "2000-01" });
  assert.equal("from" in bad.filter, false);
  assert.equal("to" in bad.filter, false);
});

test("คำค้นยาว/วันที่เพี้ยน: ข้อความคำขอฝั่งหน้าจอกับเซิร์ฟเวอร์ตรงกัน (ไม่ค้างเป็นสีจาง)", () => {
  const f: ListFilter = { ...base, q: "ก".repeat(150), from: "12026-12-05", to: "2026-12-10" };
  const query = toQuery(f, 40);
  const back = fromQuery(Object.fromEntries(new URLSearchParams(query)), { tab: "all", viewMonth: "2000-01" });
  assert.equal(toQuery(back.filter, back.limit), query);
});

test("ทยอยโหลด: ของชุดปัจจุบันยังไม่มา ไม่ขอชุดถัดไป", () => {
  assert.equal(canLoadMore(40, 600, 40), true);
  assert.equal(canLoadMore(80, 600, 40), false); // เซิร์ฟเวอร์ยังส่งมาแค่ 40
  assert.equal(canLoadMore(80, 600, 600), true); // แบบเดิม: มีครบในเครื่องแล้ว
  assert.equal(canLoadMore(600, 600, 600), false);
});

test("สรุป: นับคนไม่ซ้ำ (ไม่สนตัวพิมพ์/ช่องว่างหัวท้าย) และวันทำงานไม่ซ้ำ", () => {
  const pick2 = [
    { ...dated[0]!, beneficiaryName: "สมชาย", workDate: "2026-12-01", amount: 100, amountHidden: false },
    { ...dated[1]!, beneficiaryName: " สมชาย ", workDate: "2026-12-01", amount: 50, amountHidden: false },
    { ...dated[2]!, beneficiaryName: "มาลี", workDate: "2026-12-02", amount: 10, amountHidden: true },
  ] as ListRow[];
  const s = summarize(pick2);
  assert.equal(s.people, 2);
  assert.equal(Object.keys(s.days).length, 2);
  assert.equal(s.total, 3);
  assert.equal(s.sum, 150);
  assert.equal(s.hidden, 1);
});
