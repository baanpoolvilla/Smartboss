"use client";

/**
 * มอบต่อจากเช็คลิสต์ (lib/delegation.ts) — ป้ายชื่อของเราในข้อนั้นกดได้ → เลือกคน (พิมพ์ @ชื่อ หรือเลื่อน) + วันส่ง
 * บนคอมเป็นกล่องเล็กข้างชื่อ บนมือถือเป็นแผงเลื่อนขึ้นจากล่างจอ (ป๊อปอัปตัวเดียวกัน เปลี่ยนแค่ตำแหน่ง)
 */
import { useState, useSyncExternalStore } from "react";
import { enGB as enDateFns, th as thDateFns } from "date-fns/locale";
import { Check, ChevronDown, X } from "lucide-react";
import { toast } from "sonner";

import { Calendar } from "@/modules/report_task/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import { useOpenTask } from "@/modules/report_task/components/kanban/subtasks-section";
import { cardOfItem, delegationDueRange } from "@/modules/report_task/lib/delegation";
import { getUser, users, assignableUsers } from "@/modules/report_task/lib/directory";
import { formatShortDate } from "@/modules/report_task/lib/format";
import { bangkokToday } from "@/modules/report_task/lib/task-recurrence";
import { cn } from "@/modules/report_task/lib/utils";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import type { ChecklistItem, Task } from "@/modules/report_task/types";
import { useTaskUiTx } from "@/lib/area-tx/task-ui";

/** เลือกล่าสุด — ข้อต่อไปกด "มอบ" ได้เลย คนและวันเดิมจึงรวมเป็นการ์ดเดียว */
let lastPick: { taskId: string; to: string[]; due: string } | null = null;

const toYMD = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromYMD = (s: string) => new Date(`${s}T00:00:00`);
const shortDay = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;

const SHEET =
  "isolate z-95 max-sm:!fixed max-sm:!inset-x-0 max-sm:!bottom-0 max-sm:!top-auto max-sm:!left-0 max-sm:!transform-none max-sm:!w-full";

