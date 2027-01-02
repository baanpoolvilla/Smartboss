"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AI_USAGE_LABEL, MODEL_PRICES_USD, THB_PER_USD, providerOfModel, type AiProviderId, type AiUsageKind } from "@/modules/report_task/lib/boss-brief/types";
import type { AiSettingsView } from "@/modules/report_task/lib/boss-brief/ai-settings";
import { useReportSharedTx } from "@/lib/area-tx/report-shared";
import { AssistantExtras } from "./assistant-extras";
import { AiConnections } from "./ai-connections";

/**
 * หน้าตั้งค่า AI (15/11/2569) — รวมทุกอย่างเรื่อง AI ไว้ที่เดียว ให้ Boss เห็นชัดว่าเงินออกกับอะไร เมื่อไร และปรับได้ตรงไหน
 * ข้อมูลทั้งหมดมาจาก /api/ai-settings (เฉพาะบริษัทที่ล็อกอิน)
 */
const RED = "var(--chart-red, #d6453d)";
const YELLOW = "#d39b00";
const baht = (n: number) => (n < 10 ? n.toFixed(2) : Math.round(n).toLocaleString("th-TH"));
const card = "rounded-xl border border-[var(--line)] bg-white p-4 sm:p-5";
const summary = "cursor-pointer text-[14px] font-semibold text-[var(--ink)]";
const h2 = "text-[15px] font-semibold text-[var(--ink)]";
const soft = "text-[12.5px] text-[var(--ink-soft)]";
const input = "h-10 rounded-lg border border-[var(--line)] bg-white px-3 text-sm";
const navyBtn = "rounded-full bg-[var(--brand-navy)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50";
const ghostBtn = "rounded-full border border-[var(--line)] bg-white px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--bg-soft)] disabled:opacity-50";

/** ค่าโดยประมาณต่อคำถาม (บาท) — อิงค่าที่วัดจริงของ terra ราว ฿0.35 ที่ราคาขาเข้า $1 */
const askCost = (model: string) => {
  const thb = 0.35 * (MODEL_PRICES_USD[model]?.input ?? 2);
  return thb < 0.1 ? thb.toFixed(2) : thb.toFixed(1);
};
const JOBS = [
  ["askModel", "ai10", "ai11"],
  ["detailModel", "ai12", "ai13"],
  ["summaryModel", "ai14", "ai15"],
] as const;
const KIND_ORDER: AiUsageKind[] = ["summary", "ask", "range", "image", "instant"];

