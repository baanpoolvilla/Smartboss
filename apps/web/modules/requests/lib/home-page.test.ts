/** แบ่งหน้าที่ฐานข้อมูลต้องได้รายการ ลำดับ จำนวน และยอด ตรงกับแบบเดิมที่ส่งทั้งหมด — TOR แถว 153 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ tx: null as any }));
vi.mock("@smartboss/database", () => ({ prisma: { $transaction: (run: any) => run(db.tx) } }));

import { canSetOtAmount, listVisibleRequests, needsOtAmount, type Viewer } from "./data";
import { fakeTable } from "./fake-tx";
import { loadHomePage } from "./home-page";
import { monthNumbers, openNumbers, payQueueItems, seesAllRequests, toListRow } from "./home-rows";
import { defaultTab, filterRows, fromQuery, summarize, tabCounts } from "./list-page";
import { canSeePay, maskRequest, type PayPrivacy } from "./pay-privacy";

const ORG = "org-1";
const TODAY = "2026-12-24";
const MONTH = "2026-12";
let seed = 11;
const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648) >>> 12) % n;
const pick = <T,>(xs: readonly T[]): T => xs[rand(xs.length)]!;
const USERS = ["hr", "ceo", "pay", "holder", "staff", "other", null] as const;

function makeRequest(i: number, orgId = ORG) {
  const kind = pick(["ot", "expense", "cash_advance", "advance", "contractor"] as const);
  const status = pick(["pending", "approved", "paid", "paid", "rejected", "cancelled"] as const);
  const beneficiaryKind = kind === "contractor" ? "vendor" : pick(["staff", "staff", "worker"] as const);
  const createdAt = new Date(Date.UTC(2026, 9, 20 + rand(66), rand(24), pick([0, 30])));
  const who = pick(USERS);
  return {
    id: `r${String(rand(1e6)).padStart(6, "0")}-${i}`, orgId, code: `REQ-${i}`, kind, status, title: `งาน ${pick(["ซ่อม", "ซื้อ Ice", "แท็กซี่"])} ${i}`, detail: "ลับ",
    beneficiaryUserId: who, beneficiaryName: pick(["สมชาย", " สมชาย ", "Ann", "ann", "มานี"]), beneficiaryKind, employmentId: null, vendorId: null,
    propertyId: null, propertyName: pick([null, "บ้านริมหาด"]), workOrderId: null, workOrderCode: pick([null, "WO-7"]),
    workDate: new Date(Date.UTC(2026, 9, 25 + rand(62))), otStart: "17:00", otEnd: "19:30", otMinutes: kind === "ot" ? 150 : null,
    otPercent: 150, otRateLabel: null, otBase: 1000, otDayHours: null, otBaseKind: pick([null, "monthly", "manual"]),
    amount: 1, vatPercent: 0, vatAmount: 0, whtPercent: 0, whtAmount: 0, whtBorne: false, netAmount: pick([0, 100.1, 250.25, 999.99]),
    lines: null, attachments: [{ url: "x" }], category: pick([null, "น้ำแข็ง"]), limitRuleId: pick([null, "rule"]), noReceipt: null, clearNoReceipt: null,
    createdBy: pick(USERS) ?? "other", createdByName: pick(["Bee", "ก้อย"]), createdAt, updatedAt: createdAt,
    approverLevel: pick(["hr", "ceo"]), needCeo: rand(4) === 0, firstDecidedBy: null, firstDecidedByName: null, firstDecidedAt: pick([null, null, createdAt]), firstDecisionNote: null,
    decidedBy: null, decidedByName: null, decidedAt: null, decisionNote: null, cancelledByName: null, cancelledAt: null, cancelReason: null, receivedAt: null,
    deductAmount: pick([0, 0, 50.5]), deductedAt: pick([null, createdAt]), deductedByName: null, deductedPeriod: null,
    clearDueDate: pick([null, new Date("2026-12-01"), new Date("2027-01-10")]), clearStatus: pick([null, "submitted", "cleared"]), clearSpent: pick([null, 80]), clearReturned: null, clearNote: null,
    clearedAt: null, clearedByName: null, dwOtEntryId: null, dwPaymentId: null, maintenanceExpenseId: null,
  };
}

let requests: any[] = [];
let payments: any[] = [];
let repayments: any[] = [];
let log: { op: string; returned: number }[] = [];

const none = { canApprove: false, canApproveCeo: false, canPay: false, isPettyHolder: false, canViewAll: false, canFileOthers: false };
const VIEWERS: Record<string, { viewer: Viewer; privacy: PayPrivacy }> = {
  staff: { viewer: { ...none, userId: "staff" }, privacy: { userId: "staff", canSeeAll: false } },
  holder: { viewer: { ...none, userId: "holder", isPettyHolder: true }, privacy: { userId: "holder", canSeeAll: false } },
  hr: { viewer: { ...none, userId: "hr", canApprove: true, canPay: true, canViewAll: true }, privacy: { userId: "hr", canSeeAll: false } },
  ceo: { viewer: { ...none, userId: "ceo", canApproveCeo: true, canApprove: true, canViewAll: true }, privacy: { userId: "ceo", canSeeAll: true } },
  it: { viewer: { ...none, userId: "it", canViewAll: true }, privacy: { userId: "it", canSeeAll: false } },
};
const base = { pureHr: ["hr"], cashConfirm: true, ceo: "Boss" };

/** ทางเดิม: requests.home + REQUESTS_SERVER_PAGE ตัดในหน่วยความจำ */
async function oldWay({ viewer, privacy }: (typeof VIEWERS)[string], query: Record<string, string>, en: boolean) {
  const awaitingAmount = new Map<string, boolean>();
  const list = await listVisibleRequests(ORG, viewer);
  for (const r of list) if (needsOtAmount(r)) awaitingAmount.set(r.id, canSetOtAmount(r, viewer) && (!r.beneficiaryUserId || canSeePay(privacy, r)));
  const all = list.map((r) => maskRequest(privacy, r));
  const rows = all.map((r) => toListRow(r, { viewer, pureHr: base.pureHr, awaitingAmount, en, ceo: base.ceo }));
  const counts = tabCounts(rows);
  const seesAll = seesAllRequests(viewer);
  const { filter, limit } = fromQuery(query, { tab: defaultTab(counts, viewer.canPay || viewer.isPettyHolder, seesAll), viewMonth: MONTH });
  const shown = filterRows(rows, filter);
  return { rows: shown.slice(0, limit), counts, summary: summarize(shown), filter, numbers: seesAll ? monthNumbers(all, MONTH) : null, open: openNumbers(all, TODAY), queue: payQueueItems(all, viewer, true) };
}
const newWay = (v: (typeof VIEWERS)[string], query: Record<string, string>, en: boolean) => loadHomePage(db.tx, ORG, { ...v, ...base, today: TODAY, month: MONTH, en, query });

