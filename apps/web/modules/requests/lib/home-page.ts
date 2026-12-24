import "server-only";

import { canSetOtAmount, needsOtAmount, type Viewer } from "./data";
import { num0, toRequest, type RequestView, type Tx } from "./db";
import { monthNumbers, openNumbers, payQueueItems, seesAllRequests, toListRow, type HomeCtx } from "./home-rows";
import { defaultTab, filterRows, fromQuery, isMonthly, summarize, tabCounts, toQuery, type ListFilter, type ListSummary } from "./list-page";
import { SCROLL_MAX, SCROLL_PAGE_SIZE } from "./page-size";
import { canSeePay, maskRequest, type PayPrivacy } from "./pay-privacy";
import { shiftMonthOf } from "./types";
import type { ListRow } from "../components/request-list";

/**
 * หน้ารวมเบิกจ่ายแบบแบ่งหน้าที่ฐานข้อมูล (REQUESTS_SERVER_PAGE=1 · TOR แถว 153)
 *   แท็บ ทั้งหมด/ของฉัน  อ่านเฉพาะแถวของหน้านี้ ยอดรวม/ยอดรายวันให้ฐานรวมให้
 *   แท็บงานค้าง + จำนวนบนแท็บ  อ่านเฉพาะใบที่ยังไม่จบ
 *   พิมพ์ค้นหา  ไล่ใบล่าสุดไม่เกิน SCAN_MAX (ค้นจากข้อความที่ประกอบแล้ว ฐานข้อมูลค้นตรง ๆ ไม่ได้)
 * ไม่อ่านไฟล์แนบ/รายละเอียด/รายการย่อย/สลิป เพราะหน้ารวมไม่ได้แสดง
 */
export const SCAN_MAX = 5000;

type Where = Record<string, unknown>;

const LIST_COLUMNS = {
  id: true, orgId: true, code: true, kind: true, status: true, title: true,
  beneficiaryUserId: true, beneficiaryName: true, beneficiaryKind: true,
  propertyName: true, workOrderCode: true, workDate: true, otStart: true, otEnd: true, otMinutes: true, otBaseKind: true,
  netAmount: true, category: true, limitRuleId: true, createdBy: true, createdByName: true, createdAt: true, updatedAt: true,
  approverLevel: true, needCeo: true, firstDecidedAt: true, deductAmount: true, deductedAt: true,
  clearDueDate: true, clearStatus: true, clearSpent: true,
} as const;

/** null = วันที่ไม่มีจริง (พิมพ์มาเองในลิงก์) */
function bangkokDay(day: string, plus = 0): Date | null {
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day || day < "1900") return null;
  return new Date(d.getTime() + plus * 86_400_000 - 7 * 3_600_000);
}

const realMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m) && m >= "1900";
const monthWhere = (m: string): Where => ({ workDate: { gte: new Date(`${m}-01T00:00:00Z`), lt: new Date(`${shiftMonthOf(m, 1)}-01T00:00:00Z`) } });

/** ใบที่ยังมีอะไรต้องทำ — ต้องครอบคลุม isOpen, toPay, waitingMe, คิวจ่าย และเลยกำหนดเคลียร์ (home-rows.ts) */
const WORK: Where = {
  OR: [
    { status: { in: ["pending", "approved"] } },
    { clearStatus: "submitted" },
    // clearStatus ว่าง = ยังไม่ส่งใบเสร็จ ต้องเขียนแยก เพราะ SQL ไม่นับ NULL ใน "ไม่เท่ากับ"
    { status: "paid", kind: "cash_advance", OR: [{ clearStatus: null }, { clearStatus: { not: "cleared" } }] },
    { status: "paid", beneficiaryKind: "staff", deductAmount: { gt: 0 }, deductedAt: null },
  ],
};

