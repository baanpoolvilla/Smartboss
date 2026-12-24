"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { useSetAppBarLeading } from "@/modules/report_task/components/shared/app-bar-leading";
import { useProjectRoomUnread } from "@/modules/report_task/hooks/use-project-room-unread";
import { getUser } from "@/modules/report_task/lib/directory";
import { canSeeGroup } from "@/modules/report_task/lib/project-groups";
import { cn } from "@/modules/report_task/lib/utils";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useProjectGroupStore } from "@/modules/report_task/store/project-group-store";
import { useProjectStore } from "@/modules/report_task/store/project-store";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import { CreateProjectDialog } from "./create-project-dialog";
import { GroupBar, UnreadBadge, isClosedStatus, useGroupRows, type GroupProjectRow } from "./project-groups-ui";
import { PersonDot, ProjectStatusChip, fmtDay } from "./project-ui";
import { useProjectsTx } from "@/lib/area-tx/projects";

/**
 * หน้าภาพรวมหัวข้อ (ผู้ใช้ 30/11/2569) — /report-task/projects/group/[id]
 * แถบหัวข้อ (ชื่อ + dropdown เลือกโปรเจกต์ + "+ โปรเจกต์" + แชท) · การ์ดทุกโปรเจกต์ในหัวข้อ (ปัญหาขึ้นก่อน เสร็จแล้วไว้ท้าย)
 * · ความเคลื่อนไหวล่าสุดรวมทุกโปรเจกต์ (งานเสร็จ / งานใหม่ / อัปเดตสถานะ)
 */
export function ProjectGroupView({ groupId }: { groupId: string }) {
  const tx = useProjectsTx();
  const router = useRouter();
  const me = useIdentityStore((s) => s.viewingAsUserId);
  const group = useProjectGroupStore((s) => s.groups.find((g) => g.id === groupId));
  const groupsLoaded = useProjectGroupStore((s) => s.groupsLoaded);
  const projectsLoaded = useProjectStore((s) => s.projectsLoaded);
  const projects = useProjectStore((s) => s.projects);
  const tasks = useTaskStore((s) => s.tasks);
  const unread = useProjectRoomUnread();
  const rows = useGroupRows(groupId, unread);
  const [creating, setCreating] = useState(false);

  const appBarLeading = useMemo(
    () => (
      <div className="flex w-full min-w-0 items-center gap-2 pl-1 sm:pl-2">
        <Link
          href="/report-task/projects"
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[13.5px] font-semibold text-[var(--brand-navy)] transition-colors hover:bg-[#eaeef5]"
        >
          <span className="text-lg leading-none">‹</span>{tx.raw("k65")}</Link>
      </div>
    ),
    [],
  );
  useSetAppBarLeading(appBarLeading);

  if (!groupsLoaded || !projectsLoaded) return <p className="py-20 text-center text-sm text-[var(--ink-soft)]">{tx.raw("k66")}</p>;
  if (!group) {
    return (
      <div className="grid place-items-center gap-3 py-20 text-center text-[var(--ink-soft)]">
        <p>{tx.raw("k67")}</p>
        <Link href="/report-task/projects" className="text-sm font-semibold text-[var(--brand-green-dark)]">{tx.raw("k68")}</Link>
      </div>
    );
  }
  if (!canSeeGroup(group, me, projects, tasks)) return <p className="py-20 text-center text-[var(--ink-soft)]">{tx.raw("k69")}</p>;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <GroupBar group={group} current="overview" unread={unread} big onNewProject={() => setCreating(true)} />
      {rows.length === 0 ? (
        <div className="grid place-items-center gap-2 rounded-xl border border-dashed border-[var(--line)] py-14 text-center text-sm text-[var(--ink-soft)]">
          <p className="m-0">{tx.raw("k70")}</p>
          <p className="m-0">{tx.raw("k71")}</p>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-2.5 sm:grid-cols-2">
            {rows.map((r) => (
              <GroupProjectCard key={r.p.id} r={r} unread={unread[r.p.chatChannelId ?? ""] ?? 0} />
            ))}
          </div>
          <GroupActivity rows={rows} />
        </div>
      )}
      {creating && (
        <CreateProjectDialog defaultGroupId={group.id} onClose={() => setCreating(false)} onCreated={(id) => router.push(`/report-task/projects/${id}`)} />
      )}
    </div>
  );
}

