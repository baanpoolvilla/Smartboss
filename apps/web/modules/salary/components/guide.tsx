"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";

import { card, hint } from "./ui";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { ceoText } from "@/lib/ceo-title-shared";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";
/*
 * คู่มือเงินเดือน (HR / CEO) — ทำอะไรวันไหน · ปีละครั้ง · คำศัพท์ · คำถามที่เจอบ่อย · ค้นหาได้
 * เนื้อหาเป็นภาษาคน เขียนจากคำถามที่คาดว่าจะเจอจริงตอนทดสอบระบบ — กำหนดยื่นแบบอ้างกฎหมายปัจจุบัน
 */

const TERMS: { name: string; text: string; ex: string }[] = [
  { name: "ประกันสังคม", text: "หัก 5% ของค่าจ้าง คิดจากค่าจ้างที่มีขั้นต่ำและเพดาน (ตั้งที่ ตั้งค่า) บริษัทจ่ายสมทบเพิ่มเท่ากัน", ex: "เงินเดือน 32,500 เกินเพดาน 17,500 → 17,500 × 5% = 875" },
  { name: "ภาษีหัก ณ ที่จ่าย", text: "บริษัทหักภาษีเงินเดือนไว้ทุกเดือนแทนพนักงานแล้วนำส่งสรรพากร คิดจากรายได้ทั้งปีแล้วเฉลี่ย", ex: "เงินเดือน 45,000 → ภาษีทั้งปี 14,450 → เดือนละ 1,204.17" },
  { name: "ค่าใช้จ่าย 50%", text: "กฎหมายให้หักจากเงินได้ก่อนคิดภาษี 50% แต่ไม่เกิน 100,000 ต่อปี ไม่ต้องมีใบเสร็จ", ex: "ทั้งปี 180,000 → หัก 90,000 · ทั้งปี 540,000 → หักแค่ 100,000" },
  { name: "ล.ย.01", text: "แบบที่พนักงานแจ้งค่าลดหย่อน (คู่สมรส ลูก พ่อแม่ ประกัน ฯลฯ) ให้บริษัทหักภาษีได้ใกล้ภาษีจริง", ex: "ลูก 2 คน = ลดหย่อน 60,000 → ภาษีรายเดือนลดลง" },
  { name: "ยอดยกมา", text: "เงินได้/ภาษี/ประกันสังคม ตั้งแต่ ม.ค. ถึงก่อนเริ่มใช้ระบบ ใส่ครั้งเดียวต่อปีที่หน้าพนักงาน ภาษีจะตรงเป๊ะ", ex: "เริ่มใช้ ต.ค. → ใส่ยอดรวม ม.ค.–ก.ย. จาก Excel/ระบบเดิม" },
  { name: "เงินได้ไม่ประจำ", text: "OT โบนัส รางวัล — คิดภาษีทั้งก้อนในเดือนที่ได้ ไม่เฉลี่ย 12 เดือน เดือนนั้นภาษีจึงสูงกว่าปกติ", ex: "โบนัส 30,000 เดือน ธ.ค. → ภาษีเพิ่มเฉพาะเดือน ธ.ค." },
  { name: "÷ 30 วัน", text: "เข้า/ออกกลางงวด ขึ้นเงินเดือนกลางงวด หรือลาไม่รับค่าจ้าง คิดวันละ เงินเดือน ÷ 30 ทุกเดือน", ex: "เงินเดือน 15,000 ลาไม่รับค่าจ้าง 2 วัน → หัก 1,000" },
  { name: "ภ.ง.ด.1", text: "แบบยื่นภาษีเงินเดือนรายเดือน ยื่นพร้อมเงินภาษีที่หักไว้ ภายในวันที่ 7 ของเดือนถัดไป (ออนไลน์ได้ถึงวันที่ 15)", ex: "จ่ายเงินเดือน ต.ค. → ยื่นภายใน 7 พ.ย. (ออนไลน์ 15 พ.ย.)" },
  { name: "สปส.1-10", text: "แบบนำส่งเงินประกันสังคมรายเดือน ทั้งส่วนลูกจ้างและบริษัท ภายในวันที่ 15 ของเดือนถัดไป", ex: "จ่ายเงินเดือน ต.ค. → ส่งภายใน 15 พ.ย." },
  { name: "50 ทวิ", text: "หนังสือรับรองการหักภาษีทั้งปีที่บริษัทให้พนักงาน ใช้ยื่นภาษีประจำปีของพนักงานเอง", ex: "ให้พนักงานภายในเดือน ก.พ. ของปีถัดไป" },
  { name: "ปรับปรุงงวดก่อน", text: "รายการแก้ยอดของเดือนที่จ่ายไปแล้ว (จ่ายแล้วล็อก แก้ย้อนไม่ได้) จ่ายขาดใส่ปรับเพิ่ม จ่ายเกินใส่ปรับลด", ex: "ต.ค. ลืม OT 500 → ใส่ปรับเพิ่ม 500 ในรอบ พ.ย." },
];

