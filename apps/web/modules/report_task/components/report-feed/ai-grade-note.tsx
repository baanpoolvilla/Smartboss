"use client";

import { useEffect } from "react";
import { create } from "zustand";
import type { AiGrade } from "@/modules/report_task/lib/boss-brief/instant-rules";
import { useReportFeedTx } from "@/lib/area-tx/report-feed";

/**
 * เกรดที่ AI เสนอใต้รายงาน (TOR แถว 118) — แสดงเฉพาะคนที่ให้คะแนนได้ (เซิร์ฟเวอร์ตรวจซ้ำ) ไม่มีผลกับคะแนนจริง
 * การ์ดหลายใบถามพร้อมกัน รวมเป็นคำขอเดียว
 */
const useGrades = create<{ grades: Record<string, AiGrade> }>(() => ({ grades: {} }));
const OFF_FOR_MS = 5 * 60_000;
const MAX_IDS = 50;
let offUntil = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const waiting = new Set<string>();

function ask(id: string) {
  if (Date.now() < offUntil || useGrades.getState().grades[id]) return;
  waiting.add(id);
  timer ??= setTimeout(() => void flush(), 100);
}

async function flush() {
  timer = undefined;
  const ids = [...waiting];
  waiting.clear();
  for (let i = 0; i < ids.length && Date.now() >= offUntil; i += MAX_IDS) {
    try {
      const res = await fetch(`/api/report-task/ai-grades?${new URLSearchParams(ids.slice(i, i + MAX_IDS).map((id) => ["id", id]))}`);
      if (!res.ok) return;
      const body = (await res.json()) as { on: boolean; grades: Record<string, AiGrade> };
      if (!body.on) offUntil = Date.now() + OFF_FOR_MS;
      else if (Object.keys(body.grades).length) useGrades.setState((s) => ({ grades: { ...s.grades, ...body.grades } }));
    } catch {
      return; // เน็ตหลุด — ไม่แสดงข้อเสนอ ไม่กระทบหน้า
    }
  }
}

export function AiGradeNote({ postId, createdAt, editedAt }: { postId: string; createdAt: string; editedAt: string | null }) {
  const tx = useReportFeedTx();
  const grade = useGrades((s) => s.grades[postId]);
  useEffect(() => {
    ask(postId);
    // เพิ่งส่ง: AI ใช้เวลาตรวจสักครู่ ถามซ้ำอีกสองครั้ง
    if (Date.now() - Date.parse(createdAt) > 3 * 60_000) return;
    const again = [20_000, 60_000].map((ms) => setTimeout(() => ask(postId), ms));
    return () => again.forEach(clearTimeout);
  }, [postId, createdAt]);
  if (!grade) return null;
  const edited = !!editedAt && Date.parse(editedAt) > Date.parse(grade.at);
  return (
    <p data-testid="ai-grade" className="pl-[46px] sm:pl-14 pt-2 text-[12px] text-[var(--ink-soft)]">
      <span className="font-semibold text-[var(--ink)]">{tx.raw("k570")}{grade.grade}</span>
      {grade.reason ? ` · ${grade.reason}` : ""}
      {edited ? tx.raw("k571") : ""}
      <span className="text-[var(--ink-faint)]">{tx.raw("k572")}</span>
    </p>
  );
}
