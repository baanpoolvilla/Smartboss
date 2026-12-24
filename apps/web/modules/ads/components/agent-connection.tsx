"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { PROPOSAL_TYPES, PROPOSAL_TYPE_LABEL, type ProposalType } from "../lib/proposal-types";
import { useAdsUiTx } from "@/lib/area-tx/ads-ui";

/** หน้า "การเชื่อมต่อ n8n" ฝั่ง client — ออก/ยกเลิก token · webhook + secret · นโยบายคำขอปรับ */

async function call(url: string, method: string, body?: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : "ทำรายการไม่สำเร็จ");
  return json;
}

const btn = "inline-flex h-9 items-center rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) hover:bg-(--bg-soft) disabled:opacity-50";
const btnPrimary = "inline-flex h-9 items-center rounded-(--radius) bg-[#1A73E8] px-3 text-sm font-semibold text-white disabled:opacity-50";
const input = "h-9 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm text-(--ink)";

function Secret({ label, value, onClose }: { label: string; value: string; onClose: () => void }) {
  const tx = useAdsUiTx();
  return (
    <div className="flex flex-col gap-2 rounded-(--radius) border border-[#f0c36d] bg-[#FEF7E0] p-3 text-sm text-[#5c3d00]">
      <b>{label}{tx.raw("k1")}</b>
      <code className="block select-all break-all rounded bg-white/70 px-2 py-1.5 font-mono text-[13px] text-black">{value}</code>
      <div className="flex gap-2">
        <button
          type="button"
          className={btn}
          onClick={() =>
            navigator.clipboard.writeText(value).then(
              () => toast.success(tx.raw("k2")),
              () => toast.error(tx.raw("k3"))
            )
          }
        >{tx.raw("k4")}</button>
        <button type="button" className={btn} onClick={onClose}>{tx.raw("k5")}</button>
      </div>
    </div>
  );
}

