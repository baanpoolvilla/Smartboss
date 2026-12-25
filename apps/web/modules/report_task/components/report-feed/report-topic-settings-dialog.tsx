"use client";

import { labelIn } from "@/lib/area-tx/labels";
import { useState } from "react";
import { Button } from "@/modules/report_task/components/ui/button";
import { Label } from "@/modules/report_task/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import { RoomAccessPanel } from "@/modules/report_task/components/report-feed/room-access-panel";
import { useReportFeedStore, type ReportTopic, type SubmissionRound } from "@/modules/report_task/store/report-feed-store";
import { SubmissionRoundDialog } from "@/modules/report_task/components/report-feed/submission-round-dialog";
import { TimePickerField } from "@/modules/report_task/components/shared/time-picker-field";
import { Switch } from "@/modules/report_task/components/ui/switch";
import { resolvedSubmittersOfTopic } from "@/modules/report_task/lib/submission-rounds";
import { users as allUsers } from "@/modules/report_task/lib/directory";
import { departments, getUser, isOwner } from "@/modules/report_task/lib/directory";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { topicModeOf } from "@/modules/report_task/lib/report-topic-membership";
import { canEditReportTopic, canSeeReportTopic } from "@/modules/report_task/lib/permissions";
import { useReminderSettingsStore } from "@/modules/report_task/store/reminder-settings-store";
import { useRoomSettingsIntroStore } from "@/modules/report_task/store/room-settings-intro-store";
import { cn } from "@/modules/report_task/lib/utils";
import { uuid } from "@/modules/report_task/lib/uuid";
import { toast } from "sonner";
import { Check, ClipboardCopy, Clock, Globe, HelpCircle, Lock, Pencil, Plus, Trash2, TriangleAlert, User, Users, UserCheck, X } from "lucide-react";
import { useFeedUiTx } from "@/lib/area-tx/feed-ui";

/**
 * แบนเนอร์ต้อนรับ — โผล่อัตโนมัติครั้งแรกที่คนคนนั้นเปิดหน้าตั้งค่าห้อง (ทุกห้อง
 * นับรวมกัน ไม่แยกต่อห้อง — ดู room-settings-intro-store.ts) สรุปทั้ง 4
 * หัวข้อที่หน้านี้คุมได้ พร้อมเน้น 2 จุดที่มักสับสน:
 * "ใครเห็นห้อง" ≠ "รอบส่ง" (เห็นห้องได้ไม่ได้แปลว่าต้องส่ง) และรอบส่งที่แก้ไข
 * แล้วจะแจ้งเตือนคนที่เกี่ยวข้องอัตโนมัติทันที. กดปิดแล้วไม่โผล่อีก แต่เปิดดูซ้ำ
 * ได้เสมอผ่านปุ่ม "?" ข้างหัวเรื่อง — ตั้งใจไม่ทำเป็นทัวร์สปอตไลต์แยกต่างหาก
 * (เคยพิจารณาไว้) เพราะจะพูดเรื่องเดียวกันซ้ำสองรอบ งงกว่าเดิม.
 */
