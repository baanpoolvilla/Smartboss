"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { DatePickerField } from "@/modules/report_task/components/shared/date-picker-field";
import { departmentIdsOf, isOwner, users } from "@/modules/report_task/lib/directory";
import { dayToIso, shiftDays, templateDate, templateEnd, templateStartFromEnd } from "@/modules/report_task/lib/project-schedule";
import { uuid } from "@/modules/report_task/lib/uuid";
import { cn } from "@/modules/report_task/lib/utils";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useProjectStore } from "@/modules/report_task/store/project-store";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import type { Project, ProjectMilestone, ProjectTemplate, Task } from "@/modules/report_task/types";
import { TemplateEditor } from "./project-templates-page";
import { guessPersonForRole } from "./project-roles";
import { defaultMemberRole, fmtDay, notifyAddedToProject, openProjectRoom, todayBkk, useCompanyHolidays } from "./project-ui";
import { useProjectGroupStore } from "@/modules/report_task/store/project-group-store";
import { DEFAULT_GROUP_ICON, canSeeGroup, ensureGroupRoom } from "@/modules/report_task/lib/project-groups";
import { useCeoTitle } from "@/lib/ceo-title-client";
import { ceoText } from "@/lib/ceo-title-shared";

/**
 * สร้างโปรเจกต์ — เริ่มเปล่า หรือจากแม่แบบ (ช่วงงาน + งาน + จุดสำคัญ + งานที่ต้องรอ + คำอธิบาย/เช็คลิสต์)
 * แม่แบบแบบ "นับถอยหลังจากวันเสร็จ" ใส่แค่วันเสร็จ ระบบคำนวณวันเริ่มให้ · วันเริ่มผ่านไปแล้ว = เตือน "เวลาไม่พอ"
 */
