"use client";

import { TaskDetailSheet } from "@/modules/report_task/components/kanban/task-detail-sheet";
import { useTaskSheetParam } from "@/modules/report_task/hooks/use-task-sheet-param";
import { MyProjectTasks } from "./my-project-tasks";
import { PendingTag, useProjectPending, type ProjectPendingItem } from "./project-pending";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { getUser } from "@/modules/report_task/lib/directory";
import { canCreateProject, canSeeProject, memberRole } from "@/modules/report_task/lib/project-access";
import { PROJECT_STATUS_META, dayNum, nextMilestoneOf, progressOf, projectStatusOf, timelineItems } from "@/modules/report_task/lib/project-schedule";
import { cn } from "@/modules/report_task/lib/utils";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useProjectStore } from "@/modules/report_task/store/project-store";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import { CreateProjectDialog } from "./create-project-dialog";
import { useSetAppBarLeading } from "@/modules/report_task/components/shared/app-bar-leading";
import { PersonDot, ProjectStatusChip, askProjectUpdate, fmtDay, todayBkk } from "./project-ui";
import type { Project, ProjectStatus } from "@/modules/report_task/types";
import type { TimelineItem } from "@/modules/report_task/lib/project-schedule";
import { useProjectGroupStore } from "@/modules/report_task/store/project-group-store";
import { useProjectRoomUnread } from "@/modules/report_task/hooks/use-project-room-unread";
import { DEFAULT_GROUP_ICON, canSeeGroup } from "@/modules/report_task/lib/project-groups";
import { GroupDialog, StatusDot, UnreadBadge, isClosedStatus } from "./project-groups-ui";
import type { ProjectGroup } from "@/modules/report_task/types";

/** เรียงการ์ด: โปรเจกต์ที่มีปัญหาขึ้นก่อน */
const RANK: Record<string, number> = { late: 0, risk: 1, ok: 2, hold: 3, done: 4, dropped: 5 };

