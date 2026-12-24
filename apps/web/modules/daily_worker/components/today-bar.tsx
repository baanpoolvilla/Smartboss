import type { OtListRow } from "../lib/ot-list";
import type { MonthData } from "../lib/types";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";

const WD = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/** สรุปของวันนี้: ใครหยุด ใครมี OT ใครมาทำงาน */
export function TodayBar({ data, otList }: { data: MonthData; otList: OtListRow[] | null }) {
  const tx = usePayUiTx();
  const day = Number(data.today.slice(8, 10));
  const date = new Date(`${data.today}T12:00:00+07:00`);
  const cells = data.workers.filter((w) => !w.leftOn).map((w) => ({ name: w.name, c: w.cells[day] }));
  const off = cells
    .filter(({ c }) => c && (c.s === "o" || c.s === "r" || c.s === "l"))
    .map(({ name, c }) => (c!.s === "l" ? `${name} (${c!.leave?.name ?? tx.raw("k333")})` : name));
  const came = cells.filter(({ c }) => c && (c.inAt || c.s === "m" || c.s === "s")).map(({ name }) => name);
  const ot = (otList ?? []).filter((r) => r.date === data.today);

  return (
    <section aria-label={tx.raw("k432")} className="grid gap-2 rounded-2xl border border-(--line) bg-(--bg) p-3 lg:grid-cols-[auto_1fr_1fr_1fr] lg:gap-3">
      <h2 className="self-center px-1 text-base font-bold leading-snug">{tx.raw("k433")}<span className="lg:block">{tx.label(WD[date.getUTCDay()])} {day} {tx.label(MONTHS[Number(data.today.slice(5, 7)) - 1])}</span>
      </h2>
      <Group title={tx("k434", { p0: String(off.length) })} empty={tx.raw("k435")}>
        {off.map((name) => (
          <Chip key={name} className="bg-slate-600 text-white">{name}</Chip>
        ))}
      </Group>
      <Group title={otList ? tx("k436", { p0: String(ot.length) }) : tx.raw("k437")} empty={otList ? tx.raw("k438") : tx.raw("k439")}>
        {ot.map((r) => (
          <Chip key={r.key} className={r.pending ? "border border-dashed border-violet-500 text-violet-700 dark:text-violet-200" : "bg-violet-700 text-white"}>
            {r.name} · {r.start}–{r.end}
            {r.pending && tx.raw("k440")}
          </Chip>
        ))}
      </Group>
      <Group title={tx("k441", { p0: String(came.length) })} empty={tx.raw("k442")}>
        {came.map((name) => (
          <Chip key={name} className="bg-(--tone-ok)/15 text-(--tone-ok)">{name}</Chip>
        ))}
      </Group>
    </section>
  );
}

function Group({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-xl bg-(--bg-soft) px-3 py-2">
      <h3 className="text-xs font-semibold text-(--ink-soft)">{title}</h3>
      {children.length ? <div className="flex flex-wrap gap-1.5">{children}</div> : <span className="text-xs text-(--ink-soft)">{empty}</span>}
    </div>
  );
}

function Chip({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${className}`}>{children}</span>;
}