function GroupProjectCard({ r, unread }: { r: GroupProjectRow; unread: number }) {
  const tx = useProjectsTx();
  const closed = isClosedStatus(r.status);
  const people = [...new Set([r.p.ownerId, ...r.p.members.map((m) => m.userId)])].filter((id) => !!getUser(id));
  return (
    <Link
      href={`/report-task/projects/${r.p.id}`}
      className={cn(
        "grid content-start gap-2.5 rounded-2xl border bg-[var(--bg)] p-4 transition-shadow hover:shadow-md",
        r.status === "late" ? "border-red-300 dark:border-red-900" : r.status === "risk" ? "border-amber-300 dark:border-amber-900" : "border-[var(--line)]",
        closed && "opacity-70",
      )}
    >
      <span className="flex items-start gap-2">
        <b className="min-w-0 flex-1 break-words text-[15px] leading-snug">{r.p.name}</b>
        <ProjectStatusChip status={r.status} />
      </span>
      <span className="text-[12.5px] tabular-nums text-[var(--ink-soft)]">
        {fmtDay(r.p.startDate, undefined, tx.en)} – {fmtDay(r.p.endDate, true, tx.en)} · {r.count}{tx.raw("k54")}</span>
      <span className="flex items-center gap-2">
        <b className="text-[16px] tabular-nums">{r.pct}%</b>
        <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--line)]">
          <span
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ width: `${r.pct}%`, background: closed ? "var(--ink-soft)" : r.status === "late" ? "var(--chart-red)" : r.status === "risk" ? "var(--chart-amber)" : "var(--brand-green)" }}
          />
        </span>
      </span>
      <span className="flex items-center gap-1.5">
        <span className="flex -space-x-1.5 [&>*]:ring-2 [&>*]:ring-[var(--bg)]">
          {people.slice(0, 5).map((id) => <PersonDot key={id} userId={id} size={22} />)}
        </span>
        {!closed && r.late > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11.5px] font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">{tx.raw("k55")}{r.late}</span>}
        {!closed && r.mine > 0 && <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--brand-green-dark)]">👤 {r.mine}</span>}
        {unread > 0 && (
          <span className="ml-auto inline-flex items-center gap-0.5 text-[12px] font-semibold text-red-600" title={tx.raw("k72")}>
            💬<UnreadBadge n={unread} />
          </span>
        )}
      </span>
    </Link>
  );
}

/** วันที่ตามเวลาไทยของเวลา ISO (UTC) — ตัดสตริงตรง ๆ ได้วันของ UTC ซึ่งเช้ามืดไทยจะเป็นวันก่อนหน้า */
function bkkDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(d);
}

type Activity = { at: string; who: string; project: { id: string; name: string }; text: string };

/** ความเคลื่อนไหวล่าสุดรวมทุกโปรเจกต์ในหัวข้อ — งานเสร็จ · งานใหม่ · อัปเดตสถานะ (ล่าสุด 8 รายการ) */
function GroupActivity({ rows }: { rows: GroupProjectRow[] }) {
  const tx = useProjectsTx();
  const tasks = useTaskStore((s) => s.tasks);
  const list = useMemo(() => {
    const byId = new Map(rows.map((r) => [r.p.id, r.p]));
    const out: Activity[] = [];
    for (const t of tasks) {
      const pid = t.project?.projectId;
      const p = pid ? byId.get(pid) : undefined;
      if (!p) continue;
      const proj = { id: p.id, name: p.name };
      if (t.completedAt) out.push({ at: t.completedAt, who: t.assigneeIds[0] ?? t.assignedById, project: proj, text: tx("k73", { p0: String(t.title) }) });
      if (t.createdAt) out.push({ at: t.createdAt, who: t.assignedById, project: proj, text: tx("k74", { p0: String(t.title) }) });
    }
    for (const r of rows) for (const u of r.p.updates) out.push({ at: u.at, who: u.by, project: { id: r.p.id, name: r.p.name }, text: tx("k75", { p0: String(u.text ? `: ${u.text}` : "") }) });
    return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  }, [rows, tasks]);
  return (
    <div className="grid content-start gap-2 rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5">
      <b className="text-[14px]">{tx.raw("k76")}<span className="font-normal text-[var(--ink-soft)]">{tx.raw("k77")}</span>
      </b>
      {list.length === 0 && <p className="m-0 text-[12.5px] text-[var(--ink-soft)]">{tx.raw("k78")}</p>}
      {list.map((a, i) => (
        <div key={i} className="flex gap-2 rounded-lg px-1 py-1 text-[12.5px]">
          <PersonDot userId={a.who} size={22} />
          <span className="min-w-0 flex-1">
            <b>{getUser(a.who)?.name ?? "—"}</b> <span className="text-[var(--ink-soft)]">{tx.raw("k79")}</span>{" "}
            <Link href={`/report-task/projects/${a.project.id}`} className="font-semibold text-[var(--brand-navy)] hover:underline dark:text-sky-300">
              {a.project.name}
            </Link>
            <br />
            <span className="break-words text-[var(--ink-soft)]">{a.text}</span>
          </span>
          <span className="shrink-0 text-[11px] tabular-nums text-[var(--ink-soft)]">{fmtDay(bkkDay(a.at), undefined, tx.en)}</span>
        </div>
      ))}
    </div>
  );
}