const FAQ: { q: string; a: string }[] = [
  { q: "ทำไมเดือนนี้ภาษีไม่เท่าเดือนก่อน", a: "สาเหตุที่พบบ่อย:\n• มี OT/โบนัสเดือนนี้ (เงินได้ไม่ประจำ คิดภาษีทั้งก้อนในเดือนที่ได้)\n• ขึ้นเงินเดือน → ระบบประมาณรายได้ทั้งปีใหม่\n• เพิ่มค่าลดหย่อนตาม ล.ย.01 → ภาษีลดลง\n• ใส่ยอดยกมา → ภาษีปรับให้ตรงทั้งปี\nกดชื่อพนักงาน → ภาษีหัก ณ ที่จ่าย → \"ดูวิธีคิดทีละขั้น\" จะเห็นตัวเลขทุกขั้น" },
  { q: "อนุมัติแล้วเจอว่าผิด ทำยังไง", a: "ยังไม่กด \"บันทึกการจ่ายเงินเดือน\" → CEO กด \"ยกเลิกอนุมัติ (ส่งกลับแก้)\" แล้ว HR แก้ส่งใหม่\nกดบันทึกจ่ายแล้ว → รอบล็อกถาวร (กันตัวเลขเปลี่ยนหลังโอน) แก้ในรอบเดือนถัดไปด้วยรายการ \"ปรับปรุงงวดก่อน\" — จ่ายขาดใส่ปรับเพิ่ม จ่ายเกินใส่ปรับลด" },
  { q: "พนักงานคนนี้ไม่ขึ้นในรอบเงินเดือน", a: "ดูกล่อง \"ไม่อยู่ในรอบนี้\" ในหน้ารอบ จะบอกเหตุผล:\n• ยังไม่ได้ใส่เงินเดือน → รายชื่อพนักงาน › ใส่เงินเดือน แล้วกด \"ดึงข้อมูลใหม่\"\n• เป็นคนงานรายวัน → จ่ายที่เมนูคนงาน\n• วันเริ่มงานหลังวันตัดงวด → จะขึ้นรอบหน้า\n• HR กด \"ไม่จ่ายงวดนี้\" ไว้ → กด \"เอากลับเข้ารอบ\"" },
  { q: "OT ของพนักงานไม่ขึ้น", a: "• ใบ OT ยังไม่อนุมัติ (ดูที่ เบิกจ่าย & OT)\n• อนุมัติหลังสร้างรอบ → กด \"ดึงข้อมูลใหม่\"\n• อนุมัติหลังจ่ายเดือนนั้นไปแล้ว → เข้ารอบเดือนถัดไปเอง ไม่หาย\n• เป็นคนงานรายวัน → OT เข้าบัญชีค่าแรงในเมนูคนงาน ไม่เข้าเงินเดือน" },
  { q: "ทำไมบางคนไม่อยู่ในไฟล์โอน", a: "คนที่รับเงินสด หรือยังไม่มีเลขบัญชี จะอยู่ท้ายไฟล์ในหัวข้อ \"ไม่อยู่ในไฟล์โอน\" · จ่ายเงินสดแล้วให้พนักงานกด \"ได้รับเงินสดแล้ว\" ในสลิปของตัวเอง" },
  { q: "เบิกล่วงหน้าเยอะจนยอดสุทธิติดลบ ส่งอนุมัติไม่ได้", a: "กดชื่อคนนั้น › ที่รายการเบิกล่วงหน้ากด \"เลื่อนไปหักงวดหน้า\" หรือลดรายการหักอื่น · CEO จะเห็นว่าเลื่อนหักในกล่อง \"ควรดู\"" },
  { q: "เริ่มใช้ระบบกลางปี ต้องทำอะไรเพิ่ม", a: "ใส่ \"ยอดยกมา\" ของแต่ละคนครั้งเดียว (เงินได้ ภาษี ประกันสังคม ตั้งแต่ ม.ค. ถึงก่อนเริ่มใช้ระบบ) ที่ รายชื่อพนักงาน › คนนั้น › ภาษีหัก ณ ที่จ่าย · ไม่ใส่ระบบยังใช้ได้ แต่ภาษีเป็นค่าประมาณ และแถวนั้นจะมี ⚠ เตือน" },
  { q: "ตอนเพิ่มรายการ ติ๊ก \"คิดภาษี\" / \"นับเป็นค่าจ้างประกันสังคม\" อันไหน", a: "โดยทั่วไป:\n• ค่าตำแหน่ง เบี้ยขยัน (ได้ทุกเดือน) → ติ๊กทั้งสอง\n• โบนัส รางวัล (นาน ๆ ครั้ง) → คิดภาษี แต่ไม่นับประกันสังคม\n• ค่าเดินทางตามจริงที่มีใบเสร็จ → ไม่ติ๊กทั้งสอง\nไม่แน่ใจให้ถามนักบัญชี · ตั้งชื่อรายการถาวรที่ ตั้งค่า แล้วไม่ต้องติ๊กทุกครั้ง" },
  { q: "ใครเห็นเงินเดือนได้บ้าง", a: "CEO และคนที่ CEO เลือก (ตั้งค่า › ใครเห็น/แก้ข้อมูลเงินเดือนได้) เท่านั้น · HR คนอื่นและผู้ดูแลบริษัท (IT) ไม่เห็น · พนักงานเห็นสลิปของตัวเอง · คนทำเงินเดือนแก้ของตัวเองไม่ได้ ต้องให้ CEO แก้ — เว้นแต่ CEO เปิด “คนในรายชื่อแก้ข้อมูลเงินเดือนของตัวเองได้” (ทุกครั้ง CEO ได้แจ้งเตือน หน้าอนุมัติขึ้นป้าย “แก้โดยเจ้าตัว” และรอบนั้นต้องให้ CEO อนุมัติ)" },
  { q: "อัตราประกันสังคม/ภาษีเปลี่ยน ต้องแก้โปรแกรมไหม", a: "ไม่ต้อง — ไปที่ ตั้งค่า › เพิ่มอัตราใหม่ พร้อม \"วันมีผล\" ระบบใช้อัตราใหม่กับงวดที่จ่ายตั้งแต่วันนั้น งวดเก่ายังคิดด้วยอัตราเดิม" },
];

