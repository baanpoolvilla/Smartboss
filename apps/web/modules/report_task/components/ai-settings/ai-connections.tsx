"use client";

import { useState } from "react";
import { useReportSharedTx } from "@/lib/area-tx/report-shared";
import type { AiProviderStatus } from "@/modules/report_task/lib/boss-brief/ai-billing";

const HELP: Record<string, string> = { anthropic: "platform.claude.com", google: "aistudio.google.com" };
const btn = "rounded-full border border-[var(--line)] bg-white px-3 py-1.5 text-[13px] font-medium text-[var(--ink)] hover:bg-[var(--bg-soft)] disabled:opacity-50";

/** การ์ด "AI ที่เชื่อมอยู่" — เห็นทันทีว่าต่อกับเจ้าไหน · เพิ่ม/ถอดคีย์ได้เฉพาะผู้ให้บริการ (canManage) บริษัทลูกค้าเห็นแค่เจ้าที่เชื่อมแล้ว */
export function AiConnections({
  providers,
  canManage,
  disabled,
  onPost,
}: {
  providers: AiProviderStatus[];
  canManage: boolean;
  disabled: boolean;
  onPost: (body: Record<string, unknown>) => Promise<unknown>;
}) {
  const tx = useReportSharedTx();
  const [adding, setAdding] = useState<string | null>(null);
  const [key, setKey] = useState("");

  return (
    <section className="rounded-xl border border-[var(--line)] bg-white p-4 sm:p-5">
      <h2 className="text-[15px] font-semibold text-[var(--ink)]">{tx.raw("ai1")}</h2>
      <p className="mt-1 text-[12.5px] text-[var(--ink-soft)]">{tx.raw(canManage ? "ai24" : "ai28")}</p>
      <ul className="mt-2 divide-y divide-[var(--line)]">
        {providers.filter((p) => canManage || p.connected || p.id === "openai").map((p) => (
          <li key={p.id} className="py-3" data-testid={`ai-provider-${p.id}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                <span className="block text-sm font-medium text-[var(--ink)]">{p.name}</span>
                <span className="block text-[12px] text-[var(--ink-soft)]">
                  <span aria-hidden className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: p.connected ? "var(--tone-success, #16a34a)" : "var(--line)" }} />
                  {p.connected ? tx.raw("ai2") : tx.raw("ai3")}
                  {p.connected && p.keyHint && canManage ? ` · ${tx("ai25", { p0: p.keyHint })}` : ""}
                  {p.id === "openai" && p.connected && !p.keyHint ? ` · ${tx.raw("ai26")}` : ""}
                </span>
              </span>
              {p.connected && <button type="button" className={btn} disabled={disabled} onClick={() => void onPost({ action: "test-provider", provider: p.id })}>{tx.raw("ai6")}</button>}
              {canManage && p.id !== "openai" && (
                <button type="button" className={btn} disabled={disabled} aria-expanded={adding === p.id} onClick={() => { setAdding(adding === p.id ? null : p.id); setKey(""); }}>
                  {p.connected ? tx.raw("ai5") : tx.raw("ai4")}
                </button>
              )}
              {canManage && p.id !== "openai" && p.connected && (
                <button type="button" className={btn} disabled={disabled} onClick={() => { if (confirm(tx("ai8", { p0: p.name }))) void onPost({ action: "provider", provider: p.id, apiKey: null }); }}>{tx.raw("ai7")}</button>
              )}
            </div>
            {adding === p.id && (
              <form
                className="mt-3 flex flex-col gap-2 rounded-lg bg-[var(--bg-soft)] p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void onPost({ action: "provider", provider: p.id, apiKey: key }).then((ok) => { if (ok) { setAdding(null); setKey(""); } });
                }}
              >
                <p className="text-[12.5px] text-[var(--ink)]">{tx("ai19", { p0: p.name })}</p>
                <input type="password" autoComplete="off" aria-label={tx.raw("ai21")} placeholder={tx.raw("ai21")} value={key} onChange={(e) => setKey(e.target.value)} className="h-10 rounded-lg border border-[var(--line)] bg-white px-3 font-mono text-sm" />
                <div className="flex flex-wrap items-center gap-3">
                  <button type="submit" className="rounded-full bg-[var(--brand-navy)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={disabled || key.trim().length < 20}>{tx.raw("ai22")}</button>
                  <span className="text-[12px] text-[var(--ink-soft)]">{tx("ai23", { p0: HELP[p.id] ?? "" })}</span>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