export function TokensPanel({
  tokens,
}: {
  tokens: { id: string; name: string; tokenPrefix: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }[];
}) {
  const tx = useAdsUiTx();
  const router = useRouter();
  const [name, setName] = useState("n8n");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(tx.en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" }) : "-");

  return (
    <div className="flex flex-col gap-3">
      {fresh && <Secret label={tx.raw("k6")} value={fresh} onClose={() => setFresh(null)} />}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const r = await call("/api/ads/agent/tokens", "POST", { name });
            setFresh(String(r.token));
            router.refresh();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : tx.raw("k7"));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label htmlFor="token-name" className="text-sm text-(--ink-soft)">{tx.raw("k8")}</label>
        <input id="token-name" className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder={tx.raw("k9")} />
        <button type="submit" disabled={busy} className={btnPrimary}>{tx.raw("k10")}</button>
      </form>
      {tokens.length === 0 ? (
        <p className="text-sm text-(--ink-soft)">{tx.raw("k11")}</p>
      ) : (
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[620px] border-collapse text-sm">
            <thead className="border-b border-(--line) text-xs text-(--ink-soft)">
              <tr>
                <th className="px-2 py-2 text-left font-medium">{tx.raw("k8")}</th>
                <th className="px-2 py-2 text-left font-medium">{tx.raw("k12")}</th>
                <th className="px-2 py-2 text-left font-medium">{tx.raw("k13")}</th>
                <th className="px-2 py-2 text-left font-medium">{tx.raw("k14")}</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {tokens.map((t) => (
                <tr key={t.id} className="border-b border-(--line) last:border-0">
                  <td className="px-2 py-2">{t.name}</td>
                  <td className="px-2 py-2 font-mono text-xs">{t.tokenPrefix}…</td>
                  <td className="px-2 py-2 whitespace-nowrap">{when(t.createdAt)}</td>
                  <td className="px-2 py-2 whitespace-nowrap">{when(t.lastUsedAt)}</td>
                  <td className="px-2 py-2 text-right">
                    {t.revokedAt ? (
                      <span className="text-xs text-(--ink-soft)">{tx.raw("k15")}</span>
                    ) : (
                      <RevokeButton id={t.id} onDone={() => router.refresh()} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function RevokeButton({ id, onDone }: { id: string; onDone: () => void }) {
  const tx = useAdsUiTx();
  const [confirm, setConfirm] = useState(false);
  if (!confirm) {
    return (
      <button type="button" className="text-xs text-[#B3261E] underline" onClick={() => setConfirm(true)}>{tx.raw("k16")}</button>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 text-xs">{tx.raw("k17")}<button
        type="button"
        className="font-semibold text-[#B3261E] underline"
        onClick={async () => {
          try {
            await call(`/api/ads/agent/tokens/${id}`, "DELETE");
            toast.success(tx.raw("k18"));
            onDone();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : tx.raw("k19"));
          }
        }}
      >{tx.raw("k20")}</button>
      <button type="button" className="underline" onClick={() => setConfirm(false)}>{tx.raw("k21")}</button>
    </span>
  );
}

export function WebhookAndPolicyForm({
  initial,
}: {
  initial: {
    webhookUrl: string;
    hasWebhookSecret: boolean;
    allowedTypes: ProposalType[];
    maxBudgetChangePct: number;
    proposalExpiryHours: number;
    selfApprove: boolean;
  };
}) {
  const tx = useAdsUiTx();
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    try {
      await call("/api/ads/agent/settings", "POST", {
        webhook_url: v.webhookUrl,
        allowed_types: v.allowedTypes,
        max_budget_change_pct: v.maxBudgetChangePct,
        proposal_expiry_hours: v.proposalExpiryHours,
        self_approve: v.selfApprove,
      });
      toast.success(tx.raw("k22"));
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx.raw("k23"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor="webhook-url" className="text-sm font-semibold">{tx.raw("k24")}</label>
        <p className="text-xs text-(--ink-soft)">{tx.raw("k25")}</p>
        <input
          id="webhook-url"
          className={`${input} w-full max-w-xl`}
          value={v.webhookUrl}
          onChange={(e) => setV({ ...v, webhookUrl: e.target.value })}
          placeholder="https://n8n.example.com/webhook/smartboss-ads"
        />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-(--ink-soft)">{tx.raw("k26")}{initial.hasWebhookSecret ? tx.raw("k27") : tx.raw("k28")}</span>
          <button
            type="button"
            className={btn}
            disabled={busy}
            onClick={async () => {
              try {
                const r = await call("/api/ads/agent/settings", "PUT", { action: "rotate_secret" });
                setSecret(String(r.secret));
                router.refresh();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : tx.raw("k29"));
              }
            }}
          >
            {initial.hasWebhookSecret ? tx.raw("k30") : tx.raw("k31")}
          </button>
          <button
            type="button"
            className={btn}
            disabled={busy || !initial.webhookUrl || !initial.hasWebhookSecret}
            onClick={async () => {
              try {
                const r = await call("/api/ads/agent/settings", "PUT", { action: "ping" });
                if (r.ok) toast.success(tx("k32", { p0: String(r.status) }));
                else toast.error(tx("k33", { p0: String(String(r.error ?? `HTTP ${r.status}`)) }));
              } catch (err) {
                toast.error(err instanceof Error ? err.message : tx.raw("k34"));
              }
            }}
          >{tx.raw("k35")}</button>
        </div>
        {secret && <Secret label={tx.raw("k36")} value={secret} onClose={() => setSecret(null)} />}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">{tx.raw("k37")}</span>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {PROPOSAL_TYPES.map((t) => (
            <label key={t} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={v.allowedTypes.includes(t)}
                onChange={(e) =>
                  setV({ ...v, allowedTypes: e.target.checked ? [...v.allowedTypes, t] : v.allowedTypes.filter((x) => x !== t) })
                }
              />
              {tx.label(PROPOSAL_TYPE_LABEL[t])}
            </label>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">{tx.raw("k38")}</span>
          <input
            type="number"
            min={1}
            max={500}
            className={input}
            value={v.maxBudgetChangePct}
            onChange={(e) => setV({ ...v, maxBudgetChangePct: Number(e.target.value) })}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">{tx.raw("k39")}</span>
          <input
            type="number"
            min={1}
            max={720}
            className={input}
            value={v.proposalExpiryHours}
            onChange={(e) => setV({ ...v, proposalExpiryHours: Number(e.target.value) })}
          />
        </label>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={v.selfApprove} onChange={(e) => setV({ ...v, selfApprove: e.target.checked })} />{tx.raw("k40")}</label>
      </div>

      <div>
        <button type="button" disabled={busy} onClick={save} className={btnPrimary}>{tx.raw("k41")}</button>
      </div>
    </div>
  );
}