const EN_TERMS: typeof TERMS = [
  { name: "Social security", text: "5% of wages is deducted, on wages between the minimum and the cap (set in Settings); the company contributes the same amount", ex: "Salary 32,500 is above the 17,500 cap → 17,500 × 5% = 875" },
  { name: "Withholding tax", text: "The company deducts salary tax from employees every month and remits it to the Revenue Department, calculated on the whole year's income and averaged", ex: "Salary 45,000 → annual tax 14,450 → 1,204.17 per month" },
  { name: "50% expenses", text: "The law lets 50% be deducted from income before tax, up to 100,000 per year, no receipts needed", ex: "180,000 a year → deduct 90,000 · 540,000 a year → deduct only 100,000" },
  { name: "L.Y.01", text: "The form where employees declare allowances (spouse, children, parents, insurance etc.) so the company withholds tax close to the real amount", ex: "2 children = 60,000 allowance → monthly tax goes down" },
  { name: "Brought forward", text: "Income/tax/social security from January until you started using the system; entered once a year on the employee page, so tax comes out exact", ex: "Started in October → enter January–September totals from Excel/the old system" },
  { name: "Irregular income", text: "OT, bonuses, rewards — taxed in full in the month received, not averaged over 12 months, so tax that month is higher than usual", ex: "A 30,000 bonus in December → extra tax only in December" },
  { name: "÷ 30 days", text: "Joining/leaving mid-period, a pay rise mid-period or unpaid leave are calculated at salary ÷ 30 per day every month", ex: "Salary 15,000, 2 days unpaid leave → deduct 1,000" },
  { name: "P.N.D.1", text: "The monthly salary tax return, filed with the withheld tax by the 7th of the next month (online until the 15th)", ex: "October salary paid → file by 7 November (online 15 November)" },
  { name: "SPS 1-10", text: "The monthly social security remittance form, employee and company shares, by the 15th of the next month", ex: "October salary paid → send by 15 November" },
  { name: "50 Tawi", text: "The annual withholding tax certificate the company gives employees, used for their own annual tax return", ex: "Give to employees by February of the following year" },
  { name: "Prior-period adjustment", text: "An entry that corrects a month already paid (paid runs are locked and cannot be edited). Underpaid: add an increase; overpaid: add a decrease", ex: "Forgot 500 OT in October → add a 500 increase in the November run" },
];

