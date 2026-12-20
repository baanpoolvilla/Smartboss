"use client";

import { advanceRound, PERIOD_LABEL, WEEKDAY_NAMES, type AdvanceGroupRule, type AdvancePeriod, type AdvanceRules, type AdvanceWho } from "../lib/advance-rules";
import type { AdvanceCapMode } from "../lib/types";
import { useTranslations } from "next-intl";

const field = "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)";
const chip = (on: boolean) => `h-9 rounded-full px-3.5 text-sm ${on ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line)"}`;

/** ตัวเลขในฟอร์มเก็บเป็นข้อความระหว่างพิมพ์ — แปลงตอนบันทึก (parseAdvanceRules ตรวจอีกชั้นที่เซิร์ฟเวอร์) */
export interface AdvanceRulesState extends Omit<AdvanceRules, "worker" | "staff"> {
  worker: AdvanceGroupForm;
  staff: AdvanceGroupForm;
}
export interface AdvanceGroupForm {
  mode: AdvanceCapMode;
  value: string;
  period: AdvancePeriod;
  maxCount: string;
}

export function toAdvanceForm(r: AdvanceRules): AdvanceRulesState {
  const g = (x: AdvanceGroupRule): AdvanceGroupForm => ({ mode: x.mode, value: x.mode === "none" ? "" : String(x.value), period: x.period, maxCount: x.maxCount === null ? "" : String(x.maxCount) });
  return { ...r, worker: g(r.worker), staff: g(r.staff) };
}

export function fromAdvanceForm(f: AdvanceRulesState): AdvanceRules {
  const g = (x: AdvanceGroupForm): AdvanceGroupRule => ({
    mode: x.mode,
    value: x.mode === "none" ? 0 : Number(x.value.replace(/,/g, "")),
    period: x.period,
    maxCount: x.maxCount.trim() === "" ? null : Number(x.maxCount),
  });
  return { ...f, worker: g(f.worker), staff: g(f.staff) };
}

const WHO_EN: Record<AdvanceWho, string> = { all: "Everyone", worker: "Daily workers only", staff: "Monthly staff only" };
const WHO: [AdvanceWho, string][] = [
  ["all", "ทุกคน"],
  ["worker", "เฉพาะคนงานรายวัน"],
  ["staff", "เฉพาะพนักงานรายเดือน"],
];

/**
 * กติกาเบิกล่วงหน้าของบริษัท (ผู้ใช้ 22/11/2569 "ให้เขาปรับเองใช้เองได้")
 * ใครเบิกได้ → การ์ดกติกาของแต่ละกลุ่ม (เพดาน · นับต่อรอบไหน · จำนวนครั้ง) → วันเริ่มรอบ · ตัวอย่างรอบของวันนี้
 */
