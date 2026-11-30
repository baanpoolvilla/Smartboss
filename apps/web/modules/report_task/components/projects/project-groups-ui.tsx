"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, MessageCircle, MoreHorizontal, Search } from "lucide-react";
import { toast } from "sonner";

import { CHAT_PAGE_PATH } from "@/modules/chat/constants";
import { getUser } from "@/modules/report_task/lib/directory";
import { canEditProject, canSeeProject } from "@/modules/report_task/lib/project-access";
import {
  DEFAULT_GROUP_ICON,
  canManageGroup,
  createProjectGroup,
  deleteProjectGroup,
  moveProjectToGroup,
  renameProjectGroup,
} from "@/modules/report_task/lib/project-groups";
import { PROJECT_STATUS_META, dayNum, progressOf, projectStatusOf, timelineItems } from "@/modules/report_task/lib/project-schedule";
import { cn } from "@/modules/report_task/lib/utils";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useProjectGroupStore } from "@/modules/report_task/store/project-group-store";
import { useProjectStore } from "@/modules/report_task/store/project-store";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import type { Project, ProjectGroup, ProjectStatus } from "@/modules/report_task/types";
import { fmtDay, todayBkk } from "./project-ui";

/*
 * หัวข้อของโปรเจกต์ — ชิ้นส่วนหน้าจอ (ผู้ใช้ 30/11/2569 · mockup ที่ตกลงแล้ว)
 *  - ProjectPicker: dropdown ใต้ชื่อหัวข้อ เลือก "ภาพรวมหัวข้อ" หรือโปรเจกต์ · ปัญหาขึ้นก่อน เสร็จแล้วไว้ท้าย · เกิน 6 มีช่องค้นหา
 *  - GroupBar: แถบหัวข้อบนหน้าหัวข้อ/หน้าโปรเจกต์ที่อยู่ในหัวข้อ — ชื่อหัวข้อ + dropdown + "+ โปรเจกต์" (อยู่นอก dropdown) + แชท
 *  - GroupDialog / MoveProjectsDialog / MoveToGroupDialog: สร้าง แก้ ลบหัวข้อ · ย้ายโปรเจกต์เข้า/ออก
 */

export const GROUP_ICONS = ["📁", "🌐", "🏠", "🧩", "🛠️", "📣", "💰", "🧾", "🤖", "📦", "🎯", "🏝️"];

const RANK: Record<ProjectStatus, number> = { late: 0, risk: 1, ok: 2, hold: 3, done: 4, dropped: 5 };
export const isClosedStatus = (s: ProjectStatus) => s === "done" || s === "dropped";

export interface GroupProjectRow {
  p: Project;
  status: ProjectStatus;
  pct: number;
  count: number;
  late: number;
  mine: number;
  daysLeft: number;
}

/** โปรเจกต์ในหัวข้อที่เราเห็น (ทุกสถานะ) พร้อมสถานะ/คืบหน้า — เรียง ล่าช้า → อาจไม่ทัน → ตามแผน (เท่ากัน = มีข้อความใหม่ก่อน) → พักไว้ → เสร็จ/ยกเลิก */
export function useGroupRows(groupId: string | undefined, unread: Record<string, number>): GroupProjectRow[] {
  const me = useIdentityStore((s) => s.viewingAsUserId);
  const projects = useProjectStore((s) => s.projects);
  const tasks = useTaskStore((s) => s.tasks);
  const today = todayBkk();
  return useMemo(() => {
    if (!groupId) return [];
    return projects
      .filter((p) => p.groupId === groupId && canSeeProject(p, me, tasks))
      .map((p) => {
        const items = timelineItems(p, tasks, today);
        const t = items.filter((i) => i.kind === "task");
        return {
          p,
          status: projectStatusOf(p, items),
          pct: progressOf(items),
          count: t.length,
          late: t.filter((i) => i.state === "late").length,
          mine: t.filter((i) => i.state !== "done" && i.assigneeIds.includes(me)).length,
          daysLeft: dayNum(p.endDate) - dayNum(today),
        };
      })
      .sort(
        (a, b) =>
          RANK[a.status] - RANK[b.status] ||
          (unread[b.p.chatChannelId ?? ""] ?? 0) - (unread[a.p.chatChannelId ?? ""] ?? 0) ||
          a.p.endDate.localeCompare(b.p.endDate),
      );
  }, [groupId, projects, tasks, me, today, unread]);
}