const EN_FAQ: typeof FAQ = [
  { q: "Why is this month's tax different from last month's", a: "Common causes:\n• OT/bonus this month (irregular income is taxed in full in the month received)\n• Pay rise → the system re-estimates the annual income\n• Allowances added from L.Y.01 → tax goes down\n• Brought-forward figures entered → tax adjusts to match the whole year\nClick the employee's name → Withholding tax → \"Step-by-step calculation\" to see every figure" },
  { q: "I found a mistake after approval, what do I do", a: "\"Record salary payment\" not pressed yet → the CEO presses \"Cancel approval (send back)\", then HR fixes and resubmits\nPayment already recorded → the run is locked for good (so figures cannot change after the transfer). Fix it in next month's run with a \"Prior-period adjustment\" — underpaid: add an increase; overpaid: add a decrease" },
  { q: "This employee does not appear in the pay run", a: "See the \"Not in this run\" box on the run page for the reason:\n• No salary entered → Employee list › enter the salary, then press \"Refresh data\"\n• A daily worker → paid from the Workers menu\n• Start date after the cut-off → appears in the next run\n• HR pressed \"Do not pay this period\" → press \"Put back in the run\"" },
  { q: "An employee's OT does not appear", a: "• The OT slip is not approved yet (see Reimbursement & OT)\n• Approved after the run was created → press \"Refresh data\"\n• Approved after that month was paid → goes into the next month's run automatically; it is not lost\n• A daily worker → OT goes into the wage account in the Workers menu, not payroll" },
  { q: "Why are some people missing from the transfer file", a: "People paid in cash, or without an account number, are listed at the end of the file under \"Not in the transfer file\" · after paying cash, have the employee press \"Cash received\" on their own payslip" },
  { q: "Advances are so large that net pay is negative and I cannot submit for approval", a: "Click the person's name › on the advance item press \"Move to next period\" or reduce other deductions · the CEO sees the deferral in the \"Worth checking\" box" },
  { q: "We started using the system mid-year, what else is needed", a: "Enter each person's \"brought forward\" figures once (income, tax, social security from January until you started) at Employee list › the person › Withholding tax · without them the system still works, but tax is an estimate and the row shows a ⚠ warning" },
  { q: "When adding an item, which should I tick: \"taxable\" or \"counts as social security wage\"", a: "In general:\n• Position allowance, diligence allowance (every month) → tick both\n• Bonus, reward (occasional) → taxable but not counted for social security\n• Actual travel costs with receipts → tick neither\nIf unsure ask your accountant · name recurring items in Settings so you do not have to tick every time" },
  { q: "Who can see salaries", a: "Only the CEO and people the CEO chooses (Settings › Who can see/edit salary data) · other HR staff and company admins (IT) cannot · employees see their own payslip · payroll preparers cannot edit their own; the CEO must do it — unless the CEO turns on “People on the list may edit their own salary data” (the CEO is notified every time, the approval page shows an “Edited by the person” label, and that run needs CEO approval)" },
  { q: "If social security/tax rates change, does the program need changing", a: "No — go to Settings › add a new rate with an effective date. The system uses the new rate for periods paid from that date; older periods keep the old rate" },
];

