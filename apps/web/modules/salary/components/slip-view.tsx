import type { PayLine } from "../lib/compute";
import type { SlipData } from "../lib/views";
import { fmtBaht, periodLabel, thaiDate } from "../lib/types";
import { AdvanceExplain, SalaryExplain, SsoExplain } from "./explain-content";
import { Explain } from "./help";
import { TaxSteps } from "./tax-steps";
import { WorkDaysTiles } from "./work-days";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";

/**
 * สลิปเงินเดือน — ผู้ใช้กำหนด 22/10/2569: "สลิปที่ user ได้รับต้องชัดเจน" · "แสดงเต็มก่อนโดนหัก" ·
 * "แจกแจงให้ชัดว่าหักอะไร แบบไหน"
 *   - บนสุด: เงินเข้าบัญชีเท่าไหร่ = ได้ − หัก
 *   - เงินได้ทุกบรรทัด + หักทุกบรรทัด แต่ละบรรทัดมีคำอธิบายว่าคิดยังไง (บรรทัดคำอธิบายอยู่ใต้ตัวเลข — มือถือไม่ซ้อน)
 *   - เงินเดือน / ประกันสังคม / ภาษี ขึ้นเสมอแม้เป็น 0 (แบบ FlowAccount)
 *   - เลขบัญชีโชว์แค่ 4 ตัวท้าย
 */
/** สลิปเป็นเอกสารของพนักงาน — ไม่ต้องบอกว่าใครในฝ่ายบุคคลเป็นคนกรอก (CEO/HR ดูได้ในหน้ารอบ) */
const slipHow = (how: string) => how.replace(/ · เพิ่มโดย [^·]+$/, "");

