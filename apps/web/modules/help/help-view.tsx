"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { useBackToCloseOnTouch } from "@/lib/back-to-close";

import { askHelpAi } from "./actions";
import { HELP_ANSWERS } from "./answers";
import type { AskResult } from "./data/ai";
import type { HelpProblem } from "./data/page-loaders";
import { IssueReportDialog } from "@/modules/report_task/components/issue-report/issue-report-dialog";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";

/** ปัญหาที่กำลังดู: รายการจากบันทึก หรือเรื่องที่พิมพ์เล่าเอง */
type Target = HelpProblem | "own";

export function HelpView({ problems, ai, userId, from, en, helper, company }: { problems: HelpProblem[]; ai: boolean; userId: string; from: string; en: boolean; helper: boolean; company: boolean }) {
  const L = (th: string, english: string) => (en ? english : th);
  const pick = (t: [string, string]) => t[en ? 1 : 0];
  const [target, setTarget] = useState<Target | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AskResult | null>(null);
  const [solved, setSolved] = useState(false);
  // คำตอบของคำถามที่ AI ถามกลับ (ถามรอบเดียว) — เก็บไว้ส่งไปกับเรื่องด้วย
  const [replies, setReplies] = useState<string[]>([]);
  const [told, setTold] = useState<{ q: string; a: string }[]>([]);
  const [tried, setTried] = useState(false);
  const [report, setReport] = useState<{ key: number; title: string; description: string; page: string; at?: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [asking, startAsk] = useTransition();

  // ฟอร์มแจ้งปัญหาใช้ตัวตนจาก store นี้ — ตั้งให้ตรงกับคนที่ล็อกอินอยู่
  useEffect(() => {
    useIdentityStore.getState().setViewingAs(userId);
  }, [userId]);

  const problem = target === "own" ? null : target;
  const fixed = problem ? HELP_ANSWERS[problem.cause] : null;
  const when = (iso: string) => new Date(iso).toLocaleString(en ? "en-GB" : "th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });

  function choose(next: Target | null) {
    setTarget(next);
    setAnswer(null);
    setSolved(false);
    setTried(false);
    setReplies([]);
    setTold([]);
    // ข้อความที่พิมพ์ของปัญหาหนึ่งต้องไม่ติดไปกับอีกปัญหา
    setQuestion("");
  }

  // มือถือ: ปุ่มย้อนกลับของเครื่องตอนดูปัญหาอยู่ = กลับไปรายการ ไม่ออกจากหน้า
  useBackToCloseOnTouch(target !== null, () => choose(null));

  // ส่งหาทีมเราได้เมื่อ: เป็นความผิดของระบบ · หรือลองแล้ว (ติ๊ก หรือถาม AI แล้ว แม้ AI ตอบไม่ได้) · ไม่มีอะไรให้ลองก็ส่งได้เลย ไม่ให้ติดตัน
  const canSend = fixed ? !fixed.fixable || tried || answer !== null : !ai || answer !== null;

  function ask(followUp?: { q: string; a: string }[]) {
    startAsk(async () => {
      try {
        setAnswer(await askHelpAi({ errorId: problem?.id, question, followUp }));
      } catch {
        setAnswer({ ok: false, reason: "failed" });
      }
    });
  }

  function send() {
    const lines = [
      question.trim(),
      problem ? L(`หน้าที่เจอ: ${problem.where || "-"} (${when(problem.at)}, ${problem.count} ครั้ง)`, `Page: ${problem.where || "-"} (${when(problem.at)}, ${problem.count}×)`) : "",
      problem?.ref ? L(`รหัสอ้างอิง: ${problem.ref}`, `Reference: ${problem.ref}`) : "",
      fixed?.steps.length ? L(`ลองแล้ว: ${fixed.steps.map((s) => s[0]).join(" / ")}`, `Tried: ${fixed.steps.map((s) => s[1]).join(" / ")}`) : "",
      ...told.map((t) => `${t.q} → ${t.a}`),
      answer?.ok && answer.cause ? L(`AI บอกว่า: ${answer.cause}`, `AI said: ${answer.cause}`) : "",
    ].filter(Boolean);
    const subject = problem ? `${pick(HELP_ANSWERS[problem.cause].what)} · ${problem.where}` : question.trim();
    setReport({ key: Date.now(), title: subject.slice(0, 120), description: lines.join("\n"), page: problem?.page || from, at: problem?.at });
    setOpen(true);
  }

  const back = "flex h-9 w-9 items-center justify-center rounded-full text-(--ink-soft) hover:bg-(--bg) hover:text-(--ink)";
  const card = "rounded-(--radius) border border-(--line) bg-(--bg) p-4";
  const primary = "h-11 rounded-(--radius) bg-(--brand-navy) px-5 text-sm font-semibold text-white disabled:opacity-60";
  const plain = "h-11 rounded-(--radius) border border-(--line) bg-(--bg) px-5 text-sm font-semibold text-(--ink)";
  const why = {
    off: L("ตอนนี้ยังไม่เปิดให้ถาม AI", "AI help is not available"),
    plan: L("แพ็กเกจของบริษัทยังไม่มีบริการถาม AI", "Your plan does not include AI help"),
    user: L("วันนี้คุณถาม AI ครบแล้ว พรุ่งนี้ถามได้ใหม่", "You have used today's AI questions"),
    org: L("เดือนนี้บริษัทถาม AI ครบแล้ว", "Your company has used this month's AI questions"),
    failed: L("AI ตอบไม่ได้ในตอนนี้", "The AI could not answer"),
    empty: L("พิมพ์เล่าปัญหาก่อน", "Describe the problem first"),
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 text-sm text-(--ink)">
      {/* ปุ่มย้อนกลับมีอันเดียว: ดูปัญหาอยู่ = กลับไปรายการ · อยู่หน้ารายการ = กลับหน้าที่มา */}
      <div className="grid grid-cols-[2.25rem_1fr_2.25rem] items-center">
        {target === null ? (
          <Link href={from || "/"} aria-label={L("กลับ", "Back")} className={back}><ArrowLeft className="h-5 w-5" /></Link>
        ) : (
          <button type="button" onClick={() => choose(null)} aria-label={L("กลับไปรายการ", "Back to the list")} className={back}><ArrowLeft className="h-5 w-5" /></button>
        )}
        <h1 className="text-center text-lg font-bold">{L("ช่วยเหลือ", "Help")}</h1>
      </div>
      {target === null ? (
        <>
          {helper && (
            <div className="grid grid-cols-2 gap-2">
              {[false, true].map((whole) => (
                <Link key={String(whole)} href={`/help?${new URLSearchParams({ ...(from ? { from } : {}), ...(whole ? { scope: "company" } : {}) })}`} aria-current={company === whole ? "page" : undefined} className={`flex h-10 items-center justify-center rounded-(--radius) border font-semibold ${company === whole ? "border-(--brand-navy) bg-(--brand-navy) text-white" : "border-(--line) bg-(--bg) text-(--ink)"}`}>
                  {whole ? L("ทั้งบริษัท", "Company") : L("ของฉัน", "Mine")}
                </Link>
              ))}
            </div>
          )}
          <h2 className="text-base font-semibold">{company ? L("ปัญหาที่คนในบริษัทเจอ (7 วันล่าสุด)", "Problems in your company (last 7 days)") : L("ปัญหาที่ระบบจับได้ของคุณ (7 วันล่าสุด)", "Problems recorded for you (last 7 days)")}</h2>
          {problems.length === 0 && <p className={`${card} text-(--ink-soft)`}>{L("ไม่พบข้อผิดพลาดที่ระบบบันทึกไว้ ถ้าเจอปัญหา กดเล่าให้ฟังด้านล่าง", "Nothing recorded. If something is wrong, tell us below.")}</p>}
          {problems.map((p) => (
            <button key={p.id} type="button" onClick={() => choose(p)} className={`${card} flex items-center gap-3 text-left hover:bg-(--bg-soft)`}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{pick(HELP_ANSWERS[p.cause].what)}</span>
                <span className="block text-xs text-(--ink-soft)">{[p.who ? (p.people > 1 ? L(`${p.who} และอีก ${p.people - 1} คน`, `${p.who} +${p.people - 1}`) : p.who) : "", p.where, when(p.at), p.count > 1 ? L(`${p.count} ครั้ง`, `${p.count} times`) : ""].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="shrink-0 text-xs font-semibold text-(--tone-info)">{p.ticketId ? L("ส่งแล้ว · ดูสถานะ", "Sent · status") : L("ดูวิธีแก้", "How to fix")}</span>
            </button>
          ))}
          <button type="button" onClick={() => choose("own")} className={`${plain} w-full`}>{L("ปัญหาอื่น เล่าให้ฟัง", "Something else")}</button>
        </>
      ) : (
        <>
          {solved ? (
            <p className={card}>{L("ดีใจที่ใช้ได้แล้วครับ", "Glad it works now")}</p>
          ) : (
            <>
              {problem?.ticketId && (
                <p className={card}>
                  {L("เรื่องนี้คุณส่งไปแล้ว", "You already sent this one")}{" "}
                  <Link href={`/issue-reports/${problem.ticketId}`} className="font-semibold text-(--tone-info) underline">{L("ดูสถานะ", "View status")}</Link>
                </p>
              )}
              {fixed && (
                <section className={card}>
                  <h2 className="text-base font-semibold">{pick(fixed.what)}</h2>
                  <p className="text-xs text-(--ink-soft)">{problem!.where} · {when(problem!.at)}</p>
                  {fixed.fixable ? (
                    <ol className="mt-2 list-decimal space-y-1 pl-5">{fixed.steps.map((s) => <li key={s[0]}>{pick(s)}</li>)}</ol>
                  ) : (
                    <p className="mt-2">{L("เรื่องนี้คุณแก้เองไม่ได้ กดส่งให้ SmartBoss ได้เลย", "You cannot fix this one. Please send it to SmartBoss.")}</p>
                  )}
                </section>
              )}
              {(!fixed || ai) && (
                <label className="flex flex-col gap-1">
                  <span className="font-semibold">{fixed ? L("เล่าเพิ่มเติม (ไม่บังคับ)", "Add details (optional)") : L("เกิดอะไรขึ้น", "What happened")}</span>
                  <textarea value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} rows={3} placeholder={L("เช่น กดบันทึกแล้วไม่ขึ้น", "e.g. Save does nothing")} className="rounded-(--radius) border border-(--line) bg-(--bg) p-3" />
                </label>
              )}
              {fixed?.fixable && !answer && !problem?.ticketId && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={tried} onChange={(e) => setTried(e.target.checked)} className="h-4 w-4" />
                  <span>{L("ลองตามขั้นตอนแล้ว ยังไม่หาย", "I tried these steps and it still fails")}</span>
                </label>
              )}
              {answer && (
                <section className={card} aria-live="polite">
                  {answer.ok && answer.fixable === "ask" ? (
                    <div className="flex flex-col gap-2">
                      <h3 className="font-semibold">{L("ขอถามเพิ่มนิดนึง", "A few questions first")}</h3>
                      {answer.questions.map((q, i) => (
                        <label key={q} className="flex flex-col gap-1">
                          <span>{q}</span>
                          <input value={replies[i] ?? ""} onChange={(e) => setReplies((r) => answer.questions.map((_, j) => (j === i ? e.target.value : r[j] ?? "")))} maxLength={300} className="h-11 rounded-(--radius) border border-(--line) bg-(--bg) px-3" />
                        </label>
                      ))}
                      <button
                        type="button"
                        disabled={asking || !replies.some((r) => r?.trim())}
                        onClick={() => {
                          const done = answer.questions.map((q, i) => ({ q, a: replies[i]?.trim() ?? "" })).filter((t) => t.a);
                          setTold(done);
                          ask(done);
                        }}
                        className={plain}
                      >
                        {asking ? L("กำลังดู...", "Checking...") : L("ตอบแล้ว ให้ AI ดูต่อ", "Send answers")}
                      </button>
                    </div>
                  ) : answer.ok ? (
                    <>
                      <h3 className="font-semibold">{L("AI คิดว่า", "The AI thinks")}</h3>
                      <p>{answer.cause}</p>
                      {answer.fixable === "company" && <p className="mt-2 font-semibold">{L("เรื่องนี้เป็นข้อมูลหรือกฎของบริษัทคุณ ถามฝ่ายบุคคลหรือผู้ดูแลของบริษัทก่อน", "This is your company's data or policy. Ask your HR or company admin first.")}</p>}
                      {answer.steps.length > 0 ? (
                        <ol className="mt-2 list-decimal space-y-1 pl-5">{answer.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                      ) : (
                        answer.fixable !== "company" && (
                        <p className="mt-2">{answer.fixable === "no"
                          ? L("เรื่องนี้คุณแก้เองไม่ได้ กดส่งให้ SmartBoss ได้เลย", "You cannot fix this one. Please send it to SmartBoss.")
                          : fixed?.fixable
                            ? L("ลองตามขั้นตอนด้านบนก่อน ถ้ายังไม่หาย กดส่งให้ SmartBoss", "Try the steps above. If it still fails, send it to SmartBoss.")
                            : L("AI ยังบอกวิธีแก้ไม่ได้ กดส่งให้ SmartBoss ได้เลย", "The AI has no fix for this. Please send it to SmartBoss.")}</p>
                      )
                      )}
                    </>
                  ) : (
                    <p>{why[answer.reason]}</p>
                  )}
                </section>
              )}
              <div className="flex flex-wrap gap-2">
                {ai && !answer && (
                  <button type="button" onClick={() => ask()} disabled={asking || (!problem && !question.trim())} className={`${plain} flex-1 sm:flex-none`}>
                    {asking ? L("กำลังดู...", "Checking...") : fixed && !fixed.fixable ? L("ให้ AI อธิบายสาเหตุ", "Ask AI why") : L("ให้ AI ช่วยดู", "Ask AI")}
                  </button>
                )}
                {(fixed?.fixable || (answer?.ok && answer.steps.length > 0)) && (
                  <button type="button" onClick={() => setSolved(true)} className={`${plain} flex-1 sm:flex-none`}>{L("หายแล้ว", "It works now")}</button>
                )}
                {!problem?.ticketId && <button type="button" onClick={send} disabled={!canSend || (!problem && !question.trim())} className={`${primary} w-full sm:w-auto`}>
                  {answer?.ok && answer.fixable === "company" ? L("คิดว่าระบบผิด ส่งให้ SmartBoss", "I think the system is wrong, send to SmartBoss") : fixed?.fixable ? L("ยังไม่หาย ส่งให้ SmartBoss", "Still broken, send to SmartBoss") : L("ส่งให้ SmartBoss", "Send to SmartBoss")}
                </button>}
              </div>
            </>
          )}
        </>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-(--line) pt-3">
        <Link href="/issue-reports" className="text-(--tone-info) hover:underline">{L("ติดตามเรื่องที่แจ้งไว้", "Track my reports")}</Link>
      </div>
      {report && (
        <IssueReportDialog
          key={report.key}
          open={open}
          onOpenChange={setOpen}
          initialTitle={report.title}
          initialDescription={report.description || undefined}
          contextPage={report.page || undefined}
          contextAt={report.at}
        />
      )}
    </div>
  );
}
