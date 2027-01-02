import Link from "next/link";

import { baht, changedAfterPay, minutesToHm, type DayCell, type DayMoney, type PaymentEntry } from "../lib/types";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";

const thDate = (date: string, en: boolean) => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return `${d}/${m}/${en ? y : y + 543}`;
};
const thTime = (iso: string, en: boolean) =>
  iso ? new Intl.DateTimeFormat(en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "";

/**
 * "ที่มาของตัวเลข" ของเงินคนงานหนึ่งวัน (ผู้ใช้ขอ 19/10/2569 "ให้รู้ว่าเงินตรงนี้มาจากไหน อ้างอิงจากไหนให้ชัดเจน")
 * ยกมา → ได้วันนี้ (ค่าแรง ใครตั้ง · สาย/กลับก่อน จากเวลาไหน กะไหน · OT) → จ่าย (ใคร เมื่อไร เพราะอะไร) → คงเหลือ
 * ใช้ทั้งหน้าจ่ายเงิน หน้ารายคน และ PDF — ข้อความเดียวกันทุกที่
 */
export function MoneySource({
  day,
  cell,
  employmentId,
  allPayments,
  showLinks = true,
}: {
  day: DayMoney;
  cell: DayCell | undefined;
  employmentId: string;
  /** การจ่ายทั้งเดือนของคนนี้ (รวมที่ยกเลิก) — ไว้เช็กว่ายอดเปลี่ยนหลังจ่าย */
  allPayments: PaymentEntry[];
  showLinks?: boolean;
}) {
  const tx = usePayUiTx();
  const changed = cell?.pay ? changedAfterPay(day.date, cell.pay.total, allPayments) : null;
  const perMin = cell?.rate ? cell.rate.wage / 480 : 0;
  return (
    <div className="grid gap-1.5 text-[12.5px] leading-relaxed">
      <Row k={tx("k87", { p0: String(baht(day.carried)) })}>{tx.raw("k88")}{showLinks && (
          <>
            {" "}
            <Link href={`/daily-workers/w/${employmentId}?month=${day.date.slice(0, 7)}`} className="font-semibold text-sky-700 hover:underline dark:text-sky-300">{tx.raw("k89")}</Link>
          </>
        )}
      </Row>

      <Row k={tx("k90", { p0: String(day.earned ? `+${baht(day.earned)}` : "0") })}>
        {cell?.pay && cell.rate && cell.pay.wage === 0 && cell.ot ? (
          <>
            {tx.en ? "OT only, no daily wage" : "เข้ามาเฉพาะ OT ไม่คิดค่าแรงวัน"}
            <br />
            + OT <b>{cell.ot.start}–{cell.ot.end}</b>
            {cell.ot.amount === undefined ? ` × ${cell.rate.otPercent}%` : ""} = <b>{baht(cell.pay.total)}</b>{" "}
            <span className="text-(--ink-soft)">
              ← {tx.en ? "daily wage" : "ค่าแรงวันละ"} {baht(cell.rate.wage)} · {cell.ot.amountByName ?? cell.ot.byName} · {cell.ot.note}
            </span>
          </>
        ) : cell?.pay && cell.rate ? (
          <>{tx.raw("k91")}<b>{baht(cell.rate.wage)}</b>{" "}
            <span className="text-(--ink-soft)">
              ← {cell.rate.origin === "module" ? tx("k92", { p0: String(cell.rate.byName ?? "-"), p1: String(thDate(cell.rate.from, tx.en)) }) : tx("k93", { p0: String(thDate(cell.rate.from, tx.en)) })}
            </span>
            <br />
            {(cell.lateMin ?? 0) > 0 && (
              <>{tx.raw("k94")}<b>{cell.lateMin}{tx.raw("k95")}</b> × {baht(Math.round(perMin * 100) / 100)} = <b>{baht(Math.round((cell.lateMin ?? 0) * perMin * 100) / 100)}</b>{" "}
                <span className="text-(--ink-soft)">{tx.raw("k96")}{cell.inAt}
                  {cell.shift && tx("k97", { p0: String(minutesToHm(cell.shift.start)), p1: String(minutesToHm(cell.shift.end)) })}
                </span>
                <br />
              </>
            )}
            {(cell.earlyMin ?? 0) > 0 && (
              <>{tx.raw("k98")}<b>{cell.earlyMin}{tx.raw("k95")}</b> = <b>{baht(Math.round((cell.earlyMin ?? 0) * perMin * 100) / 100)}</b>{" "}
                <span className="text-(--ink-soft)">{tx.raw("k99")}{cell.outAt}</span>
                <br />
              </>
            )}
            {cell.ot && (
              <>
                {cell.ot.amount !== undefined ? (
                  <>
                    + OT <b>{cell.ot.start}–{cell.ot.end}</b> = <b>{baht(cell.pay.ot)}</b>{" "}
                    <span className="text-(--ink-soft)">← {cell.ot.amountNote ?? tx.raw("k100")}{tx.raw("k101")}{cell.ot.amountByName ?? cell.ot.byName} · {cell.ot.note}</span>
                  </>
                ) : (
                  <>
                    + OT <b>{cell.ot.start}–{cell.ot.end}</b> {cell.rate.dayHours !== 8 ? tx("k102", { p0: String(cell.rate.dayHours) }) : ""}× {cell.rate.otPercent}% = <b>{baht(cell.pay.ot)}</b>{" "}
                    <span className="text-(--ink-soft)">{tx.raw("k103")}{cell.ot.byName}
                      {cell.ot.percent ? tx.raw("k104") : cell.rate.otFromCompany ? tx.raw("k105") : tx.raw("k106")}
                    </span>
                  </>
                )}
                <br />
              </>
            )}
            {!cell.lateMin && !cell.earlyMin && (
              <span className="text-(--ink-soft)">{tx.raw("k107")}{cell.inAt ?? "--:--"}{tx.raw("k108")}{cell.outAt ?? (cell.ot ? tx.raw("k109") : "--:--")}{tx.raw("k110")}<br />
              </span>
            )}
            {cell.edit && (
              <span className="text-(--ink-soft)">{tx.raw("k111")}{cell.edit.byName} ({thTime(cell.edit.at, tx.en)}): {cell.edit.reason}{tx.raw("k112")}{cell.edit.scannedIn ?? "--:--"}–{cell.edit.scannedOut ?? "--:--"}
                <br />
              </span>
            )}
            = <b>{baht(cell.pay.total)}</b>
          </>
        ) : cell?.s === "x" ? (
          <span>{tx.raw("k113")}{cell.inAt ?? "--:--"}{tx.raw("k114")}</span>
        ) : cell?.special ? (
          <span>{tx.raw("k115")}{cell.special}{tx.raw("k116")}</span>
        ) : cell?.s === "o" || cell?.s === "l" || cell?.s === "r" ? (
          <span>{tx.raw("k117")}</span>
        ) : cell?.s === "m" || cell?.s === "s" ? (
          <span className="text-(--tone-warn)">{tx.raw("k118")}</span>
        ) : (
          <span className="text-(--ink-soft)">{tx.raw("k119")}</span>
        )}
        {changed && (
          <span className="mt-1 block rounded bg-(--tone-warn)/15 px-2 py-0.5 text-(--tone-warn)">{tx.raw("k120")}{thTime(changed.paidAt, tx.en)}{tx.raw("k121")}{baht(changed.was)}{tx.raw("k122")}{baht(changed.now)} (
            {changed.now - changed.was > 0 ? "+" : "−"}
            {baht(Math.abs(Math.round((changed.now - changed.was) * 100) / 100))}{tx.raw("k123")}</span>
        )}
      </Row>

      {day.payments.map((p) => (
        <Row key={p.id} k={tx("k124", { p0: String(baht(p.amount)) })}>
          {p.kind === "advance" ? <b className="text-(--tone-danger)">{tx.raw("k125")}</b> : tx.raw("k91")}
          {p.note && `"${p.note}" `}
          <span className="text-(--ink-soft)">{tx.raw("k126")}{p.byName} {thTime(p.at, tx.en)}</span>
        </Row>
      ))}

      <Row k={tx("k127", { p0: String(baht(day.balance)) })}>
        {baht(day.carried)} {day.earned >= 0 ? "+" : "−"} {baht(Math.abs(day.earned))}
        {day.paid ? ` − ${baht(day.paid)}` : ""} ={" "}
        <b className={day.balance < 0 ? "text-(--tone-danger)" : ""}>{baht(day.balance)}</b>{" "}
        <span className="text-(--ink-soft)">{day.balance < 0 ? tx.raw("k128") : day.balance > 0 ? tx.raw("k129") : tx.raw("k130")}</span>
      </Row>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-3 sm:grid-cols-[130px_1fr]">
      <span className="font-semibold tabular-nums">{k}</span>
      <span>{children}</span>
    </div>
  );
}