/** หน้ารวมโปรเจกต์ (Portfolio) — ทุกโปรเจกต์ที่เห็นได้ สถานะ ความคืบหน้า และแถบเวลาบนปฏิทินเดียวกัน */
export function ProjectsPortfolio() {
  const router = useRouter();
  const me = useIdentityStore((s) => s.viewingAsUserId);
  const projects = useProjectStore((s) => s.projects);
  const ready = useProjectStore((s) => s.projectsLoaded && s.templatesLoaded);
  const tasks = useTaskStore((s) => s.tasks);
  const [filter, setFilter] = useState<"active" | "all" | "mine">("active");
  /** กดตัวเลขในแถบผู้บริหาร = ดูเฉพาะกลุ่มนั้น */
  const [focus, setFocus] = useState<Focus>("all");
  const [creating, setCreating] = useState(false);
  const { openTaskId, open: openTask, close: closeTask } = useTaskSheetParam();
  const today = todayBkk();
  // "รอคุณ" — เลขแดงที่เมนูโปรเจกต์คือเรื่องอะไร (project-pending.tsx)
  const pending = useProjectPending();

  // ทุกโปรเจกต์ที่เห็น (ไม่กรองแท็บ) — กล่องหัวข้อใช้ทำ "เสร็จแล้ว N โปรเจกต์" ที่พับไว้ท้ายกล่อง
  const baseRows = useMemo(() => {
    return projects
      .filter((p) => canSeeProject(p, me, tasks))
      .map((p) => {
        const items = timelineItems(p, tasks, today);
        const tasksOnly = items.filter((i) => i.kind === "task");
        const total = Math.max(1, dayNum(p.endDate) - dayNum(p.startDate) + 1);
        const timePct = Math.min(100, Math.max(0, Math.round(((dayNum(today) - dayNum(p.startDate) + 1) / total) * 100)));
        return {
          p, status: projectStatusOf(p, items), pct: progressOf(items), next: nextMilestoneOf(items), count: tasksOnly.length,
          late: tasksOnly.filter((i) => i.state === "late").length,
          mine: tasksOnly.filter((i) => i.state !== "done" && i.assigneeIds.includes(me)).length,
          // ผู้เกี่ยวข้อง (ผู้ใช้ 19/11/2569): สมาชิก + คนที่มีงานในโปรเจกต์ ไม่รวมผู้ดูแล (โชว์แยกด้านหน้า)
          people: [...new Set([...p.members.map((m) => m.userId), ...tasksOnly.flatMap((i) => i.assigneeIds)])].filter((id) => id !== p.ownerId && !!getUser(id)),
          timePct, daysLeft: dayNum(p.endDate) - dayNum(today),
          // วันนับจากอัปเดตสถานะล่าสุด (ไม่เคยอัปเดต = นับจากวันเริ่มโปรเจกต์)
          staleDays: dayNum(today) - dayNum(([...p.updates].sort((a, b) => b.at.localeCompare(a.at))[0]?.at.slice(0, 10)) ?? p.startDate),
        };
      })
      .sort((a, b) => (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9) || a.p.endDate.localeCompare(b.p.endDate));
  }, [projects, tasks, me, today]);
  const rows = useMemo(
    () => baseRows.filter((r) => (filter === "all" ? true : filter === "mine" ? !!memberRole(r.p, me) || tasks.some((t) => t.project?.projectId === r.p.id && t.assigneeIds.includes(me)) : !["done", "dropped"].includes(r.status))),
    [baseRows, filter, me, tasks],
  );
  // หัวข้อ (ผู้ใช้ 30/11/2569) — มีหัวข้อที่เห็นอย่างน้อย 1 อัน = หน้าแรกเป็นกล่องละหัวข้อ · ไม่มี = หน้าเดิมทุกอย่าง
  const allGroups = useProjectGroupStore((s) => s.groups);
  const groupsLoaded = useProjectGroupStore((s) => s.groupsLoaded);
  const groups = useMemo(() => allGroups.filter((g) => canSeeGroup(g, me, projects, tasks)).sort((a, b) => a.name.localeCompare(b.name, "th")), [allGroups, me, projects, tasks]);
  const unread = useProjectRoomUnread();
  const [groupDialog, setGroupDialog] = useState(false);
  const [q, setQ] = useState("");

  // แท็บ กำลังทำ/ทั้งหมด/ของฉัน + แม่แบบ ขึ้นไปอยู่แถบหัว (แบบหน้างาน) · เอาหัวข้อ "โปรเจกต์" ออก
  // · สร้างโปรเจกต์ = ปุ่มลอย + มุมขวาล่าง (ผู้ใช้ขอ 20/10/2569 "มีขอบอะไรให้ไปอยู่ข้างบนแบบนั้น")
  // ทุกคนสร้างโปรเจกต์ได้ (ผู้ใช้ขอ 13/11/2569) · แม่แบบ + ภาพรวมผู้บริหาร ยังเป็นของ CEO/หัวหน้าแผนกเหมือนเดิม
  const canCreate = true;
  const appBarLeading = useMemo(
    () => (
      <div className="flex w-full min-w-0 items-center gap-2 pl-1 sm:pl-2">
        <div className="flex items-center gap-0.5 rounded-[10px] border border-slate-200 bg-slate-100 p-[3px] sm:gap-1 sm:rounded-xl sm:p-1">
          {([["active", "กำลังทำ"], ["all", "ทั้งหมด"], ["mine", "ของฉัน"]] as const).map(([k, l]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
              className={cn(
                "group flex h-[34px] cursor-pointer items-center justify-center rounded-lg px-3 text-[13px] font-semibold transition-all duration-200 active:scale-[0.96] sm:h-auto sm:px-4 sm:py-[7px]",
                filter === k
                  ? "bg-[var(--brand-navy)] text-white shadow-[0_2px_10px_rgba(27,37,55,0.3)] hover:bg-[#2b3a52]"
                  : "text-slate-600 hover:-translate-y-px hover:bg-white hover:text-[var(--brand-navy)] hover:shadow-[0_2px_8px_rgba(27,37,55,0.12)] hover:ring-1 hover:ring-[var(--brand-navy)]/15"
              )}
            >
              {l}
            </button>
          ))}
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => setGroupDialog(true)}
            title="สร้างหัวข้อ — รวมหลายโปรเจกต์ที่เป็นเรื่องเดียวกัน"
            className="ml-auto inline-flex h-[34px] shrink-0 cursor-pointer items-center rounded-lg border border-[#cfd6e2] bg-[#eaeef5] px-3 text-[13px] font-semibold text-[var(--brand-navy)] transition-all duration-200 hover:-translate-y-px hover:border-[var(--brand-navy)]/50 hover:bg-[#dde3ee] hover:shadow-[0_2px_8px_rgba(27,37,55,0.12)]"
          >
            + หัวข้อ
          </button>
        )}
        {canCreate && (
          <Link
            href="/report-task/projects/templates"
            className="inline-flex h-[34px] shrink-0 items-center rounded-lg border border-[#cfd6e2] bg-[#eaeef5] px-3 text-[13px] font-semibold text-[var(--brand-navy)] transition-all duration-200 hover:-translate-y-px hover:border-[var(--brand-navy)]/50 hover:bg-[#dde3ee] hover:shadow-[0_2px_8px_rgba(27,37,55,0.12)]"
          >
            แม่แบบ
          </Link>
        )}
      </div>
    ),
    [filter, canCreate]
  );
  useSetAppBarLeading(appBarLeading);

  return (
    <div className="space-y-3">
      {canCreate && (
        <button
          type="button"
          onClick={() => setCreating(true)}
          disabled={!ready}
          aria-label="สร้างโปรเจกต์"
          title="สร้างโปรเจกต์"
          className="fixed bottom-[82px] right-3.5 z-30 flex h-14 w-14 items-center justify-center rounded-[18px] bg-[var(--brand-green-dark)] text-3xl leading-none text-white shadow-[0_6px_16px_rgba(23,51,47,0.28)] transition-transform hover:brightness-110 active:scale-95 disabled:opacity-50 lg:bottom-6 lg:right-6"
        >
          +
        </button>
      )}
      {/* ผู้บริหาร (CEO/หัวหน้าแผนก) เห็นภาพรวมก่อน · พนักงานเห็น "งานของฉัน" ก่อน */}
      {ready && canCreateProject(me) && <ExecSummary rows={rows} focus={focus} onFocus={setFocus} me={me} />}
      {ready && <MyProjectTasks onOpen={(id) => openTask(id)} pending={pending} />}

      {!ready || !groupsLoaded ? (
        <p className="py-20 text-center text-sm text-[var(--ink-soft)]">กำลังโหลดโปรเจกต์…</p>
      ) : groups.length > 0 ? (
        <GroupedPortfolio
          groups={groups}
          rows={rows.filter((r) => inFocus(r, focus))}
          baseRows={baseRows}
          filter={filter}
          q={q}
          setQ={setQ}
          unread={unread}
          today={today}
          pending={pending}
        />
      ) : rows.length === 0 ? (
        <div className="grid place-items-center gap-2 rounded-xl border border-dashed border-[var(--line)] py-16 text-center text-sm text-[var(--ink-soft)]">
          <p className="m-0">{projects.length ? "ไม่มีโปรเจกต์ในตัวกรองนี้" : "ยังไม่มีโปรเจกต์"}</p>
          <p className="m-0">กด &quot;+ สร้างโปรเจกต์&quot; เพื่อเริ่ม — เลือกแม่แบบได้ เช่น รีโนเวทบ้าน</p>
        </div>
      ) : (
        <>
          <h2 className="m-0 pt-1 text-[16px] font-bold">{filter === "mine" ? "โปรเจกต์ของฉัน" : filter === "all" ? "โปรเจกต์ทั้งหมด" : "โปรเจกต์ที่กำลังทำ"}{focus !== "all" ? ` · ${FOCUS_LABEL[focus]}` : ""} <span className="ml-1 text-[13px] font-normal text-[var(--ink-soft)]">{rows.filter((r) => inFocus(r, focus)).length}</span>
            {focus !== "all" && <button type="button" onClick={() => setFocus("all")} className="ml-2 rounded-md px-2 py-0.5 text-[12.5px] font-normal text-[var(--brand-green-dark)] hover:bg-[var(--bg-soft)]">ดูทั้งหมด ✕</button>}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rows.filter((r) => inFocus(r, focus)).sort((a, b) => Number(pending.some((i) => i.projectId === b.p.id)) - Number(pending.some((i) => i.projectId === a.p.id))).map((r) => <ProjectCard key={r.p.id} r={r} today={today} pending={pending.filter((i) => i.projectId === r.p.id)} />)}
          </div>
        </>
      )}
      <TaskDetailSheet taskId={openTaskId} onOpenChange={(o) => !o && closeTask()} />
      {creating && <CreateProjectDialog onClose={() => setCreating(false)} onCreated={(id) => router.push(`/report-task/projects/${id}`)} />}
      {groupDialog && <GroupDialog onClose={() => setGroupDialog(false)} onCreated={(id) => router.push(`/report-task/projects/group/${id}`)} />}
    </div>
  );
}

