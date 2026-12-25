"use client";

import { labelNow } from "@/lib/area-tx/core";
import { toast } from "sonner";

import { addChannelMembers, createGroupChannel, deleteChannel, sendMessage, updateChannel } from "@/modules/chat/lib/api";
import { getUser, isOwner } from "@/modules/report_task/lib/directory";
import { canSeeProject } from "@/modules/report_task/lib/project-access";
import { uuid } from "@/modules/report_task/lib/uuid";
import { useProjectGroupStore } from "@/modules/report_task/store/project-group-store";
import { useProjectStore } from "@/modules/report_task/store/project-store";
import type { Project, ProjectGroup, Task } from "@/modules/report_task/types";

/*
 * หัวข้อของโปรเจกต์ (ผู้ใช้ 30/11/2569): หัวข้อ "Baanpoolvilla.com" › โปรเจกต์ "TOR Acceptance" › งาน
 *  - โปรเจกต์ชี้หัวข้อด้วย project.groupId · ไม่มี = "ยังไม่ได้จัดเข้าหัวข้อ" (โปรเจกต์เดิมทั้งหมด ไม่มีอะไรหาย)
 *  - แชท: ห้องรวมของหัวข้อ (group.chatChannelId) + ห้องเดิมของแต่ละโปรเจกต์ — รายการแชทรวมเป็นแถวเดียว
 *  - ลบหัวข้อ = โปรเจกต์ข้างในกลับไป "ยังไม่ได้จัดเข้าหัวข้อ" · ห้องรวมเก็บเข้าคลัง (กู้ได้) · ห้องโปรเจกต์ไม่โดนอะไร
 */

export const DEFAULT_GROUP_ICON = "📁";

/** จัดการหัวข้อได้ (เปลี่ยนชื่อ/ลบ) — คนสร้างหัวข้อ หรือเจ้าของบริษัท */
export function canManageGroup(g: ProjectGroup, me: string): boolean {
  return g.ownerId === me || isOwner(me);
}

/** เห็นหัวข้อนี้ — เป็นคนสร้าง หรือเห็นโปรเจกต์ข้างในอย่างน้อย 1 อัน */
export function canSeeGroup(g: ProjectGroup, me: string, projects: Project[], tasks: Task[]): boolean {
  if (g.ownerId === me || isOwner(me)) return true;
  return projects.some((p) => p.groupId === g.id && canSeeProject(p, me, tasks));
}

/** สมาชิกห้องรวมของหัวข้อ = เจ้าของหัวข้อ + เจ้าของ/สมาชิกของทุกโปรเจกต์ในหัวข้อ */
export function groupMemberIds(groupId: string): string[] {
  const g = useProjectGroupStore.getState().groups.find((x) => x.id === groupId);
  const ids = new Set<string>(g ? [g.ownerId] : []);
  for (const p of useProjectStore.getState().projects) {
    if (p.groupId !== groupId) continue;
    ids.add(p.ownerId);
    for (const m of p.members) ids.add(m.userId);
  }
  return [...ids].filter((id) => !!id && !!getUser(id));
}

/**
 * ให้หัวข้อมีห้องรวม และทุกคนในหัวข้ออยู่ในห้อง — ยังไม่มีห้อง: สร้างเมื่อมีคนอื่นนอกจากเราอย่างน้อย 1 คน
 * (แชทกลุ่มต้องมี 2 คนขึ้นไป) · มีห้องแล้ว: ดึงคนที่ยังไม่อยู่เข้าห้อง (เซิร์ฟเวอร์ข้ามคนที่อยู่แล้วเอง)
 * พลาด = แค่บอก ไม่ย้อนการสร้างหัวข้อ/ย้ายโปรเจกต์
 */
