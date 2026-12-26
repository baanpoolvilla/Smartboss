"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { whenSyncIdle } from "@/lib/unsaved-work";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { exceedsParentDue } from "@/modules/report_task/lib/delegation";
import { useDirectoryReady } from "@/modules/report_task/hooks/use-directory-ready";
import { canDecideTaskDueRequest } from "@/modules/report_task/lib/pending-due-request";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useNotificationStore } from "@/modules/report_task/store/notification-store";
import { useProjectStore } from "@/modules/report_task/store/project-store";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import type { Task } from "@/modules/report_task/types";
import type { PendingItem } from "../data/types";

const btn = "inline-flex min-h-11 items-center justify-center rounded-(--radius) px-4 text-sm font-medium disabled:opacity-50";
const fmt = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short" });
const date = (value: string) => fmt.format(new Date(value));

/** รอจนเซิร์ฟเวอร์ยืนยันว่าคำขอไม่ค้างแล้ว — ห้ามขึ้น "อนุมัติแล้ว" ตอนที่ยังอยู่แค่ในเครื่อง */
async function savedOnServer(taskId: string, requestId: string): Promise<boolean> {
  for (let i = 0; i < 30; i++) {
    await whenSyncIdle(5000);
    try {
      const res = await fetch("/api/report-task/tasks", { cache: "no-store" });
      const tasks = (await res.json()) as Task[];
      const r = tasks.find((t) => t.id === taskId)?.dueDateRequests?.find((x) => x.id === requestId);
      if (r && r.status !== "pending") return true;
    } catch {
      // เน็ตสะดุด — ลองใหม่
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

/** แถวคำขอเลื่อนกำหนดส่งงานในหน้า /approvals (ต้องอยู่ใน TaskDueHost) */
export function TaskDueRow({ item }: { item: PendingItem & { taskDue: NonNullable<PendingItem["taskDue"]> } }) {
  const tx = useOfficeUiTx();
  const router = useRouter();
  const { taskId, requestId, previousDate, newDate, reason, forNames } = item.taskDue;
  const me = useIdentityStore((s) => s.viewingAsUserId);
  const tasks = useTaskStore((s) => s.tasks);
  const tasksLoaded = useTaskStore((s) => s.loaded);
  const projectsLoaded = useProjectStore((s) => s.projectsLoaded);
  const notificationsLoaded = useNotificationStore((s) => s.loaded);
  const directoryReady = useDirectoryReady();
  const task = tasks.find((t) => t.id === taskId);
  const request = task?.dueDateRequests?.find((r) => r.id === requestId);
  const projectOwnerId = useProjectStore((s) => (task?.project ? s.projects.find((p) => p.id === task.project!.projectId)?.ownerId : undefined));
  const ready = tasksLoaded && projectsLoaded && notificationsLoaded && directoryReady && !!task && !!request;
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // กติกาเดียวกับปุ่มบนหน้างาน
  const canDecide = ready && request.requestedBy !== me && canDecideTaskDueRequest(task, me, projectOwnerId);
  const overParent = ready && exceedsParentDue(tasks, task, request.newDate);
  const backwards = newDate.slice(0, 10) <= previousDate.slice(0, 10);

  async function decide(approve: boolean) {
    setError("");
    const fresh = useTaskStore.getState().tasks.find((t) => t.id === taskId)?.dueDateRequests?.find((r) => r.id === requestId);
    if (!fresh || fresh.status !== "pending") {
      setError(tx.raw("dueDecided"));
      router.refresh();
      return;
    }
    setBusy(true);
    useTaskStore.getState().decideDueDateRequest(taskId, requestId, me, approve, note.trim() || undefined);
    if (await savedOnServer(taskId, requestId)) {
      toast.success(approve ? tx.raw("dueApproved") : tx.raw("dueRejected"));
      router.refresh();
    } else {
      setError(tx.raw("dueNotSaved"));
      setBusy(false);
    }
  }

  return (
    <li className="rounded-2xl border border-(--line) bg-(--bg) p-4">
      <p className="text-sm font-semibold break-words text-(--ink)">{item.title}</p>
      <p className="text-sm text-(--ink-soft)">
        {item.who}
        {item.department && ` · ${item.department}`} · {date(item.at)}
      </p>
      <p className="mt-1 text-sm text-(--ink)">
        {tx.raw("dueLabel")} <span className="text-(--ink-soft) line-through">{date(previousDate)}</span> → <b>{date(newDate)}</b>
      </p>
      {forNames && <p className="text-sm break-words text-(--ink-soft)">{tx("dueFor", { names: forNames })}</p>}
      {reason && <p className="text-sm break-words text-(--ink-soft)">{reason}</p>}
      {overParent && <p className="mt-1 text-sm text-amber-700">{tx.raw("dueOverParent")}</p>}

      {rejecting && (
        <label className="mt-3 flex flex-col gap-1 text-sm text-(--ink-soft)">
          {tx.raw("k576")}
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="rounded-(--radius) border border-(--line) bg-(--bg) p-2 text-base text-(--ink)" />
        </label>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {rejecting ? (
          <>
            <button type="button" disabled={busy || !canDecide} onClick={() => decide(false)} className={`${btn} bg-(--brand-navy) text-white`}>{tx.raw("k578")}</button>
            <button type="button" disabled={busy} onClick={() => setRejecting(false)} className={`${btn} border border-(--line) text-(--ink)`}>{tx.raw("k280")}</button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy || !canDecide || overParent || backwards} onClick={() => decide(true)} className={`${btn} bg-(--brand-navy) text-white`}>{tx.raw("k580")}</button>
            <button type="button" disabled={busy || !canDecide} onClick={() => setRejecting(true)} className={`${btn} border border-(--line) text-red-600`}>{tx.raw("k582")}</button>
            <Link href={item.href} className={`${btn} border border-(--line) text-(--ink)`}>{tx.raw("k583")}</Link>
          </>
        )}
      </div>
      {busy && <p role="status" className="mt-2 text-sm text-(--ink-soft)">{tx.raw("dueSaving")}</p>}
    </li>
  );
}
