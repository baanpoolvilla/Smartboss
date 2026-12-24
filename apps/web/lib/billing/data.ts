import "server-only";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";

import type { Prisma } from "@prisma/client";

import { buildReceipt, nextReceiptNo, sellerInfo, vatSettings, type BuyerProfile, type ReceiptData } from "./receipt";
import { coveragePeriods, nextPaidUntil, subscriptionState, yearlyDiscountPercent } from "./rules";

const REASON = "billing:platform-review-cross-company" as const;

export async function billingStatus(orgId: string) {
  const [org, payments] = await Promise.all([
    prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, signupSource: true, trialEndsAt: true, createdAt: true, billingProfile: true } }),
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
    await issueReceipt(tx, orgId, id);
    // จ่ายแล้ว = คำเตือนใกล้หมดช่วงใช้ฟรีหมดความหมาย
    await tx.notification.deleteMany({ where: { orgId, type: "billing_trial" } });
    return true;
  });
}

const bangkokYear = (d: Date) => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric" }).format(d));

/**
 * ออกเลขที่และเก็บข้อมูลใบเสร็จของรายการที่อนุมัติแล้ว (ไม่ทำซ้ำถ้ามีแล้ว) — ต้องเรียกใน transaction
 * เลขต่อเนื่องทั้งระบบ (ล็อกทั้งระบบตอนออกเลข) · ข้อมูลในใบเก็บตาม ณ วันที่ออก
 */