export async function ensureGroupRoom(groupId: string, actorId: string): Promise<void> {
  const g = useProjectGroupStore.getState().groups.find((x) => x.id === groupId);
  if (!g) return;
  const members = groupMemberIds(groupId);
  try {
    if (g.chatChannelId) {
      const others = members.filter((id) => id !== actorId);
      if (others.length) await addChannelMembers(g.chatChannelId, others);
      return;
    }
    const others = members.filter((id) => id !== actorId);
    if (!others.length) return;
    const { channelId } = await createGroupChannel(`${g.icon || DEFAULT_GROUP_ICON} ${g.name}`, others, { quietAdd: true });
    useProjectGroupStore.getState().updateGroup(groupId, { chatChannelId: channelId });
    await sendMessage(channelId, {
      clientId: `group-open-${groupId}`,
      body: `ห้องรวมของหัวข้อ "${g.name}" · คุยเรื่องรวมของหัวข้อได้ที่นี่ เรื่องเฉพาะโปรเจกต์ไปคุยในห้องของโปรเจกต์นั้น (เลือกห้องได้ใต้ชื่อหัวข้อ)`,
    }).catch(() => {});
  } catch {
    toast.error(labelNow("ห้องรวมของหัวข้อยังไม่ครบ — ลองย้ายโปรเจกต์ใหม่อีกครั้ง หรือให้แอดมินแชทเพิ่มคนเข้าห้อง"));
  }
}

export function createProjectGroup(input: { name: string; icon?: string }, actorId: string, projectIds: string[] = []): string {
  const now = new Date().toISOString();
  const id = `grp-${uuid()}`;
  const icon = input.icon?.trim();
  useProjectGroupStore.getState().addGroup({
    id,
    name: input.name.trim().slice(0, 80),
    ...(icon ? { icon } : {}),
    ownerId: actorId,
    createdBy: actorId,
    createdAt: now,
    updatedAt: now,
  });
  for (const pid of projectIds) useProjectStore.getState().updateProject(pid, { groupId: id });
  void ensureGroupRoom(id, actorId);
  return id;
}

/** ย้ายโปรเจกต์เข้าหัวข้อ (groupId) หรือเอาออก (null) — ห้องแชทของโปรเจกต์ไม่ย้าย แค่ไปโผล่ใต้หัวข้อในรายการแชท */
export function moveProjectToGroup(projectId: string, groupId: string | null, actorId: string) {
  const p = useProjectStore.getState().projects.find((x) => x.id === projectId);
  if (!p || (p.groupId ?? null) === groupId) return;
  useProjectStore.getState().updateProject(projectId, { groupId: groupId ?? undefined });
  if (groupId) void ensureGroupRoom(groupId, actorId);
}

export async function renameProjectGroup(groupId: string, patch: { name?: string; icon?: string }) {
  const g = useProjectGroupStore.getState().groups.find((x) => x.id === groupId);
  if (!g) return;
  const name = patch.name?.trim().slice(0, 80) || g.name;
  const icon = patch.icon === undefined ? g.icon : patch.icon.trim() || undefined;
  useProjectGroupStore.getState().updateGroup(groupId, { name, icon });
  if (g.chatChannelId && (name !== g.name || icon !== g.icon)) {
    await updateChannel(g.chatChannelId, { name: `${icon || DEFAULT_GROUP_ICON} ${name}` }).catch(() => {});
  }
}

/** ลบหัวข้อ — โปรเจกต์ข้างในไม่ถูกลบ กลับไป "ยังไม่ได้จัดเข้าหัวข้อ" · ห้องรวมเก็บเข้าคลัง (กู้คืนได้) */
export async function deleteProjectGroup(groupId: string) {
  const g = useProjectGroupStore.getState().groups.find((x) => x.id === groupId);
  if (!g) return;
  // ห้องก่อน — เซิร์ฟเวอร์ต้องยังรู้ว่าห้องนี้เป็นห้องรวมของหัวข้อ (สิทธิ์ลบมาจากหัวข้อ) ถ้าลบหัวข้อก่อน ห้องจะค้าง
  if (g.chatChannelId) await deleteChannel(g.chatChannelId).catch(() => {});
  for (const p of useProjectStore.getState().projects) {
    if (p.groupId === groupId) useProjectStore.getState().updateProject(p.id, { groupId: undefined });
  }
  useProjectGroupStore.getState().removeGroup(groupId);
}
