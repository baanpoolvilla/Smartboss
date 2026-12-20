"use client";

/**
 * ประชุมในปฏิทินทีม (ผู้ใช้ 16/12/2569 "อยากให้สร้างในนี้ได้ ผูกกับปฏิทินของ task")
 * ใช้ของโมดูลงานทั้งชุด: ก้อนข้อมูล meetings เดียวกัน ฟอร์มสร้างตัวเดียวกัน หน้ารายละเอียดตัวเดียวกัน
 * ⇒ สร้างที่ไหนก็ขึ้นทั้งสองปฏิทิน การ์ดแชทและแจ้งเตือนทำงานเหมือนกัน
 * เห็นเฉพาะประชุมที่ตัวเองถูกเชิญหรือเป็นคนสร้าง — กติกาเดียวกับปฏิทินงาน (canSeeMeetingOnCalendar)
 */
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { CalendarPlus, ChevronRight, Users } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";

import { AddTodoDialog } from "@/modules/report_task/components/calendar/add-todo-dialog";
import { EventDetailDialog } from "@/modules/report_task/components/calendar/event-detail-dialog";
import { StoreHydrator } from "@/modules/report_task/components/shared/store-hydrator";
import { setSessionOwner } from "@/modules/report_task/lib/directory";
import { canSeeMeetingOnCalendar } from "@/modules/report_task/lib/permissions";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useMeetingStore } from "@/modules/report_task/store/meeting-store";
import type { CalendarEvent, User } from "@/modules/report_task/types";
import { useTranslations } from "next-intl";

type Ctx = {
  byDate: Record<string, CalendarEvent[]>;
  open: (meeting: CalendarEvent) => void;
  create: (date: string) => void;
};

const TeamMeetingsContext = createContext<Ctx | null>(null);

/** null = หน้านี้ไม่มีประชุม (บริษัทปิดโมดูลงาน) — ปฏิทินวาดแบบเดิม */
export function useTeamMeetings(): Ctx | null {
  return useContext(TeamMeetingsContext);
}

/** สีประชุม — ชมพูเข้มพื้นทึบ ต่างจากวันหยุด (เขียว) ลา (ส้ม/น้ำตาล) OT (ส้ม) และหยุดพิเศษ (ม่วง) */
export const MEETING_COLOR = "#db2777";

const timeOf = (m: CalendarEvent) => (m.allDay || m.start.length < 16 ? "" : m.start.slice(11, 16));

export function TeamMeetingsProvider({ currentUser, children }: { currentUser: User; children: React.ReactNode }) {
  const meetings = useMeetingStore((s) => s.meetings);
  const [createDate, setCreateDate] = useState<string | null>(null);
  const [selected, setSelected] = useState<CalendarEvent | null>(null);

  // ตัวตนของฟอร์ม/store โมดูลงาน = คนที่ล็อกอิน (ทำแบบเดียวกับ ReportTaskScaffold)
  useEffect(() => {
    const store = useEmployeeStore.getState();
    if (!store.employees.some((e) => e.id === currentUser.id)) {
      useEmployeeStore.setState((s) => ({ employees: [...s.employees, currentUser] }));
    }
    setSessionOwner(currentUser.isOwner ? currentUser.id : null);
    useIdentityStore.getState().setViewingAs(currentUser.id);
  }, [currentUser]);

  const byDate = useMemo(() => {
    const out: Record<string, CalendarEvent[]> = {};
    for (const m of meetings) {
      if (!canSeeMeetingOnCalendar(m, currentUser.id)) continue;
      (out[m.start.slice(0, 10)] ??= []).push(m);
    }
    for (const list of Object.values(out)) list.sort((a, b) => a.start.localeCompare(b.start));
    return out;
  }, [meetings, currentUser.id]);

  const value = useMemo<Ctx>(() => ({ byDate, open: setSelected, create: setCreateDate }), [byDate]);

  return (
    <TeamMeetingsContext.Provider value={value}>
      <StoreHydrator />
      {children}
      <AddTodoDialog open={createDate !== null} onOpenChange={(o) => !o && setCreateDate(null)} defaultDate={createDate ?? undefined} meetingOnly />
      <EventDetailDialog event={selected} onOpenChange={(o) => !o && setSelected(null)} />
    </TeamMeetingsContext.Provider>
  );
}

