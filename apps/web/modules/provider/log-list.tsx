"use client";

import { useState, useTransition } from "react";
import Link from "next/link";

import { analyzeErrorAction } from "./actions";
import type { Analysis } from "./data/analyze";
import type { Verb } from "./log-verb";
import { Chip, type Tone } from "./ui";

export type LogItem = {
  id: string;
  at: string;
  orgId: string | null;
  orgName: string | null;
  userId: string | null;
  userName: string | null;
  module: string;
} & (
  | { type: "action"; what: string; part: string; verb: Verb; count: number }
  | { type: "error"; what: [string, string]; where: string; technical: string; count: number; analysis: Analysis | null }
);

const VERB: Record<Verb, [string, string, Tone]> = { add: ["เพิ่ม", "Added", "info"], edit: ["แก้ไข", "Edited", "warn"], delete: ["ลบ/ยกเลิก", "Removed", "danger"], approve: ["อนุมัติ", "Approval", "info"], other: ["อื่น ๆ", "Other", "muted"] };
const WHO = { user: ["ผู้ใช้แก้เองได้", "The user can fix it"], admin: ["ผู้ดูแลบริษัทต้องแก้", "Company admin"], developer: ["ต้องแก้ที่โปรแกรม", "Needs a code fix"], unknown: ["ยังบอกไม่ได้", "Unknown"] } as const;
const SURE = { high: ["มั่นใจสูง", "High confidence"], medium: ["มั่นใจปานกลาง", "Medium confidence"], low: ["หลักฐานยังไม่พอ", "Low confidence"] } as const;
const FAIL = { off: ["ยังไม่เปิดใช้ AI", "AI is off"], limit: ["วันนี้วิเคราะห์ครบจำนวนแล้ว", "Daily limit reached"], missing: ["ไม่พบรายการนี้แล้ว", "No longer exists"], failed: ["AI ตอบไม่ได้ ลองใหม่อีกครั้ง", "The AI could not answer"] } as const;

function Analyze({ orgId, errorId, saved, en }: { orgId: string; errorId: string; saved: Analysis | null; en: boolean }) {
  const i = en ? 1 : 0;
  const [result, setResult] = useState(saved);
  const [failed, setFailed] = useState<keyof typeof FAIL | null>(null);
  const [busy, start] = useTransition();
  if (result)
    return (
      <div className="mt-2 w-full rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3">
        <p className="font-semibold">{en ? "AI analysis" : "AI วิเคราะห์"} · {SURE[result.confidence][i]} · {WHO[result.who][i]}</p>
        <p className="mt-1">{result.cause}</p>
        {result.evidence.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-(--ink-soft)">{result.evidence.map((e) => <li key={e}>{e}</li>)}</ul>}
        {result.fix && <p className="mt-1"><span className="font-semibold">{en ? "Next: " : "ควรทำ: "}</span>{result.fix}</p>}
      </div>
    );
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          start(async () => {
            try {
              const r = await analyzeErrorAction(orgId, errorId);
              if (r.ok) setResult(r.analysis);
              else setFailed(r.reason);
            } catch {
              setFailed("failed");
            }
          })
        }
        className="h-9 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-xs font-semibold text-(--ink) disabled:opacity-60"
      >
        {busy ? (en ? "Analysing..." : "กำลังวิเคราะห์...") : en ? "Analyse with AI" : "ให้ AI วิเคราะห์"}
      </button>
      {failed && <span className="text-xs text-(--ink-soft)" role="status">{FAIL[failed][i]}</span>}
    </>
  );
}

export function LogList({ items, modules, canAnalyze, full, en, more }: { more: boolean; items: LogItem[]; modules: Record<string, string>; canAnalyze: boolean; full: boolean; en: boolean }) {
  const L = (th: string, eng: string) => (en ? eng : th);
  const time = (iso: string) => new Date(iso).toLocaleString(en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  if (!items.length) return <p className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-6 text-center text-sm text-(--ink-soft)">{more ? L("ยังไม่พบในช่วงล่าสุด กดดูรายการเก่ากว่า", "Nothing in the latest entries. Try older ones.") : L("ไม่มีรายการในช่วงและตัวกรองนี้", "Nothing for this period and filter")}</p>;
  return (
    <ul className="divide-y divide-(--line) overflow-hidden rounded-(--radius-lg) border border-(--line) bg-(--bg) text-sm text-(--ink)">
      {items.map((r) => (
        <li key={`${r.type}:${r.id}`} className={`px-4 py-3 ${r.type === "error" ? "border-l-4 border-l-(--danger)" : ""}`}>
          <div className="flex flex-wrap items-baseline gap-x-3">
            {r.type === "error" ? <Chip tone="danger">{L("ผิดพลาด", "Error")}</Chip> : <Chip tone={VERB[r.verb][2]}>{VERB[r.verb][en ? 1 : 0]}</Chip>}
            <p className="min-w-0 flex-1 basis-48 font-semibold">
              {r.type === "error" ? r.what[en ? 1 : 0] : r.what}
              {r.count > 1 ? ` (${r.count} ${L("ครั้ง", "times")})` : ""}
            </p>
            <span className="text-xs tabular-nums text-(--ink-soft)">{time(r.at)}</span>
          </div>
          <p className="text-xs text-(--ink-soft)">
            {[r.userName ?? L("ไม่ทราบคน", "Unknown person"), r.orgName, r.type === "error" ? r.where || L("ไม่ทราบหน้า", "Unknown page") : [modules[r.module], r.part].filter(Boolean).join(" › ")].filter(Boolean).join(" · ")}
          </p>
          {r.type === "error" && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
              {full && r.orgId && r.userId && (
                <Link href={`/provider/logs?org=${r.orgId}&user=${r.userId}&at=${encodeURIComponent(r.at)}`} className="text-xs font-semibold text-(--tone-info) hover:underline">
                  {L("ดูสิ่งที่คนนี้ทำก่อนเกิดปัญหา", "What they did before this")}
                </Link>
              )}
              {canAnalyze && r.orgId && <Analyze orgId={r.orgId} errorId={r.id} saved={r.analysis} en={en} />}
              <details className="w-full">
                <summary className="cursor-pointer text-xs text-(--ink-soft)">{L("รายละเอียดเทคนิค", "Technical details")}</summary>
                <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all rounded-(--radius) bg-(--bg-soft) p-2 text-[11px]">{r.technical}</pre>
              </details>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
