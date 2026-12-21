import "server-only";

import { loadRequests, withRequestsTenant, ymd, type RequestView } from "./db";
import { borrowOwedOf, unlinkedBorrowLeft } from "./data";
import { monthRequests } from "./report";
import { loadHiddenNames } from "./hidden-names";
import { costOf, daysInMonthOf, round2, type BeneficiaryKind } from "./types";
import type { Viewer } from "./data";
import type { MaskedRequest } from "./pay-privacy";

/**
 * สรุปรายคน · รายเดือน (ผู้ใช้ 2/12/2569) — OT / ยืม / เบิกอื่น / จ่ายแล้ว / ค้างจ่าย / ยืมค้าง
 * รวมทั้งคนในระบบและคนที่พิมพ์ชื่อไว้ (ยังไม่มีในระบบ) · คนที่พิมพ์ชื่อจับกลุ่มด้วยชื่อ (ตัดช่องว่างซ้ำ ไม่สนตัวพิมพ์)
 * ยืมค้าง = ทั้งหมดจนถึงวันนี้ (ไม่ใช่แค่เดือนนี้) — ยกยอดไปจนกว่าจะคืนครบ
 */

export const normName = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
export const personKeyOf = (r: Pick<RequestView, "beneficiaryUserId" | "beneficiaryName">) =>
  r.beneficiaryUserId ? `u:${r.beneficiaryUserId}` : `n:${normName(r.beneficiaryName)}`;

export interface BorrowItem {
  r: RequestView;
  /** ต้องคืนทั้งหมดจากใบนี้ */
  owed: number;
  /** ยังค้าง */
  left: number;
  /** หักคืนทางไหน */
  via: "manual" | "payroll" | "ledger";
}

export interface PersonRow {
  key: string;
  name: string;
  kind: BeneficiaryKind;
  linked: boolean;
  ot: { count: number; days: number; minutes: number; amount: number; hidden: number };
  /** ยืมเดือนนี้ (เบิกล่วงหน้า) */
  advance: number;
  /** เบิกอื่น ๆ เดือนนี้ (ค่าใช้จ่าย / เบิกไปซื้อของ) */
  other: number;
  paid: number;
  /** อนุมัติแล้วยังไม่ได้จ่าย */
  owed: number;
  pending: number;
  /** หักคืนเดือนนี้ (คนที่ยังไม่มีในระบบ) */
  repaidMonth: number;
  /** ยืมค้างทั้งหมด ณ วันนี้ */
  borrowLeft: number;
  borrows: BorrowItem[];
  items: MaskedRequest[];
}

const OPEN = (r: RequestView) => r.status !== "cancelled" && r.status !== "rejected";

export async function loadPeopleSummary(orgId: string, viewer: Viewer, month: string, mask: (r: RequestView) => MaskedRequest) {
  const rows = (await monthRequests(orgId, viewer, month)).map(mask).filter((r) => r.beneficiaryKind !== "vendor" && r.kind !== "contractor");
  const from = `${month}-01`;
  const to = `${month}-${String(daysInMonthOf(month)).padStart(2, "0")}`;

  const { borrowRows, repays } = await withRequestsTenant(orgId, async (tx) => ({
    // ยืมที่อาจยังค้าง (ทุกเดือน): ใบที่พิมพ์ชื่อ + พนักงานที่รอหักเงินเดือน · คนงานในระบบหักในบัญชีค่าแรงเอง
    borrowRows: await loadRequests(
      tx,
      orgId,
      {
        kind: { in: ["advance", "cash_advance"] },
        status: { notIn: ["cancelled", "rejected", "pending"] },
        OR: [{ beneficiaryUserId: null }, { beneficiaryKind: "staff", deductedAt: null, deductAmount: { gt: 0 } }],
      },
      2000,
    ),
    repays: await tx.moneyRepayment.findMany({ where: { orgId, voidedAt: null, repaidOn: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } }, select: { requestId: true, amount: true } }),
  }));

  const map = new Map<string, PersonRow & { otDays: Set<string> }>();
  const get = (r: RequestView) => {
    const key = personKeyOf(r);
    let p = map.get(key);
    if (!p) {
      p = {
        key, name: r.beneficiaryName, kind: r.beneficiaryKind, linked: !!r.beneficiaryUserId,
        ot: { count: 0, days: 0, minutes: 0, amount: 0, hidden: 0 }, otDays: new Set(),
        advance: 0, other: 0, paid: 0, owed: 0, pending: 0, repaidMonth: 0, borrowLeft: 0, borrows: [], items: [],
      };
      map.set(key, p);
    }
    return p;
  };

  for (const r of rows) {
    const p = get(r);
    p.items.push(r);
    if (r.status === "pending") { p.pending++; }
    if (r.kind === "ot") {
      p.ot.count++;
      p.otDays.add(r.workDate);
      p.ot.minutes += r.otMinutes ?? 0;
      if (r.payHidden) p.ot.hidden++;
      else p.ot.amount = round2(p.ot.amount + costOf(r));
    } else if (r.kind === "advance") {
      p.advance = round2(p.advance + costOf(r));
    } else {
      p.other = round2(p.other + costOf(r));
    }
    if (!r.payHidden) {
      p.paid = round2(p.paid + r.paidTotal);
      if (r.status === "approved" || r.status === "paid") p.owed = round2(p.owed + Math.max(0, r.netAmount - r.paidTotal));
    }
  }

  const byId = new Map(borrowRows.map((r) => [r.id, r]));
  for (const r of borrowRows.filter(OPEN)) {
    const linked = !!r.beneficiaryUserId;
    const owed = linked ? r.deductAmount : borrowOwedOf(r);
    const left = linked ? r.deductAmount : unlinkedBorrowLeft(r);
    if (owed <= 0.005 && left <= 0.005) continue;
    const p = get(r);
    p.borrows.push({ r, owed, left, via: linked ? "payroll" : "manual" });
    p.borrowLeft = round2(p.borrowLeft + left);
  }
  for (const x of repays) {
    const r = byId.get(x.requestId);
    if (!r) continue;
    const p = get(r);
    p.repaidMonth = round2(p.repaidMonth + Number(x.amount));
  }

  const people: PersonRow[] = [...map.values()].map(({ otDays, ...p }) => ({ ...p, ot: { ...p.ot, days: otDays.size } }));
  // ยังไม่มีในระบบขึ้นก่อน (ต้องตามเอง) → มียืมค้าง → ยอดมาก
  people.sort((a, b) => Number(a.linked) - Number(b.linked) || b.borrowLeft - a.borrowLeft || b.ot.amount + b.advance + b.other - (a.ot.amount + a.advance + a.other));
  return { people, month, today: ymd(new Date()) };
}