type Row = { p: Project; status: ProjectStatus; pct: number; next?: TimelineItem; count: number; late: number; mine: number; people: string[]; timePct: number; daysLeft: number; staleDays: number };

type Focus = "all" | "late" | "risk" | "stale";
const FOCUS_LABEL: Record<Focus, string> = { all: "ทั้งหมด", late: "ล่าช้า", risk: "อาจไม่ทัน", stale: "ไม่อัปเดตเกิน 7 วัน" };
const STALE_DAYS = 7;
const isOpen = (r: Row) => !["done", "dropped"].includes(r.status);
const isStale = (r: Row) => isOpen(r) && r.status !== "hold" && r.staleDays > STALE_DAYS;
function inFocus(r: Row, f: Focus): boolean {
  if (f === "all") return true;
  if (f === "stale") return isStale(r);
  return isOpen(r) && r.status === f;
}

/** เหตุผลที่ต้องดู (สั้น ๆ) — ว่าง = ไม่มีปัญหา */
function problemsOf(r: Row, today: string): { text: string; hot: boolean }[] {
  const out: { text: string; hot: boolean }[] = [];
  if (r.late) out.push({ text: `เลยกำหนด ${r.late} งาน`, hot: true });
  if (r.next && r.next.start < today) out.push({ text: `จุดสำคัญ "${r.next.name}" เลยวันแล้ว`, hot: true });
  if (r.daysLeft < 0) out.push({ text: `เลยวันเสร็จ ${-r.daysLeft} วัน`, hot: true });
  if (r.count > 0 && r.timePct - r.pct >= 20) out.push({ text: `เวลาผ่านไป ${r.timePct}% งานเสร็จ ${r.pct}%`, hot: false });
  if (isStale(r)) out.push({ text: `ไม่อัปเดตสถานะ ${r.staleDays} วัน`, hot: false });
  if (r.status === "risk" && !out.length) out.push({ text: "ผู้ดูแลแจ้งว่าอาจไม่ทัน", hot: false });
  return out;
}

