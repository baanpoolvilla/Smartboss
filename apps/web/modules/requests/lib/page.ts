import "server-only";
import { redirect } from "next/navigation";
import { hasPermission, requireOrg } from "@smartboss/auth";

import { REQ_PERMS, VENDOR_PERMS } from "../permissions";
import { isPettyHolder } from "./holders";
import type { Viewer } from "./data";
import type { RequestView } from "./db";
import { statusText, statusInfo } from "./types";
import { ceoText, DEFAULT_CEO_TITLE } from "@/lib/ceo-title-shared";

/** เปิดหน้าของโมดูล — ไม่มีสิทธิ์ (หรือเป็นคนงาน) กลับหน้าแรก */
export async function requestsGate(session: Awaited<ReturnType<typeof requireOrg>>, extra?: string): Promise<{ redirect: string } | { viewer: Viewer }> {
  if (!hasPermission(session, REQ_PERMS.access)) return { redirect: "/" };
  if (extra && !hasPermission(session, extra)) return { redirect: "/requests" };
  const viewer: Viewer = {
    userId: session.userId,
    canApprove: hasPermission(session, REQ_PERMS.approve),
    canApproveCeo: hasPermission(session, REQ_PERMS.approveCeo),
    canPay: hasPermission(session, REQ_PERMS.pay),
    isPettyHolder: await isPettyHolder(session.orgId, session.userId),
    canViewAll: hasPermission(session, REQ_PERMS.viewAll),
    canFileOthers: hasPermission(session, REQ_PERMS.fileOthers),
  };
  return { viewer };
}

export async function requestsPage(extra?: string) {
  const session = await requireOrg();
  const gate = await requestsGate(session, extra);
  if ("redirect" in gate) redirect(gate.redirect);
  return { session, viewer: gate.viewer };
}

export async function canManageVendors(session: { orgId: string; userId: string } & Parameters<typeof hasPermission>[0]) {
  return VENDOR_PERMS.some((p) => hasPermission(session, p)) || (await isPettyHolder(session.orgId, session.userId));
}

/** สิทธิ์เงินสดย่อยรายข้อ — ไม่อยู่ใน Viewer เพราะไม่เกี่ยวกับการเห็นใบเบิก */
export function pettyAccess(session: Parameters<typeof hasPermission>[0]) {
  return {
    view: hasPermission(session, REQ_PERMS.pettyView),
    topUp: hasPermission(session, REQ_PERMS.pettyTopup),
    adjust: hasPermission(session, REQ_PERMS.pettyAdjust),
  };
}

/**
 * ใบที่คนถือเงินสดย่อยจ่ายเองได้ — เกณฑ์เดียวกับปุ่มจ่ายในหน้าใบ ([id]/page.tsx canPayHere):
 * อนุมัติแล้ว ยังค้างจ่าย ไม่ใช่ใบของตัวเอง ไม่ใช่ OT คนงาน (จ่ายผ่านค่าแรง) และไม่ซ่อนยอด (จ่ายผ่านรอบเงินเดือน)
 */
export function payableByHolder(r: RequestView & { payHidden: boolean }, userId: string): boolean {
  return (
    r.status === "approved" &&
    r.beneficiaryUserId !== userId &&
    !(r.kind === "ot" && r.beneficiaryKind === "worker" && r.beneficiaryUserId) &&
    !r.payHidden &&
    r.netAmount - r.paidTotal > 0.005
  );
}

export const statusOf = (r: RequestView, ceo = DEFAULT_CEO_TITLE, en = false) => {
  // ชื่อเรียกตำแหน่งสูงสุดของบริษัท (CEO/Boss) — lib/ceo-title.ts
  const info = statusInfo({
    kind: r.kind,
    status: r.status,
    approverLevel: r.approverLevel,
    needCeo: r.needCeo,
    firstDecidedAt: r.firstDecidedAt,
    beneficiaryKind: r.beneficiaryKind,
    paidTotal: r.paidTotal,
    netAmount: r.netAmount,
    clearStatus: r.clearStatus,
    deductAmount: r.deductAmount,
    deductedAt: r.deductedAt,
    beneficiaryUserId: r.beneficiaryUserId,
    otBaseKind: r.otBaseKind,
    repaidTotal: r.repaidTotal,
  });
  const say = (v: string) => ceoText(statusText(v, en), ceo);
  return { ...info, label: say(info.label), next: info.next === undefined ? info.next : say(info.next) };
};

export const beneficiaryLabel = (r: Pick<RequestView, "beneficiaryKind">, en = false) =>
  en ? (r.beneficiaryKind === "vendor" ? "External" : r.beneficiaryKind === "worker" ? "Worker" : "Staff") :
  r.beneficiaryKind === "worker" ? "คนงาน" : r.beneficiaryKind === "vendor" ? "ภายนอก" : "พนักงาน";

/** ใบนี้ยังมีอะไรต้องทำต่อไหม */
export function isOpen(r: RequestView): boolean {
  if (r.status === "pending" || r.status === "approved") return true;
  if (r.status === "paid" && r.kind === "cash_advance" && r.clearStatus !== "cleared") return true;
  if (r.status === "paid" && r.deductAmount > 0 && !r.deductedAt && r.beneficiaryKind === "staff") return true;
  return false;
}
