"use client";

import { SoloProjectBadge } from "@/modules/report_task/components/shared/solo-project-badge";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useProjectStore } from "@/modules/report_task/store/project-store";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import type { Task } from "@/modules/report_task/types";
import { StatePill, fmtDay, todayBkk } from "./project-ui";
import { PendingTag, type ProjectPendingItem } from "./project-pending";
import { useProjectsTx } from "@/lib/area-tx/projects";

/** งานโปรเจกต์ที่ยังไม่เสร็จของฉัน (เรียงตามวันส่ง) */
export function useMyOpenProjectTasks(): Task[] {
  const me = useIdentityStore((s) => s.viewingAsUserId);
  const tasks = useTaskStore((s) => s.tasks);
  return useMemo(
    () => tasks.filter((t) => t.project && t.status !== "done" && t.assigneeIds.includes(me)).sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [tasks, me]
  );
}

const stateOf = (t: Task, today: string) => (t.dueDate.slice(0, 10) < today ? "late" : t.status === "in_progress" ? "doing" : "todo");

/**
 * "งานของฉันในโปรเจกต์" — งานโปรเจกต์ไม่ขึ้นบนบอร์ดงาน (แยกกันตามที่ตกลง 17/10/2569)
 * ที่นี่จึงเป็นที่ที่คนทำงานเห็นงานโปรเจกต์ของตัวเองครบทุกโปรเจกต์ในที่เดียว
 */
export function MyProjectTasks({ onOpen, pending = [] }: { onOpen: (taskId: string) => void; pending?: ProjectPendingItem[] }) {
  const tx = useProjectsTx();
  const mine = useMyOpenProjectTasks();
  const projects = useProjectStore((s) => s.projects);
  const today = todayBkk();
  const [showAll, setShowAll] = useState(false);
  if (!mine.length) return null;
  const late = mine.filter((t) => t.dueDate.slice(0, 10) < today).length;
  // แยกกลุ่มตามโปรเจกต์ (เรียงตามงานที่ต้องส่งเร็วสุดของแต่ละโปรเจกต์) — อ่านง่ายกว่ารายการยาวรวมกัน
  // มีเรื่องรอเรา (พื้นแดง) ขึ้นก่อน ทั้งโปรเจกต์และงานในโปรเจกต์ — ไม่งั้นตกไปอยู่ใต้ "ดูอีก…" มองไม่เห็น
  const hot = new Set(pending.map((i) => i.taskId));
  const ordered = [...mine].sort((a, b) => Number(hot.has(b.id)) - Number(hot.has(a.id)));
  const groups = new Map<string, Task[]>();
  for (const t of ordered) groups.set(t.project!.projectId, [...(groups.get(t.project!.projectId) ?? []), t]);
  return (
    <section id="my" className="grid gap-3 rounded-xl border border-[var(--line)] bg-[var(--bg)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 text-[16px] font-bold">{tx.raw("k53")}</h2>
        <span className="rounded-full bg-[var(--bg-soft)] px-2 py-0.5 text-[12px] font-semibold text-[var(--ink-soft)]">{mine.length}{tx.raw("k54")}</span>
        {late > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[12px] font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">{tx.raw("k55")}{late}</span>}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {/* ย่อไว้ก่อน 4 โปรเจกต์ × 3 งาน — อยู่หลายโปรเจกต์แล้วส่วนนี้ยาวจนดันการ์ดโปรเจกต์ลงไปล่างจอ */}
        {[...groups].slice(0, showAll ? undefined : 4).map(([pid, list]) => {
          const p = projects.find((x) => x.id === pid);
          const lateN = list.filter((t) => t.dueDate.slice(0, 10) < today).length;
          return (
            <div key={pid} className="grid content-start gap-1 rounded-xl border border-[var(--line)] p-2.5">
              <div className="flex items-center gap-2 px-1">
                <span aria-hidden>📁</span>
                {p ? (
                  <Link href={`/report-task/projects/${p.id}?mine=1`} className="min-w-0 flex-1 truncate text-[14.5px] font-bold hover:underline">{p.name}</Link>
                ) : (
                  <span className="min-w-0 flex-1 truncate text-[14.5px] font-bold text-[var(--ink-soft)]">{tx.raw("k56")}</span>
                )}
                <span className="shrink-0 text-[12px] text-[var(--ink-soft)]">{list.length}{tx.raw("k54")}{lateN ? <b className="text-red-600">{tx.raw("k57")}{lateN}</b> : ""}</span>
              </div>
              <ul className="m-0 grid list-none gap-0.5 p-0">
                {list.slice(0, 3).map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => onOpen(t.id)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--bg-soft)]${pending.some((i) => i.taskId === t.id) ? " bg-[#fdecec] dark:bg-red-950/40" : ""}`}>
                      <span className="min-w-0 flex-1 truncate text-[14px]">
                        {t.parentId ? <span className="mr-1 text-[var(--ink-soft)]">↳</span> : null}
                        {t.title}
                      </span>
                      <SoloProjectBadge task={t} />
                      <PendingTag items={pending.filter((i) => i.taskId === t.id)} />
                      <span className="shrink-0 tabular-nums text-[12.5px] text-[var(--ink-soft)]">{fmtDay(t.dueDate, undefined, tx.en)}</span>
                      <StatePill state={stateOf(t, today)} />
                    </button>
                  </li>
                ))}
              </ul>
              {list.length > 3 && p && (
                <Link href={`/report-task/projects/${p.id}?mine=1`} className="px-2 text-[12.5px] font-semibold text-[var(--brand-green-dark)] hover:underline">{tx.raw("k58")}{list.length - 3}{tx.raw("k59")}</Link>
              )}
            </div>
          );
        })}
      </div>
      {groups.size > 4 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="justify-self-start rounded-lg px-2 py-1 text-[13px] font-semibold text-[var(--brand-green-dark)] hover:bg-[var(--bg-soft)]">
          {showAll ? tx.raw("k60") : tx("k61", { p0: String(groups.size - 4) })}
        </button>
      )}
    </section>
  );
}

/** แถบบนบอร์ดงาน: บอกว่ามีงานโปรเจกต์รออยู่ (งานโปรเจกต์ไม่ขึ้นบนบอร์ดแล้ว) — ไม่มีงาน = ไม่แสดง */
export function ProjectTasksBanner() {
  const tx = useProjectsTx();
  const mine = useMyOpenProjectTasks();
  const today = todayBkk();
  if (!mine.length) return null;
  const late = mine.filter((t) => t.dueDate.slice(0, 10) < today).length;
  return (
    <Link href="/report-task/projects#my"
      className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-[14px] transition-colors ${late ? "border-red-200 bg-red-50 text-red-800 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200" : "border-[var(--line)] bg-[var(--bg)] hover:bg-[var(--bg-soft)]"}`}>
      <span aria-hidden>📁</span>
      <span className="min-w-0 flex-1">{tx.raw("k62")}<b>{mine.length}{tx.raw("k54")}</b>
        {late > 0 && <> · <b>{tx.raw("k55")}{late}</b></>}
        <span className="hidden text-[var(--ink-soft)] sm:inline">{tx.raw("k63")}</span>
      </span>
      <span className="shrink-0 font-semibold text-[var(--brand-green-dark)]">{tx.raw("k64")}</span>
    </Link>
  );
}
