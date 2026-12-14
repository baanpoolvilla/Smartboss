"use server";

import { requireOrg } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

/**
 * จำรายบัญชีว่าเรียนอะไรแล้ว — เรียกตอนกด "เริ่มเลย/ข้ามไปก่อน" (id ว่าง = แค่ทักทายแล้ว) และตอนเรียนจบแต่ละเรื่อง
 * เขียนได้เฉพาะแถวของตัวเอง
 */
export async function markTourAction(id: string): Promise<void> {
  const session = await requireOrg();
  const clean = id.slice(0, 60);
  const row = await prisma.userTourProgress.findUnique({ where: { userId: session.userId }, select: { done: true } });
  const done = new Set(Array.isArray(row?.done) ? (row!.done as string[]) : []);
  if (clean) {
    // "packs:a,b" = จบหลายเรื่องพร้อมกัน
    for (const k of clean.startsWith("packs:") ? clean.slice(6).split(",").map((x) => `pack:${x}`) : [clean]) done.add(k);
  }
  await prisma.userTourProgress.upsert({
    where: { userId: session.userId },
    create: { userId: session.userId, done: [...done] },
    update: { done: [...done] },
  });
}