export function StatusDot({ status, className }: { status: ProjectStatus; className?: string }) {
  if (isClosedStatus(status)) return <span className={cn("w-2 text-center text-[11px] leading-none text-[var(--ink-soft)]", className)}>✓</span>;
  const color = status === "late" ? "var(--chart-red)" : status === "risk" ? "var(--chart-amber)" : status === "hold" ? "var(--ink-soft)" : "var(--brand-green)";
  return <span className={cn("h-2 w-2 shrink-0 rounded-full", className)} style={{ background: color }} />;
}

export function UnreadBadge({ n, className }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <span className={cn("inline-grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white tabular-nums", className)}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

/** ลิงก์เปิดห้องแชท — ห้องที่ระบุ · ไม่มี = หน้าแชท */
export function chatHref(channelId?: string): string {
  return channelId ? `${CHAT_PAGE_PATH}?c=${encodeURIComponent(channelId)}` : CHAT_PAGE_PATH;
}

function useEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);
}

/** dropdown เลือก "ภาพรวมหัวข้อ" หรือโปรเจกต์ในหัวข้อ — เลขแดงบนปุ่ม = ข้อความยังไม่อ่านของโปรเจกต์อื่นในหัวข้อ */
export function ProjectPicker({ groupId, current, unread }: { groupId: string; current: "overview" | string; unread: Record<string, number> }) {
  const router = useRouter();
  const rows = useGroupRows(groupId, unread);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  useEscape(open, () => setOpen(false));
  const cur = rows.find((r) => r.p.id === current);
  const u = (p: Project) => unread[p.chatChannelId ?? ""] ?? 0;
  const otherUnread = rows.filter((r) => r.p.id !== current).reduce((n, r) => n + u(r.p), 0);
  const list = rows.filter((r) => !q.trim() || r.p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const go = (href: string) => {
    setOpen(false);
    setQ("");
    router.push(href);
  };
  return (
    <div className="relative min-w-0 flex-1 sm:flex-none">
      <button
        type="button"
        data-project-pick
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex h-10 w-full max-w-full items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 text-[14px] font-semibold hover:border-[var(--brand-navy)] sm:w-auto"
      >
        {cur ? <StatusDot status={cur.status} /> : <span className="text-[13px] text-[var(--ink-soft)]">▦</span>}
        <span className="min-w-0 truncate">{cur ? cur.p.name : "ภาพรวมหัวข้อ"}</span>
        <span className="hidden shrink-0 text-[12px] font-normal text-[var(--ink-soft)] sm:inline">({rows.length} โปรเจกต์)</span>
        <UnreadBadge n={otherUnread} />
        <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 text-[var(--ink-soft)] transition-transform sm:ml-0", open && "rotate-180")} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-40 mt-1.5 flex max-h-[min(70vh,520px)] w-[380px] max-w-[calc(100vw-32px)] flex-col rounded-xl border border-[var(--line)] bg-[var(--bg)] p-1.5 shadow-xl">
            {rows.length > 6 && (
              <label className="mb-1 flex h-9 shrink-0 items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg-soft)] px-2.5">
                <Search className="h-4 w-4 text-[var(--ink-soft)]" />
                <input
                  id="project-pick-search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={`ค้นหาใน ${rows.length} โปรเจกต์…`}
                  className="min-w-0 flex-1 bg-transparent text-base outline-none sm:text-[13px]"
                />
              </label>
            )}
            <div className="grid min-h-0 gap-0.5 overflow-y-auto overscroll-contain">
              <button
                type="button"
                onClick={() => go(`/report-task/projects/group/${groupId}`)}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-semibold hover:bg-[var(--bg-soft)]",
                  current === "overview" && "bg-[var(--brand-navy)] text-white hover:bg-[var(--brand-navy)]",
                )}
              >
                <span className="w-4 text-center">▦</span> ภาพรวมหัวข้อ
              </button>
              <span className="px-2.5 pb-0.5 pt-1.5 text-[11.5px] text-[var(--ink-soft)]">โปรเจกต์ในหัวข้อนี้</span>
              {list.length === 0 && <span className="px-2.5 py-3 text-[12.5px] text-[var(--ink-soft)]">{q ? `ไม่พบโปรเจกต์ที่ชื่อมีคำว่า "${q}"` : "ยังไม่มีโปรเจกต์ในหัวข้อนี้"}</span>}
              {list.map((r, i) => {
                const sel = r.p.id === current;
                const closed = isClosedStatus(r.status);
                const firstClosed = closed && !isClosedStatus(list[i - 1]?.status ?? "ok");
                const n = sel ? 0 : u(r.p);
                return (
                  <div key={r.p.id} className="grid">
                    {firstClosed && <span className="mt-1 border-t border-[var(--line)] px-2.5 pb-0.5 pt-1.5 text-[11.5px] text-[var(--ink-soft)]">เสร็จแล้ว</span>}
                    <button
                      type="button"
                      onClick={() => go(`/report-task/projects/${r.p.id}`)}
                      className={cn(
                        "flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13.5px] hover:bg-[var(--bg-soft)]",
                        sel && "bg-[var(--brand-navy)] text-white hover:bg-[var(--brand-navy)]",
                        closed && !sel && "text-[var(--ink-soft)]",
                      )}
                    >
                      <span className="grid w-4 place-items-center"><StatusDot status={r.status} /></span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate", n > 0 ? "font-bold" : "font-semibold")}>{r.p.name}</span>
                        <span className={cn("block text-[11.5px] tabular-nums", sel ? "text-white/70" : "text-[var(--ink-soft)]")}>
                          {closed
                            ? `${PROJECT_STATUS_META[r.status].label}`
                            : `${r.pct}% · ${PROJECT_STATUS_META[r.status].label} · ส่ง ${fmtDay(r.p.endDate)}${r.late ? ` · เลยกำหนด ${r.late}` : ""}`}
                        </span>
                      </span>
                      <UnreadBadge n={n} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * แถบหัวข้อ — หน้าภาพรวมหัวข้อ (big = ชื่อใหญ่) และหน้าโปรเจกต์ที่อยู่ในหัวข้อ (แถบเล็กเหนือชื่อโปรเจกต์)
 * dropdown เลือกโปรเจกต์ · "+ โปรเจกต์" อยู่ข้าง dropdown · ปุ่มแชท (ห้องของโปรเจกต์ที่เปิดอยู่ หรือห้องรวมของหัวข้อ)
 */
export function GroupBar({
  group,
  current,
  unread,
  big = false,
  onNewProject,
}: {
  group: ProjectGroup;
  current: "overview" | string;
  unread: Record<string, number>;
  big?: boolean;
  onNewProject: () => void;
}) {
  const me = useIdentityStore((s) => s.viewingAsUserId);
  const rows = useGroupRows(group.id, unread);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState(false);
  useEscape(menu, () => setMenu(false));
  const curProject = rows.find((r) => r.p.id === current)?.p;
  const chatRoom = curProject?.chatChannelId ?? group.chatChannelId ?? rows.find((r) => r.p.chatChannelId)?.p.chatChannelId;
  const chatUnread = curProject
    ? unread[curProject.chatChannelId ?? ""] ?? 0
    : (unread[group.chatChannelId ?? ""] ?? 0) + rows.reduce((n, r) => n + (unread[r.p.chatChannelId ?? ""] ?? 0), 0);
  const manage = canManageGroup(group, me);
  const done = rows.filter((r) => isClosedStatus(r.status)).length;
  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <span className={cn("grid shrink-0 place-items-center rounded-xl bg-[var(--bg-soft)] ring-1 ring-[var(--line)]", big ? "h-11 w-11 text-2xl" : "h-8 w-8 text-lg")}>
          {group.icon || DEFAULT_GROUP_ICON}
        </span>
        <div className="min-w-[180px] flex-1">
          {big ? (
            <h1 className="m-0 break-words text-xl font-bold leading-tight sm:text-2xl">{group.name}</h1>
          ) : (
            <Link href={`/report-task/projects/group/${group.id}`} className="text-[15px] font-bold hover:underline">
              {group.name}
            </Link>
          )}
          <p className="m-0 text-[12.5px] text-[var(--ink-soft)]">
            หัวข้อ · ผู้ดูแล {getUser(group.ownerId)?.name ?? "—"} · {rows.length} โปรเจกต์{done ? ` (เสร็จแล้ว ${done})` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {chatRoom && (
            <Link
              href={chatHref(chatRoom)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 text-[13px] font-semibold hover:bg-[var(--bg-soft)]"
              title={curProject ? "แชทของโปรเจกต์นี้" : "ห้องรวมของหัวข้อ"}
            >
              <MessageCircle className="h-4 w-4" /> แชท <UnreadBadge n={chatUnread} />
            </Link>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenu((v) => !v)}
              aria-label="ตัวเลือกหัวข้อ"
              className="grid h-9 w-9 place-items-center rounded-lg border border-[var(--line)] bg-[var(--bg)] text-[var(--ink-soft)] hover:bg-[var(--bg-soft)]"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {menu && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
                <div className="absolute right-0 top-full z-40 mt-1 grid w-56 gap-0.5 rounded-xl border border-[var(--line)] bg-[var(--bg)] p-1 shadow-xl">
                  <MenuItem onClick={() => { setMenu(false); setMoving(true); }}>ย้ายโปรเจกต์ที่มีอยู่เข้าหัวข้อนี้</MenuItem>
                  {curProject && canEditProject(curProject, me) && (
                    <MenuItem
                      onClick={() => {
                        setMenu(false);
                        moveProjectToGroup(curProject.id, null, me);
                        toast.success(`ย้าย "${curProject.name}" ออกจากหัวข้อแล้ว`);
                      }}
                    >
                      ย้ายโปรเจกต์นี้ออกจากหัวข้อ
                    </MenuItem>
                  )}
                  {manage && <MenuItem onClick={() => { setMenu(false); setEditing(true); }}>แก้ชื่อ / ลบหัวข้อ</MenuItem>}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <ProjectPicker groupId={group.id} current={current} unread={unread} />
        <button
          type="button"
          onClick={onNewProject}
          className="inline-flex h-10 shrink-0 items-center rounded-lg border border-dashed border-[var(--line)] px-3 text-[13px] font-semibold text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] hover:text-[var(--ink)]"
        >
          + โปรเจกต์
        </button>
      </div>
      {editing && <GroupDialog group={group} onClose={() => setEditing(false)} />}
      {moving && <MoveProjectsDialog groupId={group.id} onClose={() => setMoving(false)} />}
    </div>
  );
}

function MenuItem({ onClick, children, danger }: { onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cn("rounded-lg px-3 py-2 text-left text-[13px] hover:bg-[var(--bg-soft)]", danger && "text-red-600")}>
      {children}
    </button>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEscape(true, onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label={title}
        className="grid max-h-[92dvh] w-full gap-3 overflow-y-auto rounded-t-2xl bg-[var(--bg)] p-4 shadow-2xl sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center">
          <b className="text-base">{title}</b>
          <button type="button" className="ml-auto px-2" onClick={onClose} aria-label="ปิด">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** โปรเจกต์ที่ย้ายเข้าหัวข้อได้ — เห็นและแก้ได้ · ยังไม่อยู่ในหัวข้อนี้ */
function useMovableProjects(groupId?: string) {
  const me = useIdentityStore((s) => s.viewingAsUserId);
  const projects = useProjectStore((s) => s.projects);
  const tasks = useTaskStore((s) => s.tasks);
  return useMemo(
    // groupId ไม่มี (ตอนสร้างหัวข้อใหม่) = ทุกโปรเจกต์ · มี = เฉพาะที่ยังไม่อยู่ในหัวข้อนี้
    () => projects.filter((p) => (!groupId || p.groupId !== groupId) && canSeeProject(p, me, tasks) && canEditProject(p, me)).sort((a, b) => Number(!!a.groupId) - Number(!!b.groupId) || b.updatedAt.localeCompare(a.updatedAt)),
    [projects, tasks, me, groupId],
  );
}

function ProjectChecklist({ list, picked, setPicked }: { list: Project[]; picked: Set<string>; setPicked: (s: Set<string>) => void }) {
  const groups = useProjectGroupStore((s) => s.groups);
  if (!list.length) return <p className="m-0 text-[12.5px] text-[var(--ink-soft)]">ไม่มีโปรเจกต์ที่ย้ายได้ (ต้องเป็นผู้ดูแลหรือสมาชิกที่แก้ได้)</p>;
  return (
    <div className="grid max-h-[40vh] gap-1 overflow-y-auto rounded-lg border border-[var(--line)] p-1.5">
      {list.map((p) => {
        const from = p.groupId ? groups.find((g) => g.id === p.groupId) : undefined;
        return (
          <label key={p.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-[13.5px] hover:bg-[var(--bg-soft)]">
            <input
              type="checkbox"
              checked={picked.has(p.id)}
              onChange={(e) => {
                const next = new Set(picked);
                if (e.target.checked) next.add(p.id);
                else next.delete(p.id);
                setPicked(next);
              }}
            />
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            {from && <span className="shrink-0 text-[11.5px] text-[var(--ink-soft)]">อยู่ใน {from.name}</span>}
          </label>
        );
      })}
    </div>
  );
}

/** สร้างหัวข้อ (เลือกโปรเจกต์ที่จะย้ายเข้าได้เลย) / แก้ชื่อ-ไอคอน / ลบหัวข้อ */
export function GroupDialog({ group, onClose, onCreated }: { group?: ProjectGroup; onClose: () => void; onCreated?: (id: string) => void }) {
  const me = useIdentityStore((s) => s.viewingAsUserId);
  const [name, setName] = useState(group?.name ?? "");
  const [icon, setIcon] = useState(group?.icon ?? DEFAULT_GROUP_ICON);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const movable = useMovableProjects(group?.id).filter((p) => !p.groupId);
  const router = useRouter();
  const insideCount = useProjectStore((s) => (group ? s.projects.filter((p) => p.groupId === group.id).length : 0));
  const save = () => {
    if (!name.trim()) return;
    if (group) {
      void renameProjectGroup(group.id, { name, icon });
      toast.success("บันทึกหัวข้อแล้ว");
      onClose();
      return;
    }
    const id = createProjectGroup({ name, icon }, me, [...picked]);
    toast.success(`สร้างหัวข้อ "${name.trim()}" แล้ว${picked.size ? ` · ย้ายเข้า ${picked.size} โปรเจกต์` : ""}`);
    onClose();
    onCreated?.(id);
  };
  return (
    <Modal title={group ? "แก้หัวข้อ" : "สร้างหัวข้อ"} onClose={onClose}>
      <label className="grid gap-1 text-xs text-[var(--ink-soft)]">
        ชื่อหัวข้อ
        <input
          id="group-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="เช่น Baanpoolvilla.com"
          maxLength={80}
          className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
        />
      </label>
      <div className="grid gap-1 text-xs text-[var(--ink-soft)]">
        ไอคอน
        <div className="flex flex-wrap gap-1.5">
          {GROUP_ICONS.map((ic) => (
            <button
              key={ic}
              type="button"
              onClick={() => setIcon(ic)}
              aria-pressed={icon === ic}
              className={cn("grid h-10 w-10 place-items-center rounded-lg border text-xl", icon === ic ? "border-[var(--brand-navy)] ring-1 ring-[var(--brand-navy)]" : "border-[var(--line)]")}
            >
              {ic}
            </button>
          ))}
        </div>
      </div>
      {!group && (
        <div className="grid gap-1 text-xs text-[var(--ink-soft)]">
          ย้ายโปรเจกต์ที่มีอยู่เข้าหัวข้อนี้ (ไม่เลือกก็ได้ เพิ่มทีหลังได้)
          <ProjectChecklist list={movable} picked={picked} setPicked={setPicked} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {group && canManageGroup(group, me) && !confirmDelete && (
          <button type="button" onClick={() => setConfirmDelete(true)} className="h-10 rounded-lg px-3 text-[13px] font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40">
            ลบหัวข้อ
          </button>
        )}
        <span className="ml-auto" />
        <button type="button" onClick={onClose} className="h-10 rounded-lg border border-[var(--line)] px-4 text-[13px] font-semibold">ยกเลิก</button>
        <button type="button" onClick={save} disabled={!name.trim()} className="h-10 rounded-lg bg-[var(--brand-navy)] px-4 text-[13px] font-semibold text-white disabled:opacity-50">
          {group ? "บันทึก" : "สร้างหัวข้อ"}
        </button>
      </div>
      {group && confirmDelete && (
        <div className="grid gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-[13px] text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          <p className="m-0">
            ลบหัวข้อ &quot;{group.name}&quot;? โปรเจกต์ข้างใน {insideCount} โปรเจกต์จะไม่ถูกลบ แต่จะกลับไปอยู่ &quot;ยังไม่ได้จัดเข้าหัวข้อ&quot; · ห้องรวมของหัวข้อจะถูกเก็บเข้าคลัง ห้องของแต่ละโปรเจกต์อยู่เหมือนเดิม
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirmDelete(false)} className="h-9 rounded-lg border border-red-300 px-3 font-semibold dark:border-red-900">ไม่ลบ</button>
            <button
              type="button"
              onClick={() => {
                void deleteProjectGroup(group.id).then(() => toast.success("ลบหัวข้อแล้ว · โปรเจกต์ยังอยู่ครบ"));
                onClose();
                router.push("/report-task/projects");
              }}
              className="h-9 rounded-lg bg-red-600 px-3 font-semibold text-white"
            >
              ลบหัวข้อ
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** ย้ายโปรเจกต์ที่มีอยู่ (ที่เราแก้ได้) เข้าหัวข้อนี้ — ติ๊กได้หลายอัน */
export function MoveProjectsDialog({ groupId, onClose }: { groupId: string; onClose: () => void }) {
  const me = useIdentityStore((s) => s.viewingAsUserId);
  const list = useMovableProjects(groupId);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  return (
    <Modal title="ย้ายโปรเจกต์เข้าหัวข้อนี้" onClose={onClose}>
      <ProjectChecklist list={list} picked={picked} setPicked={setPicked} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="h-10 rounded-lg border border-[var(--line)] px-4 text-[13px] font-semibold">ยกเลิก</button>
        <button
          type="button"
          disabled={!picked.size}
          onClick={() => {
            for (const id of picked) moveProjectToGroup(id, groupId, me);
            toast.success(`ย้ายเข้าหัวข้อแล้ว ${picked.size} โปรเจกต์`);
            onClose();
          }}
          className="h-10 rounded-lg bg-[var(--brand-navy)] px-4 text-[13px] font-semibold text-white disabled:opacity-50"
        >
          ย้ายเข้าหัวข้อ
        </button>
      </div>
    </Modal>
  );
}

/** โปรเจกต์ 1 อัน → เลือกหัวข้อที่จะอยู่ (หรือสร้างหัวข้อใหม่) — ปุ่ม "จัดเข้าหัวข้อ" บนหน้าโปรเจกต์ */
export function MoveToGroupDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const me = useIdentityStore((s) => s.viewingAsUserId);
  const groups = useProjectGroupStore((s) => s.groups);
  const projects = useProjectStore((s) => s.projects);
  const tasks = useTaskStore((s) => s.tasks);
  const visible = useMemo(
    () => groups.filter((g) => g.ownerId === me || projects.some((p) => p.groupId === g.id && canSeeProject(p, me, tasks))).sort((a, b) => a.name.localeCompare(b.name, "th")),
    [groups, projects, tasks, me],
  );
  const [creating, setCreating] = useState(false);
  if (creating) {
    return (
      <GroupDialog
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          moveProjectToGroup(project.id, id, me);
          onClose();
        }}
      />
    );
  }
  return (
    <Modal title={`จัด "${project.name}" เข้าหัวข้อ`} onClose={onClose}>
      <div className="grid gap-1">
        {visible.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => {
              moveProjectToGroup(project.id, g.id, me);
              toast.success(`ย้ายเข้า "${g.name}" แล้ว`);
              onClose();
            }}
            className={cn("flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-[14px] hover:bg-[var(--bg-soft)]", project.groupId === g.id ? "border-[var(--brand-navy)]" : "border-[var(--line)]")}
          >
            <span className="text-lg">{g.icon || DEFAULT_GROUP_ICON}</span>
            <span className="min-w-0 flex-1 truncate font-semibold">{g.name}</span>
            {project.groupId === g.id && <span className="text-[12px] text-[var(--ink-soft)]">อยู่ที่นี่</span>}
          </button>
        ))}
        {!visible.length && <p className="m-0 text-[12.5px] text-[var(--ink-soft)]">ยังไม่มีหัวข้อ — สร้างหัวข้อใหม่ได้เลย</p>}
      </div>
      <button type="button" onClick={() => setCreating(true)} className="h-10 rounded-lg border border-dashed border-[var(--line)] text-[13px] font-semibold hover:bg-[var(--bg-soft)]">
        + สร้างหัวข้อใหม่
      </button>
    </Modal>
  );
}
