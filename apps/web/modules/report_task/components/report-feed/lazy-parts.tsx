"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";

/**
 * ส่วนของหน้ารายงานที่ยังไม่เห็นตอนเปิดหน้า — ไม่รวมในโปรแกรมชุดแรก (LCP — TOR แถว 156)
 * โดยเฉพาะโน้ต (tiptap/yjs) · โหลดเตรียมไว้เองตอนเครื่องว่างหลังหน้าขึ้นแล้ว กดเปิดครั้งแรกจึงไม่ต้องรอ
 * และแท็บที่เปิดค้างข้ามการ deploy ไม่หาไฟล์ไม่เจอ
 */
const loadNotes = () => import("@/modules/report_task/components/report-feed/notes/notes-tab");
const loadTaskSheet = () => import("@/modules/report_task/components/kanban/task-detail-sheet");
const loadNewTask = () => import("@/modules/report_task/components/kanban/new-task-dialog");
const loadRoomSettings = () => import("@/modules/report_task/components/report-feed/room-settings-sheet");
const loadBossBrief = () => import("@/modules/report_task/components/report-feed/boss-brief-card");

const waiting = () => <div className="flex-1 animate-pulse bg-[var(--bg-soft)]" aria-busy="true" />;

export const NotesTab = dynamic(() => loadNotes().then((m) => m.NotesTab), { ssr: false, loading: waiting });
export const TaskDetailSheet = dynamic(() => loadTaskSheet().then((m) => m.TaskDetailSheet), { ssr: false });
export const NewTaskDialog = dynamic(() => loadNewTask().then((m) => m.NewTaskDialog), { ssr: false });
export const RoomSettingsSheet = dynamic(() => loadRoomSettings().then((m) => m.RoomSettingsSheet), { ssr: false });
export const BossBriefCard = dynamic(() => loadBossBrief().then((m) => m.BossBriefCard), { ssr: false });

const PRELOAD_AFTER_MS = 4000;

export function usePreloadLazyParts() {
  useEffect(() => {
    const load = () => {
      for (const part of [loadNotes, loadTaskSheet, loadNewTask, loadRoomSettings, loadBossBrief]) part().catch(() => undefined);
    };
    const idle = () => (window.requestIdleCallback ? window.requestIdleCallback(load) : load());
    const timer = setTimeout(idle, PRELOAD_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
}
