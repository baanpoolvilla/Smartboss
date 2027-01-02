"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, BookOpen, ListTodo, MessageCircle, Wrench } from "lucide-react";

/**
 * น้องถามก่อนว่า "อยากถามเรื่องไหน" แล้วค่อยให้ตัวอย่างคำถาม (2/1/2570)
 * เลือกหัวข้อไม่เรียก AI ไม่เสียโควตา · พิมพ์ถามเองได้ตลอดโดยไม่ต้องเลือก
 */
type Topic = "problem" | "work" | "rules" | "other";
type Ask = [th: string, en: string];

const HOWTO: Record<"boss" | "staff", Ask[]> = {
  boss: [["เปิดให้พนักงานใช้ AI ได้ตรงไหน", "Where do I let staff use the AI?"], ["ปิดโมดูลที่ไม่ใช้ตรงไหน", "Where do I turn off a module?"], ["ใส่กฎบริษัทให้ AI ตอบยังไง", "How do I add company rules for the AI?"]],
  staff: [["ตั้งค่าการแจ้งเตือนตรงไหน", "Where are notification settings?"], ["เปลี่ยนรหัสผ่านตรงไหน", "Where do I change my password?"]],
};
const WORK: Record<"boss" | "staff", Ask[]> = {
  boss: [["งานไหนเลยกำหนดแล้วบ้าง ของใคร", "Which tasks are overdue, and whose?"], ["วันนี้ใครลาบ้าง", "Who is on leave today?"], ["ใครมีงานค้างเยอะสุด", "Who has the most open tasks?"]],
  staff: [["งานของฉันที่เลยกำหนดมีอะไรบ้าง", "Which of my tasks are overdue?"], ["ใบงานของฉันที่ยังไม่เสร็จ", "My unfinished work orders"], ["ฉันลาหรือหยุดวันไหนไว้บ้าง", "Which days off have I booked?"]],
};
const RULES: Ask[] = [["ลาพักร้อนต้องแจ้งล่วงหน้ากี่วัน", "How early must I request annual leave?"], ["สวัสดิการของบริษัทมีอะไรบ้าง", "What benefits does the company offer?"], ["ลาป่วยต้องใช้เอกสารอะไร", "What papers does sick leave need?"]];
const OTHER: Record<"boss" | "staff", Ask[]> = {
  boss: [["วันนี้มีอะไรที่ฉันต้องรู้บ้าง", "What do I need to know today?"], ["เดือนนี้ค่าซ่อมรวมเท่าไร บ้านไหนมากสุด", "Total repair cost this month, and which house tops it?"], ["ช่วยวางแผนงานสัปดาห์หน้าจากงานที่ค้างอยู่", "Plan next week from the open tasks"]],
  staff: [["คะแนนของฉันเดือนนี้ถูกหักอะไรบ้าง", "What points did I lose this month?"], ["ฉันมีหน้าอะไรให้เปิดบ้าง", "Which pages can I open?"]],
};

export function AiTopics({ staff, rules, en, compact, path, onAsk, onNavigate }: { staff: boolean; rules: boolean; en: boolean; compact: boolean; path: string; onAsk: (q: string) => void; onNavigate: () => void }) {
  const [topic, setTopic] = useState<Topic | null>(null);
  const L = (th: string, english: string) => (en ? english : th);
  const who = staff ? "staff" : "boss";
  const topics: { key: Topic; icon: typeof Wrench; label: string }[] = [
    { key: "problem", icon: Wrench, label: L("ใช้งานติดปัญหา", "Something is not working") },
    { key: "work", icon: ListTodo, label: staff ? L("งานของฉัน", "My work") : L("งานของแต่ละคน", "Team work") },
    ...(rules ? [{ key: "rules" as const, icon: BookOpen, label: L("กฎบริษัท", "Company rules") }] : []),
    { key: "other", icon: MessageCircle, label: L("เรื่องอื่น", "Something else") },
  ];
  const help = process.env.NEXT_PUBLIC_SELF_HELP === "1" ? `/help?from=${encodeURIComponent(path)}` : "/issue-reports";
  const asks = topic === "problem" ? HOWTO[who] : topic === "work" ? WORK[who] : topic === "rules" ? RULES : topic === "other" ? OTHER[who] : [];
  const item = "rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-left text-[13px] text-[var(--ink)] hover:border-[var(--brand-navy)]";

  return (
    <div className="mt-1 flex w-full flex-col gap-1.5" data-testid="ai-topics">
      {topic === null ? (
        <>
          {compact && <p className="text-[12px] text-[var(--ink-soft)]">{L("อยากถามเรื่องไหนต่อ", "What next?")}</p>}
          <div className="grid grid-cols-2 gap-1.5">
            {topics.map(({ key, icon: Icon, label }) => (
              <button key={key} type="button" onClick={() => setTopic(key)} className={`${item} flex items-center gap-2`}>
                <Icon className="h-4 w-4 shrink-0 text-[var(--brand-navy)]" aria-hidden="true" />
                <span className="min-w-0 leading-snug">{label}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <button type="button" onClick={() => setTopic(null)} className="flex items-center gap-1 self-start text-[12px] font-medium text-[var(--ink-soft)] hover:text-[var(--ink)]">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {topics.find((t) => t.key === topic)?.label}
          </button>
          {topic === "problem" && (
            <>
              <Link href={help} onClick={onNavigate} className="rounded-xl bg-[var(--brand-navy)] px-3 py-2 text-center text-[13px] font-semibold text-white">
                {L("ดูปัญหาที่ระบบจับได้ และวิธีแก้", "See recorded problems and fixes")}
              </Link>
              <p className="text-left text-[12px] text-[var(--ink-soft)]">{L("หรือถามวิธีใช้ระบบได้เลย", "Or ask how to use the system")}</p>
            </>
          )}
          {asks.map(([th, english]) => (
            <button key={th} type="button" onClick={() => { setTopic(null); onAsk(L(th, english)); }} className={item}>{L(th, english)}</button>
          ))}
        </>
      )}
    </div>
  );
}