export function CreateProjectDialog({ onClose, onCreated, defaultGroupId }: { onClose: () => void; onCreated: (id: string) => void; defaultGroupId?: string }) {
  const me = useIdentityStore((s) => s.viewingAsUserId);
  // หัวข้อที่โปรเจกต์นี้จะอยู่ (ผู้ใช้ 30/11/2569) — กด "+ โปรเจกต์" จากหน้าหัวข้อ = เลือกหัวข้อนั้นไว้ให้แล้ว
  const allGroups = useProjectGroupStore((s) => s.groups);
  const allProjects = useProjectStore((s) => s.projects);
  const allTasks = useTaskStore((s) => s.tasks);
  const groups = useMemo(() => allGroups.filter((g) => g.id === defaultGroupId || canSeeGroup(g, me, allProjects, allTasks)), [allGroups, defaultGroupId, me, allProjects, allTasks]);
  const [groupId, setGroupId] = useState(defaultGroupId ?? "");
  const rawTemplates = useProjectStore((s) => s.templates);
  // ชื่องานในแม่แบบที่มีคำว่า CEO (เช่นแม่แบบสำเร็จรูป "CEO อนุมัติสื่อ") แสดงตามชื่อเรียกของบริษัท (CEO/Boss)
  const ceoWord = useCeoTitle();
  const templates = useMemo(
    () => rawTemplates.map((t) => ({ ...t, items: t.items.map((i) => ({ ...i, name: ceoText(i.name, ceoWord) })) })),
    [rawTemplates, ceoWord],
  );
  const addProject = useProjectStore((s) => s.addProject);
  const upsertTemplate = useProjectStore((s) => s.upsertTemplate);
  const addTask = useTaskStore((s) => s.addTask);
  const holidays = useCompanyHolidays();
  const today = todayBkk();

  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [start, setStart] = useState(today);
  const [endPicked, setEndPicked] = useState(shiftDays(today, 30));
  // วันเสร็จเป้าหมาย "ตามแม่แบบ" จนกว่าจะเลือกเอง — เดิมตั้ง +30 วันตายตัว แม่แบบที่ยาวกว่าเลยขึ้นเตือน "เกินวันเสร็จ" ทั้งที่ยังไม่ได้แตะอะไร
  const [endTouched, setEndTouched] = useState(false);
  const [ownerId, setOwnerId] = useState(me);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [tplId, setTplId] = useState<string>(templates[0]?.id ?? "");
  const tpl0 = templates.find((t) => t.id === tplId);
  // สำเนาแม่แบบที่ปรับเฉพาะโปรเจกต์นี้ (ตัด/เพิ่มงาน เลื่อนวัน ยืดหด เปลี่ยนงานที่ต้องรอ) — ต้นฉบับไม่เปลี่ยน
  const [draft, setDraft] = useState<ProjectTemplate | null>(null);
  const [editing, setEditing] = useState(false);
  const tpl = draft && draft.id === tplId ? draft : tpl0;
  const tweaked = !!draft && draft.id === tplId;
  const roles = useMemo(() => [...new Set((tpl?.items ?? []).filter((i) => !i.milestone).map((i) => i.role || "ทีมงาน"))], [tpl]);
  const [roleMap, setRoleMap] = useState<Record<string, string>>({});
  // เดาคนจากตำแหน่ง/แผนก — เดาไม่ได้ใส่เจ้าของโปรเจกต์ (ปกติ = คนสร้างเอง) ไว้ก่อน เปลี่ยนได้
  const guessed = (role: string) => guessPersonForRole(role, "");
  const personFor = (role: string) => roleMap[role] ?? (guessed(role) || ownerId);
  const creating = useRef(false);

  const tplEnd = tpl && tpl.anchor === "start" && tpl.items.length ? templateDate(tpl, start, Math.max(...tpl.items.map(templateEnd)), holidays) : null;
  const end = !endTouched && tplEnd ? tplEnd : endPicked;
  const setEnd = (v: string) => { setEndTouched(true); setEndPicked(v); };
  // แม่แบบนับถอยหลัง: วันเริ่มคำนวณจากวันเสร็จ
  const effStart = tpl?.anchor === "end" ? templateStartFromEnd(tpl, end, holidays) : start;
  const effEnd = tpl ? templateDate(tpl, effStart, tpl.items.length ? Math.max(...tpl.items.map(templateEnd)) : 0, holidays) : end;
  const tooLate = tpl?.anchor === "end" && effStart < today;
  // ตรวจก่อนสร้าง: งานที่กำหนดส่งก่อนวันนี้ (สร้างปุ๊บเลยกำหนด โดนหักคะแนนทันที) · จบเกินวันเสร็จเป้าหมาย
  const pastDue = (tpl?.items ?? []).filter((i) => !i.milestone && templateDate(tpl!, effStart, templateEnd(i), holidays) < today);
  const overEnd = !!tpl && tpl.anchor === "start" && effEnd > end;
  const blocked = !name.trim() ? "ใส่ชื่อโปรเจกต์ก่อน"
    : pastDue.length ? `มี ${pastDue.length} งานกำหนดส่งก่อนวันนี้ (${pastDue.slice(0, 3).map((i) => i.name).join(", ")}${pastDue.length > 3 ? " …" : ""}) — ${tpl?.anchor === "end" ? "เลื่อนวันเสร็จออกไป" : "เลื่อนวันเริ่มเป็นวันนี้หรือหลังจากนี้"}`
    : "";

  function create() {
    if (blocked) { toast.error(blocked); return; }
    if (creating.current) return; // กันกดสองครั้งแล้วได้โปรเจกต์ซ้ำ
    creating.current = true;
    const now = new Date().toISOString();
    const pid = `proj-${uuid()}`;
    const secId = new Map<string, string>();
    const sections = tpl ? tpl.sections.map((s) => { const id = `psec-${uuid()}`; secId.set(s.key, id); return { id, name: s.name }; }) : [{ id: `psec-${uuid()}`, name: "งานทั้งหมด" }];
    const itemId = new Map<string, string>();
    for (const it of tpl?.items ?? []) itemId.set(it.key, it.milestone ? `pms-${uuid()}` : `task-${uuid()}`);
    const milestones: ProjectMilestone[] = [];
    const newTasks: Task[] = [];
    for (const it of tpl?.items ?? []) {
      const s = templateDate(tpl!, effStart, it.off, holidays);
      const e = templateDate(tpl!, effStart, templateEnd(it), holidays);
      const deps = it.dependsOn.map((k) => itemId.get(k)).filter((x): x is string => !!x);
      // วิธีรอจากแม่แบบ (key → id จริง) · ไม่มี = เริ่มหลังเสร็จ เหมือนเดิม
      const depRules = Object.fromEntries(
        Object.entries(it.depRules ?? {}).flatMap(([k, r]) => { const id = itemId.get(k); return id && it.dependsOn.includes(k) && (r.type || r.lag) ? [[id, { ...r }]] : []; })
      );
      const rules = Object.keys(depRules).length ? { depRules } : {};
      const sectionId = secId.get(it.sectionKey) ?? sections[0]!.id;
      if (it.milestone) { milestones.push({ id: itemId.get(it.key)!, name: it.name, date: s, sectionId, dependsOn: deps, ...rules }); continue; }
      const who = personFor(it.role || "ทีมงาน");
      newTasks.push({
        id: itemId.get(it.key)!,
        title: it.name,
        description: it.description,
        status: "todo",
        priority: "medium",
        taskMode: "individual",
        assigneeIds: [who],
        assignedById: me,
        // งานจากแม่แบบที่ตกเป็นของคนสร้างเอง = งานปกติ ไม่ใช่ส่วนตัว (ผู้ใช้ 14/12/2569)
        ...(who === me ? { selfWork: true } : {}),
        departmentIds: departmentIdsOf([who]),
        startDate: dayToIso(s),
        dueDate: dayToIso(e),
        originalDueDate: dayToIso(e),
        attachments: [],
        comments: [],
        revisions: [],
        reactions: [],
        checklist: it.checklist.map((text) => ({ id: `task-chk-${uuid()}`, text, done: false, ownerId: who })),
        completedAssigneeIds: [],
        showChecklistOnCard: false,
        project: { projectId: pid, sectionId, dependsOn: deps, ...rules },
        createdAt: now,
        updatedAt: now,
      });
    }
    const members = [...new Set([...memberIds, ...newTasks.flatMap((t) => t.assigneeIds)])].filter((id) => id !== ownerId).map((userId) => ({ userId, role: defaultMemberRole(userId) }));
    // ทุกคนสร้างโปรเจกต์ได้ (13/11/2569) — คนสร้างที่ไม่ใช่ CEO และไม่ได้เป็นผู้ดูแล ต้องยังเห็น/แก้โปรเจกต์ที่ตัวเองสร้างได้
    if (me !== ownerId && !isOwner(me)) {
      const mine = members.find((m) => m.userId === me);
      if (mine) mine.role = "editor"; else members.push({ userId: me, role: "editor" });
    }
    const project: Project = {
      id: pid, name: name.trim(), description: desc.trim(), ownerId, members,
      startDate: effStart, endDate: tpl ? (effEnd > end && tpl.anchor === "start" ? effEnd : end) : end,
      sections, milestones, updates: [], shiftMode: "ask", createdBy: me, createdAt: now, updatedAt: now,
      ...(groupId && groups.some((g) => g.id === groupId) ? { groupId } : {}),
    };
    addProject(project);
    // งานชุดแรกแจ้งแบบเงียบ — เด้งแค่ "เพิ่มคุณเข้าโปรเจกต์ · ได้ N งาน" + สรุปในห้องแชท (ผู้ใช้ 13/11/2569 แจ้งเตือนเยอะไป)
    newTasks.forEach((t) => addTask(t, { quiet: true }));
    notifyAddedToProject(project, [ownerId, ...members.map((m) => m.userId)], me, (id) => newTasks.filter((t) => t.assigneeIds.includes(id)).length);
    // ห้องแชทของโปรเจกต์ + ข้อความเดียวสรุปงานทั้งหมด (ผู้ใช้ 13/11/2569) — ทำเบื้องหลังทันที (ใช้ข้อมูลในเครื่อง ไม่ต้องรองานบันทึก)
    const cardTasks = [...newTasks].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    void openProjectRoom(project, [ownerId, ...members.map((m) => m.userId)], me, cardTasks);
    // อยู่ในหัวข้อ → สมาชิกโปรเจกต์เข้าห้องรวมของหัวข้อด้วย (ยังไม่มีห้องรวม = สร้างให้)
    if (project.groupId) void ensureGroupRoom(project.groupId, me);
    // นับการใช้ที่แม่แบบต้นฉบับ (ไม่เอาสำเนาที่ปรับไปทับต้นฉบับ)
    if (tpl0) upsertTemplate({ ...tpl0, usedCount: tpl0.usedCount + 1 });
    toast.success(`สร้างโปรเจกต์แล้ว${newTasks.length ? ` · สร้างงาน ${newTasks.length} งานในโปรเจกต์นี้แล้ว` : ""}`);
    onClose();
    onCreated(pid);
  }

  const field = "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-base sm:text-sm text-[var(--ink)]";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 sm:items-center sm:p-4" onClick={onClose}>
      <div className="grid max-h-[92dvh] w-full gap-4 overflow-y-auto rounded-t-2xl bg-[var(--bg)] p-4 shadow-2xl sm:max-w-3xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="สร้างโปรเจกต์">
        <div className="flex items-center"><b className="text-base">สร้างโปรเจกต์</b><button type="button" className="ml-auto px-2" onClick={onClose} aria-label="ปิด">✕</button></div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="grid content-start gap-3">
            {groups.length > 0 && (
              <label className="grid gap-1 text-xs text-[var(--ink-soft)]">อยู่ในหัวข้อ
                <select id="create-project-group" className={field} value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                  <option value="">— ไม่อยู่ในหัวข้อไหน —</option>
                  {groups.map((g) => <option key={g.id} value={g.id}>{g.icon || DEFAULT_GROUP_ICON} {g.name}</option>)}
                </select>
              </label>
            )}
            <label className="grid gap-1 text-xs text-[var(--ink-soft)]">ชื่อโปรเจกต์<input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="เช่น รีโนเวทบ้าน HS3 ก่อนไฮซีซั่น" autoFocus /></label>
            <label className="grid gap-1 text-xs text-[var(--ink-soft)]">เป้าหมาย / ขอบเขต<textarea className={field} rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-xs text-[var(--ink-soft)]">วันเริ่ม
                {tpl?.anchor === "end" ? (
                  <span className={cn(field, "text-[var(--ink)]")}>{fmtDay(effStart, true)} <span className="text-[var(--ink-soft)]">(คำนวณจากวันเสร็จ)</span></span>
                ) : (
                  <DatePickerField className="text-[var(--ink)]" value={effStart} minDate={tpl?.items.length ? today : undefined} onChange={(v) => v && setStart(v)} />
                )}
              </label>
              <label className="grid gap-1 text-xs text-[var(--ink-soft)]">วันเสร็จเป้าหมาย<DatePickerField className="text-[var(--ink)]" value={end} minDate={effStart} onChange={(v) => v && setEnd(v)} /></label>
            </div>
            {tpl?.anchor === "end" && (
              <p className={cn("m-0 text-xs", tooLate ? "font-bold text-red-600" : "text-[var(--brand-green-dark)]")}>
                {tooLate ? `⚠ เวลาไม่พอ — แม่แบบนี้ต้องเริ่ม ${fmtDay(effStart)} (ผ่านมาแล้ว ${Math.round((Date.parse(today) - Date.parse(effStart)) / 864e5)} วัน) · เลื่อนวันเสร็จ หรือตัดงานบางอย่างออกทีหลัง` : `แม่แบบนี้นับถอยหลังจากวันเสร็จ → ต้องเริ่ม ${fmtDay(effStart, true)}`}
              </p>
            )}
            {overEnd && (
              <p className="m-0 text-xs font-semibold text-amber-700 dark:text-amber-300">
                ⚠ งานในแม่แบบต้องใช้เวลาถึง {fmtDay(effEnd, true)} แต่ตั้งวันเสร็จไว้ {fmtDay(end, true)} (ช้ากว่า {Math.round((Date.parse(effEnd) - Date.parse(end)) / 864e5)} วัน) · กดสร้างเลยได้ ระบบจะเลื่อนวันเสร็จเป็น {fmtDay(effEnd, true)} ให้ หรือเลือกวันเริ่มให้เร็วขึ้น
              </p>
            )}
            <label className="grid gap-1 text-xs text-[var(--ink-soft)]">ผู้ดูแลโปรเจกต์ (คุมแผน เลื่อนกำหนดส่งได้)
              <select className={field} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
            </label>
            <div className="grid gap-1 text-xs text-[var(--ink-soft)]">สมาชิก (นอกจากคนที่ได้งานจากแม่แบบ ซึ่งเข้าให้อัตโนมัติ)
              <div className="flex flex-wrap gap-1.5">
                {memberIds.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] px-2 py-0.5 text-xs text-[var(--ink)]">
                    {users.find((u) => u.id === id)?.name}<button type="button" aria-label="เอาออก" onClick={() => setMemberIds(memberIds.filter((x) => x !== id))}>✕</button>
                  </span>
                ))}
              </div>
              <select className={field} value="" onChange={(e) => e.target.value && setMemberIds([...memberIds, e.target.value])}>
                <option value="">+ เพิ่มสมาชิก</option>
                {users.filter((u) => u.id !== ownerId && !memberIds.includes(u.id)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
          </div>
          <div className="grid content-start gap-3">
            <div className="grid gap-1.5">
              <span className="text-xs text-[var(--ink-soft)]">เริ่มจากแม่แบบ</span>
              {[{ id: "", name: "เปล่า", sub: "เริ่มจากศูนย์" }, ...templates.map((t) => ({ id: t.id, name: t.name, sub: `${t.sections.map((s) => s.name).join(" → ")} · ${t.items.filter((i) => i.milestone).length} จุดสำคัญ${t.anchor === "end" ? " · นับถอยหลังจากวันเสร็จ" : ""}` }))].map((o) => (
                <label key={o.id || "blank"} className={cn("flex cursor-pointer gap-2.5 rounded-xl border p-2.5", tplId === o.id ? "border-[var(--brand-green)] bg-[var(--accent)]" : "border-[var(--line)]")}>
                  <input type="radio" name="proj-tpl" checked={tplId === o.id} onChange={() => { setTplId(o.id); setDraft(null); }} className="mt-1 accent-[var(--brand-green)]" />
                  <span><b className="block text-[13.5px]">{o.name}</b><span className="text-xs text-[var(--ink-soft)]">{o.sub}</span></span>
                </label>
              ))}
            </div>
            {tpl && (
              <div className={cn("flex flex-wrap items-center gap-2 rounded-xl border p-2.5", tweaked ? "border-[var(--brand-green)] bg-[var(--accent)]" : "border-dashed border-[var(--line)]")}>
                <span className="min-w-0 flex-1 text-xs text-[var(--ink-soft)]">
                  {tweaked ? <><b className="text-[var(--brand-green-dark)]">ปรับแล้วสำหรับโปรเจกต์นี้</b> · {tpl.items.filter((i) => !i.milestone).length} งาน · แม่แบบต้นฉบับไม่เปลี่ยน</> : "อยากเลื่อนวัน ตัด/เพิ่มงาน หรือเปลี่ยนลำดับงาน เฉพาะโปรเจกต์นี้?"}
                </span>
                <button type="button" className="rounded-lg bg-[var(--brand-green)] px-3 py-1.5 text-xs font-semibold text-white"
                  onClick={() => { if (!tweaked && tpl0) setDraft(structuredClone(tpl0)); setEditing(true); }}>
                  ✏️ {tweaked ? "แก้ต่อ" : "ปรับงานก่อนสร้าง"}
                </button>
                {tweaked && <button type="button" className="rounded-lg px-2 py-1.5 text-xs text-[var(--ink-soft)] hover:underline" onClick={() => setDraft(null)}>กลับเป็นแม่แบบเดิม</button>}
              </div>
            )}
            {tpl && roles.length > 0 && (
              <div className="grid gap-1.5">
                <span className="text-xs text-[var(--ink-soft)]">ใครทำตำแหน่งไหน</span>
                {roles.map((r) => (
                  <div key={r} className="flex items-center gap-2">
                    <span className="w-28 shrink-0 text-xs">{r}</span>
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <select className={field} value={personFor(r)} onChange={(e) => setRoleMap({ ...roleMap, [r]: e.target.value })} aria-label={`คนทำตำแหน่ง ${r}`}>
                        {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                      {!roleMap[r] && !guessed(r) && <span className="text-[11px] text-[var(--ink-soft)]">ไม่เจอคนตำแหน่งนี้ ใส่เป็นผู้ดูแลโปรเจกต์ไว้ก่อน</span>}
                    </span>
                  </div>
                ))}
                <span className="text-xs text-[var(--ink-soft)]">จะสร้างงาน {tpl.items.filter((i) => !i.milestone).length} งาน + {tpl.items.filter((i) => i.milestone).length} จุดสำคัญ · จบประมาณ {fmtDay(effEnd, true)}</span>
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
          {blocked && <span className="mr-auto text-xs text-red-600">{blocked}</span>}
          <button type="button" className="rounded-lg border border-[var(--line)] px-4 py-1.5 text-sm" onClick={onClose}>ยกเลิก</button>
          <button type="button" className="rounded-lg bg-[var(--brand-green)] px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50" disabled={!!blocked} onClick={create}>สร้างโปรเจกต์</button>
        </div>
      </div>
      {editing && draft && (
        // หน้าต่างแก้งานของแม่แบบสำหรับโปรเจกต์นี้ — ซ้อนบนหน้าสร้างโปรเจกต์
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={(e) => { e.stopPropagation(); setEditing(false); }}>
          <div className="grid max-h-[94dvh] w-full grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-t-2xl bg-[var(--bg)] shadow-2xl sm:max-w-5xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="ปรับงานสำหรับโปรเจกต์นี้">
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] px-4 py-3">
              <b className="text-base">ปรับงานสำหรับโปรเจกต์นี้</b>
              <span className="text-xs text-[var(--ink-soft)]">จาก &quot;{tpl0?.name}&quot; · แก้ตรงนี้ไม่เปลี่ยนแม่แบบต้นฉบับ</span>
              <button type="button" className="ml-auto px-2" onClick={() => setEditing(false)} aria-label="ปิด">✕</button>
            </div>
            <div className="overflow-y-auto">
              <TemplateEditor t={draft} canEdit onChange={setDraft} forProject={{ start, end }} />
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-4 py-3">
              <button type="button" className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-sm"
                onClick={() => {
                  const copy: ProjectTemplate = { ...structuredClone(draft), id: `tpl-${uuid()}`, name: `${name.trim() || tpl0?.name || "แม่แบบ"} (แม่แบบ)`, usedCount: 0, createdBy: me, updatedAt: new Date().toISOString() };
                  upsertTemplate(copy);
                  toast.success(`บันทึกเป็นแม่แบบใหม่ "${copy.name}" แล้ว · แม่แบบเดิมยังอยู่`);
                }}>
                บันทึกเป็นแม่แบบใหม่ด้วย
              </button>
              <button type="button" className="rounded-lg px-3 py-1.5 text-sm text-[var(--ink-soft)] hover:underline" onClick={() => { setDraft(null); setEditing(false); }}>ยกเลิกการปรับ</button>
              <button type="button" className="ml-auto rounded-lg bg-[var(--brand-green)] px-4 py-1.5 text-sm font-semibold text-white" onClick={() => setEditing(false)}>ใช้แบบที่ปรับ</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