/** ยอดรวมทศนิยมปัดเป็นสตางค์ก่อนเทียบ (แบบเดิมบวกทศนิยมในเครื่อง) */
const rounded = <T extends { summary: any }>(x: T) => ({
  ...x,
  summary: { ...x.summary, sum: Math.round(x.summary.sum * 100), days: Object.fromEntries(Object.entries<any>(x.summary.days).map(([d, v]) => [d, { count: v.count, total: Math.round(v.total * 100) }])) },
});

beforeEach(() => {
  seed = 11;
  requests = [...Array.from({ length: 420 }, (_, i) => makeRequest(i)), ...Array.from({ length: 30 }, (_, i) => makeRequest(1000 + i, "org-2"))];
  payments = requests.flatMap((r, i) => (r.status === "approved" && i % 2 ? [{ id: `p${i}`, amount: r.netAmount > 200 ? 100 : r.netAmount, voidedAt: i % 6 === 1 ? new Date() : null }] : r.status === "paid" ? [{ id: `p${i}`, amount: r.netAmount, voidedAt: null }] : []).map((p) => ({ ...p, orgId: r.orgId, requestId: r.id, method: "cash", paidOn: r.createdAt, slips: [], note: "", byUserId: "hr", byName: "HR", createdAt: r.createdAt, pettyHolderId: null, payrollPeriod: null, companyAccountLabel: null, voidedByName: null, voidReason: null })));
  repayments = requests.filter((r) => !r.beneficiaryUserId && r.kind === "advance").map((r, i) => ({ id: `x${i}`, orgId: r.orgId, requestId: r.id, amount: 40, voidedAt: i % 3 ? null : new Date() }));
  log = [];
  db.tx = { $executeRaw: async () => 0, $executeRawUnsafe: async () => 0, moneyRequest: fakeTable(() => requests, log), moneyRequestPayment: fakeTable(() => payments), moneyRepayment: fakeTable(() => repayments) };
});

