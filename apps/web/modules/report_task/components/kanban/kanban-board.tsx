"use client";

import { readBoardPosition, saveBoardColumn } from "@/modules/report_task/lib/board-position";
import { chipFill } from "@/lib/chip-mix";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { canSeeTask } from "@/modules/report_task/lib/permissions";
import { sortTasksByDueForBoard } from "@/modules/report_task/lib/task-flags";
import { getDepartment, departments, users } from "@/modules/report_task/lib/directory";
import { priorityMeta, priorityColorHex, taskPriorityOrder } from "@/modules/report_task/lib/task-meta";
import { matchesTaskFilters } from "@/modules/report_task/lib/task-filter";
import { useTaskSheetParam } from "@/modules/report_task/hooks/use-task-sheet-param";
import { chartColors } from "@/modules/report_task/lib/chart-colors";
import { taskDepartmentIdsForBoard, OTHER_DEPARTMENT_ID } from "@/modules/report_task/lib/task-department";
import { useProjectTopicStore } from "@/modules/report_task/store/project-topic-store";
import { cn } from "@/modules/report_task/lib/utils";
import { pendingDueRequestsOf } from "@/modules/report_task/lib/pending-due-request";
import { KanbanColumn, columnDueRequests, sumColumnUnread, type BoardColumn, useUnreadCommentMap, useUnreadMxCommentMap } from "./kanban-column";
import { buildStatusColumns } from "./status-columns";
import { TaskDetailSheet } from "./task-detail-sheet";
import { PersonTopicsBoard } from "./person-topics-board";
import { DepartmentTopicsBoard } from "./department-topics-board";
import { toast } from "sonner";
import { useTaskBoardIntentStore } from "@/modules/report_task/store/task-board-intent-store";
import { ListTodo, Info, SearchX, ChevronLeft, ChevronRight } from "lucide-react";
import { EmptyState } from "@/modules/report_task/components/shared/empty-state";
import { useBoardMaintenance } from "@/modules/report_task/hooks/use-board-maintenance";
import { useMaintenanceBoardStore } from "@/modules/report_task/store/maintenance-board-store";
import { useDirectoryDeps } from "@/modules/report_task/hooks/use-visible-tasks";
import { sortBoardEntries, type BoardEntry } from "@/modules/report_task/lib/maintenance-board";

export type GroupBy = "status" | "priority" | "assignee" | "department";

export const groupByLabels: Record<GroupBy, string> = {
  status: "สถานะ",
  priority: "ความสำคัญ",
  assignee: "ผู้รับผิดชอบ",
  department: "แผนก",
};

const priorityAccent = priorityColorHex;