export function OwnerDelegate({ task, item, me, ownerName }: { task: Task; item: ChecklistItem; me: string; ownerName: string }) {
  const tx = useTaskUiTx();
  const tasks = useTaskStore((s) => s.tasks);
  const delegateItem = useTaskStore((s) => s.delegateItem);
  const takeBack = useTaskStore((s) => s.takeBackDelegation);
  const openTask = useOpenTask();
  const card = cardOfItem(tasks, task.id, item.id);
  const range = delegationDueRange(task, me, bangkokToday());

  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<string[]>([]);
  const [due, setDue] = useState(range.max);
  const [q, setQ] = useState("");
  const [cal, setCal] = useState(false);

  function change(next: boolean) {
    setOpen(next);
    if (!next) return;
    const remembered = lastPick?.taskId === task.id ? lastPick : null;
    setTo(card ? card.assigneeIds : (remembered?.to ?? []));
    const day = card ? card.dueDate.slice(0, 10) : (remembered?.due ?? range.max);
    setDue(day < range.min ? range.min : day > range.max ? range.max : day);
    setQ("");
    setCal(false);
  }

  function submit() {
    const error = delegateItem(task.id, item.id, to, due);
    if (error) return toast.error(tx.label(error));
    lastPick = { taskId: task.id, to, due };
    setOpen(false);
  }

  const needle = q.replace(/^@/, "").trim().toLowerCase();
  // คนที่เลือกไว้ขึ้นก่อน จะได้เห็นโดยไม่ต้องเลื่อนหา
  const people = assignableUsers(to)
    .filter((u) => u.id !== me && u.name.toLowerCase().includes(needle))
    .sort((a, b) => Number(to.includes(b.id)) - Number(to.includes(a.id)));

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="mt-0.5 flex max-w-[9rem] shrink-0 items-center gap-0.5 rounded-full border border-[var(--line)] bg-[var(--bg-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-soft)] hover:border-[var(--brand-navy)] data-[popup-open]:border-[var(--brand-navy)]"
            title={tx.raw("k286")}
            aria-label={tx("k287", { p0: String(item.text) })}
          >
            <span className="truncate">{ownerName}</span>
            <span aria-hidden className="shrink-0 font-semibold text-[var(--brand-navy)] dark:text-sky-300">@</span>
            <ChevronDown aria-hidden className="h-3 w-3 shrink-0" />
          </button>
        }
      />
      <PopoverContent
        align="start"
        positionerClassName={SHEET}
        className="w-64 gap-1.5 p-2 max-sm:w-full max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:p-4 max-sm:pb-6"
        data-testid="delegate-popup"
      >
        {cal ? (
          <>
            <Calendar
              mode="single"
              locale={tx.en ? enDateFns : thDateFns}
              weekStartsOn={0}
              selected={fromYMD(due)}
              defaultMonth={fromYMD(due)}
              startMonth={fromYMD(range.min)}
              endMonth={fromYMD(range.max)}
              disabled={[{ before: fromYMD(range.min) }, { after: fromYMD(range.max) }]}
              className="w-full max-sm:[--cell-size:--spacing(11)] [&_[data-selected-single=true]]:!bg-[var(--brand-navy)] [&_[data-selected-single=true]]:!text-white"
              onSelect={(d) => {
                if (d) setDue(toYMD(d));
                setCal(false);
              }}
            />
            <p className="m-0 px-1 text-[11px] text-[var(--ink-soft)]">{tx.raw("k288")}{formatShortDate(range.max)}{tx.raw("k289")}</p>
          </>
        ) : (
          <>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={tx.raw("k290")}
              aria-label={tx.raw("k291")}
              className="w-full rounded-lg border border-[var(--line)] bg-transparent px-2.5 py-1.5 text-base outline-none focus:border-[var(--brand-navy)] sm:text-sm"
            />
            <div className="max-h-40 overflow-y-auto max-sm:max-h-[40vh]">
              {people.map((u) => {
                const on = to.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setTo(on ? to.filter((id) => id !== u.id) : [...to, u.id])}
                    className={cn("flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-sm max-sm:min-h-11", on ? "bg-sky-100 dark:bg-sky-950/60" : "hover:bg-[var(--bg-soft)]")}
                  >
                    <span className="truncate">{u.name}</span>
                    {on && <Check className="h-4 w-4 shrink-0" />}
                  </button>
                );
              })}
              {!people.length && <p className="m-0 px-2 py-2 text-xs text-[var(--ink-soft)]">{tx.raw("k292")}</p>}
            </div>
          </>
        )}
        {to.length > 1 && <p className="m-0 px-1 text-[11px] text-amber-700 dark:text-amber-300">{tx.raw("k293")}</p>}
        <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
          <button type="button" onClick={() => setCal((v) => !v)} className="flex min-h-9 items-center gap-1 rounded-md border border-[var(--line)] px-2.5 text-sm max-sm:min-h-11">{tx.raw("k294")}{shortDay(due)} <ChevronDown className="h-3 w-3" />
          </button>
          <button type="button" onClick={submit} disabled={!to.length} className="min-h-9 rounded-md bg-[var(--brand-navy)] px-5 text-sm font-semibold text-white disabled:opacity-40 max-sm:min-h-11 max-sm:px-9">{tx.raw("k295")}</button>
        </div>
        {card && (
          <div className="flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              className="min-h-8 rounded-md px-1 text-red-600 hover:underline dark:text-red-400"
              onClick={() => {
                const error = takeBack(task.id, item.id);
                if (error) return toast.error(tx.label(error));
                setOpen(false);
              }}
            >{tx.raw("k296")}</button>
            <button type="button" className="min-h-8 rounded-md px-1 text-[var(--ink-soft)] hover:underline" onClick={() => { setOpen(false); openTask(card.id); }}>{tx.raw("k297")}</button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** บรรทัดย่อยใต้ข้อ: └ @คนรับ · ส่ง dd/mm — กดเปิดการ์ดของเขา */
export function DelegatedLine({ task, item, me }: { task: Task; item: ChecklistItem; me: string }) {
  const tx = useTaskUiTx();
  const tasks = useTaskStore((s) => s.tasks);
  const openTask = useOpenTask();
  const markReviewed = useTaskStore((s) => s.markReviewed);
  const [all, setAll] = useState(false);
  const card = cardOfItem(tasks, task.id, item.id);
  if (!card) return null;
  const mine = card.checklist.find((c) => c.sourceItemId === item.id);
  const waiting = card.status === "done" && !card.reviewedBy;
  const isGiver = card.delegation!.fromUserId === me;
  const doer = getUser(mine?.doneBy ?? "")?.name ?? tx.raw("k298");
  const names = card.assigneeIds.map((id) => getUser(id)?.name ?? "?");
  const shown = all ? names : names.slice(0, 2);
  const tag = "rounded-full bg-sky-100 px-2 py-px text-sky-800 dark:bg-sky-950/60 dark:text-sky-300";
  return (
    <div className="flex flex-wrap items-center gap-1 pl-8 text-[11px] text-[var(--ink-soft)]" data-testid="delegated-line">
      <span aria-hidden>└</span>
      {shown.map((n, i) => (
        <button key={card.assigneeIds[i]} type="button" className={cn(tag, "hover:underline")} onClick={() => openTask(card.id)}>
          @ {n}
        </button>
      ))}
      {names.length > shown.length && (
        <button type="button" className={tag} onClick={() => setAll(true)}>
          +{names.length - shown.length}
        </button>
      )}
      {item.done ? (
        <span className="font-medium text-[var(--brand-green-dark)]">✓ {doer}{tx.raw("k299")}</span>
      ) : waiting ? (
        <>
          <span className="font-medium text-amber-700 dark:text-amber-300">{tx.raw("k300")}{isGiver ? tx.raw("k120") : getUser(card.delegation!.fromUserId)?.name}{tx.raw("k301")}</span>
          {isGiver && (
            <span className="flex gap-1.5 max-sm:basis-full max-sm:pl-4">
              <button
                type="button"
                className="min-h-7 rounded-md bg-[var(--brand-navy)] px-4 text-[11px] font-semibold text-white max-sm:min-h-8"
                onClick={() => markReviewed(card.id, me)}
              >{tx.raw("k302")}</button>
              <button type="button" className="min-h-7 rounded-md border border-[var(--line)] px-3 text-[11px] max-sm:min-h-8" onClick={() => openTask(card.id)}>{tx.raw("k303")}</button>
            </span>
          )}
        </>
      ) : mine?.done ? (
        <span className="font-medium">{doer}{tx.raw("k304")}</span>
      ) : (
        <span>{tx.raw("k294")}{shortDay(card.dueDate.slice(0, 10))}
          {names.length > 1 && tx.raw("k305")}
        </span>
      )}
    </div>
  );
}

const HINT_KEY = "sb-delegate-hint-closed";
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

/** คำแนะนำครั้งเดียว — ป้ายชื่อดูเป็นป้ายเฉย ๆ คนใหม่ไม่รู้ว่ากดได้ (ผู้ใช้ 21/12/2569) */
export function DelegateHint() {
  const tx = useTaskUiTx();
  const closed = useSyncExternalStore(subscribe, () => localStorage.getItem(HINT_KEY) === "1", () => true);
  if (closed) return null;
  return (
    <div className="flex items-start gap-2 rounded-md bg-sky-100 px-2.5 py-1.5 text-xs text-sky-900 dark:bg-sky-950/60 dark:text-sky-200" data-testid="delegate-hint">
      <span className="flex-1">{tx.raw("k306")}</span>
      <button type="button" aria-label={tx.raw("k307")} onClick={() => { localStorage.setItem(HINT_KEY, "1"); listeners.forEach((l) => l()); }}>
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