async function readRows(tx: Tx, orgId: string, and: Where[], opts: { byDay?: boolean; take?: number } = {}): Promise<RequestView[]> {
  const rows = await tx.moneyRequest.findMany({
    where: { orgId, AND: and },
    select: LIST_COLUMNS,
    orderBy: [...(opts.byDay ? [{ workDate: "desc" as const }] : []), { createdAt: "desc" as const }, { id: "desc" as const }],
    ...(opts.take ? { take: opts.take } : {}),
  });
  // ช่องที่ไม่ได้อ่าน ใส่ค่าว่างให้รูปร่างเหมือนใบเต็ม
  return rows.map((r) => toRequest({ detail: "", lines: null, attachments: [], noReceipt: null, clearNoReceipt: null, ...r } as unknown as Parameters<typeof toRequest>[0], []));
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** ยอดที่จ่ายแล้ว / คืนแล้ว ของใบชุดนี้ */
async function withPaid(tx: Tx, orgId: string, rows: RequestView[]): Promise<RequestView[]> {
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return rows;
  const unlinked = rows.filter((r) => !r.beneficiaryUserId && (r.kind === "advance" || r.kind === "cash_advance")).map((r) => r.id);
  const paid = await tx.moneyRequestPayment.groupBy({ by: ["requestId"], where: { orgId, voidedAt: null, requestId: { in: ids } }, _sum: { amount: true } });
  const repaid = unlinked.length ? await tx.moneyRepayment.groupBy({ by: ["requestId"], where: { orgId, voidedAt: null, requestId: { in: unlinked } }, _sum: { amount: true } }) : [];
  const p = new Map(paid.map((x) => [x.requestId, cents(num0(x._sum.amount))]));
  const q = new Map(repaid.map((x) => [x.requestId, cents(num0(x._sum.amount))]));
  return rows.map((r) => ({ ...r, paidTotal: p.get(r.id) ?? 0, repaidTotal: q.get(r.id) ?? 0 }));
}

async function sqlSummary(tx: Tx, orgId: string, and: Where[], privacy: PayPrivacy): Promise<ListSummary> {
  // ใบที่เห็นยอดได้ — เงื่อนไขเดียวกับ canSeePay
  const seen: Where[] = privacy.canSeeAll ? [] : [{ OR: [{ kind: { not: "ot" } }, { beneficiaryKind: { not: "staff" } }, { beneficiaryUserId: privacy.userId }] }];
  const counts = await tx.moneyRequest.groupBy({ by: ["workDate"], where: { orgId, AND: and }, _count: { _all: true } });
  const sums = await tx.moneyRequest.groupBy({ by: ["workDate"], where: { orgId, AND: [...and, ...seen] }, _count: { _all: true }, _sum: { netAmount: true } });
  const names = await tx.moneyRequest.groupBy({ by: ["beneficiaryName"], where: { orgId, AND: and }, _count: { _all: true } });
  const out: ListSummary = { total: 0, sum: 0, hidden: 0, days: {}, people: new Set(names.map((n) => n.beneficiaryName.trim().toLowerCase())).size };
  for (const c of counts) {
    out.days[c.workDate.toISOString().slice(0, 10)] = { count: c._count._all, total: 0 };
    out.total += c._count._all;
  }
  let visible = 0;
  for (const s of sums) {
    const amount = num0(s._sum.netAmount);
    out.days[s.workDate.toISOString().slice(0, 10)]!.total = amount;
    out.sum = cents(out.sum + amount);
    visible += s._count._all;
  }
  out.hidden = out.total - visible;
  return out;
}

export interface HomePageInput {
  viewer: Viewer;
  privacy: PayPrivacy;
  pureHr: string[];
  cashConfirm: boolean;
  today: string;
  month: string;
  en: boolean;
  ceo: string;
  query: Record<string, string | undefined>;
}

export async function loadHomePage(tx: Tx, orgId: string, input: HomePageInput) {
  const { viewer, privacy, pureHr, cashConfirm, today, month, en, ceo } = input;
  const seesAll = seesAllRequests(viewer);
  const mine: Where = { OR: [{ createdBy: viewer.userId }, { beneficiaryUserId: viewer.userId }] };
  // ขอบเขตสิทธิ์เดียวกับ listVisibleRequests — ต้องอยู่ใน AND เสมอ ห้ามรวมกับ OR ของเงื่อนไขอื่น
  const scope: Where[] = seesAll || viewer.isPettyHolder ? [] : [mine];

  const awaitingAmount = new Map<string, boolean>();
  const ctx: HomeCtx = { viewer, pureHr, awaitingAmount, en, ceo };
  const mask = (list: RequestView[]) =>
    list.map((r) => {
      // ดูจากยอดจริงก่อนตัดยอด (แบบเดียวกับ requests.home)
      if (needsOtAmount(r)) awaitingAmount.set(r.id, canSetOtAmount(r, viewer) && (!r.beneficiaryUserId || canSeePay(privacy, r)));
      return maskRequest(privacy, r);
    });

  const work = mask(await withPaid(tx, orgId, await readRows(tx, orgId, [...scope, WORK])));
  const workRows = work.map((r) => toListRow(r, ctx));
  const counts = { ...tabCounts(workRows), mine: await tx.moneyRequest.count({ where: { orgId, AND: [mine] } }) };

  const showPayTab = viewer.canPay || viewer.isPettyHolder;
  const { filter } = fromQuery(input.query, { tab: defaultTab(counts, showPayTab, seesAll), viewMonth: month });
  // ตอบจำนวนเดิมที่หน้าจอขอมา ไม่งั้นหน้าจอเห็นว่าไม่ตรงแล้วรอค้าง · อ่านจริงไม่เกิน SCROLL_MAX
  const asked = Math.max(SCROLL_PAGE_SIZE, Math.floor(Number(input.query.n)) || 0);
  const list = await loadList(filter, Math.min(asked, SCROLL_MAX));

  return {
    rows: list.rows,
    counts,
    summary: list.summary,
    filter,
    query: toQuery(filter, asked),
    numbers: seesAll ? monthNumbers(mask(await readRows(tx, orgId, [...scope, monthWhere(month)])), month) : null,
    open: openNumbers(work, today),
    queue: payQueueItems(work, viewer, cashConfirm),
  };

  async function loadList(f: ListFilter, take: number): Promise<{ rows: ListRow[]; summary: ListSummary }> {
    const fromRows = (all: ListRow[]) => {
      const shown = filterRows(all, f);
      return { rows: shown.slice(0, take), summary: summarize(shown) };
    };
    if (f.tab !== "all" && f.tab !== "mine") return fromRows(workRows);

    const monthly = isMonthly(f);
    if (monthly && !realMonth(f.viewMonth)) return fromRows([]);
    const and: Where[] = [...scope];
    if (f.tab === "mine") and.push(mine);
    if (f.kinds.length) and.push({ kind: { in: f.kinds } });
    if (f.who) and.push({ beneficiaryKind: f.who });
    if (monthly) and.push(monthWhere(f.viewMonth));
    const gte = f.from ? bangkokDay(f.from) : undefined;
    const lt = f.to ? bangkokDay(f.to, 1) : undefined;
    if (gte) and.push({ createdAt: { gte } });
    if (lt) and.push({ createdAt: { lt } });

    // ค้นหา หรือวันที่ไม่มีจริงในลิงก์ → กรองด้วยฟังก์ชันเดิม
    if (f.q.trim() || gte === null || lt === null) {
      const found = fromRows(mask(await readRows(tx, orgId, and, { take: SCAN_MAX })).map((r) => toListRow(r, ctx)));
      return { ...found, rows: await refresh(found.rows) };
    }
    const rows = mask(await withPaid(tx, orgId, await readRows(tx, orgId, and, { byDay: monthly, take })));
    return { rows: rows.map((r) => toListRow(r, ctx)), summary: await sqlSummary(tx, orgId, and, privacy) };
  }

  /** เติมยอดจ่ายให้เฉพาะแถวที่จะแสดง (สถานะ "จ่ายบางส่วน/คืนครบ" ใช้ยอดนี้) */
  async function refresh(rows: ListRow[]): Promise<ListRow[]> {
    if (rows.length === 0) return rows;
    const full = mask(await withPaid(tx, orgId, await readRows(tx, orgId, [...scope, { id: { in: rows.map((r) => r.id) } }])));
    const byId = new Map(full.map((r) => [r.id, toListRow(r, ctx)]));
    return rows.map((r) => byId.get(r.id) ?? r);
  }
}