export function SlipView({ s, company }: { s: SlipData; company: string }) {
  const tx = usePayUiTx();
  const l = s.line;
  // คำอธิบายแบบกดดู (ภาษาพนักงาน) — ไม่ขึ้นตอนพิมพ์
  const help = (x: PayLine) => {
    if (x.source === "salary" && x.amount > 0) return <Explain q={tx.raw("k32")}><SalaryExplain forEmployee /></Explain>;
    if (x.source === "ot" && x.formula) return <Explain q={tx.raw("k32")}><div>{x.formula}</div><div className="text-(--ink-soft)">{tx.raw("k33")}</div></Explain>;
    if (x.key === "sso") return <Explain q={tx.raw("k34")}><SsoExplain p={s.sso} forEmployee /></Explain>;
    if (x.key === "tax" && l.info?.taxBreak && !/^(ไม่หัก|หักคงที่|ปรับโดย)/.test(x.how)) {
      return <Explain q={x.amount > 0 ? tx.raw("k32") : tx.raw("k35")}><TaxSteps b={l.info.taxBreak} forEmployee /></Explain>;
    }
    if (x.source === "advance") return <Explain q={tx.raw("k36")}><AdvanceExplain forEmployee /></Explain>;
    return null;
  };
  const earn = l.lines.filter((x) => x.kind === "earning");
  if (!earn.some((x) => x.source === "salary")) earn.unshift({ key: "salary", label: tx.raw("k37"), kind: "earning", amount: 0, how: "", source: "salary", auto: true });
  const ded = l.lines.filter((x) => x.kind === "deduction");
  const employer = l.lines.find((x) => x.kind === "employer");
  return (
    <article className="flex flex-col gap-3 text-(--ink)" aria-label={tx("k38", { p0: String(periodLabel(s.period, false, tx.en)) })}>
      <header className="flex flex-col gap-0.5">
        <div className="text-xs text-(--ink-soft)">{company}</div>
        <h1 className="text-xl font-bold">{tx.raw("k39")}{periodLabel(s.period, true, tx.en)}</h1>
        <div className="text-sm text-(--ink-soft)">
          {l.name}
          {l.employeeCode ? ` · ${l.employeeCode}` : ""}
          {l.department ? ` · ${l.department}` : ""}
        </div>
        <div className="text-xs text-(--ink-soft)">{tx.raw("k40")}{thaiDate(s.startsOn, false, tx.en)} – {thaiDate(s.endsOn, true, tx.en)}{tx.raw("k41")}{thaiDate(s.paidOn ?? s.payDate, true, tx.en)}
        </div>
      </header>

      <section className="rounded-(--radius-lg) bg-(--brand-navy,#1b2537) px-4 py-3 text-white">
        <div className="text-sm opacity-85">{l.payChannel === "cash" ? tx.raw("k42") : tx("k43", { p0: String(l.bankName || ""), p1: String(l.bankAccount ? `•••${l.bankAccount.slice(-4)}` : "") })}</div>
        <div className="text-3xl font-bold tabular-nums">฿{fmtBaht(l.net)}</div>
        <div className="text-sm opacity-85">{tx.raw("k44")}{fmtBaht(l.gross)}{tx.raw("k45")}{fmtBaht(l.deductions)}</div>
      </section>

      <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) px-4 py-3">
        <div className="pb-1.5 text-sm font-bold">{tx.raw("k46")}</div>
        <WorkDaysTiles info={l.info} />
      </section>

      <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) px-4 py-3">
        <div className="flex justify-between pb-1.5 text-sm font-bold text-emerald-800"><span>{tx.raw("k47")}</span><span className="tabular-nums">{fmtBaht(l.gross)}</span></div>
        {earn.map((x) => (
          <div key={x.key} className="border-t border-(--line) py-2">
            <div className="flex justify-between gap-3 text-[15px]"><span>{tx.label(x.label)}</span><span className="whitespace-nowrap font-semibold tabular-nums">{fmtBaht(x.amount)}</span></div>
            {x.how && <div className="mt-0.5 text-xs text-(--ink-soft)">{slipHow(x.how)}</div>}
            {help(x)}
          </div>
        ))}
      </section>

      <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) px-4 py-3">
        <div className="flex justify-between pb-1.5 text-sm font-bold text-red-800"><span>{tx.raw("k48")}</span><span className="tabular-nums">−{fmtBaht(l.deductions)}</span></div>
        {ded.map((x) => (
          <div key={x.key} className="border-t border-(--line) py-2">
            <div className="flex justify-between gap-3 text-[15px]"><span>{tx.label(x.label)}</span><span className="whitespace-nowrap font-semibold tabular-nums text-red-800">{x.amount > 0 ? `−${fmtBaht(x.amount)}` : "0.00"}</span></div>
            {x.how && <div className="mt-0.5 text-xs text-(--ink-soft)">{slipHow(x.how)}</div>}
            {help(x)}
          </div>
        ))}
      </section>

      <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) px-4 py-3 text-sm">
        <div className="pb-1 text-xs font-semibold text-(--ink-soft)">{tx.raw("k49")}</div>
        {employer && <div className="flex justify-between py-0.5"><span>{tx.raw("k50")}</span><span className="tabular-nums">{fmtBaht(employer.amount)}</span></div>}
        <div className="mt-1 border-t border-(--line) pt-1.5 text-xs font-semibold text-(--ink-soft)">{tx.raw("k51")}{Number(s.payDate.slice(0, 4)) + 543}</div>
        <div className="flex justify-between py-0.5"><span>{tx.raw("k52")}</span><span className="tabular-nums">{fmtBaht(s.ytd.gross)}</span></div>
        <div className="flex justify-between py-0.5"><span>{tx.raw("k53")}</span><span className="tabular-nums">{fmtBaht(s.ytd.net)}</span></div>
        <div className="flex justify-between py-0.5"><span>{tx.raw("k54")}</span><span className="tabular-nums">{fmtBaht(s.ytd.tax)}</span></div>
        <div className="flex justify-between py-0.5"><span>{tx.raw("k25")}</span><span className="tabular-nums">{fmtBaht(s.ytd.sso)}</span></div>
        <Explain q={tx.raw("k55")}>
          <div>{tx.raw("k56")}<strong>{tx.raw("k57")}</strong>{tx.raw("k58")}</div>
        </Explain>
      </section>
    </article>
  );
}