function Switch({ on, disabled, onChange, label }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-[var(--brand-navy)]" : "bg-[var(--line)]"}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}

function DailyChart({ month, byDay }: { month: string; byDay: Record<string, number> }) {
  const tx = useReportSharedTx();
  const [y, m] = month.split("-").map(Number);
  const days = new Date(y!, m!, 0).getDate();
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const rows = Array.from({ length: days }, (_, i) => {
    const d = `${month}-${String(i + 1).padStart(2, "0")}`;
    return { d, n: i + 1, thb: byDay[d] ?? 0, future: d > today };
  });
  const max = Math.max(...rows.map((r) => r.thb), 0);
  const [hover, setHover] = useState<number | null>(null);
  const h = hover !== null ? rows[hover] : null;
  if (max === 0) return <p className={soft}>{tx.raw("k1")}</p>;
  return (
    <div>
      <div className="mb-1 flex h-5 items-center justify-between text-[12px] text-[var(--ink-soft)]">
        <span>{tx.raw("k2")}{baht(max)}</span>
        {h && <span className="font-medium text-[var(--ink)]">{tx.raw("k3")}{h.n} · {h.future ? tx.raw("k4") : `฿${baht(h.thb)}`}</span>}
      </div>
      <div className="flex h-28 items-end gap-[2px] border-b border-[var(--line)]" onMouseLeave={() => setHover(null)}>
        {rows.map((r, i) => (
          <div key={r.d} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} title={tx("k5", { p0: String(r.n), p1: String(baht(r.thb)) })}>
            <div
              className="w-full rounded-t-[4px]"
              style={{
                height: r.thb > 0 ? `${Math.max(4, (r.thb / max) * 100)}%` : 0,
                background: "var(--brand-navy)",
                opacity: hover === null || hover === i ? 1 : 0.45,
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-[var(--ink-soft)]">
        {[1, 5, 10, 15, 20, 25, days].map((n) => <span key={n}>{n}</span>)}
      </div>
    </div>
  );
}

export function AiSettingsPage() {
  const tx = useReportSharedTx();
  const [view, setView] = useState<AiSettingsView | null>(null);
  const [busy, setBusy] = useState(false);
  const [cap, setCap] = useState("");
  const [proj, setProj] = useState("");
  const [key, setKey] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/ai-settings", { cache: "no-store" });
    const v = (await r.json()) as AiSettingsView & { error?: string };
    if (!r.ok) return toast.error(v.error ?? tx.raw("k6"));
    setView(v);
    setCap(String(v.capThb));
    setProj(v.billing?.orgProjectId ?? "");
  }, []);
  useEffect(() => void load(), [load]);

  const post = async (body: Record<string, unknown>, okMsg = "บันทึกแล้ว") => {
    setBusy(true);
    try {
      const r = await fetch("/api/ai-settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = (await r.json()) as (AiSettingsView & { error?: string; ok?: boolean; message?: string; view?: AiSettingsView });
      if (!r.ok) return toast.error(j.error ?? tx.raw("k7")), null;
      const v = j.view ?? j;
      setView(v);
      setCap(String(v.capThb));
      if (j.message) (j.ok ? toast.success : toast.error)(j.message);
      else toast.success(tx.label(okMsg));
      return j;
    } finally {
      setBusy(false);
    }
  };

  if (!view) return <div className="flex items-center gap-2 p-6 text-sm text-[var(--ink-soft)]"><Loader2 className="h-4 w-4 animate-spin" />{tx.raw("k8")}</div>;
  if (!view.allowed) return <div className={card}><p className="text-sm">{tx.raw("k9")}</p></div>;

  const u = view.usage;
  const pct = view.capThb > 0 ? Math.min(100, (u.thb / view.capThb) * 100) : 100;
  const barColor = pct >= 90 ? RED : pct >= 70 ? YELLOW : "var(--brand-navy)";
  const capNum = Number(cap || 0);
  const ro = !view.canEdit;
  const onRooms = view.rooms.filter((r) => r.on);
  const prev = view.lastMonth;
  const monthName = (m: string) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString(tx.en ? "en-GB" : "th-TH", { month: "long", year: "numeric", timeZone: "UTC" });
  const prevName = monthName(prev.month);
  const prevKinds = KIND_ORDER.filter((k) => (prev.byKind[k] ?? 0) > 0);
  const fmtTime = (iso: string) => new Date(iso).toLocaleString(tx.en ? "en-GB" : "th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-10" data-testid="ai-settings">
      {ro && <p className="rounded-lg bg-[var(--bg-soft)] px-3 py-2 text-[13px] text-[var(--ink-soft)]">{tx.raw("k10")}</p>}

      {/* 1. AI ที่เชื่อมอยู่ */}
      <AiConnections providers={view.providers} canManage={!!view.billing} disabled={busy} onPost={post} />

      {/* 2. งานไหนใช้ AI ตัวไหน */}
      <section className={card}>
        <h2 className={h2}>{tx.raw("ai9")}</h2>
        <div className="mt-2 divide-y divide-[var(--line)]">
          {JOBS.map(([field, title, detail]) => {
            const model = view.settings[field];
            return (
              <label key={field} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-[var(--ink)]">{tx.raw(title)}</span>
                  <span className="block text-[12px] text-[var(--ink-soft)]">{tx.raw(detail)}</span>
                </span>
                <span className="flex flex-col gap-1 sm:w-72">
                  <select className={input} value={model} disabled={ro || busy} onChange={(e) => post({ action: "settings", [field]: e.target.value })}>
                    {view.providers.filter((p) => view.billing || p.connected || providerOfModel(model) === p.id).map((p) => (
                      <optgroup key={p.id} label={p.connected ? p.name : `${p.name} — ${tx.raw("ai3")}`}>
                        {Object.entries(MODEL_PRICES_USD)
                          .filter(([id]) => providerOfModel(id) === p.id)
                          .map(([id, m]) => <option key={id} value={id} disabled={!p.connected}>{tx.label(m.label)}</option>)}
                      </optgroup>
                    ))}
                  </select>
                  {field === "askModel" && <span className="text-[12px] text-[var(--ink-soft)]">{tx("ai16", { p0: askCost(model) })}</span>}
                </span>
              </label>
            );
          })}
        </div>
        <p className={`${soft} mt-1`}>{tx.raw("ai17")}</p>
      </section>

      {/* 1. เดือนนี้ */}
      <section className={card}>
        <h2 className={h2}>{tx.raw("k11")}</h2>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
          <p className="text-[var(--ink)]">{tx.raw("k12")}<b className="text-[26px] tabular-nums" style={{ color: pct >= 90 ? RED : undefined }}>฿{baht(u.thb)}</b>
            <span className={soft}>{tx.raw("k13")}{view.capThb.toLocaleString("th-TH")} · {u.calls.toLocaleString("th-TH")}{tx.raw("k14")}</span>
          </p>
          <p className={soft}>{tx.raw("k15")}<b className="text-[var(--ink)]">฿{baht(u.projectedThb)}</b>{u.projectedThb > view.capThb && <span style={{ color: RED }}>{tx.raw("k16")}</span>}</p>
        </div>
        <span className="mt-2 block h-2.5 overflow-hidden rounded-full bg-[var(--line)]">
          <span className="block h-full rounded-full" style={{ width: `${Math.max(pct, 2)}%`, background: barColor }} />
        </span>
        <div className="mt-3 rounded-lg bg-[var(--bg-soft)] px-3 py-2" data-testid="ai-last-month">
          <p className="text-[13.5px] text-[var(--ink)]">
            {tx("ai27", { p0: prevName })} <b className="tabular-nums">฿{baht(prev.thb)}</b>
            <span className={soft}> · {prev.calls.toLocaleString("th-TH")}{tx.raw("k14")}</span>
          </p>
          {prevKinds.length > 0 && (
            <p className={`${soft} mt-0.5`}>{prevKinds.map((k) => `${tx.label(AI_USAGE_LABEL[k])} ฿${baht(prev.byKind[k]!)}`).join(" · ")}</p>
          )}
        </div>
        <details open className="mt-3 border-t border-[var(--line)] pt-3" data-testid="ai-history">
          <summary className={summary}>{tx.raw("ai29")}</summary>
          <ul className="mt-2 divide-y divide-[var(--line)] text-[13.5px]">
            {view.history.map((h) => (
              <li key={h.month} className="flex items-center gap-3 py-1.5">
                <span className="min-w-0 flex-1 text-[var(--ink)]">
                  {monthName(h.month)}
                  {h.month === view.month && <span className={soft}> · {tx.raw("ai30")}</span>}
                </span>
                <span className={`${soft} tabular-nums`}>{h.calls.toLocaleString("th-TH")}{tx.raw("k14")}</span>
                <span className="w-20 text-right font-medium tabular-nums text-[var(--ink)]">฿{baht(h.thb)}</span>
              </li>
            ))}
          </ul>
        </details>
        <div className="mt-4 border-t border-[var(--line)] pt-3">
          <p className="text-[13px] font-medium text-[var(--ink)]">{tx.raw("k25")}</p>
        <p className={`${soft} mt-1`}>{tx.raw("k26")}{view.planMaxThb.toLocaleString("th-TH")}{tx.raw("k27")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm">฿</span>
          <input
            aria-label={tx.raw("k28")}
            inputMode="numeric"
            value={cap}
            disabled={ro}
            onChange={(e) => setCap(e.target.value.replace(/\D/g, "").slice(0, 5))}
            className={`${input} w-28 text-right`}
            style={capNum > view.planMaxThb ? { borderColor: RED } : undefined}
          />
          <span className="text-sm">{tx.raw("k29")}</span>
          <button type="button" className={navyBtn} disabled={ro || busy || capNum === view.capThb} onClick={() => post({ action: "settings", monthlyCapThb: Math.min(capNum, view.planMaxThb) })}>{tx.raw("k30")}</button>
        </div>
        {capNum > view.planMaxThb && <p className="mt-1 text-xs" style={{ color: RED }}>{tx.raw("k31")}{view.planMaxThb.toLocaleString("th-TH")}</p>}
        <p className={`${soft} mt-2`}>{tx.raw("k32")}</p>
        </div>
        <details className="mt-3 border-t border-[var(--line)] pt-3">
          <summary className={summary}>{tx.raw("ai20")}</summary>
        <div className="mt-3 grid gap-1 rounded-lg bg-[var(--bg-soft)] px-3 py-2 text-[12.5px] text-[var(--ink-soft)]">
          <span>{tx.raw("k17")}{" "}
            {u.actualUsd !== undefined ? (
              <>
                <b className="text-[var(--ink)]">${u.actualUsd.toFixed(2)}</b> (≈ ฿{baht(u.actualUsd * THB_PER_USD)}{tx.raw("k18")}{fmtTime(u.actualSyncedAt!)}
              </>
            ) : (
              tx.raw("k19")
            )}
          </span>
          <span>{tx.raw("k20")}<b className="text-[var(--ink)]">฿{baht(u.trackedThb)}</b>{tx.raw("k21")}</span>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_1.4fr]">
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-[var(--ink)]">{tx.raw("k22")}</p>
            <ul className="divide-y divide-[var(--line)] text-[13.5px]">
              {KIND_ORDER.map((k) => (
                <li key={k} className="flex items-center justify-between py-1.5">
                  <span className="text-[var(--ink)]">{tx.label(AI_USAGE_LABEL[k])}</span>
                  <span className="tabular-nums text-[var(--ink)]">฿{baht(u.byKind[k] ?? 0)}</span>
                </li>
              ))}
            </ul>
            {Object.keys(u.byKind).length === 0 && u.trackedThb > 0 && <p className={`${soft} mt-1`}>{tx.raw("k23")}</p>}
          </div>
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-[var(--ink)]">{tx.raw("k24")}</p>
            <DailyChart month={view.month} byDay={u.byDay} />
          </div>
        </div>
        </details>
      </section>

      {/* 3. ห้องที่สรุป */}
      <section className={card}>
        <h2 className={h2}>{tx.raw("k33")}</h2>
        <p className={`${soft} mt-1`}>{tx.raw("k34")}{onRooms.length}{tx.raw("k35")}</p>
        {view.rooms.length === 0 ? (
          <p className={`${soft} mt-3`}>{tx.raw("k36")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--line)]">
            {view.rooms.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: r.color }} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-[var(--ink)]">{r.name}</span>
                  <span className="block text-[12px] text-[var(--ink-soft)]">{r.rounds}</span>
                </span>
                <Switch
                  label={tx("k37", { p0: String(r.name) })}
                  on={r.on}
                  disabled={ro || busy}
                  onChange={(v) => post({ action: "rooms", topicIds: v ? [...onRooms.map((x) => x.id), r.id] : onRooms.map((x) => x.id).filter((x) => x !== r.id) }, v ? tx("k38", { p0: String(r.name) }) : tx("k39", { p0: String(r.name) }))}
                />
              </li>
            ))}
          </ul>
        )}
        <p className={`${soft} mt-2`}>{tx.raw("k40")}</p>
      </section>

      {/* 4. เปิด/ปิด */}
      <section className={card}>
        <h2 className={`${h2} mb-3`}>{tx.raw("ai18")}</h2>
        <div className="flex items-center gap-3">
          <img src="/brand/smartboss-ai-128.png" alt="" className="h-11 w-11 shrink-0" />
          <span className="min-w-0 flex-1">
            <h2 className={h2}>{tx.raw("k44")}</h2>
            <span className={soft}>{tx.raw("k45")}</span>
          </span>
          <Switch
            label={tx.raw("k46")}
            on={view.settings.assistantEnabled !== false}
            disabled={ro || busy}
            onChange={(v) => post({ action: "settings", assistantEnabled: v }, v ? tx.raw("k47") : tx.raw("k48"))}
          />
        </div>
        {view.settings.assistantEnabled !== false && <AssistantExtras settings={view.settings} disabled={ro || busy} onSave={(patch) => post({ action: "settings", ...patch })} />}
        <div className="mt-4 flex items-center gap-3 border-t border-[var(--line)] pt-4">
          <span className="min-w-0 flex-1">
            <h2 className={h2}>{tx.raw("k49")}</h2>
            <span className={soft}>{tx.raw("k50")}</span>
          </span>
          <Switch
            label={tx.raw("k51")}
            on={view.settings.instantReview === true}
            disabled={ro || busy}
            onChange={(v) => post({ action: "settings", instantReview: v }, v ? tx.raw("k52") : tx.raw("k53"))}
          />
        </div>
        <div className="mt-4 flex items-center gap-3 border-t border-[var(--line)] pt-4">
          <span className="min-w-0 flex-1">
            <h2 className={h2}>{tx.raw("k54")}</h2>
            <span className={soft}>{tx.raw("k55")}</span>
          </span>
          <Switch
            label={tx.raw("k54")}
            on={view.settings.instantRequestReview === true}
            disabled={ro || busy}
            onChange={(v) => post({ action: "settings", instantRequestReview: v }, v ? tx.raw("k56") : tx.raw("k57"))}
          />
        </div>
      </section>

      {/* 6. ประวัติ */}
      <details className={card}>
          <summary className={summary}>{tx.raw("k58")}</summary>
        
        {view.log.length === 0 ? (
          <p className={`${soft} mt-2`}>{tx.raw("k59")}</p>
        ) : (
          <div className="mt-2 max-h-80 overflow-y-auto">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-white text-left text-[12px] text-[var(--ink-soft)]">
                <tr><th className="py-1.5 font-medium">{tx.raw("k60")}</th><th className="font-medium">{tx.raw("k61")}</th><th className="hidden font-medium sm:table-cell">{tx.raw("k62")}</th><th className="text-right font-medium">{tx.raw("k63")}</th></tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {view.log.map((l, i) => (
                  <tr key={`${l.at}-${i}`}>
                    <td className="py-1.5 tabular-nums text-[var(--ink-soft)]">{fmtTime(l.at)}</td>
                    <td className="text-[var(--ink)]">{tx.label(AI_USAGE_LABEL[l.kind] ?? l.kind)}</td>
                    <td className="hidden text-[var(--ink-soft)] sm:table-cell">{l.model ? tx.label(MODEL_PRICES_USD[l.model]?.label ?? l.model) : "—"}</td>
                    <td className="text-right tabular-nums text-[var(--ink)]">฿{l.thb.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>

      {/* 7. ผู้ให้บริการ */}
      {view.billing && (
        <details className={`${card} border-dashed`}>
          <summary className={summary}>{tx.raw("k64")}<span className="text-[12px] font-normal text-[var(--ink-soft)]">{tx.raw("k65")}</span></summary>
          
          <dl className="mt-3 grid gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-[9rem_1fr]">
            <dt className="text-[var(--ink-soft)]">{tx.raw("k66")}</dt>
            <dd className="text-[var(--ink)]">
              {{ org: tx("k67", { p0: String(view.billing.orgKeyHint) }), "platform-brief": tx.raw("k68"), "platform-main": tx.raw("k69"), none: tx.raw("k70") }[view.billing.source]}
            </dd>
            <dt className="text-[var(--ink-soft)]">{tx.raw("k71")}</dt>
            <dd className="font-mono text-[12.5px] text-[var(--ink)]">{view.billing.projectId ?? tx.raw("k72")}</dd>
            <dt className="text-[var(--ink-soft)]">Admin key</dt>
            <dd className="text-[var(--ink)]">{view.billing.adminKey ? tx.raw("k73") : tx.raw("k74")}</dd>
          </dl>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[13px] font-medium">{tx.raw("k75")}</span>
              <input className={`${input} font-mono`} placeholder={tx.raw("k76")} value={proj} onChange={(e) => setProj(e.target.value.trim())} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[13px] font-medium">{tx.raw("k77")}</span>
              <input className={`${input} font-mono`} type="password" autoComplete="off" placeholder={view.billing.orgKeyHint ? tx("k78", { p0: String(view.billing.orgKeyHint) }) : tx.raw("k79")} value={key} onChange={(e) => setKey(e.target.value)} />
            </label>
          </div>
          <p className={`${soft} mt-1.5`}>{tx.raw("k80")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={navyBtn} disabled={busy} onClick={async () => { if (await post({ action: "billing", projectId: proj, apiKey: key || undefined })) setKey(""); }}>{tx.raw("k30")}</button>
            <button type="button" className={ghostBtn} disabled={busy} onClick={() => post({ action: "test" })}>{tx.raw("k81")}</button>
            <button type="button" className={ghostBtn} disabled={busy} onClick={() => post({ action: "sync" })}>{tx.raw("k82")}</button>
            {view.billing.orgKeyHint && (
              <button type="button" className={ghostBtn} disabled={busy} onClick={() => { if (confirm(tx.raw("k83"))) void post({ action: "billing", clearKey: true }, tx.raw("k84")); }}>{tx.raw("k85")}</button>
            )}
          </div>
        </details>
      )}

      <p className={`${soft} text-center`}>{tx.raw("k86")}<Link href="/chat-report/report-feed" className="text-[var(--brand-navy)] underline">{tx.raw("k87")}</Link>
      </p>
    </div>
  );
}
