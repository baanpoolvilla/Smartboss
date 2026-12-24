import { fmtBaht, type SsoParams } from "../lib/types";
import { CeoWord } from "@/lib/ceo-word";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";

/*
 * ข้อความอธิบายที่ใช้ซ้ำ (drawer ของ HR/CEO · สลิปพนักงาน) — ตัวเลขดึงจากอัตราที่ตั้งไว้ ไม่เขียนตายตัว
 * forEmployee = พูดกับพนักงานเอง ("คุณ") ตัดรายละเอียดงานหลังบ้าน
 */

export function SalaryExplain({ forEmployee = false }: { forEmployee?: boolean }) {
  const tx = usePayUiTx();
  return (
    <>
      <div>{tx.raw("k1")}</div>
      <div>{tx.raw("k2")}</div>
      <div>{tx.raw("k3")}</div>
      <div>{tx.raw("k4")}</div>
      {!forEmployee && <div className="text-(--ink-soft)">{tx.raw("k5")}</div>}
    </>
  );
}

export function SsoExplain({ p, forEmployee = false }: { p: SsoParams; forEmployee?: boolean }) {
  const tx = usePayUiTx();
  return (
    <>
      <div>{tx.raw("k6")}{p.employeeRate}{tx.raw("k7")}<strong>{tx.raw("k8")}{fmtBaht(p.wageFloor)}{tx.raw("k9")}{fmtBaht(p.wageCeiling)}</strong>{tx.raw("k10")}{fmtBaht(p.maxContribution)}
      </div>
      <div>{forEmployee ? tx.raw("k11") : tx("k12", { p0: String(p.employerRate) })}</div>
      {forEmployee ? (
        <div>{tx.raw("k13")}</div>
      ) : (
        <div className="text-(--ink-soft)">{tx.raw("k14")}</div>
      )}
    </>
  );
}

export function AdvanceExplain({ forEmployee = false }: { forEmployee?: boolean }) {
  const tx = usePayUiTx();
  return forEmployee ? (
    <div>{tx.raw("k15")}</div>
  ) : (
    <>
      <div>{tx.raw("k16")}</div>
      <div>{tx.raw("k17")}<CeoWord />{tx.raw("k18")}</div>
    </>
  );
}

/** "ติ๊กอันไหนดี" ตอนเพิ่มรายการเอง */
export function FlagsExplain() {
  const tx = usePayUiTx();
  const rows: [string, string, string][] = [
    [tx.raw("k19"), "✓", "✓"],
    [tx.raw("k20"), "✓", "—"],
    [tx.raw("k21"), "—", "—"],
  ];
  return (
    <>
      <div className="font-semibold">{tx.raw("k22")}</div>
      <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_5rem] gap-x-2 gap-y-1">
        <span className="font-semibold text-(--ink-soft)">{tx.raw("k23")}</span>
        <span className="font-semibold text-(--ink-soft)">{tx.raw("k24")}</span>
        <span className="font-semibold text-(--ink-soft)">{tx.raw("k25")}</span>
        {rows.map(([a, b, c]) => (
          <div key={a} className="contents"><span>{a}</span><span>{b}</span><span>{c}</span></div>
        ))}
      </div>
      <div className="text-(--ink-soft)">{tx.raw("k26")}</div>
    </>
  );
}
