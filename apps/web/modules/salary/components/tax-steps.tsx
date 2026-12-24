import type { TaxBreak } from "../lib/compute";
import { fmtBaht } from "../lib/types";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";

/**
 * วิธีคิดภาษีทีละขั้นเป็นตาราง — ตัวเลขชุดเดียวกับที่ระบบใช้คิดจริง (เก็บไว้ตอนคำนวณ)
 * ใช้ทั้งใน drawer ของ HR/CEO และบนสลิปพนักงาน (forEmployee = ภาษาง่ายขึ้น ตัดรายละเอียดภายใน)
 */
export function TaxSteps({ b, forEmployee = false }: { b: TaxBreak; forEmployee?: boolean }) {
  const tx = usePayUiTx();
  const row = (label: React.ReactNode, sub: string | null, amount: number, minus = false) => (
    <div className="flex items-start justify-between gap-3 py-1">
      <div className="min-w-0">
        <div>{label}</div>
        {sub && <div className="text-xs text-(--ink-soft)">{sub}</div>}
      </div>
      <div className={`shrink-0 tabular-nums ${minus ? "text-red-800" : "font-semibold"}`}>{minus ? `−${fmtBaht(amount)}` : fmtBaht(amount)}</div>
    </div>
  );
  const incomeSub = [
    b.ytdIncome > 0 ? tx("k59", { p0: String(fmtBaht(b.ytdIncome)) }) : null,
    tx("k61", { p0: String(fmtBaht(b.regular)), p1: String(b.regularPeriods), p2: String(b.gap > 0 ? tx.raw("k60") : "") }),
    b.irregular > 0 ? tx("k62", { p0: String(fmtBaht(b.irregular)) }) : null,
  ].filter(Boolean).join(" + ");
  const first = b.brackets[0]?.upTo ?? 150000;
  let n = 0;
  const no = () => `${++n}. `;
  const tiers = b.brackets.map((t, i) => {
    const from = i === 0 ? 0 : (b.brackets[i - 1]!.upTo ?? 0) + 1;
    return { text: t.upTo === null ? tx("k63", { p0: String(fmtBaht(from)) }) : `${fmtBaht(from)} – ${fmtBaht(t.upTo)}`, rate: t.rate === 0 ? tx.raw("k64") : `${t.rate}%` };
  });
  return (
    <div className="flex flex-col text-[13px]">
      <div className="divide-y divide-(--line)">
        {row(tx("k65", { p0: String(no()) }), incomeSub, b.income)}
        {row(tx("k66", { p0: String(no()) }), tx.raw("k67"), b.expense, true)}
        {row(tx("k68", { p0: String(no()) }), tx.raw("k69"), b.personal, true)}
        {b.sso > 0 && row(tx("k70", { p0: String(no()) }), null, b.sso, true)}
        {b.extra > 0 && row(tx("k71", { p0: String(no()) }), forEmployee ? tx.raw("k72") : tx.raw("k73"), b.extra, true)}
        <div className="flex justify-between gap-3 py-1.5 font-bold"><span>{tx.raw("k74")}</span><span className="tabular-nums">{fmtBaht(b.net)}</span></div>
      </div>
      <details className="mt-1">
        <summary className="min-h-7 cursor-pointer text-xs font-semibold text-(--brand-navy,#1b2537)">{tx.raw("k75")}</summary>
        <div className="mt-1 grid grid-cols-2 gap-x-3 text-xs text-(--ink-soft)">
          {tiers.map((t) => (
            <div key={t.text} className="contents"><span className="tabular-nums">{t.text}</span><span>{t.rate}</span></div>
          ))}
        </div>
      </details>
      <div className="mt-1.5 rounded-(--radius) border border-dashed border-(--line) bg-(--bg) px-3 py-2">
        {b.annualTax === 0 ? (
          <>{tx.raw("k76")}{fmtBaht(first)}{tx.raw("k77")}{forEmployee ? tx.raw("k78") : tx.raw("k79")}</>
        ) : (
          <>{tx.raw("k80")}<strong className="tabular-nums">{fmtBaht(b.annualTax)}</strong>
            {b.withheld > 0 && <>{tx.raw("k81")}{fmtBaht(b.withheld)}</>}
            {b.assumedGap > 0 && <>{tx.raw("k82")}{fmtBaht(b.assumedGap)}</>}
            {" "}÷ {b.periodsLeft}{tx.raw("k83")}{fmtBaht(b.regularPart)}
            {b.irregularPart > 0 && <>{tx.raw("k84")}{fmtBaht(b.irregularPart)}</>}
            {" "}→ <strong>{tx.raw("k85")}{fmtBaht(b.computed)}</strong>
          </>
        )}
      </div>
      {b.irregular > 0 && (
        <p className="mt-1.5 text-xs text-amber-900">{tx.raw("k86")}</p>
      )}
    </div>
  );
}