/**
 * แถบผู้บริหาร — CEO/หัวหน้าแผนก (ตกลงกับผู้ใช้ 17/10/2569): ตัวเลขสรุป (กดแล้วการ์ดด้านล่างเหลือเฉพาะกลุ่มนั้น)
 * + "ต้องดูก่อน" โปรเจกต์ที่มีปัญหาเรียงหนักสุดก่อน กดเปิด/ขอให้อัปเดตได้เลย · พนักงานไม่เห็นส่วนนี้
 */
function ExecSummary({ rows, focus, onFocus, me }: { rows: Row[]; focus: Focus; onFocus: (f: Focus) => void; me: string }) {
  const today = todayBkk();
  const open = rows.filter(isOpen);
  const counts: Record<Focus, number> = {
    all: open.length,
    late: open.filter((r) => r.status === "late").length,
    risk: open.filter((r) => r.status === "risk").length,
    stale: open.filter(isStale).length,
  };
  const attention = open
    .map((r) => ({ r, probs: problemsOf(r, today) }))
    .filter((x) => x.probs.length || x.r.status === "late" || x.r.status === "risk")
    .sort((a, b) => (RANK[a.r.status] ?? 9) - (RANK[b.r.status] ?? 9) || b.probs.filter((p) => p.hot).length - a.probs.filter((p) => p.hot).length || b.r.late - a.r.late)
    .slice(0, 5);
  const tiles: { f: Focus; label: string; tone: string }[] = [
    { f: "all", label: "กำลังทำ", tone: "" },
    { f: "late", label: "🔴 ล่าช้า", tone: "text-red-600" },
    { f: "risk", label: "🟠 อาจไม่ทัน", tone: "text-amber-600" },
    { f: "stale", label: `⏰ ไม่อัปเดตเกิน ${STALE_DAYS} วัน`, tone: "text-[var(--ink-soft)]" },
  ];
  if (!open.length) return null;
  return (
    <section className="grid gap-3">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" role="group" aria-label="สรุปโปรเจกต์">
        {tiles.map((t) => (
          <button key={t.f} type="button" onClick={() => onFocus(focus === t.f ? "all" : t.f)} aria-pressed={focus === t.f && t.f !== "all"}
            className={cn("grid gap-0.5 rounded-2xl border bg-[var(--bg)] px-4 py-3 text-left transition-colors hover:border-[var(--brand-green)]",
              focus === t.f && t.f !== "all" ? "border-[var(--ink)] ring-1 ring-[var(--ink)]" : "border-[var(--line)]",
              t.f === "late" && counts.late > 0 && "bg-red-50 dark:bg-red-950/30")}>
            <b className={cn("text-[28px] leading-tight tabular-nums", counts[t.f] > 0 ? t.tone : "text-[var(--ink-soft)]")}>{counts[t.f]}</b>
            <span className="text-[12.5px] text-[var(--ink-soft)]">{t.label}</span>
          </button>
        ))}
      </div>
      {attention.length > 0 && (
        <div className="grid gap-1.5 rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5">
          <b className="px-1 text-[15px]">ต้องดูก่อน <span className="text-[12.5px] font-normal text-[var(--ink-soft)]">เรียงจากปัญหาหนักสุด</span></b>
          {attention.map(({ r, probs }) => (
            <div key={r.p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-[var(--bg-soft)] px-3 py-2.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: r.status === "late" ? "var(--chart-red)" : r.status === "risk" ? "var(--chart-amber)" : "var(--ink-soft)" }} />
              <span className="min-w-0 flex-[1_1_240px]">
                <b className="text-[14px]">{r.p.name}</b>
                <span className="text-[12.5px] text-[var(--ink-soft)]"> · {getUser(r.p.ownerId)?.name ?? "—"} · </span>
                {probs.map((x, i) => (
                  <span key={i} className={cn("text-[12.5px]", x.hot ? "font-semibold text-red-600" : "text-[var(--ink-soft)]")}>{i ? " · " : ""}{x.text}</span>
                ))}
              </span>
              <span className="flex shrink-0 gap-1.5">
                {r.p.ownerId !== me && (isStale(r) || r.status === "risk") && (
                  <button type="button" onClick={() => askProjectUpdate(r.p, me)} className="h-8 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 text-[12.5px] hover:bg-[var(--bg-soft)]">🔔 ขอให้อัปเดต</button>
                )}
                <Link href={`/report-task/projects/${r.p.id}`} className="inline-flex h-8 items-center rounded-lg bg-[var(--ink)] px-3 text-[12.5px] font-semibold text-[var(--bg)]">เปิด</Link>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * หน้าแรกแบบหัวข้อ (ผู้ใช้ 30/11/2569) — กล่องละ 1 หัวข้อ ข้างในเรียงโปรเจกต์ (ปัญหาขึ้นก่อน) โชว์ 4 อันแรก ที่เหลือพับ "ดูอีก N"
 * · โปรเจกต์ที่เสร็จแล้วพับไว้ท้ายกล่อง · ค้นหาชื่อหัวข้อ/โปรเจกต์ได้ · โปรเจกต์ที่ยังไม่มีหัวข้อ = การ์ดแบบเดิมด้านล่าง
 */
function GroupedPortfolio({
  groups, rows, baseRows, filter, q, setQ, unread, today, pending,
}: {
  groups: ProjectGroup[]; rows: Row[]; baseRows: Row[]; filter: "active" | "all" | "mine"; q: string; setQ: (v: string) => void;
  unread: Record<string, number>; today: string; pending: ProjectPendingItem[];
}) {
  const qq = q.trim().toLowerCase();
  const hit = (t: string) => !qq || t.toLowerCase().includes(qq);
  const groupIds = new Set(groups.map((g) => g.id));
  const loose = rows.filter((r) => !r.p.groupId || !groupIds.has(r.p.groupId)).filter((r) => hit(r.p.name));
  const boxes = groups
    .map((g) => {
      const topicHit = hit(g.name);
      const inGroup = (r: Row) => r.p.groupId === g.id && (topicHit || hit(r.p.name));
      const open = rows.filter((r) => inGroup(r) && !isClosedStatus(r.status));
      const closed = baseRows.filter((r) => inGroup(r) && isClosedStatus(r.status));
      const total = baseRows.filter((r) => r.p.groupId === g.id).length;
      return { g, open, closed, total, topicHit };
    })
    // ซ่อนกล่องที่ไม่มีอะไรตรงตัวกรอง/คำค้น — หัวข้อว่างที่เพิ่งสร้าง (ยังไม่มีโปรเจกต์) ยังโชว์ (ยกเว้นแท็บ "ของฉัน" / กำลังค้นหาแล้วชื่อไม่ตรง)
    .filter((b) => b.open.length > 0 || (filter === "all" && b.closed.length > 0) || (b.total === 0 && filter !== "mine" && b.topicHit));
  return (
    <>
      <label className="flex h-10 items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 focus-within:border-[var(--brand-navy)]">
        <span className="text-[var(--ink-soft)]" aria-hidden>⌕</span>
        <input id="projects-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาหัวข้อหรือโปรเจกต์…" className="h-full min-w-0 flex-1 bg-transparent text-base outline-none sm:text-[14px]" />
        {q && <button type="button" onClick={() => setQ("")} className="text-[12.5px] text-[var(--ink-soft)] hover:text-[var(--ink)]">ล้าง ✕</button>}
      </label>
      {boxes.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 lg:grid-cols-2">
          {boxes.map((b) => <GroupBox key={b.g.id} {...b} searching={!!qq} unread={unread} today={today} />)}
        </div>
      )}
      {qq && boxes.length === 0 && loose.length === 0 && (
        <p className="m-0 rounded-xl border border-dashed border-[var(--line)] py-8 text-center text-[13px] text-[var(--ink-soft)]">ไม่พบหัวข้อหรือโปรเจกต์ที่ชื่อมีคำว่า &quot;{q}&quot;</p>
      )}
      {loose.length > 0 && (
        <>
          <h2 className="m-0 pt-1 text-[15px] font-bold">ยังไม่ได้จัดเข้าหัวข้อ <span className="ml-1 text-[13px] font-normal text-[var(--ink-soft)]">{loose.length} — เปิดโปรเจกต์แล้วกด &quot;📁 จัดเข้าหัวข้อ&quot; ได้</span></h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {loose.sort((a, b) => Number(pending.some((i) => i.projectId === b.p.id)) - Number(pending.some((i) => i.projectId === a.p.id))).map((r) => <ProjectCard key={r.p.id} r={r} today={today} pending={pending.filter((i) => i.projectId === r.p.id)} />)}
          </div>
        </>
      )}
    </>
  );
}

const BOX_LIMIT = 4;

function GroupBox({ g, open, closed, total, searching, unread, today }: { g: ProjectGroup; open: Row[]; closed: Row[]; total: number; searching: boolean; unread: Record<string, number>; today: string }) {
  const [showAll, setShowAll] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const u = (r: Row) => unread[r.p.chatChannelId ?? ""] ?? 0;
  // ปัญหาขึ้นก่อน · สถานะเท่ากัน = มีข้อความใหม่ก่อน
  const sorted = [...open].sort((a, b) => (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9) || u(b) - u(a) || a.p.endDate.localeCompare(b.p.endDate));
  const expanded = showAll || searching;
  const shown = expanded ? sorted : sorted.slice(0, BOX_LIMIT);
  const hidden = sorted.slice(BOX_LIMIT);
  const hiddenUnread = hidden.reduce((n, r) => n + u(r), 0);
  const worst = sorted[0]?.status;
  const tasks = [...open, ...closed].reduce((n, r) => n + r.count, 0);
  return (
    <section className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)] content-start overflow-hidden rounded-2xl border bg-[var(--bg)]", worst === "late" ? "border-red-300 dark:border-red-900" : "border-[var(--line)]")}>
      <Link href={`/report-task/projects/group/${g.id}`} className="flex items-start gap-3 border-b border-[var(--line)] bg-[var(--bg-soft)] px-4 py-3 hover:bg-[var(--bg-soft)]/70">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--bg)] text-xl ring-1 ring-[var(--line)]">{g.icon || DEFAULT_GROUP_ICON}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <b className="truncate text-[17px] hover:underline">{g.name}</b>
            {worst && <ProjectStatusChip status={worst} />}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-[var(--ink-soft)]">
            <span className="inline-flex items-center gap-1"><PersonDot userId={g.ownerId} size={16} />{getUser(g.ownerId)?.name ?? "—"}</span>
            <span>· {open.length} โปรเจกต์กำลังทำ</span>
            {closed.length > 0 && <span>· เสร็จแล้ว {closed.length}</span>}
            <span>· {tasks} งาน</span>
          </span>
        </span>
      </Link>
      {total === 0 && <p className="m-0 px-4 py-4 text-[12.5px] text-[var(--ink-soft)]">ยังไม่มีโปรเจกต์ — เปิดหัวข้อแล้วกด &quot;+ โปรเจกต์&quot;</p>}
      <ul className="m-0 grid list-none p-0">
        {shown.map((r) => <GroupRowItem key={r.p.id} r={r} unread={u(r)} today={today} />)}
      </ul>
      {!searching && hidden.length > 0 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="flex items-center gap-2 border-t border-[var(--line)] px-4 py-2 text-left text-[12.5px] font-semibold hover:bg-[var(--bg-soft)]">
          <span className={cn("transition-transform", expanded && "rotate-180")}>▾</span>
          {expanded ? `ย่อ เหลือ ${BOX_LIMIT} โปรเจกต์` : `ดูอีก ${hidden.length} โปรเจกต์`}
          {!expanded && hiddenUnread > 0 && <span className="inline-flex items-center gap-0.5 text-red-600">💬<UnreadBadge n={hiddenUnread} /></span>}
        </button>
      )}
      {closed.length > 0 && (
        <div className="border-t border-[var(--line)]">
          <button type="button" onClick={() => setShowDone((v) => !v)} className="flex w-full items-center gap-2 px-4 py-2 text-left text-[12.5px] text-[var(--ink-soft)] hover:bg-[var(--bg-soft)]">
            <span className={cn("transition-transform", showDone && "rotate-90")}>›</span>
            ✓ เสร็จแล้ว {closed.length} โปรเจกต์
            <span className="min-w-0 truncate">— {closed.map((r) => r.p.name).join(", ")}</span>
          </button>
          {showDone && <ul className="m-0 grid list-none p-0">{closed.map((r) => <GroupRowItem key={r.p.id} r={r} unread={u(r)} today={today} />)}</ul>}
        </div>
      )}
    </section>
  );
}