export function AdvanceRulesSettings({ value, onChange, today }: { value: AdvanceRulesState; onChange: (v: AdvanceRulesState) => void; today: string }) {
  const tx = useTranslations("req");
  const set = (patch: Partial<AdvanceRulesState>) => onChange({ ...value, ...patch });
  const setGroup = (k: "worker" | "staff", patch: Partial<AdvanceGroupForm>) => set({ [k]: { ...value[k], ...patch } } as Partial<AdvanceRulesState>);
  const groups = (["worker", "staff"] as const).filter((k) => value.who === "all" || value.who === k);
  const usesMonth = groups.some((k) => value[k].period !== "week");
  const usesWeek = groups.some((k) => value[k].period === "week");

  return (
    <section className="flex flex-col gap-4 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
      <div>
        <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k1221")}</h2>
        <p className="text-xs text-(--ink-soft)">{tx.raw("k1222")}</p>
      </div>

      <div className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold text-(--ink)">{tx.raw("k1223")}</span>
        <div className="flex flex-wrap gap-2" role="group" aria-label={tx.raw("k1224")}>
          {WHO.map(([w, th]) => {
            const label = tx.raw("lang") === "en" ? WHO_EN[w] : th;
            return (
            <button key={w} type="button" aria-pressed={value.who === w} onClick={() => set({ who: w })} className={chip(value.who === w)}>
              {label}
            </button>
          );
          })}
        </div>
      </div>

      <div className={`grid grid-cols-1 gap-3 ${groups.length > 1 ? "lg:grid-cols-2" : ""}`}>
        {groups.map((k) => {
          const g = value[k];
          const name = k === "worker" ? tx.raw("k1225") : tx.raw("k1226");
          const round = advanceRound(today, g.period, value);
          return (
            <div key={k} className="flex flex-col gap-3 rounded-(--radius) border border-(--line) p-3" aria-label={tx("k1227", { p0: String(name) })}>
              <h3 className="text-sm font-semibold text-(--ink)">{name}</h3>
              <label className="flex items-start gap-3 text-sm text-(--ink)">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={g.mode !== "none"} onChange={(e) => setGroup(k, e.target.checked ? { mode: "baht" } : { mode: "none", value: "" })} />
                <span>{tx.raw("k1228")}<span className="block text-xs text-(--ink-soft)">{g.mode === "none" ? tx.raw("k1229") : tx.raw("k1230")}</span>
                </span>
              </label>
              {g.mode !== "none" && (
                <div className="flex flex-wrap items-end gap-2">
                  {(
                    [
                      ["baht", tx.raw("k1231")],
                      ["days", tx.raw("k1232")],
                    ] as [AdvanceCapMode, string][]
                  ).map(([m, label]) => (
                    <button key={m} type="button" aria-pressed={g.mode === m} onClick={() => setGroup(k, { mode: m })} className={chip(g.mode === m)}>
                      {label}
                    </button>
                  ))}
                  <label className="flex w-36 flex-col gap-1 text-xs">
                    <span className="font-semibold text-(--ink)">{g.mode === "baht" ? tx.raw("k1233") : tx.raw("k1234")}</span>
                    <input inputMode="decimal" className={field} value={g.value} onChange={(e) => setGroup(k, { value: e.target.value })} aria-label={tx("k1235", { p0: String(name) })} />
                  </label>
                </div>
              )}
              {g.mode === "days" && <p className="-mt-1 text-xs text-(--ink-soft)">{k === "worker" ? tx.raw("k1236") : tx.raw("k1237")}</p>}
              <div className="flex flex-col gap-1.5 text-sm">
                <span className="font-semibold text-(--ink)">{tx.raw("k1238")}</span>
                <div className="flex flex-wrap gap-2" role="group" aria-label={tx("k1239", { p0: String(name) })}>
                  {(Object.keys(PERIOD_LABEL) as AdvancePeriod[]).map((p) => (
                    <button key={p} type="button" aria-pressed={g.period === p} onClick={() => setGroup(k, { period: p })} className={chip(g.period === p)}>
                      {tx.raw("lang") === "en" ? { month: "Per month", half: "Per half month", week: "Per week" }[p] : PERIOD_LABEL[p]}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-start gap-3 text-sm text-(--ink)">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={g.maxCount !== ""} onChange={(e) => setGroup(k, { maxCount: e.target.checked ? "1" : "" })} />
                <span className="flex flex-wrap items-center gap-2">{tx.raw("k1240")}{g.maxCount !== "" && (
                    <>
                      <input inputMode="numeric" className={`${field} w-20`} value={g.maxCount} onChange={(e) => setGroup(k, { maxCount: e.target.value.replace(/\D/g, "") })} aria-label={tx("k1241", { p0: String(name) })} />
                      <span>{tx.raw("k1242")}</span>
                    </>
                  )}
                </span>
              </label>
              <p className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-xs text-(--ink-soft)">{tx.raw("k1243")}{round.label}</p>
            </div>
          );
        })}
      </div>

      {(usesMonth || usesWeek) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {usesMonth && (
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-semibold text-(--ink)">{tx.raw("k1244")}</span>
              <select className={field} value={value.monthStartDay} onChange={(e) => set({ monthStartDay: Number(e.target.value) })}>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>{d === 1 ? tx.raw("k1245") : tx("k1246", { p0: String(d), p1: String(d - 1) })}</option>
                ))}
              </select>
              <span className="text-xs text-(--ink-soft)">{tx.raw("k1247")}</span>
            </label>
          )}
          {usesWeek && (
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-semibold text-(--ink)">{tx.raw("k1248")}</span>
              <select className={field} value={value.weekStart} onChange={(e) => set({ weekStart: Number(e.target.value) })}>
                {(tx.raw("lang") === "en" ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] : WEEKDAY_NAMES).map((n, i) => (
                  <option key={n} value={i}>{n}</option>
                ))}
              </select>
              <span className="text-xs text-(--ink-soft)">{tx.raw("k1249")}</span>
            </label>
          )}
        </div>
      )}
    </section>
  );
}
