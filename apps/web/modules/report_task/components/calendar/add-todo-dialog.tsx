"use client";

import { useState } from "react";
import { MeetingReminderPicker, defaultMeetingReminder } from "@/modules/report_task/components/calendar/meeting-reminder-picker";
import { meetingLink } from "@/modules/report_task/lib/meeting-link";
import { meetingWhen } from "@/modules/report_task/lib/meeting-when";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/modules/report_task/components/ui/dialog";
import { Button } from "@/modules/report_task/components/ui/button";
import { Input } from "@/modules/report_task/components/ui/input";
import { Textarea } from "@/modules/report_task/components/ui/textarea";
import { Switch } from "@/modules/report_task/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/modules/report_task/components/ui/select";
import { DatePickerField } from "@/modules/report_task/components/shared/date-picker-field";
import { TimePickerField } from "@/modules/report_task/components/shared/time-picker-field";
import { AttendeePicker } from "@/modules/report_task/components/shared/attendee-picker";
import { useTodoStore } from "@/modules/report_task/store/todo-store";
import { useMeetingStore } from "@/modules/report_task/store/meeting-store";
import { useNotificationStore } from "@/modules/report_task/store/notification-store";
import { useActivityLogStore } from "@/modules/report_task/store/activity-log-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useReminderSettingsStore } from "@/modules/report_task/store/reminder-settings-store";
import { todayIso } from "@/modules/report_task/lib/now";
import { cn } from "@/modules/report_task/lib/utils";
import { departmentIdsOf, getUser } from "@/modules/report_task/lib/directory";
import { X, Trash2, Bell } from "lucide-react";
import { toast } from "sonner";
import type { CalendarEvent, TodoItem } from "@/modules/report_task/types";
import { uuid } from "@/modules/report_task/lib/uuid";
import { useCalendarTx } from "@/lib/area-tx/calendar";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

// Exported so DeadlineReminderSettingsPanel's "สิ่งที่ต้องทำ" default picker
// offers the exact same choices this dialog's own per-item picker does —
// the company default is just what pre-fills the field below, so the two
// pickers having different options would be its own confusing surprise.
export const REMINDER_OPTIONS = [
  { value: "0", label: "ไม่แจ้งเตือน", minutes: 0 },
  { value: "15", label: "15 นาทีก่อน", minutes: 15 },
  { value: "30", label: "30 นาทีก่อน", minutes: 30 },
  { value: "60", label: "1 ชั่วโมงก่อน", minutes: 60 },
  { value: "180", label: "3 ชั่วโมงก่อน", minutes: 180 },
  { value: "1440", label: "1 วันก่อน", minutes: 1440 },
  { value: "4320", label: "3 วันก่อน", minutes: 4320 },
] as const;

