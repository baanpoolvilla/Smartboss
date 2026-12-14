import type { PayLine } from "../lib/compute";
import type { SlipData } from "../lib/views";
import { bahtText } from "../lib/baht-text";
import { fmtBaht, periodLabel, thaiDate } from "../lib/types";

/**
 * สลิปเงินเดือนแบบเอกสาร — แบบสากลที่ผู้ใช้เลือก (14/12/2569): หัวบริษัท + PAYSLIP · ตารางข้อมูลพนักงาน ·
 * ตารางเงินได้คู่รายการหัก (คำอังกฤษเรียงเป็นแนว) · แถบเงินได้สุทธิ (เทา) พร้อมตัวอักษร · ยอดสะสมทั้งปีแถวเดียว · หมายเหตุ + ลายเซ็น
 * แถวมาตรฐานขึ้นเสมอแม้เป็น 0 (รวมภาษี) · แถวที่บริษัทไม่ได้ใช้ (กยศ., เงินสะสม) ไม่ขึ้น · บรรทัดย่อยภาษีขึ้นเมื่อมียอด
 * หัวสลิปบอกเป็นเดือน · เงินสะสมโชว์เฉพาะส่วนของพนักงาน (ไม่โชว์บริษัทสมทบ)
 * จอแคบ: เรียงลงเป็นคอลัมน์เดียว · พิมพ์: แนวนอน A4 หนึ่งคนหนึ่งหน้า
 */

const ALLOWANCE = /เบี้ยเลี้ยง|ครองชีพ|ค่าตำแหน่ง|ค่าเดินทาง|ค่าน้ำมัน|ค่าโทร|ค่าที่พัก|ค่าอาหาร/;
const BONUS = /โบนัส|bonus/i;
const STUDENT_LOAN = /กยศ|กรอ/;

interface Row {
  th: string;
  en: string;
  amount: number;
  items?: PayLine[];
  /** แถวรวมหลายชื่อ (อื่นๆ/โบนัส/เบี้ยเลี้ยง) — แจกแจงชื่อเสมอ · แถวอื่นแจกแจงเมื่อมีหลายรายการ */
  bucket?: boolean;
}

const sum = (xs: PayLine[]) => Math.round(xs.reduce((n, x) => n + Math.round(x.amount * 100), 0)) / 100;

function earningRows(lines: PayLine[]): Row[] {
  const earn = lines.filter((x) => x.kind === "earning");
  const pick = (pred: (x: PayLine) => boolean) => earn.filter(pred);
  const salary = pick((x) => x.source === "salary");
  const ot = pick((x) => x.source === "ot");
  const comm = pick((x) => x.source === "commission");
  const dil = pick((x) => x.source === "diligence");
  const rest = pick((x) => !["salary", "ot", "commission", "diligence"].includes(x.source));
  const bonus = rest.filter((x) => BONUS.test(x.label));
  const allow = rest.filter((x) => !BONUS.test(x.label) && ALLOWANCE.test(x.label));
  const other = rest.filter((x) => !bonus.includes(x) && !allow.includes(x));
  return [
    { th: "เงินเดือน/ค่าจ้าง", en: "Salary/Wage", amount: sum(salary) },
    { th: "ค่าล่วงเวลา", en: "Overtime", amount: sum(ot) },
    { th: "ค่านายหน้า/ค่าคอมมิชชัน", en: "Commission", amount: sum(comm) },
    ...(dil.length ? [{ th: "เบี้ยขยัน", en: "Diligence allowance", amount: sum(dil) }] : []),
    { th: "ค่าเบี้ยเลี้ยง/ค่าครองชีพ", en: "Allowances/Cost of living", amount: sum(allow), items: allow, bucket: true },
    { th: "โบนัส", en: "Bonus", amount: sum(bonus), items: bonus, bucket: true },
    { th: "เงินได้อื่นๆ", en: "Others", amount: sum(other), items: other, bucket: true },
  ];
}

