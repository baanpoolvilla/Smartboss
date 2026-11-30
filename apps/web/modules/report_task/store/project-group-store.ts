import { create } from "zustand";

import type { ProjectGroup } from "@/modules/report_task/types";

/**
 * หัวข้อของโปรเจกต์ (ProjectGroup) — ซิงก์กับเซิร์ฟเวอร์ผ่าน ServerStoreSync (คีย์ "project-groups") ใน store-hydrator.tsx
 * ตัวโปรเจกต์อยู่ใน project-store (project.groupId) · การกระทำที่แตะหลายที่ (สร้างห้องรวม, ย้ายโปรเจกต์) อยู่ใน lib/project-groups.ts
 */
interface ProjectGroupStore {
  groups: ProjectGroup[];
  groupsLoaded: boolean;
  addGroup: (g: ProjectGroup) => void;
  updateGroup: (id: string, patch: Partial<ProjectGroup>) => void;
  removeGroup: (id: string) => void;
}

export const useProjectGroupStore = create<ProjectGroupStore>()((set) => ({
  groups: [],
  groupsLoaded: false,
  addGroup: (g) => set((s) => ({ groups: [...s.groups, g] })),
  updateGroup: (id, patch) =>
    set((s) => ({ groups: s.groups.map((g) => (g.id === id ? { ...g, ...patch, updatedAt: new Date().toISOString() } : g)) })),
  removeGroup: (id) => set((s) => ({ groups: s.groups.filter((g) => g.id !== id) })),
}));