export function KanbanBoard({ groupBy }: { groupBy: GroupBy }) {
  const storeTasks = useTaskStore((s) => s.tasks);
  const filters = useTaskStore((s) => s.filters);
  const setFilters = useTaskStore((s) => s.setFilters);
  const resetFilters = useTaskStore((s) => s.resetFilters);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const projectTopics = useProjectTopicStore((s) => s.topics);
  const unreadMap = useUnreadCommentMap();
  const unreadMxMap = useUnreadMxCommentMap();
  // A department head sees the whole board; everyone else only sees tasks
  // they're assigned to or created — a coworker's task no longer appears.
  const [dirEmployees, dirDepartments] = useDirectoryDeps();
  const allTasks = useMemo(
    () => storeTasks.filter((t) => canSeeTask(t, viewingAsUserId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- รายชื่อ/แผนกอ่านผ่าน proxy ใน canSeeTask (useDirectoryDeps)
    [storeTasks, viewingAsUserId, dirEmployees, dirDepartments]
  );

  // Mirrored into the `?task=` URL param (see the hook) so the browser Back
  // button closes the sheet before leaving the page — falls back to the
  // one-shot navigation intent (dashboard chart click) when there's no
  // `?task=` in the URL yet.
  const { openTaskId, open: setOpenTaskId, close: closeTaskSheet } = useTaskSheetParam(
    useTaskBoardIntentStore.getState().openTaskId
  );
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Separate from `?task=` (which opens the detail dialog) — a notification
  // link should point out which card it's about without forcing the dialog
  // open, so whoever clicked it can look at the board first and decide
  // whether to open it themselves.
  const highlightTaskId = searchParams.get("highlight");
  // Set only when the board is grouped by assignee and someone clicks a
  // person's column (anywhere on it) — swaps the whole board out for
  // PersonTopicsBoard, that person's tasks across every project topic, every
  // department mixed together, one page, no further clicks needed
  // ("กดการ์ดนี้เป็นงานของคนนั้นเลยแบบงานทั้งหมด...ดูง่ายเลย" — a real
  // page-feeling nav via `?person=`, not a popup: pushed so the browser Back
  // button returns to the board, same convention as `?task=`). A specific
  // breakdown row on the same card (see `?dept=` below) narrows it down to
  // one department instead — department wasn't dropped after all, it's the
  // row-level drill-down, while the card/header itself stays the "see
  // everything" shortcut. Clicking a different person's column always
  // starts that person fresh, never carrying over the last person's `dept`.
  const personBoardId = searchParams.get("person");
  const personDeptId = searchParams.get("dept");
  function openPersonAllBoard(id: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("person", id);
    params.delete("dept");
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  }
  // One row of a person's department breakdown (KanbanColumn's `breakdown`,
  // wired below) — jumps straight to just that department's tasks for this
  // person via the same PersonTopicsBoard, pre-filtered with
  // `departmentId`. Still lands on project-topic columns once there
  // (PersonTopicsBoard always splits by topic) — "เข้าก็ย้อยเป็นหัวข้อ" needs
  // no extra click, it's just what that page already shows.
  function openPersonDepartmentBoard(personId: string, departmentId: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("person", personId);
    params.set("dept", departmentId);
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  }
  // router.back() instead of stripping params ourselves — every open() above
  // is a real router.push, so back() always retraces exactly the one step
  // that was actually taken, whether that was the person's card (no dept)
  // or one specific breakdown row (with a dept).
  function closePersonBoard() {
    router.back();
  }

  // Clicking a department's column header (groupBy==="department" only —
  // unrelated to the person flow above, and to `?dept=` alongside
  // `?person=`) swaps the board out for DepartmentTopicsBoard
  // ("เลือกก่อนว่าแผนกไหน แล้วดูว่าแผนกนั้นมีโปรเจคอะไร").
  // ซ่อนไว้ก่อนพร้อมตัวเลือกจัดกลุ่ม "แผนก" (task-filters.tsx's GROUP_BY_CHOICES) — ลิงก์/ประวัติเก่าที่ยังมี ?dept=
  // ค้างอยู่เคยพาไปบอร์ดแผนก (นับตามหัวข้อโปรเจค ขึ้น "0 งาน") แทนบอร์ดปกติที่กรองแผนกแล้ว
  const departmentBoardId: string | null = null;
  function openDepartmentBoard(id: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("dept", id);
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  }
  function closeDepartmentBoard() {
    router.back();
  }

  const pendingDepartmentId = useTaskBoardIntentStore((s) => s.departmentId);
  const pendingScrollToStatus = useTaskBoardIntentStore((s) => s.scrollToStatus);
  const clearIntent = useTaskBoardIntentStore((s) => s.clear);

  useEffect(() => {
    if (pendingDepartmentId) {
      setFilters({ departmentId: pendingDepartmentId });
      // Landing here is a jump from another page (e.g. clicking a bar on the
      // dashboard chart) — the filter dropdown alone is easy to miss amid a
      // busy board, so confirm out loud what just got applied and why.
      const deptName = getDepartment(pendingDepartmentId)?.name;
      if (deptName) toast.success(`กรองบอร์ดงานเฉพาะแผนก${deptName}แล้ว`);
    }

    let timeout: ReturnType<typeof setTimeout> | undefined;
    if (pendingScrollToStatus) {
      const el = document.getElementById(`kanban-col-${pendingScrollToStatus}`);
      el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      const highlightClasses = ["ring-2", "ring-[var(--brand-green)]", "ring-offset-2"];
      el?.classList.add(...highlightClasses);
      timeout = setTimeout(() => el?.classList.remove(...highlightClasses), 2000);
    }

    clearIntent();
    return () => {
      if (timeout) clearTimeout(timeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Landing via ?highlight=<id> (a notification, a deep link from elsewhere)
  // scrolls that one card into view and tints it the same soft green
  // ReportCard uses for its own "highlighted" state (see report-card.tsx) —
  // deliberately separate from `?task=`/openTaskId, which opens the detail
  // dialog outright. A notification should just point at the card, not force
  // the dialog open on someone's behalf.
  //
  // A plain classList add has nothing to animate against by default — the
  // inline transition below is what makes the tint fade out instead of
  // snapping off. The cleanup function un-tints unconditionally (not just
  // clearing the timer) — without that, clicking a second notification
  // before the first one's 2.2s ran out left the *previous* card stuck
  // green forever, since only the timeout (never cleanup) removed it.
  useEffect(() => {
    if (!highlightTaskId) return;
    const el = document.getElementById(`task-card-${highlightTaskId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    const highlightClasses = ["bg-[var(--accent)]", "border-[var(--brand-green)]/50"];
    // The card's own base classes (bg-white, border-[var(--line)]) sit at the
    // same specificity — swap them out instead of layering the tint on top,
    // same "one or the other" approach report-card.tsx's className ternary
    // already relies on for its own highlighted state.
    const baseClasses = ["bg-white", "border-[var(--line)]"];
    el.style.transitionProperty = "background-color, border-color";
    el.style.transitionDuration = "1200ms";
    el.style.transitionTimingFunction = "ease-out";
    el.classList.remove(...baseClasses);
    el.classList.add(...highlightClasses);
    const timeout = setTimeout(() => {
      el.classList.remove(...highlightClasses);
      el.classList.add(...baseClasses);
    }, 2200);
    return () => {
      clearTimeout(timeout);
      el.classList.remove(...highlightClasses);
      el.classList.add(...baseClasses);
    };
  }, [highlightTaskId]);

  const filtered = useMemo(
    () => allTasks.filter((t) => matchesTaskFilters(t, filters)),
    [allTasks, filters]
  );

  // ใบงานซ่อมที่เกี่ยวข้อง — แสดงอย่างเดียว ปนกับงานบนบอร์ด (lib/maintenance-board.ts)
  // ดึง/คัด/ติ๊กประเภทร่วมกับมุมมองตาราง/ภาระงาน (hooks/use-board-maintenance.ts)
  // ติ๊กออกในเมนู "แสดงบนบอร์ด" = ซ่อนประเภทนั้นจากคอลัมน์ (ตัวเลขสรุปด้านบนของบอร์ดยังนับงานตามเดิม)
  const { shownTasks, shownMx } = useBoardMaintenance(filtered, filters);

  // Columns are generated from the chosen grouping — Planner's "Group by".
  // groupBy==="status" splits into 4 mutually-exclusive columns, not 3:
  // "รอตรวจสอบ" is derived (status==="done" && !reviewedBy), not a real
  // TaskStatus — every "done" task starts here and only reaches "เสร็จสิ้น"
  // once someone signs off (see markReviewed/rejectReview), so the 4 columns
  // always sum to the full filtered total with no task counted twice.
  // Lateness (formerly its own "เลยกำหนด" column) is no longer a column at
  // all — a late task just stays in "รอดำเนินการ"/"กำลังทำ", flagged red on
  // its own card via DueDateBadge instead.
  const taskColumns: BoardColumn[] = useMemo(() => {
    const filtered = shownTasks;
    if (groupBy === "status") {
      // แบ่ง 4 คอลัมน์ / ยุบเหลือรายการเดียวตอน "เลยกำหนดเท่านั้น" — ดู status-columns.ts
      return buildStatusColumns(filtered, filters.penalty === "overdue");
    }
    if (groupBy === "priority") {
      return taskPriorityOrder.map((p) => ({
        id: p,
        label: priorityMeta[p].label,
        accent: priorityAccent[p],
        tasks: sortTasksByDueForBoard(filtered.filter((t) => t.priority === p)),
      }));
    }
    if (groupBy === "department") {
      // งานที่นับว่าอยู่แผนกไหน มาจาก taskDepartmentIdsForBoard ไม่ใช่ departmentIds
      // ตรงๆ — โปรเจคที่แท็กแผนกของตัวเองไว้แล้ว (ดู doc ของฟังก์ชันนี้) จะยึด
      // ตามแผนกของโปรเจค ไม่ใช่แผนกของผู้รับผิดชอบแต่ละคน ("จับแค่ของเราตามแผนก
      // เรา" — คนที่ถูกยืมตัวมาช่วยโปรเจคแผนกอื่นจะไม่ถูกนับว่างานนั้นเป็นของ
      // แผนกตัวเอง) งานที่มีโปรเจคแต่ยังไม่ได้แท็กแผนก ก็ยังคงยึดตาม
      // departmentIds เดิม (อาจอยู่ได้หลายคอลัมน์พร้อมกัน เดียวกับที่ groupBy
      // "assignee" ทำกับงานที่มีผู้รับผิดชอบหลายคน — ดู sharedCount)
      // summaryOnly: ไม่ต้องแจกแจงทีละการ์ดในคอลัมน์นี้ — เนื้อหาจริงอยู่ที่
      // DepartmentTopicsBoard (คลิกหัวคอลัมน์/การ์ดสรุป) อยู่แล้ว แค่บอกว่ามี
      // กี่โปรเจคกี่งานพอ ("ให้บอกแค่ว่ามีกี่โปรเจคกี่งานอะไรแบบนั้น")
      const realDeptColumns = departments
        .map((d) => {
          const deptTasks = sortTasksByDueForBoard(
            filtered.filter((t) => taskDepartmentIdsForBoard(t, projectTopics).includes(d.id))
          );
          const topicIds = Array.from(new Set(deptTasks.map((t) => t.projectTopicId).filter((id): id is string => !!id)));
          const projectNames = topicIds
            .map((id) => projectTopics.find((pt) => pt.id === id)?.name)
            .filter((name): name is string => !!name);
          const projectCount = projectNames.length;
          return {
            id: d.id,
            label: d.name,
            accent: d.color,
            tasks: deptTasks,
            projectCount,
            projectNames,
            summaryOnly: true,
          };
        })
        .filter((c) => c.tasks.length > 0);
      // งานที่ไม่มีโปรเจคเลย ไม่เคยถูกเลือกแผนกให้อย่างจริงจัง — ไม่เดาแผนกจาก
      // ผู้รับผิดชอบให้อีกต่อไป (taskDepartmentIdsForBoard คืน [] ให้) กองไว้ที่
      // "อื่นๆ" แทน รอให้ตั้งโปรเจค+แผนกให้ทีหลัง ("ตรงนี้ต้องมีอื่นๆสิ ไว้เก็บ
      // งานเก่าที่ยังไม่มีหัวข้อ")
      const otherTasks = sortTasksByDueForBoard(
        filtered.filter((t) => taskDepartmentIdsForBoard(t, projectTopics).length === 0)
      );
      const otherColumn =
        otherTasks.length > 0
          ? [
              {
                id: OTHER_DEPARTMENT_ID,
                label: "อื่นๆ",
                accent: chartColors.gray,
                tasks: otherTasks,
                projectCount: 0,
                summaryOnly: true,
              },
            ]
          : [];
      return [...realDeptColumns, ...otherColumn];
    }
    // assignee — only people who actually have tasks in view. summaryOnly,
    // same spirit as department grouping above — breakdown rows are this
    // person's DEPARTMENTS ("ต้องเป็นแผนกด้วยสิ...แสดงแค่ของใครของมันที่
    // ได้รับมอบหมายในแผนกนั้นๆละก็ในโปรเจคนั้นๆ" — department stayed the
    // row-level drill-down after all; only the card/header itself
    // (openPersonAllBoard) became the "see everything, every department
    // mixed" shortcut). Clicking a row jumps straight to just that
    // department's tasks for this person (openPersonDepartmentBoard), which
    // still lands on project-topic columns same as always.
    return users
      .map((u) => {
        const tasks = sortTasksByDueForBoard(filtered.filter((t) => t.assigneeIds.includes(u.id)));
        const counts = new Map<string, number>();
        let noDeptCount = 0;
        for (const t of tasks) {
          const ids = taskDepartmentIdsForBoard(t, projectTopics);
          if (ids.length === 0) {
            noDeptCount += 1;
            continue;
          }
          for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
        }
        // แต่ละแถว = การ์ดกดได้แยกต่างหาก ไม่ใช่แค่สรุปเป็นชิปในปุ่มเดียวแบบ
        // summaryOnly ธรรมดา (ดู KanbanColumn.breakdown's doc)
        const breakdown: { id: string; label: string; accent: string; count: number }[] = departments
          .filter((d) => counts.has(d.id))
          .map((d) => ({ id: d.id, label: d.name, accent: d.color, count: counts.get(d.id)! }));
        if (noDeptCount > 0) {
          breakdown.push({ id: OTHER_DEPARTMENT_ID, label: "อื่นๆ", accent: chartColors.gray, count: noDeptCount });
        }
        return {
          id: u.id,
          label: u.name,
          accent: chartColors.blue,
          tasks,
          projectCount: breakdown.length,
          projectNames: breakdown.map((b) => b.label),
          summaryOnly: true,
          breakdown,
        };
      })
      .filter((c) => c.tasks.length > 0);
  }, [groupBy, shownTasks, filters.penalty, projectTopics]);

  // ใส่ใบงานซ่อมลงคอลัมน์ (เฉพาะจัดกลุ่มตามสถานะ/ความสำคัญ — ตามคนเป็นการ์ดสรุป ไม่มีการ์ดรายใบ)
  // เรียงรวมกับงานด้วยกติกาเดียวกัน (sortBoardEntries) · "เลยกำหนดเท่านั้น" ยุบเหลือคอลัมน์เดียว = ใส่ทุกใบที่ผ่านตัวกรอง
  const columns: BoardColumn[] = useMemo(() => {
    if (shownMx.length === 0 || (groupBy !== "status" && groupBy !== "priority")) return taskColumns;
    return taskColumns.map((c) => {
      const mine = shownMx.filter((i) =>
        groupBy === "priority" ? i.priority === c.id : c.id === "overdue" ? true : i.column === c.id
      );
      if (mine.length === 0) return c;
      const entries: BoardEntry[] = [
        ...c.tasks.map((task) => ({ type: "task" as const, task })),
        ...mine.map((item) => ({ type: "mx" as const, item })),
      ];
      return { ...c, entries: sortBoardEntries(entries) };
    });
  }, [taskColumns, shownMx, groupBy]);
  const mxOnBoard = groupBy === "status" || groupBy === "priority" ? shownMx.length : 0;
  const boardCount = shownTasks.length + mxOnBoard;
  const mxTotal = useMaintenanceBoardStore((st) => st.items.length);
  const tasksLoaded = useTaskStore((st) => st.loaded);
  const nothingYet = tasksLoaded && allTasks.length === 0 && mxTotal === 0;

  // Columns can run wider than the viewport (grouping by assignee especially
  // — one column per employee) with nothing to hint that more sit off-screen
  // besides the bare scrollbar. Track scroll position so left/right arrow
  // buttons can show up only on the side there's actually more to see.
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const prefersReducedMotionRef = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    prefersReducedMotionRef.current = mq.matches;
    const onChange = () => { prefersReducedMotionRef.current = mq.matches; };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // มือถือ (<640px): คอลัมน์ละเต็มจอ แถบแท็บด้านบนบอกว่ากำลังดูคอลัมน์ไหน — หาจากคอลัมน์ที่กึ่งกลาง
  // อยู่ใกล้กึ่งกลางของตัวเลื่อนที่สุด (ปัดเองหรือแตะแท็บก็อัปเดตจากที่เดียวกัน)
  const [activeColumnId, setActiveColumnId] = useState<string | null>(null);
  const tabStripRef = useRef<HTMLDivElement>(null);
  // ปัดบอร์ดไปคอลัมน์ไหน ชิปของคอลัมน์นั้นเลื่อนเข้ามาให้เห็นในแถวด้วย (ไม่หลุดขอบจอ)
  useEffect(() => {
    const strip = tabStripRef.current;
    if (!strip || activeColumnId === null) return;
    const tab = strip.querySelector<HTMLElement>(`[data-column-tab="${CSS.escape(activeColumnId)}"]`);
    if (!tab) return;
    strip.scrollTo({ left: tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
  }, [activeColumnId]);

  const columnRestored = useRef(false);
  function updateScrollState() {
    const el = scrollerRef.current;
    if (!el) return;
    // ครั้งแรกที่มีคอลัมน์: กลับไปคอลัมน์ที่ดูค้างไว้ก่อน แล้วค่อยเริ่มจำตำแหน่งใหม่
    if (!columnRestored.current && el.children.length > 0) {
      columnRestored.current = true;
      const saved = readBoardPosition().column;
      const target = saved ? document.getElementById(`kanban-col-${saved}`) : null;
      if (target) el.scrollLeft = target.offsetLeft - (el.clientWidth - target.offsetWidth) / 2;
    }
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    const center = el.scrollLeft + el.clientWidth / 2;
    let nearestId: string | null = null;
    let nearestDistance = Infinity;
    for (const child of Array.from(el.children) as HTMLElement[]) {
      if (!child.id.startsWith("kanban-col-")) continue;
      const distance = Math.abs(child.offsetLeft + child.offsetWidth / 2 - center);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestId = child.id.slice("kanban-col-".length);
      }
    }
    setActiveColumnId(nearestId);
    if (nearestId && columnRestored.current) saveBoardColumn(nearestId);
  }

  // <640px only — แตะแท็บ = เลื่อนไปคอลัมน์นั้น (ปัดซ้ายขวายังใช้ได้เหมือนเดิม) แทนลูกศรลอย ‹ › เดิม
  // ที่ทับการ์ดและบอกไม่ได้ว่าคอลัมน์ถัดไปคืออะไร/มีกี่งาน
  function scrollToColumn(columnId: string) {
    const el = scrollerRef.current;
    const target = document.getElementById(`kanban-col-${columnId}`);
    if (!el || !target) return;
    el.scrollTo({
      left: target.offsetLeft - (el.clientWidth - target.offsetWidth) / 2,
      behavior: prefersReducedMotionRef.current ? "auto" : "smooth",
    });
  }

  useEffect(() => {
    updateScrollState();
    const el = scrollerRef.current;
    if (!el) return;
    const onScroll = () => updateScrollState();
    el.addEventListener("scroll", onScroll, { passive: true });
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
    // Column count/widths change with groupBy and the filtered task list —
    // re-measure whenever either could have changed what's scrollable.
  }, [columns]);

  function scrollBoard(direction: -1 | 1) {
    // One column + its gap (basis-[300px] + gap-4) — a full "next column
    // into view" step rather than an arbitrary pixel jump.
    scrollerRef.current?.scrollBy({ left: direction * 316, behavior: "smooth" });
  }

  // Click-and-drag panning on empty board background — assignee grouping
  // only originally (that was the view with by far the most columns, one
  // per employee) — status/priority were left scroll-wheel/button-only on
  // the assumption they'd rarely overflow, but 4 fixed status columns
  // already do on a narrower screen ("ให้กดเมาส์ค้างละลากไปซ้ายขวาได้แบบ
  // หน้าผู้รับผิดชอบกับแผนก") so this is unconditional for every grouping
  // now. Anything that's an actual card or a real control (button/link/
  // header click) is left alone for its own onClick — panning only starts
  // from a pointerdown that lands on genuinely empty background.
  const panRef = useRef<{ startX: number; startScrollLeft: number; pointerId: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  function handlePanPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[id^="task-card-"], button, a, input, select, textarea, [role="button"]')) return;
    const el = scrollerRef.current;
    if (!el) return;
    panRef.current = { startX: e.clientX, startScrollLeft: el.scrollLeft, pointerId: e.pointerId };
    el.setPointerCapture(e.pointerId);
    setIsPanning(true);
  }

  function handlePanPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const pan = panRef.current;
    const el = scrollerRef.current;
    if (!pan || !el || pan.pointerId !== e.pointerId) return;
    el.scrollLeft = pan.startScrollLeft - (e.clientX - pan.startX);
  }

  function endPan(e: ReactPointerEvent<HTMLDivElement>) {
    if (panRef.current?.pointerId !== e.pointerId) return;
    scrollerRef.current?.releasePointerCapture(e.pointerId);
    panRef.current = null;
    setIsPanning(false);
  }

  const sharedCount = useMemo(() => filtered.filter((t) => t.assigneeIds.length > 1).length, [filtered]);
  const sharedDeptCount = useMemo(
    () => filtered.filter((t) => taskDepartmentIdsForBoard(t, projectTopics).length > 1).length,
    [filtered, projectTopics]
  );

  if (personBoardId) {
    return (
      <>
        {/* มือถือ: กรอบนอกไม่มีขอบแล้ว (บอร์ดเต็มพื้นที่) — หน้าเจาะรายคน/รายแผนกเว้นขอบเอง */}
        <div className="flex min-h-0 flex-1 flex-col px-3 pt-3 sm:p-0">
          <PersonTopicsBoard
            personId={personBoardId}
            departmentId={personDeptId}
            onBack={closePersonBoard}
            onOpenTask={setOpenTaskId}
          />
        </div>
        <TaskDetailSheet taskId={openTaskId} onOpenChange={(open) => !open && closeTaskSheet()} />
      </>
    );
  }

  if (departmentBoardId) {
    return (
      <>
        <div className="flex min-h-0 flex-1 flex-col px-3 pt-3 sm:p-0">
          <DepartmentTopicsBoard
            departmentId={departmentBoardId}
            onBack={closeDepartmentBoard}
            onOpenTask={setOpenTaskId}
          />
        </div>
        <TaskDetailSheet taskId={openTaskId} onOpenChange={(open) => !open && closeTaskSheet()} />
      </>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* จัดกลุ่มตามอยู่ในแถบตัวกรองด้านบนแล้ว (TaskFilters) — เหลือแค่บริบท
          ที่ผูกกับตัวเลือกนั้นโดยตรง: หมายเหตุตอนจัดกลุ่มตามคน + ยอดรวม */}
      {/* <640px: แถบแท็บคอลัมน์ ชิดใต้แถบหัว — รวมหน้าที่ของชิปตัวเลข + การ์ดหัวคอลัมน์ + แถวคำใบ้เดิม
          ไว้ในแถวเดียว 44px เพื่อให้การ์ดงานได้พื้นที่ที่เหลือทั้งจอ */}
      {boardCount > 0 && columns.length > 0 && (
        /*
          ชิปทรงเม็ดยาแบบแอปบอร์ดงานบนมือถือ (Trello / Jira / Linear / Asana) — ปุ่มสูง 36px กดง่าย
          ตัวที่เลือกถมสีของคอลัมน์ ตัวเลขเป็นป้ายกลม · ตัวที่เลือกเลื่อนเข้ากลางแถวเองเมื่อปัดบอร์ดไปคอลัมน์อื่น
          (เดิมเป็นแท็บขีดเส้นใต้ ตัวหนังสือเล็ก กดยาก และตัวท้ายหลุดขอบจอโดยไม่รู้ว่ามีต่อ)
        */
        <div
          ref={tabStripRef}
          role="tablist"
          aria-label="คอลัมน์ของบอร์ด"
          className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-[var(--line)] bg-white px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:hidden"
        >
          {columns.map((column) => {
            const active = (activeColumnId ?? columns[0]?.id) === column.id;
            return (
              <button
                key={column.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-column-tab={column.id}
                onClick={() => scrollToColumn(column.id)}
                className={cn(
                  "flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-[13px] transition-colors",
                  active ? "font-bold text-[var(--ink)]" : "border-[var(--line)] bg-white font-medium text-[var(--ink-soft)]"
                )}
                style={
                  active
                    ? { borderColor: column.accent, backgroundColor: `color-mix(in srgb, ${column.accent} 24%, var(--mix-paper, white))` }
                    : undefined
                }
              >
                {/* ลำดับเดียวกับหัวคอลัมน์บนจอคอม (kanban-column.tsx): [จำนวน] ชื่อ … 💬 ขวาสุด */}
                <span
                  className="flex h-5 min-w-5 items-center justify-center rounded-md px-1.5 text-[11.5px] font-bold tabular-nums"
                  style={
                    active
                      ? { backgroundColor: chipFill(column.accent), color: "white" }
                      : { backgroundColor: "var(--bg-soft)", color: "var(--ink)" }
                  }
                >
                  {column.entries?.length ?? column.tasks.length}
                </span>
                <span className="max-w-[140px] truncate">{column.label}</span>
                {/* งานที่ขอเลื่อนกำหนดส่งรออนุมัติ — เหมือนป้าย ⏰ ที่หัวคอลัมน์บนจอคอม */}
                {columnDueRequests(column) > 0 && (
                  <span className="flex h-5 items-center gap-0.5 rounded-full bg-[var(--chart-red)] px-1.5 text-[11px] font-bold text-white" title="งานที่ขอเลื่อนกำหนดส่ง รออนุมัติ">
                    ⏰{columnDueRequests(column)}
                  </span>
                )}
                {/* คอมเมนต์ที่ยังไม่อ่านในคอลัมน์ (มือถือไม่มีหัวคอลัมน์ บอกตรงแท็บแทน) */}
                {sumColumnUnread(column, unreadMap, unreadMxMap) > 0 && (
                  <span className="flex h-5 items-center gap-0.5 rounded-full bg-[var(--chart-red)] px-1.5 text-[11px] font-bold text-white" title="คอมเมนต์ที่ยังไม่ได้อ่าน">
                    💬{sumColumnUnread(column, unreadMap, unreadMxMap)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* ตัวเลข "N งาน · ใบงานซ่อม N" มุมขวาบนเอาออก (ผู้ใช้ขอ 20/10/2569 "ไปดูในตัวกรองได้อยู่แล้ว")
          แถวนี้เหลือแค่หมายเหตุตอนจัดกลุ่มตามคน/แผนก — ไม่มีหมายเหตุก็ไม่แสดงแถว ไม่ให้เหลือช่องว่าง */}
      {((groupBy === "assignee" && sharedCount > 0) || (groupBy === "department" && sharedDeptCount > 0)) && (
      <div className="hidden shrink-0 items-center gap-2 pb-2 sm:flex">
        {/* Grouping by person shows a shared task under each assignee, so the
            column counts add up to more than the task total — say so. */}
        {groupBy === "assignee" && sharedCount > 0 && (
          <span className="flex items-center gap-1 text-[11px] text-[var(--ink-soft)]">
            <Info className="h-3 w-3" />
            งานที่มีผู้รับผิดชอบหลายคน ({sharedCount} งาน) จะแสดงในคอลัมน์ของทุกคน
          </span>
        )}
        {groupBy === "department" && sharedDeptCount > 0 && (
          <span className="flex items-center gap-1 text-[11px] text-[var(--ink-soft)]">
            <Info className="h-3 w-3" />
            งานที่มีหลายแผนก ({sharedDeptCount} งาน) จะแสดงในคอลัมน์ของทุกแผนก
          </span>
        )}
      </div>
      )}

      {boardCount === 0 && nothingYet ? (
        // คนใหม่ที่ยังไม่มีงานเลย — ไม่ใช่เพราะตัวกรอง (14/12/2569)
        <EmptyState icon={ListTodo} title="ยังไม่มีงาน" description="กดปุ่ม + เพื่อสร้างงานแรก งานที่คนอื่นมอบหมายให้จะขึ้นที่นี่เอง" />
      ) : boardCount === 0 ? (
        <EmptyState
          icon={SearchX}
          title="ไม่พบงานตามตัวกรอง"
          description="ลองปรับตัวกรอง หรือกดล้างเพื่อดูงานทั้งหมด"
          action={
            <button
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-green)] text-[var(--ink)] text-xs font-semibold px-3 py-2 hover:bg-[var(--brand-green-dark)] hover:text-white transition-colors"
            >
              ล้างตัวกรอง
            </button>
          }
        />
      ) : (
        <>
          {/* Buttons anchor to a fixed offset near the column headers (~top
              center of the header card), not a vertical center of the whole
              scroll area — a column can run to dozens of cards tall, and
              centering across that would push the button far from the
              header, off in the middle of someone's card list. */}
          <div className="relative min-h-0 flex-1 bg-[var(--bg-soft)] px-2 pt-2 sm:bg-transparent sm:p-0">

            {canScrollLeft && (
              <div className="hidden sm:block">
                <div className="pointer-events-none absolute top-0 left-0 z-10 h-24 w-10 bg-gradient-to-r from-[var(--bg)] to-transparent" />
                <button
                  onClick={() => scrollBoard(-1)}
                  aria-label="เลื่อนบอร์ดไปทางซ้าย"
                  className="absolute left-1 top-10 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] bg-white text-[var(--ink-soft)] shadow-md hover:text-[var(--ink)] hover:bg-[var(--bg-soft)] transition-colors"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </div>
            )}
            {canScrollRight && (
              <div className="hidden sm:block">
                <div className="pointer-events-none absolute top-0 right-0 z-10 h-24 w-10 bg-gradient-to-l from-[var(--bg)] to-transparent" />
                <button
                  onClick={() => scrollBoard(1)}
                  aria-label="เลื่อนบอร์ดไปทางขวา"
                  className="absolute right-1 top-10 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] bg-white text-[var(--ink-soft)] shadow-md hover:text-[var(--ink)] hover:bg-[var(--bg-soft)] transition-colors"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
            {/* h-full — each column stretches to fill this row's height
                (KanbanColumn's own root has h-full min-h-0) and scrolls its
                OWN card list internally instead of growing the row past the
                viewport; overflow-x is the only scroll this row itself
                needs (too many columns to fit side by side). snap-x here
                only bites on mobile — each KanbanColumn's own snap-center is
                already gated to <640px (sm:snap-none), so this scroller's
                snap-mandatory has nothing to snap to at sm: and up. */}
            <div
              ref={scrollerRef}
              onPointerDown={handlePanPointerDown}
              onPointerMove={handlePanPointerMove}
              onPointerUp={endPan}
              onPointerCancel={endPan}
              className={cn(
                "flex h-full items-stretch gap-4 overflow-x-auto pb-1 -mx-1 px-1 snap-x snap-mandatory sm:snap-none max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden",
                isPanning ? "cursor-grabbing select-none" : "cursor-grab"
              )}
            >
              {columns.map((column) => (
                <KanbanColumn
                  key={column.id}
                  column={column}
                  boardTotal={shownTasks.length}
                  onOpen={setOpenTaskId}
                  onHeaderClick={
                    groupBy === "assignee"
                      ? () => openPersonAllBoard(column.id)
                      : groupBy === "department"
                        ? () => openDepartmentBoard(column.id)
                        : undefined
                  }
                  headerClickTitle={
                    groupBy === "assignee"
                      ? "ดูทุกงานของคนนี้แยกตามหมวดงาน"
                      : groupBy === "department"
                        ? "ดูงานของแผนกนี้ตามสถานะ"
                        : undefined
                  }
                  onBreakdownClick={
                    groupBy === "assignee" ? (deptId) => openPersonDepartmentBoard(column.id, deptId) : undefined
                  }
                  groupedByPriority={groupBy === "priority"}
                  groupedByStatus={groupBy === "status"}
                  // แท็บด้านบนบอกชื่อ+จำนวนแล้ว — หัวคอลัมน์ที่กดเจาะต่อไม่ได้ (สถานะ/ความสำคัญ) ไม่ต้องกินที่ซ้ำบนมือถือ
                  hideHeaderOnMobile={groupBy === "status" || groupBy === "priority"}
                />
              ))}
            </div>
          </div>
        </>
      )}

      <TaskDetailSheet taskId={openTaskId} onOpenChange={(open) => !open && closeTaskSheet()} />
    </div>
  );
}