export function SalaryGuide({ cutoffDay, payDayText }: { cutoffDay: number; payDayText: string }) {
  const tx = usePayUiTx();
  const ceo = useCeoTitle();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState((tx.en ? EN_TERMS : TERMS)[2]!.name);
  const needle = q.trim().toLowerCase();
  const terms = useMemo(() => (needle ? (tx.en ? EN_TERMS : TERMS).filter((t) => `${t.name} ${t.text} ${t.ex}`.toLowerCase().includes(needle)) : tx.en ? EN_TERMS : TERMS), [needle, tx.en]);
  const faqs = useMemo(() => (needle ? (tx.en ? EN_FAQ : FAQ).filter((f) => `${f.q} ${f.a}`.toLowerCase().includes(needle)) : tx.en ? EN_FAQ : FAQ), [needle, tx.en]);
  const cur = terms.find((t) => t.name === term) ?? terms[0];
  const cutoff = cutoffDay >= 31 ? tx.raw("k449") : tx("k450", { p0: String(cutoffDay) });
  const month: { when: string; what: string; detail: string; due?: boolean }[] = [
    { when: tx("k451", { p0: String(cutoff) }), what: tx.raw("k452"), detail: tx.raw("k453") },
    { when: tx.raw("k454"), what: tx.raw("k455"), detail: tx("k456", { p0: String(ceo) }) },
    { when: tx.raw("k457"), what: tx("k458", { p0: String(ceo) }), detail: tx.raw("k459") },
    { when: tx("k460", { p0: String(payDayText) }), what: tx.raw("k461"), detail: tx.raw("k462") },
    { when: tx.raw("k463"), what: tx.raw("k464"), detail: tx.raw("k465"), due: true },
    { when: tx.raw("k466"), what: tx.raw("k467"), detail: tx.raw("k468"), due: true },
  ];
  return (
    <div className="flex flex-col gap-4">
      <label className="flex h-11 max-w-md items-center gap-2 rounded-(--radius) border border-(--line) bg-(--bg) px-3">
        <Search className="h-4 w-4 text-(--ink-soft)" aria-hidden="true" />
        <input aria-label={tx.raw("k469")} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx.raw("k470")} className="min-w-0 flex-1 bg-transparent text-sm outline-hidden" />
      </label>

      {!needle && (
        <section className={`${card} p-4 sm:p-5`}>
          <h2 className="text-base font-bold text-(--ink)">{tx.raw("k471")}</h2>
          <p className={hint}>{tx.raw("k472")}{cutoff}{tx.raw("k473")}{payDayText}{tx.raw("k474")}</p>
          <ol className="mt-3 flex flex-col">
            {month.map((m) => (
              <li key={m.what} className={`grid grid-cols-1 gap-1 border-t border-(--line) py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4 ${m.due ? "bg-amber-50/60 px-2" : ""}`}>
                <div className={`text-sm font-bold ${m.due ? "text-amber-900" : "text-(--brand-navy,#1b2537)"}`}>{m.when}</div>
                <div className="text-sm leading-relaxed"><strong>{m.what}</strong> — {m.detail}</div>
              </li>
            ))}
          </ol>
          <div className="mt-3 rounded-(--radius) border border-(--line) p-3 text-sm leading-relaxed">
            <div className="font-bold">{tx.raw("k475")}</div>
            <div>• <strong>{tx.raw("k476")}</strong>{tx.raw("k477")}<strong>{tx.raw("k478")}</strong>{tx.raw("k479")}</div>
            <div>• <strong>{tx.raw("k480")}</strong>{tx.raw("k481")}</div>
            <div>• <strong>{tx.raw("k482")}</strong>{tx.raw("k483")}</div>
          </div>
        </section>
      )}

      <section className={`${card} p-4 sm:p-5`}>
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k484")}</h2>
        {terms.length === 0 ? (
          <p className={hint}>{tx.raw("k485")}</p>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap gap-2" role="tablist" aria-label={tx.raw("k484")}>
              {terms.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  role="tab"
                  aria-selected={cur?.name === t.name}
                  onClick={() => setTerm(t.name)}
                  className={`h-9 rounded-full border px-3.5 text-sm ${cur?.name === t.name ? "border-(--brand-navy,#1b2537) bg-(--brand-navy,#1b2537) font-semibold text-white" : "border-(--line) bg-(--bg) text-(--ink)"}`}
                >
                  {t.name}
                </button>
              ))}
            </div>
            {cur && (
              <div role="tabpanel" className="mt-3 rounded-(--radius) bg-(--bg-soft) px-4 py-3 text-sm leading-relaxed">
                <div className="font-bold">{cur.name}</div>
                <div>{cur.text}</div>
                <div className="mt-1 text-[13px] text-(--ink-soft)">{tx.raw("k486")}{cur.ex}</div>
              </div>
            )}
          </>
        )}
      </section>

      <section className={`${card} px-4 py-2 sm:px-5`}>
        <h2 className="py-2 text-base font-bold text-(--ink)">{tx.raw("k487")}</h2>
        {faqs.length === 0 && <p className={`${hint} pb-3`}>{tx.raw("k488")}</p>}
        {faqs.map((f) => (
          <details key={f.q} open={needle ? true : undefined} className="group border-t border-(--line)">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-3 text-[15px] font-semibold text-(--ink)">
              {f.q}
              <span className="text-(--ink-soft) group-open:rotate-45" aria-hidden="true">+</span>
            </summary>
            <div className="whitespace-pre-line pb-4 text-sm leading-relaxed text-(--ink)">{ceoText(f.a, ceo)}</div>
          </details>
        ))}
      </section>
    </div>
  );
}