const QUERIES: Record<string, string>[] = [
  {}, { tab: "me" }, { tab: "pay" }, { tab: "open" }, { tab: "mine" }, { tab: "all" },
  { tab: "all", n: "80" }, { tab: "all", m: "2026-11" }, { tab: "mine", m: "2026-11" }, { tab: "all", m: "2026-13" }, { tab: "all", m: "0000-01" },
  { tab: "all", kinds: "ot,advance" }, { tab: "all", who: "worker" }, { tab: "mine", kinds: "expense", who: "staff" }, { tab: "all", kinds: "ไม่มี" },
  { tab: "all", q: "ice" }, { tab: "all", q: "ann", n: "80" }, { tab: "mine", q: "wo-7" }, { tab: "all", q: "17:00–19:30 (2" }, { tab: "all", q: "%" }, { tab: "open", q: "REQ-1" },
  { tab: "all", from: "2026-11-01", to: "2026-11-15" }, { tab: "mine", from: "2026-11-20" }, { tab: "all", to: "2026-10-31" }, { tab: "pay", from: "2026-11-01" },
  { tab: "all", from: "2026-11-31" }, { tab: "all", to: "2026-99-99" }, { tab: "all", from: "2026-11-01", q: "ซ่อม", kinds: "expense" },
];

describe("หน้ารวมเบิกจ่าย: แบ่งหน้าที่ฐาน = แบบเดิม", () => {
  for (const [name, v] of Object.entries(VIEWERS)) {
    it.each(QUERIES.map((q) => [JSON.stringify(q), q] as const))(`${name} %s`, async (_label, query) => {
      for (const en of [false, true]) {
        const { query: echoed, ...now } = await newWay(v, query, en);
        expect(rounded(now)).toEqual(rounded(await oldWay(v, query, en)));
        expect(echoed).toContain(`n=${query.n ?? 40}`);
      }
    });
  }

  it("ข้อมูลทดสอบมีใบครบทุกแบบ (กันเทสผ่านเพราะว่าง)", async () => {
    const r = await newWay(VIEWERS.hr!, { tab: "all" }, false);
    expect(r.counts.me).toBeGreaterThan(5);
    expect(r.counts.pay).toBeGreaterThan(5);
    expect(r.summary.total).toBeGreaterThan(40);
    expect(r.summary.hidden).toBeGreaterThan(0);
    expect(r.queue.length).toBeGreaterThan(0);
    expect(r.open.overdue.length).toBeGreaterThan(0);
  });

  it("พนักงานทั่วไปไม่เห็นใบคนอื่น และไม่มีใบบริษัทอื่น", async () => {
    for (const query of QUERIES) {
      const { rows } = await newWay(VIEWERS.staff!, { ...query, n: "1000" }, false);
      for (const row of rows) {
        const r = requests.find((x) => x.id === row.id)!;
        expect(r.orgId).toBe(ORG);
        expect([r.createdBy, r.beneficiaryUserId]).toContain("staff");
      }
    }
  });

  it("บริษัทมีใบเก่าจบแล้วหลายพันใบ: ไม่อ่านใบเก่าเหล่านั้น", async () => {
    const old = Array.from({ length: 4000 }, (_, i) => ({ ...makeRequest(5000 + i), status: "rejected", clearStatus: null, workDate: new Date("2025-01-01"), createdAt: new Date("2025-01-01") }));
    requests = [...requests, ...old];
    log.length = 0;
    const r = await newWay(VIEWERS.it!, { tab: "all", m: "2025-01" }, false);
    expect(r.rows).toHaveLength(40);
    expect(r.summary.total).toBe(4000);
    expect(log.reduce((s, x) => s + x.returned, 0)).toBeLessThan(600);
  });
});