function RoomSettingsIntroBanner({ viewingAsUserId }: { viewingAsUserId: string }) {
  const tx = useFeedUiTx();
  const seenBy = useRoomSettingsIntroStore((s) => s.seenBy);
  const markSeen = useRoomSettingsIntroStore((s) => s.markSeen);
  const [forceOpen, setForceOpen] = useState(false);
  const seen = !!seenBy[viewingAsUserId];
  const open = forceOpen || !seen;

  return (
    <div className="flex items-start justify-between gap-2">
      {!open && (
        <button
          type="button"
          onClick={() => setForceOpen(true)}
          aria-label={tx.raw("k344")}
          title={tx.raw("k345")}
          className="ml-auto flex h-6 w-6 items-center justify-center rounded-full border border-[var(--line)] text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] shrink-0"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
      )}
      {open && (
        <div className="w-full rounded-xl border border-[var(--brand-green)]/35 bg-gradient-to-b from-[var(--accent)] to-[var(--accent)]/60 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--ink)]">{tx.raw("k346")}</span>
            <button
              type="button"
              onClick={() => {
                markSeen(viewingAsUserId);
                setForceOpen(false);
              }}
              aria-label={tx.raw("k347")}
              className="text-[var(--ink-faint)] hover:text-[var(--ink)] shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <ol className="space-y-1.5">
            <li className="flex gap-1.5 text-[11px] leading-relaxed text-[var(--ink)]">
              <span className="font-semibold text-[var(--brand-green-dark)] shrink-0">1.</span>
              <span><b>{tx.raw("k348")}</b>{tx.raw("k349")}</span>
            </li>
            <li className="flex gap-1.5 text-[11px] leading-relaxed text-[var(--ink)]">
              <span className="font-semibold text-[var(--brand-green-dark)] shrink-0">2.</span>
              <span>
                <b>{tx.raw("k350")}</b>{tx.raw("k351")}{" "}
                <span className="inline-flex items-center gap-0.5 text-[var(--danger)] font-medium">
                  <TriangleAlert className="h-3 w-3 shrink-0" />{tx.raw("k352")}</span>{" "}{tx.raw("k353")}</span>
            </li>
            <li className="flex gap-1.5 text-[11px] leading-relaxed text-[var(--ink)]">
              <span className="font-semibold text-[var(--brand-green-dark)] shrink-0">3.</span>
              <span><b>{tx.raw("k354")}</b>{tx.raw("k355")}</span>
            </li>
            <li className="flex gap-1.5 text-[11px] leading-relaxed text-[var(--ink)]">
              <span className="font-semibold text-[var(--brand-green-dark)] shrink-0">4.</span>
              <span><b>{tx.raw("k356")}</b>{tx.raw("k357")}</span>
            </li>
          </ol>
          <p className="text-[11px] leading-relaxed text-[var(--ink-soft)]">{tx.raw("k358")}</p>
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={() => {
                markSeen(viewingAsUserId);
                setForceOpen(false);
              }}
            >{tx.raw("k359")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

const WD = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
function daysLabel(en: boolean, w?: number[], dayOfMonth?: number): string {
  if (dayOfMonth) return en ? `Day ${dayOfMonth} of the month` : `วันที่ ${dayOfMonth} ของเดือน`;
  if (!w || w.length === 0) return labelIn("ทุกวัน", en);
  return w.slice().sort((a, b) => a - b).map((d) => labelIn(WD[d]!, en)).join(" ");
}
function whoLabel(en: boolean, r: SubmissionRound, groups: { id: string; name: string }[]): string {
  const s = r.submitters;
  let base: string;
  if (s.mode === "everyone") base = labelIn("ทุกคนในห้อง", en);
  else if (s.mode === "groups") base = (en ? "Groups: " : "กลุ่ม: ") + (s.groupIds ?? []).map((id) => groups.find((g) => g.id === id)?.name ?? "?").join(", ");
  else if (s.mode === "departments") base = (en ? "Departments: " : "แผนก: ") + (s.departmentIds ?? []).map((id) => departments.find((d) => d.id === id)?.name ?? "?").join(", ");
  else base = (s.userIds?.length ?? 0) + (en ? " people" : " คน");
  const extra: string[] = [];
  if (s.addUserIds?.length) extra.push("+" + s.addUserIds.length);
  if (s.removeUserIds?.length) extra.push("\u2212" + s.removeUserIds.length);
  return base + (extra.length ? " (" + extra.join(" ") + ")" : "");
}

/** One room's settings — lives on the settings page (src/app/settings/page.tsx), with a room picker above it since it's per-topic, not company-wide (there, every change still saves instantly — `onUpdate` isn't passed). Also reused inside room-settings-sheet.tsx, which batches everything into its own draft/Save-Cancel bar instead — passes `onUpdate` so visibility/min-images/cutoff changes land in that draft rather than the store directly, and `hideHeading` drops this component's own duplicate "ตั้งค่าห้อง X" line there. Member management (RoomMembersDialog below) follows the same rule — instant here, staged into the sheet draft there (its button reads "ตกลง"). */
export function ReportTopicSettingsPanel({
  topic,
  hideHeading,
  onUpdate,
  liveVisibility,
  section,
}: {
  topic: ReportTopic;
  hideHeading?: boolean;
  /** หน้าต่างตั้งค่าห้องแบ่งแท็บ (10/11/2569) — "access" = ใครเห็นห้องอย่างเดียว · "rounds" = รอบส่ง+ปิดรับอย่างเดียว · ไม่ระบุ = ทั้งหมด (หน้า /settings) */
  section?: "access" | "rounds";
  onUpdate?: (patch: Partial<ReportTopic>) => void;
  /** Override for what "who can see this room" (mode buttons, department
   * picker, and the member section) reads — only needed when `topic` is a
   * batched draft (room-settings-sheet.tsx). Unset when `topic` is already
   * live (plain /settings usage), where `topic.visibility` is correct as-is. */
  liveVisibility?: ReportTopic["visibility"];
}) {
  const tx = useFeedUiTx();
  const updateTopicSettings = useReportFeedStore((s) => s.updateTopicSettings);
  const lockSettings = useReminderSettingsStore((s) => s.settings.submissionLock);
  const apply = onUpdate ?? ((patch: Partial<ReportTopic>) => updateTopicSettings(topic.id, patch));
  const submitterGroups = useReportFeedStore((s) => s.submitterGroups);
  const allTopics = useReportFeedStore((s) => s.topics);
  const [roundDialogOpen, setRoundDialogOpen] = useState(false);
  const [editingRound, setEditingRound] = useState<SubmissionRound | null>(null);
  // Which round's "คัดลอกไปห้องอื่น" popover is open, and which target rooms
  // are checked in it — keyed by round id so opening one round's popover
  // doesn't carry over a selection made in another's.
  const [copyRoundId, setCopyRoundId] = useState<string | null>(null);
  const [copyTargetIds, setCopyTargetIds] = useState<string[]>([]);
  // "Who can see this room" (mode, departments, members) always saves
  // straight to the store the instant you change it — same "own explicit
  // actions, not a form field to batch" reasoning the member dialog already
  // had (see its own comment below). It used to only be true for members:
  // changing the mode here went into room-settings-sheet.tsx's batched draft
  // instead, so picking a mode, then opening "จัดการสมาชิก" and saving there,
  // then closing the sheet without ever hitting *its* separate "บันทึก" threw
  // the mode change away while the member change (already saved) stuck —
  // confusing regardless of which order you did things in. Reading/writing
  // both through the same live value removes that trap entirely.
  const visibility = liveVisibility ?? topic.visibility;
  const mode = topicModeOf(visibility);
  const memberTopic = { ...topic, visibility };

  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const owner = isOwner(viewingAsUserId);
  const ownDeptId = getUser(viewingAsUserId)?.departmentId;

  const rounds = topic.submissionRounds ?? [];
  function saveRound(round: SubmissionRound) {
    const exists = rounds.some((r) => r.id === round.id);
    apply({ submissionRounds: exists ? rounds.map((r) => (r.id === round.id ? round : r)) : [...rounds, round] });
  }
  function removeRound(id: string) {
    apply({ submissionRounds: rounds.filter((r) => r.id !== id) });
  }

  // Rooms this same viewer can actually edit the settings of — same gate the
  // sidebar already uses to decide whether this whole dialog is reachable
  // for a room, so a department head only ever sees their own rooms as copy
  // targets, never a room they couldn't open this dialog for themselves.
  // ไม่รวมห้องที่เก็บเข้ากรุแล้ว (archived) — เห็นในเมนูจริงก็แค่จางๆ/พับไว้
  // ("เห็นห้องที่ไม่มีในแถบเมนูด้วย") คัดลอกรอบส่งเข้าห้องที่เลิกใช้แล้วไม่มี
  // ประโยชน์อะไร มีแต่จะงงว่าทำไมมีห้องโผล่มาที่หาไม่เจอในแถบข้าง
  //
  // canEditReportTopic เพียงอย่างเดียวไม่พอ — มันเช็คแค่ department-head match
  // บน departmentIds เท่านั้น ไม่ได้เช็ค userIds/managerOnly เหมือน
  // canSeeReportTopic ที่แถบข้าง (sidebar) ใช้กรอง `topics` ก่อนส่งลงมา ทำให้
  // ห้องที่ตั้ง visibility แบบเฉพาะบุคคล/ผู้จัดการเท่านั้น หลุดผ่าน canEditReportTopic
  // มาโผล่ในลิสต์นี้ได้ทั้งที่แถบข้างไม่โชว์เลย ("test ในหัวข้อหลัก แต่ทำไมหน้า
  // เว็ปไม่แสดง") — ต้องผ่านทั้งคู่ ให้ตรงกับสิ่งที่ผู้ใช้เห็นในแถบข้างจริงๆ
  //
  // ยังไม่พอจริงๆ — "test" ที่ยังโผล่ (แม้หลังแก้ข้อบน) ไม่ใช่ปัญหาสิทธิ์เลย แต่
  // เป็นหัวข้อหลักแบบ "ห้องใหม่แยกอิสระ" (isCategory: true) ที่ไม่มีห้องย่อยอยู่
  // ข้างใต้แล้ว — ตัวมันเองกดแชทไม่ได้ตั้งแต่ต้น ("หัวข้อหลักไว้จัดหมวดหมู่
  // เท่านั้น กดแชทเองไม่ได้") แถบข้างเลยซ่อนหัวข้อแบบนี้อัตโนมัติเมื่อไม่มีลูกให้
  // จัดหมวดแล้ว (ดู visibleTopics ใน report-feed/page.tsx) — คัดลอกรอบส่งไปที่
  // นี่ไม่มีทางทำได้จริงอยู่แล้ว ต้องกันออกจากลิสต์นี้ตรงๆ ไม่ใช่แค่พึ่งสิทธิ์มองเห็น
  const copyTargets = allTopics.filter(
    (t) =>
      t.id !== topic.id &&
      !t.archived &&
      !t.isCategory &&
      canSeeReportTopic(t.visibility, viewingAsUserId) &&
      canEditReportTopic(t.visibility, viewingAsUserId)
  );
  // จัดกลุ่มตามหัวข้อแม่ให้เห็นชัดว่าห้องไหนอยู่ตรงไหน ("แยกหมวดหมู่ให้ชัดเจน
  // หน่อย") แทนลิสต์แบนที่แค่ต่อชื่อห้องแม่ท้ายชื่อ — และตอบคำถาม "ทำไม test
  // ยังโชว์อยู่" ตรงๆ ในตัว UI เลย: ห้องที่มี parentId แต่หาห้องแม่ไม่เจอ (ห้อง
  // แม่ถูกลบไปแล้ว เหลือแต่ห้องลูกลอยอยู่) จะขึ้นกลุ่ม "ไม่มีหมวดหมู่" แยกออกมา
  // ชัดๆ แทนที่จะเงียบๆ ไม่บอกอะไรเหมือนเดิม
  const copyTargetGroups = (() => {
    const groups = new Map<string, { label: string; items: ReportTopic[] }>();
    for (const t of copyTargets) {
      const key = !t.parentId ? "" : t.parentId;
      const label = !t.parentId ? tx.raw("k360") : (allTopics.find((p) => p.id === t.parentId)?.name ?? tx.raw("k361"));
      if (!groups.has(key)) groups.set(key, { label, items: [] });
      groups.get(key)!.items.push(t);
    }
    return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, "th"));
  })();

  function toggleCopyTarget(id: string) {
    setCopyTargetIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  // Adds the round as a brand-new round (fresh id) in every picked room —
  // never overwrites/replaces whatever that room's own rounds already are,
  // so copying is always additive and the destination stays editable on its
  // own afterward (same "each room owns its own rounds after that" as
  // filling out the add-round form by hand would).
  function copyRoundToRooms(round: SubmissionRound, targetIds: string[]) {
    for (const id of targetIds) {
      const target = allTopics.find((t) => t.id === id);
      if (!target) continue;
      const targetRounds = target.submissionRounds ?? [];
      updateTopicSettings(id, { submissionRounds: [...targetRounds, { ...round, id: `round-${uuid()}` }] });
    }
    toast.success(tx("k362", { p0: String(round.label), p1: String(targetIds.length) }));
    setCopyRoundId(null);
    setCopyTargetIds([]);
  }

  // This room's own "ปิดรับ" time picker — reused both when the company-wide
  // toggle is off (every room always uses its own) and when it's on but this
  // room opted itself out via hardCutoffExemptFromGlobal.
  function ownHardCutoffEditor(indent = true) {
    const pad = indent ? "pl-4" : "";
    return topic.hardCutoffTime ? (
      <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", pad)}>
        <TimePickerField
          className="w-[104px] shrink-0"
          value={topic.hardCutoffTime}
          onChange={(time) => apply({ hardCutoffTime: time || undefined })}
          aria-label={tx.raw("k363")}
        />
        <span className="text-[11px] text-[var(--ink-soft)]">{tx.raw("k364")}</span>
      </div>
    ) : (
      <p className={cn("text-[11px] text-[var(--ink-faint)]", pad)}>{tx.raw("k365")}</p>
    );
  }

  return (
    <div className="space-y-4">
      {!hideHeading && (
        <div>
          <h2 className="text-base font-semibold">{tx.raw("k183")}{topic.name}&quot;</h2>
          <p className="text-sm text-[var(--ink-soft)] mt-0.5">{tx.raw("k366")}</p>
        </div>
      )}

      {!section && <RoomSettingsIntroBanner viewingAsUserId={viewingAsUserId} />}

      {/* ใครเห็นห้อง + ทำอะไรได้ + รายชื่อติ๊กเลือก — ตารางเดียว (room-access-panel.tsx · 10/11/2569) */}
      {section !== "rounds" && <RoomAccessPanel topic={memberTopic} apply={apply} staged={!!onUpdate} viewingAsUserId={viewingAsUserId} hideTitle={section === "access"} />}

        {section !== "access" && (
        <div className="space-y-2">
          <div>
            <Label className="text-sm font-semibold text-[var(--ink)]">{tx.raw("k367")}</Label>
            <p className="text-[11.5px] text-[var(--ink-soft)]">{tx.raw("k368")}</p>
          </div>

          {rounds.length === 0 && (
            <p className="rounded-lg border border-dashed border-[var(--line)] px-3 py-3 text-center text-[12px] text-[var(--ink-soft)]" data-testid="no-rounds">{tx.raw("k369")}</p>
          )}

          {rounds.length > 0 && (
            <div className="space-y-1.5">
              {rounds.map((r) => (
                <div key={r.id} className="rounded-lg border border-[var(--line)] p-2 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{r.label}</span>
                    <span className="flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[11px] font-medium text-[var(--brand-green-dark)]">
                      <Clock className="h-3 w-3" />{tx.raw("k370")}{r.time}
                    </span>
                    <span className="rounded-full bg-[var(--bg-soft)] px-2 py-0.5 text-[11px] text-[var(--ink-soft)]">{daysLabel(tx.en, r.weekdays, r.dayOfMonth)}</span>
                    <div className="ml-auto flex items-center gap-1">
                      {copyTargets.length > 0 && (
                        <Popover
                          open={copyRoundId === r.id}
                          onOpenChange={(open) => {
                            setCopyRoundId(open ? r.id : null);
                            if (open) setCopyTargetIds([]);
                          }}
                        >
                          <PopoverTrigger
                            render={
                              <Button variant="ghost" size="icon" aria-label={tx("k371", { p0: String(r.label) })} title={tx.raw("k372")}>
                                <ClipboardCopy className="h-3.5 w-3.5 text-[var(--brand-green-dark)]" />
                              </Button>
                            }
                          />
                          <PopoverContent align="end" className="w-64 p-2.5">
                            <p className="text-xs font-semibold">{tx.raw("k373")}</p>
                            <p className="mt-0.5 text-[11px] text-[var(--ink-soft)]">{tx.raw("k374")}</p>
                            <div className="mt-2 max-h-52 space-y-2 overflow-y-auto">
                              {copyTargetGroups.map((g) => (
                                <div key={g.label}>
                                  <p className="px-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-faint)]">{g.label}</p>
                                  <div className="space-y-0.5">
                                    {g.items.map((t) => {
                                      const checked = copyTargetIds.includes(t.id);
                                      return (
                                        <label
                                          key={t.id}
                                          className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[12.5px] hover:bg-[var(--bg-soft)] cursor-pointer"
                                        >
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => toggleCopyTarget(t.id)}
                                            className="h-3.5 w-3.5 accent-[var(--brand-green)]"
                                          />
                                          <span className="truncate">{t.name}</span>
                                        </label>
                                      );
                                    })}
                                  </div>
                                </div>
                              ))}
                            </div>
                            <div className="mt-2.5 flex gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                className="flex-1"
                                onClick={() => {
                                  setCopyRoundId(null);
                                  setCopyTargetIds([]);
                                }}
                              >{tx.raw("k139")}</Button>
                              <Button
                                size="sm"
                                className="flex-1"
                                disabled={copyTargetIds.length === 0}
                                onClick={() => copyRoundToRooms(r, copyTargetIds)}
                              >{tx.raw("k375")}{copyTargetIds.length > 0 ? ` (${copyTargetIds.length})` : ""}
                              </Button>
                            </div>
                          </PopoverContent>
                        </Popover>
                      )}
                      <Button variant="ghost" size="icon" onClick={() => { setEditingRound(r); setRoundDialogOpen(true); }} aria-label={tx("k376", { p0: String(r.label) })}>
                        <Pencil className="h-3.5 w-3.5 text-[var(--ink-soft)]" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => removeRound(r.id)} aria-label={tx("k377", { p0: String(r.label) })}>
                        <Trash2 className="h-4 w-4 text-[var(--ink-soft)]" />
                      </Button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--ink-soft)]">
                    <Users className="h-3 w-3 shrink-0" />
                    <span className="truncate">{whoLabel(tx.en, r, submitterGroups)}</span>
                    {(r.minImages ?? 0) > 0 && <span className="shrink-0">{tx.raw("k378")}{r.minImages ?? 0}</span>}
                    {(r.requiredTopics?.length ?? 0) > 0 && <span className="shrink-0">{tx.raw("k379")}{r.requiredTopics!.length}{tx.raw("k380")}{r.requireStatusColor !== false ? tx.raw("k381") : ""}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}

          <Button variant="outline" size="sm" className="w-full" onClick={() => { setEditingRound(null); setRoundDialogOpen(true); }}>
            <Plus className="mr-1 h-3.5 w-3.5" />{tx.raw("k296")}</Button>

          {rounds.length > 0 && (() => {
            const ids = resolvedSubmittersOfTopic(memberTopic, submitterGroups);
            const names = ids.map((id) => allUsers.find((u) => u.id === id)?.name ?? "?");
            return (
              <div className="rounded-lg bg-[var(--bg-soft)] p-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <UserCheck className="h-3.5 w-3.5 text-[var(--tone-ok)]" />{tx.raw("k382")}{ids.length}{tx.raw("k25")}</div>
                {names.length > 0 && <p className="mt-1 text-[11px] text-[var(--ink-soft)]">{names.slice(0, 12).join(", ")}{names.length > 12 ? ` +${names.length - 12}` : ""}</p>}
                <p className="mt-1 flex items-center gap-1 text-[11px] text-[var(--ink-soft)]"><Check className="h-3 w-3 text-[var(--tone-ok)]" />{tx.raw("k383")}</p>
              </div>
            );
          })()}

          {/* ปิดรับรายงาน — separate from the rounds above (those only badge
              "สาย"); this is the one thing that actually disables the
              composer's submit button once passed. Read-only + a link to
              the company-wide setting when that's on, since it overrides
              whatever's picked here. */}
          <div className="rounded-lg border border-[var(--line)] p-2.5 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Label className="flex items-center gap-1 text-xs text-[var(--ink-soft)]">
                  <Lock className="h-3 w-3 shrink-0" />{tx.raw("k384")}</Label>
                {lockSettings.useGlobalCutoff && (
                  <p className="mt-1 text-[11px] text-[var(--ink-soft)]">{tx.raw("k385")}<b className="text-[var(--ink)]">{lockSettings.time}{tx.raw("k386")}</b>{tx.raw("k387")}</p>
                )}
              </div>
              {!lockSettings.useGlobalCutoff && (
                <Switch
                  className="shrink-0"
                  checked={!!topic.hardCutoffTime}
                  onCheckedChange={(v) => apply({ hardCutoffTime: v ? (topic.hardCutoffTime || lockSettings.time) : undefined })}
                />
              )}
            </div>

            {lockSettings.useGlobalCutoff ? (
              <div className="space-y-1.5 pl-4">
                <label className="flex items-center gap-2 text-[11px] text-[var(--ink-soft)] cursor-pointer">
                  <Switch
                    className="shrink-0"
                    checked={!!topic.hardCutoffExemptFromGlobal}
                    onCheckedChange={(v) =>
                      apply({ hardCutoffExemptFromGlobal: v, hardCutoffTime: v ? (topic.hardCutoffTime || lockSettings.time) : topic.hardCutoffTime })
                    }
                  />{tx.raw("k388")}</label>
                {topic.hardCutoffExemptFromGlobal && ownHardCutoffEditor(false)}
              </div>
            ) : (
              ownHardCutoffEditor()
            )}
          </div>
        </div>
        )}

        <SubmissionRoundDialog
          // key forces a remount whenever which round is being edited
          // changes (including switching to/from "add new") — its form
          // fields are plain useState seeded from `initial` once on mount,
          // so without this, opening it for a different round (or a second
          // "add" after editing one) kept showing whatever was left over
          // from the previous open instead of that round's real values.
          key={editingRound?.id ?? "new"}
          open={roundDialogOpen}
          onOpenChange={setRoundDialogOpen}
          initial={editingRound}
          onSave={saveRound}
          topicVisibility={visibility}
        />
      </div>
  );
}