type Tx = Pick<typeof prisma, "billingPayment" | "organization" | "$queryRaw" | "$executeRaw">;
export async function issueReceipt(tx: Tx, orgId: string, id: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('billing:receipt-seq'))`;
  const row = await tx.billingPayment.findFirst({ where: { id, orgId, status: "approved" } });
  if (!row || row.receiptNo) return;
  const [org, approved] = await Promise.all([
    tx.organization.findUnique({ where: { id: orgId }, select: { name: true, trialEndsAt: true, billingProfile: true } }),
    tx.billingPayment.findMany({ where: { orgId, status: "approved" }, select: { id: true, months: true, decidedAt: true, paidUntil: true } }),
  ]);
  const period = coveragePeriods(approved, org?.trialEndsAt ?? null).find((p) => p.id === id);
  const issuedAt = row.decidedAt ?? new Date();
  const seller = sellerInfo();
  const year = bangkokYear(issuedAt);
  const last = await tx.$queryRaw<{ receipt_no: string }[]>`
    SELECT receipt_no FROM core.billing_payments WHERE receipt_no LIKE ${`${seller.prefix}${year}-%`} ORDER BY receipt_no DESC LIMIT 1`;
  const data = buildReceipt({
    no: nextReceiptNo(seller.prefix, year, last[0]?.receipt_no ?? null),
    issuedAt,
    seller,
    buyer: (org?.billingProfile as BuyerProfile | null) ?? null,
    buyerOrgName: org?.name ?? "",
    months: row.months,
    from: period?.from ?? issuedAt,
    to: period?.to ?? row.paidUntil ?? issuedAt,
    total: Number(row.amount),
    discountPercent: yearlyDiscountPercent(),
    vatPercent: vatSettings().percent,
    via: row.decidedVia,
  });
  await tx.billingPayment.updateMany({ where: { id, orgId }, data: { receiptNo: data.no, receiptData: data as unknown as Prisma.InputJsonValue } });
}

/** ใบเสร็จของรายการหนึ่ง — รายการที่อนุมัติไว้ก่อนมีระบบใบเสร็จจะออกเลขให้ตอนเปิดดูครั้งแรก · scope "any" = ทีมแพลตฟอร์ม (ผู้เรียกต้องเช็ค SUPER_ADMIN) */
export async function loadReceipt(id: string, scope: { orgId: string } | "any"): Promise<{ orgId: string; data: ReceiptData } | null> {
  const find = () => (scope === "any" ? findForReview(id) : prisma.billingPayment.findFirst({ where: { id, orgId: scope.orgId } }));
  let row = await find();
  if (!row || row.status !== "approved") return null;
  if (!row.receiptNo) {
    const orgId = row.orgId;
    await prisma.$transaction((tx) => issueReceipt(tx, orgId, id));
    row = await find();
  }
  return row?.receiptData ? { orgId: row.orgId, data: row.receiptData as unknown as ReceiptData } : null;
}

export async function rejectPayment(orgId: string, id: string, note: string, userId?: string): Promise<void> {
  await prisma.billingPayment.updateMany({
    where: { id, orgId, status: "pending" },
    data: { status: "rejected", note, decidedVia: userId ? "admin" : "auto", decidedById: userId ?? null, decidedAt: new Date() },
  });
}

/** ทีมแพลตฟอร์ม (SUPER_ADMIN ที่สังกัดบริษัท) — ผู้รับแจ้งเตือนสลิปที่ต้องตรวจเอง */
export async function platformReviewers(): Promise<{ id: string; orgId: string }[]> {
  const users = await crossOrg(REASON, () =>
    prisma.user.findMany({ where: { isActive: true, orgId: { not: null }, roles: { some: { role: { code: "SUPER_ADMIN" } } } }, select: { id: true, orgId: true } }),
  );
  return users.flatMap((u) => (u.orgId ? [{ id: u.id, orgId: u.orgId }] : []));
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

/** ชื่อผู้ใช้ตามรหัส (ข้ามบริษัทได้ — ทีมแพลตฟอร์มดูว่าใครส่งสลิป/ใครอนุมัติ) · ⚠ ผู้เรียกต้องเช็ค SUPER_ADMIN ก่อนเสมอ */
async function userLabels(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x) => x && x !== "t"))];
  if (unique.length === 0) return new Map();
  const users = await crossOrg(REASON, () => prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, email: true } }));
  return new Map(users.map((u) => [u.id, `${u.name} (${u.email})`]));
}

/** บริษัทลูกค้าที่สมัครเองทั้งหมด พร้อมสถานะ วันเหลือ ยอดที่จ่ายรวม · ⚠ ผู้เรียกต้องเช็ค SUPER_ADMIN ก่อนเสมอ */
export async function listCustomers() {
  const orgs = await prisma.organization.findMany({
    where: { signupSource: "self" },
    select: { id: true, name: true, code: true, createdAt: true, trialEndsAt: true, isActive: true, ownerUserId: true },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const payments = await crossOrg(REASON, () =>
    prisma.billingPayment.findMany({
      where: { orgId: { in: orgs.map((o) => o.id) } },
      select: { orgId: true, status: true, amount: true, months: true, paidUntil: true, createdAt: true },
    }),
  );
  const owners = await userLabels(orgs.flatMap((o) => (o.ownerUserId ? [o.ownerUserId] : [])));
  const now = new Date();
  return orgs.map((o) => {
    const mine = payments.filter((p) => p.orgId === o.id);
    const approved = mine.filter((p) => p.status === "approved");
    const paidUntil = approved.reduce<Date | null>((a, p) => (p.paidUntil && (!a || p.paidUntil > a) ? p.paidUntil : a), null);
    const sub = subscriptionState(paidUntil, o.trialEndsAt, now);
    return {
      id: o.id,
      name: o.name,
      code: o.code,
      isActive: o.isActive,
      signedUpAt: o.createdAt,
      owner: o.ownerUserId ? (owners.get(o.ownerUserId) ?? "") : "",
      state: sub.state,
      expiresAt: sub.until,
      msLeft: sub.msLeft,
      totalPaid: approved.reduce((a, p) => a + Number(p.amount), 0),
      paymentCount: approved.length,
      pending: mine.filter((p) => p.status === "pending").length,
      lastPaidAt: approved.reduce<Date | null>((a, p) => (!a || p.createdAt > a ? p.createdAt : a), null),
    };
  });
}

/** รายละเอียดบริษัทลูกค้าหนึ่งราย: ไทม์ไลน์ รายการชำระทั้งหมด ใครส่ง/ใครอนุมัติ สลิป ใบเสร็จ · ⚠ ผู้เรียกต้องเช็ค SUPER_ADMIN ก่อนเสมอ */
export async function loadCustomer(orgId: string) {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { id: true, name: true, code: true, createdAt: true, trialEndsAt: true, isActive: true, signupSource: true, ownerUserId: true, billingProfile: true },
  });
  if (!org) return null;
  const payments = await crossOrg(REASON, () => prisma.billingPayment.findMany({ where: { orgId }, orderBy: { createdAt: "desc" }, take: 200 }));
  const names = await userLabels([...payments.flatMap((p) => [p.createdById, p.decidedById ?? ""]), org.ownerUserId ?? ""]);
  const approved = payments.filter((p) => p.status === "approved");
  const paidUntil = approved.reduce<Date | null>((a, p) => (p.paidUntil && (!a || p.paidUntil > a) ? p.paidUntil : a), null);
  return {
    org: { ...org, billingProfile: org.billingProfile as BuyerProfile | null },
    owner: org.ownerUserId ? (names.get(org.ownerUserId) ?? "") : "",
    sub: subscriptionState(paidUntil, org.trialEndsAt),
    periods: coveragePeriods(approved, org.trialEndsAt),
    payments: payments.map((p) => ({
      id: p.id,
      months: p.months,
      amount: Number(p.amount),
      status: p.status,
      channel: p.slipUrl ? ("slip" as const) : ("card" as const),
      hasSlip: !!p.slipUrl,
      decidedVia: p.decidedVia,
      note: p.note,
      createdAt: p.createdAt,
      decidedAt: p.decidedAt,
      paidUntil: p.paidUntil,
      receiptNo: p.receiptNo,
      submittedBy: names.get(p.createdById) ?? "",
      decidedBy: p.decidedById ? (names.get(p.decidedById) ?? "") : "",
    })),
  };
}