/** ชื่อที่เคยพิมพ์ไว้ทั้งหมด (ยังไม่มีในระบบ) รวมที่ถูกซ่อนจากแถว "เคยลงไว้" — หน้าพนักงานใช้ตัวนี้ */
export async function typedNamesAll(orgId: string): Promise<{ name: string; kind: BeneficiaryKind; count: number; last: string }[]> {
  const rows = await withRequestsTenant(orgId, (tx) =>
    tx.moneyRequest.findMany({
      where: { orgId, beneficiaryUserId: null, beneficiaryKind: { in: ["worker", "staff"] }, status: { notIn: ["cancelled", "rejected"] } },
      select: { beneficiaryName: true, beneficiaryKind: true, workDate: true },
      orderBy: { workDate: "desc" },
      take: 3000,
    }),
  );
  const map = new Map<string, { name: string; kind: BeneficiaryKind; count: number; last: string }>();
  for (const r of rows) {
    const k = normName(r.beneficiaryName);
    const cur = map.get(k);
    if (cur) cur.count++;
    else map.set(k, { name: r.beneficiaryName.trim(), kind: r.beneficiaryKind as BeneficiaryKind, count: 1, last: ymd(r.workDate) });
  }
  return [...map.values()];
}

/** ชื่อที่เคยพิมพ์ไว้ (ยังไม่มีในระบบ) — เสนอให้เลือกตอนพิมพ์ชื่อใหม่ กันชื่อเดียวกันแยกเป็น 2 คน · ตัดชื่อที่ผู้ใช้กดลบออกจากแถวนี้ */
export async function typedNames(orgId: string): Promise<{ name: string; kind: BeneficiaryKind; count: number; last: string }[]> {
  const [all, hidden] = await Promise.all([typedNamesAll(orgId), loadHiddenNames(orgId).catch(() => new Set<string>())]);
  return hidden.size === 0 ? all : all.filter((t) => !hidden.has(normName(t.name)));
}

/**
 * คนที่ยังไม่มีในระบบ (พิมพ์ชื่อในใบ OT/เบิก) — แสดงในหน้าพนักงานไว้ก่อน (ผู้ใช้ 2/12/2569)
 * ชื่อ · คนงาน/พนักงาน · กี่ใบ · ล่าสุด · ยืมค้าง
 */
export async function unlinkedPeople(orgId: string): Promise<{ key: string; name: string; kind: BeneficiaryKind; count: number; last: string; borrowLeft: number }[]> {
  const names = await typedNamesAll(orgId);
  if (names.length === 0) return [];
  const borrows = await withRequestsTenant(orgId, (tx) =>
    loadRequests(tx, orgId, { beneficiaryUserId: null, kind: { in: ["advance", "cash_advance"] }, status: { notIn: ["cancelled", "rejected", "pending"] } }, 2000),
  );
  const left = new Map<string, number>();
  for (const r of borrows) {
    const k = normName(r.beneficiaryName);
    left.set(k, round2((left.get(k) ?? 0) + unlinkedBorrowLeft(r)));
  }
  return names
    .map((n) => ({ ...n, key: `n:${normName(n.name)}`, borrowLeft: left.get(normName(n.name)) ?? 0 }))
    .sort((a, b) => b.borrowLeft - a.borrowLeft || b.last.localeCompare(a.last));
}