function deductionRows(lines: PayLine[], savingsNames: string[]): Row[] {
  const ded = lines.filter((x) => x.kind === "deduction");
  const pick = (pred: (x: PayLine) => boolean) => ded.filter(pred);
  const sso = pick((x) => x.key === "sso");
  const tax = pick((x) => x.key === "tax");
  const adv = pick((x) => x.source === "advance");
  const absent = pick((x) => ["unpaid_leave", "absent", "late"].includes(x.source));
  const others = pick((x) => !["sso", "tax"].includes(x.key) && !["advance", "unpaid_leave", "absent", "late"].includes(x.source));
  // แถว "ภาษี" ขึ้นเสมอ · บรรทัดย่อยบอกว่าเป็นภาษีอะไร ขึ้นเฉพาะที่มียอด (ผู้ใช้ 14/12/2569 "ถ้ามีค่อยขึ้น")
  const taxOther = others.filter((x) => x.label.includes("ภาษี"));
  const taxItems: PayLine[] = [
    { key: "wht", label: "ภาษีหัก ณ ที่จ่าย", kind: "deduction", amount: sum(tax), how: "", source: "tax", auto: true },
    ...taxOther,
  ].filter((x) => x.amount > 0) as PayLine[];
  const rest = others.filter((x) => !taxOther.includes(x));
  const loan = rest.filter((x) => STUDENT_LOAN.test(x.label));
  const saving = rest.filter((x) => !loan.includes(x) && savingsNames.includes(x.label));
  const other = rest.filter((x) => !loan.includes(x) && !saving.includes(x));
  return [
    { th: "ประกันสังคม", en: "Social Security Fund", amount: sum(sso) },
    // บริษัทปิดการคิดภาษี = ขึ้น 0.00 (ผู้ใช้ 14/12/2569 "ให้มีภาษีเข้ามาด้วย")
    { th: "ภาษี", en: "Tax", amount: sum(taxItems), items: taxItems, bucket: true },
    ...(saving.length ? [{ th: "เงินสะสม", en: "Savings fund", amount: sum(saving), items: saving }] : []),
    ...(loan.length ? [{ th: "เงินกู้ยืม กยศ./กรอ.", en: "Student Loan Fund", amount: sum(loan), items: loan, bucket: true }] : []),
    { th: "เงินเบิกล่วงหน้า", en: "Advance", amount: sum(adv), items: adv },
    { th: "ขาด/ลา/มาสาย", en: "Absent/Leave/Late", amount: sum(absent), items: absent },
    { th: "รายการหักอื่นๆ", en: "Others", amount: sum(other), items: other, bucket: true },
  ];
}

/** คำไทยกับคำอังกฤษคนละคอลัมน์ ให้เรียงเป็นแนวเดียวกันทุกแถว · จอแคบ: อังกฤษลงบรรทัดล่าง */
function Label({ th, en, wide = false }: { th: string; en: string; wide?: boolean }) {
  return (
    <span className={`flex min-w-0 flex-col sm:grid sm:items-baseline sm:gap-2 ${wide ? "sm:grid-cols-[11.5rem_minmax(0,1fr)]" : "sm:grid-cols-[7.5rem_minmax(0,1fr)]"}`}>
      <span className="leading-tight">{th}</span>
      <span className="text-[10px] font-normal leading-tight text-(--ink-soft)">{en}</span>
    </span>
  );
}

