import "server-only";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";

import { nextPaidUntil } from "./rules";

const REASON = "billing:platform-review-cross-company" as const;

export async function billingStatus(orgId: string) {
  const [org, payments] = await Promise.all([
    prisma.organization.findUnique({ where: { id: orgId }, select: { signupSource: true, trialEndsAt: true, createdAt: true } }),
    prisma.billingPayment.findMany({ where: { orgId }, orderBy: { createdAt: "desc" }, take: 36 }),
  ]);
  const paid = await prisma.billingPayment.aggregate({ where: { orgId, status: "approved" }, _max: { paidUntil: true } });
  return { org, payments, paidUntil: paid._max.paidUntil };
}

/** อนุมัติและต่ออายุ — ล็อกต่อบริษัทกันกดพร้อมกันแล้วได้อายุทับกัน · คืน false = รายการไม่ได้รออยู่แล้ว */
export async function approvePayment(
  orgId: string,
  id: string,
  by: { via: "auto" | "admin" | "gateway"; userId?: string; transRef?: string },
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${orgId}`}))`;
    const row = await tx.billingPayment.findFirst({ where: { id, orgId, status: "pending" } });
    if (!row) return false;
    const org = await tx.organization.findUnique({ where: { id: orgId }, select: { trialEndsAt: true } });
    const paid = await tx.billingPayment.aggregate({ where: { orgId, status: "approved" }, _max: { paidUntil: true } });
    const now = new Date();
    await tx.billingPayment.updateMany({
      where: { id, orgId },
      data: {
        status: "approved",
        decidedVia: by.via,
        decidedById: by.userId ?? null,
        decidedAt: now,
        transRef: by.transRef ?? row.transRef,
        note: "",
        paidUntil: nextPaidUntil(now, row.months, paid._max.paidUntil, org?.trialEndsAt ?? null),
      },
    });
    return true;
  });
}

export async function rejectPayment(orgId: string, id: string, note: string, userId?: string): Promise<void> {
  await prisma.billingPayment.updateMany({
    where: { id, orgId, status: "pending" },
    data: { status: "rejected", note, decidedVia: userId ? "admin" : "auto", decidedById: userId ?? null, decidedAt: new Date() },
  });
}

/** ⚠ ผู้เรียกต้องเช็ค SUPER_ADMIN ก่อนเสมอ */
export async function listForReview() {
  const found = await crossOrg(REASON, () => prisma.billingPayment.findMany({ orderBy: { createdAt: "desc" }, take: 100 }));
  // รอตรวจขึ้นบนสุด (เป็นของที่ต้องลงมือทำ) แล้วค่อยไม่ผ่าน/ชำระแล้ว · ในกลุ่มเดียวกันใหม่สุดก่อน
  const rank: Record<string, number> = { pending: 0, rejected: 1, approved: 2 };
  const rows = [...found].sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3));
  const orgs = await prisma.organization.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.orgId))] } }, select: { id: true, name: true, code: true } });
  const names = new Map(orgs.map((o) => [o.id, `${o.name} (${o.code})`]));
  return rows.map((r) => ({ ...r, orgName: names.get(r.orgId) ?? r.orgId }));
}

/** ⚠ ผู้เรียกต้องเช็ค SUPER_ADMIN ก่อนเสมอ */
export async function findForReview(id: string) {
  return crossOrg(REASON, () => prisma.billingPayment.findFirst({ where: { id } }));
}