/** แถบ "วันนี้คุณมีประชุม" เหนือปฏิทิน — ไม่มีประชุมวันนี้ไม่ขึ้น */
export function TodayMeetingsBanner({ today }: { today: string }) {
  const tx = useTranslations("hr");
  const ctx = useTeamMeetings();
  const list = ctx?.byDate[today] ?? [];
  if (!ctx || list.length === 0) return null;
  return (
    <div data-testid="today-meetings" className="flex flex-col gap-1.5 rounded-xl p-3 text-white" style={{ backgroundColor: MEETING_COLOR }}>
      <p className="flex items-center gap-2 text-sm font-bold">
        <Users className="h-4 w-4" aria-hidden="true" />{tx.raw("k93")}{list.length}{tx.raw("k94")}</p>
      {list.map((m) => (
        <button key={m.id} type="button" onClick={() => ctx.open(m)} className="flex min-w-0 items-center gap-2 rounded-lg bg-white/15 px-2.5 py-2 text-left text-sm hover:bg-white/25">
          <span className="shrink-0 font-bold tabular-nums">{timeOf(m) ? tx("k95", { p0: timeOf(m) }) : tx.raw("k96")}</span>
          <span className="min-w-0 flex-1 truncate">
            {m.title}
            {m.location && m.location !== "ไม่ระบุสถานที่" ? <span className="opacity-85"> · {m.location}</span> : null}
          </span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

/** ปุ่มสร้างประชุม — บนแถบเครื่องมือ และในหน้าต่างของวัน */
export function CreateMeetingButton({ date, onBefore, className = "" }: { date: string; onBefore?: () => void; className?: string }) {
  const tx = useTranslations("hr");
  const ctx = useTeamMeetings();
  if (!ctx) return null;
  return (
    <Button
      type="button"
      size="sm"
      data-testid="create-meeting"
      className={`text-white hover:brightness-110 ${className}`}
      style={{ backgroundColor: MEETING_COLOR, borderColor: MEETING_COLOR }}
      onClick={() => {
        onBefore?.();
        ctx.create(date);
      }}
    >
      <CalendarPlus className="h-4 w-4" />{tx.raw("k97")}</Button>
  );
}

/** แถบประชุมในช่องวัน (จอกว้าง) */
export function MeetingCellChips({ date }: { date: string }) {
  const tx = useTranslations("hr");
  const ctx = useTeamMeetings();
  const list = ctx?.byDate[date] ?? [];
  if (list.length === 0) return null;
  return (
    <>
      {list.slice(0, 2).map((m) => (
        <span key={m.id} data-testid="meeting-chip" title={tx("k98", { p0: m.title })} className="truncate rounded-sm px-1.5 text-[10.5px] font-bold leading-[18px] text-white" style={{ backgroundColor: MEETING_COLOR }}>
          {timeOf(m) ? `${timeOf(m)} ` : ""}
          {m.title}
        </span>
      ))}
      {list.length > 2 && <span className="self-start px-1.5 text-[11px] font-bold" style={{ color: MEETING_COLOR }}>+{list.length - 2}{tx.raw("k99")}</span>}
    </>
  );
}

/** ขีดชมพูใต้เลขวัน (มือถือ ช่องแคบใส่ชื่อไม่ได้) */
export function MeetingCellMark({ date }: { date: string }) {
  const tx = useTranslations("hr");
  const ctx = useTeamMeetings();
  if (!ctx?.byDate[date]?.length) return null;
  return <span className="mx-0.5 h-1.5 shrink-0 rounded-full sm:hidden" style={{ backgroundColor: MEETING_COLOR }} title={tx.raw("k100")} />;
}

/** รายการประชุมของวันที่กด — ในหน้าต่างของวัน และใต้ปฏิทินบนมือถือ */
export function DayMeetings({ date, onBefore }: { date: string; onBefore?: () => void }) {
  const tx = useTranslations("hr");
  const ctx = useTeamMeetings();
  const list = ctx?.byDate[date] ?? [];
  if (!ctx || list.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs font-semibold text-(--ink-soft)">{tx.raw("k101")}{list.length})</p>
      {list.map((m) => (
        <button
          key={m.id}
          type="button"
          data-testid="day-meeting"
          onClick={() => {
            onBefore?.();
            ctx.open(m);
          }}
          className="flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-white hover:brightness-110"
          style={{ backgroundColor: MEETING_COLOR }}
        >
          <span className="shrink-0 font-bold tabular-nums">{timeOf(m) || tx.raw("k102")}</span>
          <span className="min-w-0 flex-1 truncate">{m.title}</span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