function MoneyRow({ r }: { r: Row }) {
  const list = r.items && r.items.length > 0 && (r.items.length > 1 || (r.bucket && r.items[0]!.label !== r.th));
  return (
    <div className="border-b border-(--line) px-2.5 py-1.5 last:border-b-0">
      <div className="flex items-baseline justify-between gap-3">
        <Label th={r.th} en={r.en} wide />
        <span className="whitespace-nowrap tabular-nums">{fmtBaht(r.amount)}</span>
      </div>
      {list && (
        <ul className="mt-0.5 flex flex-col pl-2 text-[11px] leading-snug text-(--ink-soft)">
          {r.items!.map((x) => (
            <li key={x.key} className="flex justify-between gap-2">
              <span>· {x.label}</span>
              <span className="tabular-nums">{fmtBaht(x.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** ครึ่งตาราง: หัว · แถว · ยอดรวมชิดล่าง (สองฝั่งสูงเท่ากันเสมอ ยอดรวมจึงตรงแนวกัน) */
function MoneyColumn({ th, en, rows, totalTh, totalEn, total, className = "" }: { th: string; en: string; rows: Row[]; totalTh: string; totalEn: string; total: number; className?: string }) {
  return (
    <section className={`flex flex-col ${className}`}>
      <h2 className="flex items-baseline justify-between gap-3 border-b border-(--ink-soft) bg-(--bg-soft) px-2.5 py-1.5 text-[13px] font-semibold">
        <Label th={th} en={en} wide />
        <span>บาท</span>
      </h2>
      <div className="flex flex-1 flex-col">{rows.map((r) => <MoneyRow key={r.th} r={r} />)}</div>
      <div className="flex items-baseline justify-between gap-3 border-t border-(--ink-soft) bg-(--bg-soft) px-2.5 py-1.5 font-semibold">
        <Label th={totalTh} en={totalEn} wide />
        <span className="whitespace-nowrap tabular-nums">{fmtBaht(total)}</span>
      </div>
    </section>
  );
}

function InfoCell({ th, en, value }: { th: string; en: string; value: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,13.5rem)_minmax(0,1fr)] border-b border-(--line) last:border-b-0">
      <div className="flex items-center bg-(--bg-soft) px-2.5 py-1.5 font-semibold">{th && <Label th={th} en={en} />}</div>
      <div className="flex items-center px-2.5 py-1.5">{th ? value || "—" : ""}</div>
    </div>
  );
}

function leaveText(i: { leaveDays?: number; offDays?: number; leaveByType?: Record<string, number> }): string {
  const byType = Object.entries(i.leaveByType ?? {}).filter(([, d]) => d > 0).sort((a, b) => b[1] - a[1]);
  if (byType.length > 0) return byType.map(([name, d]) => `${name} ${d} วัน`).join(" · ");
  return `ลา ${Math.max(0, (i.leaveDays ?? 0) - (i.offDays ?? 0))} วัน`;
}

export function PayslipDocument({
  s,
  company,
  companyTaxId,
  position,
  legalName,
  companyBranch,
  companyAddress,
  slipNo,
  nationalIdMasked,
}: {
  s: SlipData;
  company: string;
  companyTaxId?: string;
  /** ลำดับที่สาขา (000000 = สำนักงานใหญ่) — แสดงต่อท้ายเลขผู้เสียภาษี */
  companyBranch?: string;
  /** ที่อยู่บริษัท · ว่าง = ไม่แสดง (27/11/2569) */
  companyAddress?: string;
  /** เลขที่สลิป PS-2569-12-0010 (27/11/2569) */
  slipNo?: string;
  /** เลขบัตรประชาชนแบบปิดบางหลัก · ไม่มี = ไม่แสดงช่องนี้ */
  nationalIdMasked?: string | null;
  /** ตำแหน่งจากระบบบุคคล — ไม่มีใช้แผนก */
  position?: string | null;
  /** ชื่อจริง-นามสกุลจากระบบบุคคล — ไม่มีใช้ชื่อในรอบเงินเดือน */
  legalName?: string | null;
}) {
  const l = s.line;
  const year = Number(s.payDate.slice(0, 4));
  const earn = earningRows(l.lines);
  const ded = deductionRows(l.lines, s.savings?.names ?? []);
  // ยอดสะสมทั้งปี: รอบที่จ่ายแล้วรวมงวดนี้อยู่แล้ว · ตัวอย่าง (ยังไม่จ่าย) บวกงวดนี้เข้าไปให้เห็นยอดหลังจ่าย
  const add = s.status === "paid" ? { gross: 0, tax: 0, sso: 0, net: 0 } : { gross: l.gross, tax: l.tax, sso: l.ssoEmployee, net: l.net };
  const ytd = { gross: s.ytd.gross + add.gross, tax: s.ytd.tax + add.tax, sso: s.ytd.sso + add.sso, net: s.ytd.net + add.net };
  const i = l.info;
  const remarks = [
    // OT แบบนับวัน: ใช้จำนวนวันที่จ่ายจริงในสลิปนี้ (ไม่ใช่วันที่มีใบ OT ทั้งหมดในงวด)
    // ลาแยกประเภท (ลาป่วย 1 วัน · ลาพักร้อน 2 วัน) — รอบเก่าที่ไม่มีข้อมูลแยกยังเป็น "ลา N วัน" (10/11/2569)
    i ? `มาทำงาน ${i.workedDays} วัน · ${leaveText(i)} · ขาด ${i.absentDays ?? 0} วัน · สาย ${i.lateCount} ครั้ง${(i.otDaysPay?.days ?? i.otDays) ? ` · OT ${i.otDaysPay?.days ?? i.otDays} วัน` : ""}` : "",
    // หัวสลิปเป็นเดือน — ถ้านับวันไม่ตรงเดือน (ตัดงวดกลางเดือน) ต้องบอกช่วงไว้ ไม่งั้นจำนวนวันดูผิด
    i && !s.startsOn.endsWith("-01") ? `นับวันทำงาน ${thaiDate(s.startsOn, false)} – ${thaiDate(s.endsOn)}` : "",
    l.payChannel === "cash" ? "รับเป็นเงินสด" : "",
  ].filter(Boolean);
  const account = l.payChannel === "cash" ? "เงินสด" : l.bankAccount ? `${l.bankName ? `${l.bankName} ` : ""}•••${l.bankAccount.slice(-4)}` : "—";

  const name = legalName || l.name;
  const left = [
    { th: "ชื่อ-นามสกุล", en: "Name", value: name },
    { th: "รหัสพนักงาน", en: "Employee ID", value: l.employeeCode ?? "" },
    ...(position ? [{ th: "ตำแหน่ง", en: "Position", value: position }] : []),
    { th: "แผนก", en: "Department", value: l.department ?? "" },
    ...(nationalIdMasked ? [{ th: "เลขประชาชน", en: "ID No.", value: nationalIdMasked }] : []),
  ];
  const right = [
    { th: "ประจำเดือน", en: "Pay period", value: periodLabel(s.period, true) },
    { th: "วันที่จ่าย", en: "Pay date", value: thaiDate(s.paidOn ?? s.payDate) },
    { th: "เลขที่บัญชี", en: "Bank account", value: account },
  ];
  const blank = { th: "", en: "", value: "" };
  const rows = Math.max(left.length, right.length);
  const pad = (xs: typeof left) => Array.from({ length: rows }, (_, n) => xs[n] ?? blank);
  const totals = [
    { th: "เงินได้สะสม (ก่อนหัก)", en: "YTD gross", value: ytd.gross },
    { th: "เงินได้สุทธิสะสม (หลังหัก)", en: "YTD net", value: ytd.net },
    { th: "ภาษีสะสม", en: "YTD tax", value: ytd.tax },
    { th: "ประกันสังคมสะสม", en: "YTD SSF", value: ytd.sso },
    // ยอดของพนักงานเองถึงงวดนี้ — ส่วนบริษัทสมทบไม่ขึ้นบนสลิป (ผู้ใช้ 14/12/2569 "สมทบไม่ต้องขึ้น เดี๋ยวจะงง")
    ...(s.savings ? [{ th: "เงินสะสม", en: "Savings", value: s.savings.employee }] : []),
  ];

  return (
    <article
      className="mx-auto w-full max-w-[60rem] bg-(--bg) px-5 py-6 text-[13px] text-(--ink) sm:px-8 print:max-w-none print:px-0 print:py-0 print:[zoom:0.8]"
      aria-label={`สลิปเงินเดือน ${name}`}
    >
      <header className="flex flex-col gap-3 border-b-2 border-(--ink) pb-2.5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="text-xl font-bold">{company}</div>
          {companyTaxId && (
            <div className="text-[11px] text-(--ink-soft)">
              เลขประจำตัวผู้เสียภาษี {companyTaxId}
              {companyBranch ? ` · ${companyBranch === "000000" ? "สำนักงานใหญ่" : `สาขา ${companyBranch}`}` : ""}
            </div>
          )}
          {companyAddress && <div className="whitespace-pre-line text-[11px] text-(--ink-soft)">{companyAddress}</div>}
        </div>
        <div className="sm:text-right">
          <h1 className="text-xl font-bold">ใบแจ้งเงินเดือน · PAYSLIP</h1>
          {slipNo && <div className="text-[11px] tabular-nums text-(--ink-soft)">เลขที่ / No. {slipNo}</div>}
        </div>
      </header>

      <div className="mt-3 grid grid-cols-1 border border-(--ink-soft) sm:grid-cols-2 print:grid-cols-2">
        <div className="border-b border-(--line) sm:border-b-0 sm:border-r sm:border-(--ink-soft)">{pad(left).map((f, n) => <InfoCell key={n} {...f} />)}</div>
        <div>{pad(right).map((f, n) => <InfoCell key={n} {...f} />)}</div>
      </div>

      <div className="mt-3 grid grid-cols-1 border border-(--ink-soft) md:grid-cols-2 print:grid-cols-2">
        <MoneyColumn th="เงินได้" en="Earnings" rows={earn} totalTh="รวมเงินได้" totalEn="Total earnings" total={l.gross} className="border-b border-(--ink-soft) md:border-b-0 md:border-r print:border-b-0 print:border-r" />
        <MoneyColumn th="รายการหัก" en="Deductions" rows={ded} totalTh="รวมรายการหัก" totalEn="Total deductions" total={l.deductions} />
      </div>

      <div className="mt-3 flex flex-col gap-1 border border-(--ink-soft) bg-(--bg-soft) px-2.5 py-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-[14px] font-bold">
          เงินได้สุทธิ <span className="text-[11px] font-normal">Net pay</span>
        </div>
        <div className="flex flex-wrap items-baseline justify-end gap-x-4">
          <span className="text-xs">{bahtText(l.net)}</span>
          <span className="text-[22px] font-bold tabular-nums">{fmtBaht(l.net)}</span>
        </div>
      </div>

      <div className="mt-3 font-bold">
        ยอดสะสมปี {year + 543} <span className="text-[10px] font-normal text-(--ink-soft)">Year to date</span>
      </div>
      <div className={`mt-1 grid grid-cols-2 gap-px border border-(--ink-soft) bg-(--line) ${totals.length === 5 ? "sm:grid-cols-5 print:grid-cols-5" : "sm:grid-cols-4 print:grid-cols-4"}`}>
        {totals.map((t) => (
          <div key={t.en} className="flex flex-col bg-(--bg) text-right">
            <div className="flex flex-col border-b border-(--ink-soft) bg-(--bg-soft) px-2.5 py-1 text-xs font-semibold leading-tight">
              {t.th}
              <span className="text-[10px] font-normal text-(--ink-soft)">{t.en}</span>
            </div>
            <div className="px-2.5 py-1.5 font-semibold tabular-nums">{fmtBaht(t.value)}</div>
          </div>
        ))}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-[minmax(0,1fr)_13rem_13rem] print:grid-cols-[minmax(0,1fr)_13rem_13rem]">
        <div className="flex flex-col justify-end gap-0.5">
          <div className="font-bold">
            หมายเหตุ <span className="text-[10px] font-normal text-(--ink-soft)">Remarks</span>
          </div>
          {remarks.map((r) => <p key={r} className="text-[11px] text-(--ink-soft)">{r}</p>)}
        </div>
        {[["ลายเซ็นผู้จ่ายเงิน", "Employer's Signature"], ["ลายเซ็นผู้รับเงิน", "Employee's Signature"]].map(([th, en]) => (
          <div key={en} className="flex flex-col justify-end gap-1">
            <div className="h-10 border-b border-dotted border-(--ink)" aria-hidden="true" />
            <div className="flex flex-col text-center">
              <span className="text-xs">{th}</span>
              <span className="text-[10px] text-(--ink-soft)">{en}</span>
            </div>
          </div>
        ))}
      </div>

      <footer className="mt-4 border-t border-(--line) pt-2 text-center text-[10px] leading-snug text-(--ink-soft)">
        <p>ข้อมูลเงินเดือนและค่าจ้างเป็นข้อมูลส่วนบุคคล ห้ามเปิดเผยโดยเด็ดขาด เอกสารนี้จะสมบูรณ์เมื่อมีลายเซ็นผู้มีอำนาจและตราประทับบริษัท</p>
        <p>Salary and wages are confidential information. Disclosure is strictly prohibited. This document is only valid with an authorized signature and company stamp.</p>
      </footer>
    </article>
  );
}
