"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { METRIC_LABEL, STATUS_STYLE } from "../constants";
import { benchmarkError, METRICS, type BenchmarkMap, type Direction, type MetricKey } from "../lib/rules";
import { useAdsUiTx } from "@/lib/area-tx/ads-ui";
import { errorText } from "@/lib/error-text";

async function call(url: string, init: RequestInit) {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : `HTTP ${res.status}`);
  return json;
}

const input = "h-9 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm text-(--ink)";
const primary = "h-10 rounded-(--radius) bg-[#1A73E8] px-5 text-sm font-medium text-white disabled:opacity-60";

const UNIT: Record<MetricKey, string> = {
  ctr: "%",
  cpc: "เงิน",
  conv_rate: "%",
  cpa: "เงิน",
  top_impr_pct: "%",
  abs_top_impr_pct: "%",
};

function Chip({ status, text }: { status: "good" | "normal" | "poor"; text: string }) {
  const tx = useAdsUiTx();
  const s = STATUS_STYLE[status];
  return (
    <span className="whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: s.bg, color: s.fg }}>
      {tx.label(s.label)} {text}
    </span>
  );
}

/** เกณฑ์ 6 ตัวชี้วัด (spec §5.2) — ตรวจทิศทางก่อนบันทึก */
export function BenchmarksForm({
  customerId,
  initial,
  source,
}: {
  customerId: string | null;
  initial: BenchmarkMap;
  source: Record<MetricKey, "account" | "default">;
}) {
  const tx = useAdsUiTx();
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const usesOverride = customerId != null && METRICS.some((m) => source[m] === "account");
  const url = `/api/ads/benchmarks${customerId ? `?customer_id=${customerId}` : ""}`;

  const set = (m: MetricKey, patch: Partial<{ direction: Direction; poor: number; good: number }>) =>
    setValues({ ...values, [m]: { ...values[m], ...patch } });

  const save = async (body: unknown, done: string) => {
    setBusy(true);
    try {
      await call(url, { method: "PUT", body: JSON.stringify(body) });
      toast.success(done);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save(values, tx.raw("k165"));
      }}
    >
      {customerId && (
        <p className="text-xs text-(--ink-soft)">
          {usesOverride ? tx.raw("k166") : tx.raw("k167")}
        </p>
      )}
      <div className="-mx-4 overflow-x-auto sm:mx-0">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead className="border-b border-(--line) text-xs text-(--ink-soft)">
            <tr>
              <th className="px-2 py-2 text-left font-medium">{tx.raw("k168")}</th>
              <th className="px-2 py-2 text-left font-medium">{tx.raw("k169")}</th>
              <th className="px-2 py-2 text-left font-medium">{tx.raw("k170")}</th>
              <th className="px-2 py-2 text-left font-medium">{tx.raw("k171")}</th>
              <th className="px-2 py-2 text-left font-medium">{tx.raw("k172")}</th>
            </tr>
          </thead>
          <tbody>
            {METRICS.map((m) => {
              const b = values[m];
              const err = benchmarkError(b);
              const hi = b.direction === "higher_better";
              return (
                <tr key={m} className="border-b border-(--line) align-top last:border-0">
                  <td className="px-2 py-2">
                    <div className="font-medium text-(--ink)">{tx.label(METRIC_LABEL[m])}</div>
                    <div className="text-xs text-(--ink-soft)">{tx.raw("k173")}{tx.label(UNIT[m])}</div>
                  </td>
                  <td className="px-2 py-2">
                    <select className={input} value={b.direction} onChange={(e) => set(m, { direction: e.target.value as Direction })}>
                      <option value="higher_better">{tx.raw("k174")}</option>
                      <option value="lower_better">{tx.raw("k175")}</option>
                    </select>
                  </td>
                  <td className="px-2 py-2">
                    <input type="number" step="any" min={0} className={input} value={b.poor} onChange={(e) => set(m, { poor: Number(e.target.value) })} />
                  </td>
                  <td className="px-2 py-2">
                    <input type="number" step="any" min={0} className={input} value={b.good} onChange={(e) => set(m, { good: Number(e.target.value) })} />
                  </td>
                  <td className="px-2 py-2">
                    {err ? (
                      <span className="text-xs font-medium text-[#8F1414]">{errorText(err)}</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        <Chip status="poor" text={hi ? `< ${b.poor}` : `> ${b.poor}`} />
                        <Chip status="normal" text={hi ? `${b.poor}–${b.good}` : `${b.good}–${b.poor}`} />
                        <Chip status="good" text={hi ? `> ${b.good}` : `< ${b.good}`} />
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primary} disabled={busy || METRICS.some((m) => benchmarkError(values[m]))}>{tx.raw("k176")}</button>
        {usesOverride && (
          <button
            type="button"
            disabled={busy}
            className="h-10 rounded-(--radius) border border-(--line) px-4 text-sm text-(--ink)"
            onClick={() => save({ reset: true }, tx.raw("k177"))}
          >{tx.raw("k178")}</button>
        )}
      </div>
    </form>
  );
}

export interface SettingsValues {
  minClicksToJudge: number;
  minBudgetUtilToScale: number;
  budgetLostIsLimit: number;
  rankLostIsLimit: number;
  wastedTermMinClicks: number;
  primaryGoal: "lead" | "sales";
  targetCpa: number | null;
  avgLeadValue: number | null;
  businessContext: string;
  emailRecipients: string[];
}

/** กฎตรวจสอบก่อนส่ง AI (spec §5.4) + เป้าหมายธุรกิจ — รายบัญชี */
export function AnalysisSettingsForm({ customerId, initial }: { customerId: string; initial: SettingsValues }) {
  const tx = useAdsUiTx();
  const router = useRouter();
  const [v, setV] = useState({
    ...initial,
    targetCpa: initial.targetCpa == null ? "" : String(initial.targetCpa),
    avgLeadValue: initial.avgLeadValue == null ? "" : String(initial.avgLeadValue),
    emailRecipients: initial.emailRecipients.join(", "),
  });
  const [busy, setBusy] = useState(false);

  const field = (label: string, hint: string, el: React.ReactNode) => (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium text-(--ink)">{label}</span>
      {el}
      <span className="text-xs text-(--ink-soft)">{hint}</span>
    </label>
  );
  const numInput = (key: keyof typeof v, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input
      type="number"
      step="any"
      min={0}
      className={input}
      value={v[key] as string | number}
      onChange={(e) => setV({ ...v, [key]: e.target.value })}
      {...props}
    />
  );

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await call(`/api/ads/settings?customer_id=${customerId}`, { method: "PUT", body: JSON.stringify(v) });
          toast.success(tx.raw("k179"));
          router.refresh();
        } catch (err) {
          toast.error(err instanceof Error ? err.message : String(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div>
        <h3 className="mb-2 text-sm font-semibold text-(--ink)">{tx.raw("k180")}</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {field(tx.raw("k181"), tx.raw("k182"), numInput("minClicksToJudge", { step: 1 }))}
          {field(tx.raw("k183"), tx.raw("k184"), numInput("minBudgetUtilToScale", { max: 100 }))}
          {field(tx.raw("k185"), tx.raw("k186"), numInput("budgetLostIsLimit", { max: 100 }))}
          {field(tx.raw("k187"), tx.raw("k188"), numInput("rankLostIsLimit", { max: 100 }))}
          {field(tx.raw("k189"), tx.raw("k190"), numInput("wastedTermMinClicks", { step: 1 }))}
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold text-(--ink)">{tx.raw("k191")}</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {field(
            tx.raw("k192"),
            tx.raw("k193"),
            <select className={input} value={v.primaryGoal} onChange={(e) => setV({ ...v, primaryGoal: e.target.value as "lead" | "sales" })}>
              <option value="lead">Lead</option>
              <option value="sales">Sales</option>
            </select>
          )}
          {field("Target CPA", tx.raw("k194"), numInput("targetCpa"))}
          {field(tx.raw("k195"), tx.raw("k196"), numInput("avgLeadValue"))}
        </div>
        <div className="mt-4">
          {field(
            tx.raw("k197"),
            tx.raw("k198"),
            <textarea
              rows={4}
              maxLength={4000}
              className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-2 py-1.5 text-sm text-(--ink)"
              value={v.businessContext}
              onChange={(e) => setV({ ...v, businessContext: e.target.value })}
            />
          )}
        </div>
      </div>

      <div>
        <button type="submit" className={primary} disabled={busy}>{tx.raw("k199")}</button>
      </div>
    </form>
  );
}