function GroupRowItem({ r, unread, today }: { r: Row; unread: number; today: string }) {
  const closed = isClosedStatus(r.status);
  return (
    <li className="border-t border-[var(--line)] first:border-t-0">
      <Link href={`/report-task/projects/${r.p.id}`} className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-2.5 hover:bg-[var(--bg-soft)] sm:grid-cols-[minmax(0,1fr)_150px_auto]", closed && "opacity-70")}>
        <span className="flex min-w-0 items-center gap-2">
          <StatusDot status={r.status} />
          <span className={cn("truncate text-[14px] font-semibold", closed && "line-through decoration-[var(--ink-soft)]/50")}>{r.p.name}</span>
          {closed && <span className="shrink-0 text-[12px] text-[var(--ink-soft)]">{PROJECT_STATUS_META[r.status].label}</span>}
        </span>
        <span className="col-span-2 row-start-2 grid gap-1 sm:col-span-1 sm:col-start-2 sm:row-start-1">
          <span className="flex justify-between text-[11.5px] tabular-nums text-[var(--ink-soft)]">
            <b className="text-[var(--ink)]">{r.pct}%</b>
            <span className={cn(!closed && r.daysLeft < 0 && "font-semibold text-red-600")}>{fmtDay(r.p.startDate)} – {fmtDay(r.p.endDate)}</span>
          </span>
          <span className="relative h-1.5 overflow-hidden rounded-full bg-[var(--line)]">
            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${r.pct}%`, background: closed ? "var(--ink-soft)" : r.status === "late" ? "var(--chart-red)" : r.status === "risk" ? "var(--chart-amber)" : "var(--brand-green)" }} />
            {!closed && r.timePct > 3 && r.timePct < 100 && dayNum(r.p.startDate) <= dayNum(today) && <span className="absolute inset-y-0 w-0.5 bg-[var(--ink)]" style={{ left: `calc(${r.timePct}% - 1px)` }} />}
          </span>
        </span>
        <span className="flex items-center justify-end gap-1.5 text-[11.5px]">
          {!closed && r.late > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">เลย {r.late}</span>}
          {!closed && r.mine > 0 && <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 font-semibold text-[var(--brand-green-dark)]">👤 {r.mine}</span>}
          {unread > 0 && <span className="inline-flex items-center gap-0.5 font-semibold text-red-600" title="ข้อความในห้องแชทของโปรเจกต์ที่ยังไม่อ่าน">💬<UnreadBadge n={unread} /></span>}
        </span>
      </Link>
    </li>
  );
}

/** การ์ดโปรเจกต์ — อ่านจบในการ์ดเดียว: สถานะ · คืบหน้าเทียบเวลาที่ผ่านไป · งานเลยกำหนด · จุดสำคัญถัดไป */
function ProjectCard({ r, today, pending }: { r: Row; today: string; pending: ProjectPendingItem[] }) {
  const { p } = r;
  const closed = ["done", "dropped"].includes(r.status);
  // งานคืบหน้าน้อยกว่าเวลาที่ผ่านไปมาก = ส่อว่าจะไม่ทัน (เตือนเบา ๆ ก่อนจะกลายเป็น "ล่าช้า")
  const behind = !closed && r.count > 0 && r.timePct - r.pct >= 20;
  const nd = r.next ? dayNum(r.next.start) - dayNum(today) : 0;
  return (
    <Link href={`/report-task/projects/${p.id}`}
      className={cn("grid content-start gap-3 rounded-2xl border bg-[var(--bg)] p-4 transition-shadow hover:shadow-md",
        r.status === "late" ? "border-red-300 dark:border-red-900" : r.status === "risk" ? "border-amber-300 dark:border-amber-900" : "border-[var(--line)]", closed && "opacity-75",
        // มีเรื่องรอเราในโปรเจกต์นี้ = พื้นแดงอ่อน (แทนกล่อง "แจ้งเตือนที่รอคุณ" — ผู้ใช้ขอ 18/10/2569)
        pending.length > 0 && "border-[#f3a4a4] bg-[#fdecec] dark:border-red-900 dark:bg-red-950/40")}>
      <div className="flex items-start gap-2">
        <b className="min-w-0 flex-1 break-words text-[16px] leading-snug">{p.name}</b>
        <ProjectStatusChip status={r.status} />
      </div>
      {pending.length > 0 && <div className="-mt-1.5"><PendingTag items={pending} /></div>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[var(--ink-soft)]">
        <span className="inline-flex items-center gap-1.5" title="ผู้ดูแลโปรเจกต์"><PersonDot userId={p.ownerId} size={20} /><span className="text-[var(--ink)]">{getUser(p.ownerId)?.name ?? "—"}</span></span>
        <span className="tabular-nums">{fmtDay(p.startDate)} – {fmtDay(p.endDate, true)}</span>
      </div>
      {/* ผู้เกี่ยวข้อง: รูปซ้อนกันสูงสุด 6 คน เกินนั้นเป็น +N · ชี้ที่รูปเห็นชื่อ · ชี้ทั้งแถวเห็นชื่อทุกคน */}
      {r.people.length > 0 && (
        <div className="-mt-1 flex items-center gap-2 text-[12.5px] text-[var(--ink-soft)]" title={r.people.map((id) => getUser(id)?.name).join(", ")}>
          <span className="flex items-center -space-x-1.5 [&>*]:ring-2 [&>*]:ring-[var(--bg)]">
            {r.people.slice(0, 6).map((id) => <PersonDot key={id} userId={id} size={22} />)}
            {r.people.length > 6 && (
              <span className="inline-grid h-[22px] min-w-[22px] place-items-center rounded-full bg-[var(--bg-soft)] px-1 text-[10.5px] font-semibold text-[var(--ink-soft)]">+{r.people.length - 6}</span>
            )}
          </span>
          <span className="min-w-0 truncate">
            {r.people.length <= 2 ? r.people.map((id) => getUser(id)?.name).join(", ") : `ผู้เกี่ยวข้อง ${r.people.length} คน`}
          </span>
        </div>
      )}

      {/* คืบหน้า (เขียว) เทียบเวลาที่ผ่านไป (เส้นดำ) */}
      <div className="grid gap-1.5">
        <div className="flex items-baseline gap-2 text-[12.5px]">
          <b className="text-[18px] tabular-nums">{r.pct}%</b>
          <span className="text-[var(--ink-soft)]">เสร็จ</span>
          <span className={cn("ml-auto tabular-nums", !closed && r.daysLeft < 0 ? "font-semibold text-red-600" : "text-[var(--ink-soft)]")}>
            {closed ? "ปิดแล้ว" : r.daysLeft >= 0 ? `เหลือ ${r.daysLeft} วัน` : `เลยวันเสร็จ ${-r.daysLeft} วัน`}
          </span>
        </div>
        <div className="relative h-2.5 overflow-hidden rounded-full bg-[var(--line)]" title={`งานเสร็จ ${r.pct}% · เวลาผ่านไป ${r.timePct}%`}>
          <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${r.pct}%`, background: r.status === "late" ? "var(--chart-red)" : r.status === "risk" ? "var(--chart-amber)" : "var(--brand-green)" }} />
          {/* เส้นดำ = วันนี้ (เวลาที่ผ่านไป) · ช่วงแรกของโปรเจกต์ไม่ต้องแสดง (ดูเหมือนขีดหลงมา) */}
          {!closed && r.timePct > 3 && <span className="absolute inset-y-0 w-0.5 bg-[var(--ink)]" style={{ left: `calc(${r.timePct}% - 1px)` }} />}
        </div>
        {behind && <span className="text-[12px] text-amber-700 dark:text-amber-300">เวลาผ่านไป {r.timePct}% แต่งานเสร็จ {r.pct}% — อาจไม่ทัน</span>}
      </div>

      <div className="flex flex-wrap gap-1.5 text-[12px]">
        <span className="rounded-full bg-[var(--bg-soft)] px-2.5 py-0.5 text-[var(--ink-soft)]">{r.count} งาน</span>
        {r.late > 0 && <span className="rounded-full bg-red-100 px-2.5 py-0.5 font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">เลยกำหนด {r.late}</span>}
        {r.mine > 0 && <span className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 font-semibold text-[var(--brand-green-dark)]">👤 งานของฉัน {r.mine}</span>}
      </div>

      <div className="flex items-center gap-2 border-t border-[var(--line)] pt-2.5 text-[13px]">
        {r.next ? (
          <>
            <span className="h-2.5 w-2.5 shrink-0 rotate-45 rounded-[2px]" style={{ background: nd < 0 ? "var(--chart-red)" : "var(--chart-violet)" }} />
            <span className="min-w-0 flex-1 truncate">{r.next.name}</span>
            <span className={cn("shrink-0 text-[12px] tabular-nums", nd < 0 ? "font-semibold text-red-600" : "text-[var(--ink-soft)]")}>
              {fmtDay(r.next.start)} · {nd < 0 ? `เลย ${-nd} วัน` : nd === 0 ? "วันนี้" : `อีก ${nd} วัน`}
            </span>
          </>
        ) : <span className="text-[12.5px] text-[var(--ink-soft)]">ไม่มีจุดสำคัญที่รออยู่</span>}
      </div>
    </Link>
  );
}
