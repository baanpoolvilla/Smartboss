import { readData } from "@/lib/data-api/read";
import { Fragment } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Fingerprint, Smartphone } from "lucide-react";
import { requireOrg, hasPermission } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { WorkerTabs } from "@/modules/daily_worker/components/worker-tabs";
import { DW_PERMS } from "@/modules/daily_worker/permissions";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { bangkokToday } from "@/modules/daily_worker/lib/data";
import { hoursLabel } from "@/modules/daily_worker/lib/types";
import { TickPresent } from "@/modules/daily_worker/components/tick-present";
import { tickTimes } from "@/modules/daily_worker/lib/tick";
import { TimeEditFix } from "@/modules/daily_worker/components/time-edit-fix";
import { getAreaTx } from "@/lib/area-tx/server";
import { PlaceBar, PlaceHeading } from "@/modules/daily_worker/components/place-bar";
import { groupByPlace, inPlace, pickPlace } from "@/modules/daily_worker/lib/places";
import { PlacePanel } from "@/modules/daily_worker/components/place-panel";

export const dynamic = "force-dynamic";

const WD = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัส", "ศุกร์", "เสาร์"];
const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

const STATUS: Record<string, { text: string; cls: string }> = {
  m: { text: "มา", cls: "bg-(--tone-ok)/12 text-(--tone-ok)" },
  s: { text: "สาย", cls: "bg-(--tone-warn)/15 text-(--tone-warn)" },
  x: { text: "ขาด (ไม่ลงออก)", cls: "bg-(--tone-danger)/12 text-(--tone-danger)" },
  n: { text: "ไม่มา", cls: "bg-(--bg-soft) text-(--ink-soft)" },
  w: { text: "ยังไม่มา", cls: "bg-(--bg-soft) text-(--ink-soft)" },
  o: { text: "หยุด", cls: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100" },
  l: { text: "ลา", cls: "bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-200" },
  r: { text: "หยุดตามกะ", cls: "bg-(--bg-soft) text-(--ink-soft)" },
  ns: { text: "ยังไม่ผูกกะ", cls: "bg-(--tone-warn)/12 text-(--tone-warn)" },
  none: { text: "ไม่มีกะวันนั้น", cls: "bg-(--bg-soft) text-(--ink-soft)" },
};

function shiftDate(date: string, delta: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/**
 * ลงเวลาของคนงานรายวันวันเดียว — แยกจาก "ภาพรวม" ของพนักงานประจำในระบบบุคคล ("จะได้แยกกันชัดเจน")
 * ผู้ดูแลเห็นทันทีว่าใครมา/สาย/ขาด มากี่โมง กลับกี่โมง — ไม่มีตัวเงิน (เงินอยู่ที่ "จ่ายเงิน" + หน้ารายคนเท่านั้น
 * ผู้ใช้ 19/10/2569: "เงินรวมไม่ต้องคิดในลงเวลา ไม่งั้นจะซ้ำซ้อน")
 * แก้เวลาเข้า/ออกได้จากหน้านี้เลยพร้อมเหตุผล (ไปหน้างานมา สแกนไม่ทัน)
 * สถานะตามกติกาของคนงาน (19/10/2569): เข้าหลังเวลาเข้ากะ = สาย หักตามนาที · ไม่ลงออก = ขาด
 */
export default async function DailyWorkersTodayPage({ searchParams }: { searchParams: Promise<{ date?: string; place?: string; manage?: string }> }) {
  const tx = await getAreaTx("pay-page");
  const session = await requireOrg();


  const { date: raw, place: rawPlace, manage } = await searchParams;
  const today = bangkokToday();
  const date = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) && raw <= today ? raw : today;

  const d = new Date(`${date}T12:00:00+07:00`);
  const title = `${tx.label(WD[d.getUTCDay()])} ${Number(date.slice(8))} ${tx.label(MONTHS[Number(date.slice(5, 7)) - 1])} ${Number(date.slice(0, 4)) + (tx.en ? 0 : 543)}`;  const _data = await readData("dw.today", { raw });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { data, noScanner, places } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const canFix = hasPermission(session, DW_PERMS.override);
  const picked = pickPlace(places, rawPlace);
  const empOf = (r: { employmentId?: string | null }) => r.employmentId;
  const rows = inPlace(places, data?.rows ?? [], empOf, picked);
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const placeQuery = picked ? `&place=${picked}` : "";
  /** สรุปสั้น ๆ ของแต่ละกลุ่ม — เฉพาะสถานะที่มีคน */
  const noteOf = (list: typeof rows) =>
    ([["m", "มา"], ["s", "สาย"], ["x", "ขาด"], ["w", "ยังไม่มา"], ["n", "ไม่มา"]] as const)
      .map(([code, label]) => [tx.label(label), list.filter((r) => r.status === code).length] as const)
      .filter(([, n]) => n > 0)
      .map(([label, n]) => `${label} ${n}`)
      .join(" · ");

  const now = new Date();
  const tickable = canFix && noScanner && data ? rows.flatMap((r) => {
    const t = tickTimes(r, date, now);
    return t ? [{ employmentId: r.employmentId!, name: r.name, note: t.outAt ? `${t.inAt}–${t.outAt}` : tx("k173", { p0: String(t.inAt) }) }] : [];
  }) : [];

  return (
    <AppScaffold title={tx.raw("k92")} width="max-w-none">
      <WorkerTabs active="today" />
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Link href={`?date=${shiftDate(date, -1)}${placeQuery}`} className="rounded-full border border-(--line) bg-(--bg) p-2 hover:bg-(--bg-soft)" aria-label={tx.raw("k174")}>
            <ChevronLeft className="h-4 w-4" />
          </Link>
          <div className="flex flex-1 items-center justify-center gap-2 rounded-full border border-(--line) bg-(--bg) py-2 text-sm font-semibold">
            {title}
            {date === today && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">{tx.raw("k129")}</span>}
          </div>
          {date < today ? (
            <Link href={`?date=${shiftDate(date, 1)}${placeQuery}`} className="rounded-full border border-(--line) bg-(--bg) p-2 hover:bg-(--bg-soft)" aria-label={tx.raw("k175")}>
              <ChevronRight className="h-4 w-4" />
            </Link>
          ) : (
            <span className="rounded-full border border-(--line) p-2 opacity-30" aria-hidden>
              <ChevronRight className="h-4 w-4" />
            </span>
          )}
        </div>

        {!data ? (
          <div className="rounded-2xl border border-(--line) bg-(--bg) p-6 text-sm text-(--ink-soft)">{tx.raw("k176")}</div>
        ) : (
          <>
          <PlaceBar places={places} rows={data.rows} empOf={empOf} selected={picked} href={(p) => `?date=${date}${p ? `&place=${p}` : ""}`} canManage={hasPermission(session, DW_PERMS.manage)} manageHref={`?date=${date}${placeQuery}${manage ? "" : "&manage=1"}`} panel={manage && hasPermission(session, DW_PERMS.manage) ? <PlacePanel /> : undefined} />
          {canFix && noScanner && <TickPresent key={`${date}:${picked}`} date={date} people={tickable} />}
          <div className="rounded-2xl border border-(--line) bg-(--bg) p-4">
            <div className="mb-3">
              <b>{tx.raw("k177")}{rows.length}{tx.raw("k60")}</b>
              <p className="text-xs text-(--ink-soft)">{tx.raw("k151")}{count("m")}{tx.raw("k178")}{count("s")}{tx.raw("k153")}{count("x")} · {date === today ? tx("k179", { p0: String(count("w")) }) : ""}{tx.raw("k180")}{count("n")}{tx.raw("k181")}{" "}
                {count("o") + count("l") + count("r")}

              </p>
            </div>
            <ul className="flex flex-col gap-2">
              {groupByPlace(places, rows, empOf).map((g) => (
                <Fragment key={g.id ?? "all"}>
                  {g.id && (
                    <li>
                      <PlaceHeading name={g.name} count={g.rows.length} note={noteOf(g.rows)} />
                    </li>
                  )}
                  {g.rows.map((r) => {
                // วันหยุดพิเศษบริษัท (รวมคนงาน) — ป้ายของตัวเอง แทน "หยุดตามกะ"
                const st = r.cell?.special ? { ...STATUS.r!, text: tx("k182", { p0: String(r.cell.special) }) } : STATUS[r.status]!;
                const fixable = canFix && !!r.employmentId && !["o", "l", "r", "ns", "none"].includes(r.status);
                return (
                  <li key={r.userId} className="flex flex-col gap-2 rounded-xl border border-(--line) px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-xs font-bold text-amber-700">
                        {r.name.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        {r.employmentId ? (
                          <Link href={`/daily-workers/w/${r.employmentId}?month=${date.slice(0, 7)}`} className="block truncate text-sm font-bold hover:underline">
                            {r.name}
                          </Link>
                        ) : (
                          <b className="block truncate text-sm">{r.name}</b>
                        )}
                        <span className="block text-xs text-(--ink-soft)">
                          {r.employeeCode ?? tx.raw("k183")} · {r.shift ? tx("k184", { p0: String(r.shift.slice(0, 5)), p1: String(r.shift.slice(-5)) }) : tx.raw("k102")}
                          {r.cell?.ot && ` · OT ${r.cell.ot.start}–${r.cell.ot.end} (${hoursLabel(r.cell.ot.minutes, tx.en)})`}
                        </span>
                      </span>
                      {/* มือถือ: เวลา/ค่าแรงลงไปบรรทัดล่าง ชื่อจะได้ไม่ถูกบีบเหลือคำละบรรทัด */}
                      <span className="order-last w-full pl-12 text-left text-sm tabular-nums sm:order-none sm:w-auto sm:pl-0 sm:text-right">{tx.raw("k151")}<b>{r.inAt ?? "--:--"}</b>{tx.raw("k185")}<b>{r.outAt ?? "--:--"}</b>
                        {r.lateMin > 0 && <span className="block text-xs text-(--tone-warn)">{tx.raw("k186")}{r.lateMin}{tx.raw("k187")}</span>}
                        {r.early && <span className="block text-xs text-(--tone-warn)">{tx.raw("k99")}{r.cell?.earlyMin ? tx("k188", { p0: String(r.cell.earlyMin) }) : tx.raw("k189")}</span>}

                      </span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${st.cls}`}>
                        {r.cell?.override ? tx.raw("k190") : tx.label(st.text)}
                        {r.cell?.edit && tx.raw("k191")}
                      </span>
                      {r.source && (
                        <span className="shrink-0 text-(--ink-soft)" title={r.source === "DEVICE" ? tx.raw("k192") : tx.raw("k193")}>
                          {r.source === "DEVICE" ? <Fingerprint className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
                        </span>
                      )}
                    </div>
                    {r.cell?.override && (
                      <p className="text-xs text-(--ink-soft)">{tx.raw("k194")}{r.cell.override.byName}: {r.cell.override.reason}
                      </p>
                    )}
                    {r.cell?.edit && (
                      <p className="text-xs text-(--ink-soft)">{tx.raw("k195")}{r.cell.edit.byName}: {r.cell.edit.reason}{tx.raw("k196")}{r.cell.edit.scannedIn ?? "--:--"}{tx.raw("k197")}{r.cell.edit.scannedOut ?? "--:--"}
                      </p>
                    )}
                    {fixable && (
                      <TimeEditFix
                        employmentId={r.employmentId!}
                        date={date}
                        inAt={r.inAt}
                        outAt={r.outAt}
                        shiftStart={r.shift ? r.shift.slice(0, 5) : null}
                        shiftEnd={r.shift ? r.shift.slice(-5) : null}
                        cell={r.cell}
                      />
                    )}
                  </li>
                );
                  })}
                </Fragment>
              ))}
              {picked && data.rows.length > 0 && rows.length === 0 && <li className="py-6 text-center text-sm text-(--ink-soft)">{tx.raw("k252")}</li>}
              {data.rows.length === 0 && (
                <li className="py-6 text-center text-sm text-(--ink-soft)">{tx.raw("k198")}{hasPermission(session, ADMIN_PERMS.moduleManage) && (
                    <span className="mt-1 block">{tx.raw("k199")}{" "}
                      <Link href="/admin/modules" className="font-semibold underline">{tx.raw("k200")}</Link>{" "}{tx.raw("k201")}</span>
                  )}
                </li>
              )}
            </ul>
            <p className="mt-3 text-xs text-(--ink-soft)">{tx.raw("k202")}</p>
          </div>
          </>
        )}
      </div>
    </AppScaffold>
  );
}
