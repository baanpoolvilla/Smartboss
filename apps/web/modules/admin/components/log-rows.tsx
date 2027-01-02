import Link from "next/link";
import { labelIn } from "@/lib/area-tx/labels";
import type { LogRow } from "@/modules/admin/lib/log-feed";

const ymd = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
const dayText = (iso: string, en: boolean) =>
  new Date(iso).toLocaleDateString(en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", weekday: "long", day: "numeric", month: "short", year: "numeric" });
const timeText = (iso: string) => new Date(iso).toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });

/** แถวประวัติหน้าตาเดียวกันทุกโมดูล — แบ่งตามวัน กดดูค่าเดิม → ใหม่ได้ถ้ามี */
export function LogRows({ rows, en }: { rows: LogRow[]; en: boolean }) {
  return (
    <>
      {rows.map((r, i) => (
        <div key={r.id}>
          {(i === 0 || ymd(rows[i - 1]!.at) !== ymd(r.at)) && (
            <p className={`bg-(--bg-soft) px-4 py-1.5 text-xs font-bold text-(--ink-soft) ${i > 0 ? "border-t border-(--line)" : ""}`}>{dayText(r.at, en)}</p>
          )}
          <Row r={r} en={en} />
        </div>
      ))}
    </>
  );
}

function Row({ r, en }: { r: LogRow; en: boolean }) {
  const more = !!(r.changes?.length || r.reason || r.device);
  const head = (
    <div className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 px-4 py-2.5 md:grid-cols-[3rem_11rem_minmax(0,1fr)]">
      <span className="text-[13px] tabular-nums text-(--ink-soft)">{timeText(r.at)}</span>
      <span className="truncate text-sm font-semibold text-(--ink)">{r.who}</span>
      <div className="col-start-2 min-w-0 md:col-start-auto">
        <p className="break-words text-sm text-(--ink)">
          {r.tag && <span className="mr-1.5 inline-block rounded-md bg-(--bg-soft) px-1.5 py-0.5 text-[11px] font-bold text-(--ink-soft)">{labelIn(r.tag, en)}</span>}
          {r.text}
          {/* แถวที่ไม่มีรายละเอียดให้กาง — ลิงก์อยู่ท้ายข้อความเลย ไม่เพิ่มบรรทัด */}
          {!more && r.href && (
            <Link href={r.href} className="ml-2 whitespace-nowrap text-xs font-semibold underline">{en ? "Open" : "เปิด"}</Link>
          )}
        </p>
        {(r.detail || r.target) && (
          <p className="break-words text-xs text-(--ink-soft)">{[r.target && `${en ? "Employee" : "พนักงาน"}: ${r.target}`, r.detail].filter(Boolean).join(" · ")}</p>
        )}
        {more && <span className="text-xs text-(--ink-soft) underline group-open:hidden">{en ? "Show details" : "ดูรายละเอียด"}</span>}
      </div>
    </div>
  );
  const open = r.href ? (
    <Link href={r.href} className="text-xs font-semibold text-(--ink) underline">{en ? "Open item" : "เปิดรายการนี้"}</Link>
  ) : null;
  if (!more) return <div className="border-t border-(--line)">{head}</div>;
  return (
    <details className="group border-t border-(--line)">
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">{head}</summary>
      <div className="px-4 pb-3 md:pl-[calc(3rem+11rem+2.5rem)]">
        <div className="flex flex-col gap-1.5 rounded-(--radius) border border-(--line) bg-(--bg-soft)/50 p-3 text-[13px]">
          {r.changes?.map((d, i) => (
            <p key={`${d.label}-${i}`} className="break-words">
              <span className="text-(--ink-soft)">{labelIn(d.label, en)}: </span>
              {d.before !== null && <span className="text-red-700 line-through">{d.before}</span>}
              {d.before !== null && d.after !== null && <span className="text-(--ink-soft)"> → </span>}
              {d.after !== null && <span className="font-semibold text-emerald-700">{d.after}</span>}
            </p>
          ))}
          {r.reason && (
            <p className="break-words">
              <span className="text-(--ink-soft)">{en ? "Reason: " : "เหตุผล: "}</span>
              {r.reason}
            </p>
          )}
          {r.device && <p className="text-xs text-(--ink-soft)">{en ? "Device: " : "จากเครื่อง: "}{r.device}</p>}
          {open}
        </div>
      </div>
    </details>
  );
}
