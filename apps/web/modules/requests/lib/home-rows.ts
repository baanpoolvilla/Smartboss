import { canDecide, type Viewer } from "./data";
import { beneficiaryLabel, isOpen, payableByHolder, statusOf } from "./page";
import type { MaskedRequest } from "./pay-privacy";
import { costOf, hoursText, round2, type RequestKind } from "./types";
import type { ListRow } from "../components/request-list";
import type { QueueItem } from "../components/pay-queue";

/** หน้ารวมเบิกจ่าย: ใบจากฐาน → แถวในรายการ/ตัวเลขสรุป/คิวจ่าย — ใช้ร่วมกันทั้งแบบส่งทั้งหมดและแบบแบ่งหน้า ผลจึงตรงกัน */
export interface HomeCtx {
  viewer: Viewer;
  pureHr: string[];
  awaitingAmount: Map<string, boolean>;
  en: boolean;
  ceo: string;
}

export const seesAllRequests = (v: Viewer) => v.canViewAll || v.canApprove || v.canApproveCeo || v.canPay;
const isLive = (r: MaskedRequest) => r.status !== "rejected" && r.status !== "cancelled";

export function toListRow(r: MaskedRequest, { viewer, pureHr, awaitingAmount, en, ceo }: HomeCtx): ListRow {
  // ใบระดับ HR มี HR (ที่ไม่ใช่ CEO) อนุมัติได้ไหม — มี = ไม่ขึ้นเป็น "รอฉันอนุมัติ" ของ CEO
  const hasPureHr = () => pureHr.some((id) => id !== r.createdBy && id !== r.beneficiaryUserId);
  const meta = [r.kind === "ot" && r.otMinutes ? `${r.otStart}–${r.otEnd} (${hoursText(r.otMinutes, en)})` : null, r.propertyName, r.workOrderCode]
    .filter(Boolean)
    .join(" · ");
  return {
    id: r.id,
    code: r.code,
    kind: r.kind,
    title: r.title,
    meta,
    beneficiaryName: r.beneficiaryName,
    beneficiaryKind: r.beneficiaryKind,
    beneficiaryLabel: beneficiaryLabel(r, en),
    createdByName: r.createdByName,
    workDate: r.workDate,
    createdDate: new Date(r.createdAt).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }),
    amount: r.netAmount,
    amountHidden: r.payHidden,
    status: statusOf(r, ceo, en),
    waitingMe: awaitingAmount.has(r.id)
      ? awaitingAmount.get(r.id)! && (!viewer.canApproveCeo || !hasPureHr())
      : canDecide(r, viewer) && (r.approverLevel === "ceo" || !viewer.canApproveCeo || !hasPureHr()),
    toPay:
      (viewer.canPay && r.status === "approved" && r.beneficiaryUserId !== viewer.userId && !(r.kind === "ot" && r.beneficiaryKind === "worker")) ||
      (viewer.canPay && r.kind === "cash_advance" && r.clearStatus === "submitted" && r.beneficiaryUserId !== viewer.userId) ||
      // คนถือเงินสดย่อยจ่ายจากเงินในมือได้ (ผู้ใช้ 31/10/2569 "คนจ่ายเลือกเลยไม่ได้หรอว่าจ่ายบิลไหน")
      (!viewer.canPay && viewer.isPettyHolder && payableByHolder(r, viewer.userId)),
    mine: r.createdBy === viewer.userId || r.beneficiaryUserId === viewer.userId,
    open: isOpen(r),
  };
}

/** ตัวเลขของเดือน (จากใบที่ทำงานในเดือน) */
export function monthNumbers(rows: MaskedRequest[], month: string) {
  const list = rows.filter((r) => isLive(r) && r.workDate.startsWith(month));
  const sum = (kinds: RequestKind[]) => round2(list.filter((r) => kinds.includes(r.kind) && !r.payHidden).reduce((s, r) => s + costOf(r), 0));
  const ot = list.filter((r) => r.kind === "ot");
  return {
    ot: sum(["ot"]),
    expense: sum(["expense", "cash_advance"]),
    advance: sum(["advance"]),
    contractor: sum(["contractor"]),
    contractorCount: list.filter((r) => r.kind === "contractor").length,
    otCount: ot.length,
    otHidden: ot.filter((r) => r.payHidden).length,
    otMinutes: ot.reduce((s, r) => s + (r.otMinutes ?? 0), 0),
    otDays: new Set(ot.map((r) => r.workDate)).size,
    otPeople: new Set(ot.map((r) => r.beneficiaryName.trim().toLowerCase())).size,
  };
}

/** เบิกล่วงหน้าที่ยังไม่หักคืน + เบิกไปซื้อของที่เลยกำหนดเคลียร์ (จากใบที่ยังไม่จบ) */
export function openNumbers(rows: MaskedRequest[], today: string) {
  const live = rows.filter(isLive);
  return {
    advanceOutstanding: round2(
      live.filter((r) => r.kind === "advance" && r.beneficiaryKind === "staff" && r.deductAmount > 0 && !r.deductedAt).reduce((s, r) => s + r.deductAmount, 0),
    ),
    overdue: live
      .filter((r) => r.kind === "cash_advance" && r.status === "paid" && r.clearStatus !== "cleared" && r.clearDueDate && r.clearDueDate < today)
      .map((r) => ({ code: r.code, beneficiaryName: r.beneficiaryName })),
  };
}

/** คิวจ่ายรวดเดียว (ผู้ใช้ 22/11/2569) — บริษัทเปิด "จ่ายเงินสดไม่ต้องถ่ายรูป" · พนักงานที่มีบัญชี · ใบที่อนุมัติแล้ว หรือที่ฉันอนุมัติพร้อมจ่ายได้ */
export function payQueueItems(rows: MaskedRequest[], viewer: Viewer, cashConfirm: boolean): QueueItem[] {
  if (!cashConfirm || !(viewer.canPay || viewer.isPettyHolder)) return [];
  return rows
    .filter(
      (r) =>
        isLive(r) &&
        (r.kind === "expense" || r.kind === "cash_advance" || r.kind === "advance") && r.beneficiaryKind === "staff" && !!r.beneficiaryUserId && r.beneficiaryUserId !== viewer.userId && !r.payHidden &&
        ((r.status === "approved" && round2(r.netAmount - r.paidTotal) > 0.005) || (r.status === "pending" && r.approverLevel === "hr" && !r.needCeo && canDecide(r, viewer))),
    )
    .map((r) => ({ id: r.id, code: r.code, title: r.title, beneficiaryName: r.beneficiaryName, meta: [r.propertyName, r.category].filter(Boolean).join(" · "), amount: round2(r.netAmount - r.paidTotal), pending: r.status === "pending", autoApproved: !!r.limitRuleId }));
}