export function AddTodoDialog({
  open,
  onOpenChange,
  defaultDate,
  editingTodo,
  meetingOnly = false,
}: {
  /** เปิดมาเป็นฟอร์มประชุมเลย ไม่มีสวิตช์สลับเป็นสิ่งที่ต้องทำ (ปุ่ม "สร้างประชุม" ในปฏิทินทีม) */
  meetingOnly?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultDate?: string;
  editingTodo?: TodoItem | null;
}) {
  const tr = useMoreUiTx();
  const tx = useCalendarTx();
  const addTodo = useTodoStore((s) => s.addTodo);
  const updateTodo = useTodoStore((s) => s.updateTodo);
  const removeTodo = useTodoStore((s) => s.removeTodo);
  const addMeeting = useMeetingStore((s) => s.addMeeting);
  const notifyMany = useNotificationStore((s) => s.notifyMany);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const todoReminderDefault = useReminderSettingsStore((s) => s.settings.todo);

  const [title, setTitle] = useState("");
  const [date, setDate] = useState(defaultDate ?? todayIso());
  const [time, setTime] = useState("");
  const [note, setNote] = useState("");
  const [isMeeting, setIsMeeting] = useState(false);
  const [meetAttendeeIds, setMeetAttendeeIds] = useState<string[]>([]);
  const [meetStart, setMeetStart] = useState("10:00");
  const [meetEnd, setMeetEnd] = useState("11:00");
  const [meetLocation, setMeetLocation] = useState("");
  const [meetOnline, setMeetOnline] = useState(false);
  const [reminderMinutes, setReminderMinutes] = useState(0);
  const meetingLeads = useReminderSettingsStore((s) => s.settings.meeting.leadMinutes);
  const [meetReminder, setMeetReminder] = useState(() => defaultMeetingReminder(meetingLeads));

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTitle(editingTodo?.title ?? "");
      setDate(editingTodo?.date ?? defaultDate ?? todayIso());
      setTime(editingTodo?.time ?? "");
      setNote(editingTodo?.note ?? "");
      setIsMeeting(meetingOnly);
      setMeetAttendeeIds([]);
      setMeetStart("10:00");
      setMeetEnd("11:00");
      setMeetLocation("");
      setMeetOnline(false);
      // A brand-new to-do pre-fills from the company default set in
      // settings (แจ้งเตือนใกล้ถึงกำหนด ▸ สิ่งที่ต้องทำ) instead of always
      // landing on "ไม่แจ้งเตือน" — still just a starting point, changeable
      // right here same as before, and editing an existing item keeps
      // showing whatever that item was actually saved with.
      setReminderMinutes(editingTodo?.reminderMinutes ?? (todoReminderDefault.enabled ? todoReminderDefault.defaultLeadMinutes : 0));
    }
  }

  function submit() {
    const trimmed = title.trim();
    if (!trimmed) return;
    const trimmedNote = note.trim();

    if (isMeeting) {
      const meetDeptIds = departmentIdsOf(meetAttendeeIds);
      const meeting: CalendarEvent = {
        id: `meet-${uuid()}`,
        title: trimmed,
        type: "meeting",
        start: `${date}T${meetStart}:00`,
        end: `${date}T${meetEnd}:00`,
        allDay: false,
        departmentId: meetDeptIds[0],
        departmentIds: meetDeptIds,
        attendeeIds: meetAttendeeIds,
        createdById: viewingAsUserId,
        location: meetOnline ? "ออนไลน์ (Teams/Zoom)" : meetLocation.trim() || "ไม่ระบุสถานที่",
        description: trimmedNote || undefined,
        reminderMinutes: meetReminder.minutes,
        remindDayBefore: meetReminder.dayBefore,
      };
      addMeeting(meeting);
      useActivityLogStore.getState().log({ userId: viewingAsUserId, action: "สร้างประชุม", target: trimmed });
      if (meetAttendeeIds.length > 0) {
        notifyMany(meetAttendeeIds, viewingAsUserId, `${getUser(viewingAsUserId)?.name ?? "มีคน"} แท็กคุณในประชุม "${trimmed}" · ${meetingWhen(meeting.start)}`, meeting.id, meetingLink(meeting.id));
      }
      toast.success(tx.raw("k90"));
      onOpenChange(false);
      return;
    }

    if (editingTodo) {
      updateTodo(editingTodo.id, {
        title: trimmed,
        date,
        time: time || undefined,
        note: trimmedNote || undefined,
        reminderMinutes: reminderMinutes || undefined,
      });
    } else {
      addTodo({
        id: `todo-${uuid()}`,
        userId: viewingAsUserId,
        date,
        title: trimmed,
        done: false,
        createdAt: new Date().toISOString(),
        time: time || undefined,
        note: trimmedNote || undefined,
        reminderMinutes: reminderMinutes || undefined,
      });
    }
    onOpenChange(false);
  }

  function handleDelete() {
    if (!editingTodo) return;
    removeTodo(editingTodo.id);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[30rem]" showCloseButton={false}>
        <DialogClose render={<Button variant="ghost" size="icon-sm" className="absolute top-2 right-2" />}>
          <X />
          <span className="sr-only">Close</span>
        </DialogClose>
        <DialogHeader>
          <DialogTitle>{editingTodo ? tx.raw("k91") : isMeeting ? tx.raw("k92") : tx.raw("k93")}</DialogTitle>
          <DialogDescription>
            {isMeeting
              ? tx.raw("k94")
              : tx.raw("k95")}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Input
            autoFocus
            placeholder={isMeeting ? tx.raw("k96") : tx.raw("k97")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !isMeeting) submit();
            }}
          />

          <Textarea
            placeholder={tx.raw("k98")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="resize-none"
          />

          {!editingTodo && !meetingOnly && (
            // `<div>`, not `<label>` — a native <label> forwards its own
            // click to the first form control inside it (Switch renders as
            // `<button role="switch">`, which qualifies), so tapping the
            // switch itself fired the toggle twice: once directly, once
            // forwarded — flipping it on then immediately back off, which
            // read as the switch just not responding to taps at all.
            <div
              role="button"
              tabIndex={0}
              onClick={() => setIsMeeting((v) => !v)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setIsMeeting((v) => !v);
                }
              }}
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--line)] px-3 py-2 cursor-pointer"
            >
              <span className="text-sm font-medium">{tx.raw("k99")}</span>
              <Switch checked={isMeeting} onCheckedChange={setIsMeeting} onClick={(e) => e.stopPropagation()} />
            </div>
          )}

          {isMeeting ? (
            <>
              {/* flex-wrap (item 3's own consistency check) — date +
                  2 required time fields side by side can't shrink below
                  ~330px combined, wider than a narrow phone; wrapping the
                  two time fields onto their own row keeps every field at a
                  usable width instead of getting crushed. */}
              <div className="flex flex-wrap gap-2">
                <DatePickerField value={date} onChange={setDate} className="flex-1 min-w-[140px]" />
                <div className="flex gap-2 w-full sm:w-auto">
                  <TimePickerField value={meetStart} onChange={setMeetStart} className="flex-1 sm:w-[100px] sm:flex-none" aria-label={tx.raw("k100")} />
                  <TimePickerField value={meetEnd} onChange={setMeetEnd} className="flex-1 sm:w-[100px] sm:flex-none" aria-label={tx.raw("k101")} />
                </div>
              </div>
              <AttendeePicker value={meetAttendeeIds} onChange={setMeetAttendeeIds} placeholder={tx.raw("k102")} />
              <div className="flex items-center gap-2">
                <Input
                  placeholder={tx.raw("k103")}
                  value={meetLocation}
                  onChange={(e) => setMeetLocation(e.target.value)}
                  disabled={meetOnline}
                  className="flex-1"
                />
                <label className="flex shrink-0 items-center gap-1.5 text-xs text-[var(--ink-soft)] cursor-pointer">
                  <Switch checked={meetOnline} onCheckedChange={setMeetOnline} />{tx.raw("k104")}</label>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap gap-2">
              <DatePickerField value={date} onChange={setDate} className="flex-1 min-w-[140px]" />
              <TimePickerField value={time} onChange={setTime} className="w-full sm:w-[110px] sm:shrink-0" aria-label={tx.raw("k105")} />
            </div>
          )}

          {isMeeting ? (
            <MeetingReminderPicker minutes={meetReminder.minutes} dayBefore={meetReminder.dayBefore} onChange={setMeetReminder} />
          ) : (
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 shrink-0 text-[var(--ink-soft)]" />
            <Select
              value={String(reminderMinutes)}
              onValueChange={(v) => v && setReminderMinutes(Number(v))}
            >
              <SelectTrigger className="w-full">
                <SelectValue>
                  {tx.label(REMINDER_OPTIONS.find((o) => o.minutes === reminderMinutes)?.label ?? tr.raw("k13"))}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {REMINDER_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {tx.label(o.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          )}
        </div>
        <div className="flex gap-2">
          {editingTodo && (
            <Button
              variant="outline"
              className="text-[var(--chart-red)] border-[var(--chart-red)]/30 hover:bg-red-50"
              onClick={handleDelete}
            >
              <Trash2 className="h-4 w-4" />{tx.raw("k107")}</Button>
          )}
          <Button
            className={cn(
              "bg-[var(--brand-green)] hover:bg-[var(--brand-green-dark)] text-[var(--ink)] hover:text-white",
              editingTodo ? "flex-1" : "w-full"
            )}
            disabled={!title.trim() || (isMeeting && meetEnd <= meetStart)}
            onClick={submit}
          >
            {editingTodo ? tx.raw("k108") : isMeeting ? tx.raw("k92") : tx.raw("k93")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
