"use client";

import { useState } from "react";
import Link from "next/link";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import type { DraftView } from "@/modules/report_task/lib/boss-brief/draft-store";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

/** ของใต้คำตอบของน้อง SmartBoss: การ์ดร่างให้กดยืนยัน (TOR แถว 117) และปุ่มถูกใจ/ไม่ถูกใจ (TOR แถว 123) */

const DONE_TEXT: Partial<Record<DraftView["status"], string>> = {
  done: "ทำแล้ว",
  rejected: "ไม่เอา ไม่ได้ทำอะไร",
  expired: "ร่างหมดอายุแล้ว ให้ AI ร่างใหม่",
  failed: "ทำไม่สำเร็จ",
  running: "กำลังทำ",
};

/** ข้อความบนการ์ดมาจากค่าที่เซิร์ฟเวอร์เก็บไว้ แสดงเป็นตัวอักษรล้วน ไม่แปลงลิงก์หรือรูปแบบใด ๆ */
export function AiDraftCard({ draft, onChange, onNavigate }: { draft: DraftView; onChange: (d: DraftView) => void; onNavigate: () => void }) {
  const tx = useMoreUiTx();
  const [busy, setBusy] = useState(false);
  async function decide(action: "confirm" | "reject") {
    setBusy(true);
    try {
      const r = await fetch("/api/ai-assistant/draft", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: draft.id, action }) });
      const j = (await r.json()) as { draft?: DraftView; error?: string };
      if (j.draft) onChange(j.draft);
      if (!r.ok) toast.error(j.error ?? tx.raw("k62"));
    } catch {
      toast.error(tx.raw("k63"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div data-testid="ai-draft" className="ml-9 max-w-[88%] rounded-2xl border border-[var(--brand-navy)]/30 bg-white px-3 py-2 text-[13px] text-[var(--ink)]">
      <p className="font-semibold">{draft.title}</p>
      <dl className="mt-1 flex flex-col gap-1">
        {draft.lines.map((l) => (
          <div key={l.label}>
            <dt className="text-[11.5px] text-[var(--ink-soft)]">{l.label}</dt>
            <dd className="whitespace-pre-wrap break-words">{l.value}</dd>
          </div>
        ))}
      </dl>
      {draft.note && <p className="mt-1.5 text-[11.5px] text-[var(--ink-soft)]">{draft.note}</p>}
      {draft.status === "pending" ? (
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={busy} onClick={() => decide("confirm")} className="rounded-full bg-[var(--brand-navy)] px-4 py-1.5 font-medium text-white disabled:opacity-40">{tx.raw("k64")}</button>
          <button type="button" disabled={busy} onClick={() => decide("reject")} className="rounded-full border border-[var(--line)] px-4 py-1.5 disabled:opacity-40">{tx.raw("k65")}</button>
        </div>
      ) : (
        <p className="mt-2 border-t border-[var(--line)] pt-1.5 text-[12px]">
          {draft.result ?? tx.label(DONE_TEXT[draft.status])}
          {draft.status === "done" && draft.link && (
            <Link href={draft.link} onClick={onNavigate} className="ml-2 font-medium text-[var(--brand-navy)] underline">{tx.raw("k66")}</Link>
          )}
        </p>
      )}
    </div>
  );
}

export function AiThumbs({ at, rating, onChange }: { at: string; rating?: 1 | -1; onChange: (v: 1 | -1 | undefined) => void }) {
  const tx = useMoreUiTx();
  async function rate(v: 1 | -1) {
    const next = rating === v ? undefined : v;
    onChange(next);
    const r = await fetch("/api/ai-assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "rate", at, value: next ?? 0 }) }).catch(() => null);
    if (!r?.ok) {
      onChange(rating);
      toast.error(tx.raw("k67"));
    }
  }
  const button = (v: 1 | -1, label: string, Icon: typeof ThumbsUp) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={rating === v}
      onClick={() => rate(v)}
      className={`rounded-full p-1.5 ${rating === v ? "bg-[var(--brand-navy)] text-white" : "text-[var(--ink-soft)] hover:bg-white hover:text-[var(--ink)]"}`}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
  return (
    <div className="ml-9 flex gap-1">
      {button(1, tx.raw("k68"), ThumbsUp)}
      {button(-1, tx.raw("k69"), ThumbsDown)}
    </div>
  );
}
