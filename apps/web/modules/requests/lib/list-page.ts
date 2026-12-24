/**
 * กรอง/สรุป/แบ่งหน้ารายการเบิก — ฟังก์ชันล้วน ใช้ทั้งฝั่งเบราว์เซอร์ (แบบเดิม) และฝั่งเซิร์ฟเวอร์ (REQUESTS_SERVER_PAGE=1)
 * จึงได้ผลเท่ากันเสมอ · TOR แถว 153
 *
 * แนะนำ: ย้ายการกรองลง SQL เมื่อใบเบิกของบริษัทเดียวเกินหลักพัน — ตอนนี้แบ่งหน้าเฉพาะที่ส่งให้เบราว์เซอร์
 * เซิร์ฟเวอร์ยังอ่านจากฐานสูงสุด 1,000 ใบล่าสุดเหมือนเดิม (ใบที่เก่ากว่านั้นไม่ขึ้นในหน้านี้)
 */
import type { BeneficiaryKind, RequestKind } from "./types";
import type { ListRow } from "../components/request-list";

export type ListTab = "me" | "pay" | "mine" | "open" | "all";
export interface ListFilter {
  tab: ListTab;
  kinds: RequestKind[];
  who: BeneficiaryKind | null;
  q: string;
  /** YYYY-MM — ใช้เฉพาะแท็บ ทั้งหมด/ของฉัน ตอนไม่ได้ค้นหา */
  viewMonth: string;
  /** ช่วงวันที่สร้างใบ YYYY-MM-DD (รวมปลายทั้งสองข้าง) — ใส่แล้วใช้แทนการดูทีละเดือน · ไม่ใส่ = ทำงานเหมือนเดิม */
  from?: string;
  to?: string;
}
export interface ListSummary {
  total: number;
  sum: number;
  hidden: number;
  days: Record<string, { count: number; total: number }>;
  /** จำนวนคนไม่ซ้ำ (ชื่อผู้รับ) ในรายการที่แสดง */
  people: number;
}
export type TabCounts = Record<"me" | "pay" | "mine" | "open", number>;

export const hasRange = (f: Pick<ListFilter, "from" | "to">) => !!(f.from || f.to);

export const isMonthly = (f: Pick<ListFilter, "tab" | "q" | "from" | "to">) => (f.tab === "all" || f.tab === "mine") && !f.q.trim() && !hasRange(f);

export function filterRows(rows: ListRow[], f: ListFilter): ListRow[] {
  const needle = f.q.trim().toLowerCase();
  const monthly = isMonthly(f);
  const list = rows.filter((r) => {
    if (monthly && !r.workDate.startsWith(f.viewMonth)) return false;
    // ช่วงวันที่สร้างใบ — ใช้ได้ทุกแท็บ (ตรงกับคอลัมน์ "วันที่สร้าง")
    if (f.from && r.createdDate < f.from) return false;
    if (f.to && r.createdDate > f.to) return false;
    if (f.tab === "me" && !r.waitingMe) return false;
    if (f.tab === "pay" && !r.toPay) return false;
    if (f.tab === "mine" && !r.mine) return false;
    if (f.tab === "open" && !r.open) return false;
    if (f.kinds.length > 0 && !f.kinds.includes(r.kind)) return false;
    if (f.who && r.beneficiaryKind !== f.who) return false;
    if (needle && ![r.code, r.title, r.beneficiaryName, r.createdByName, r.meta].some((s) => s.toLowerCase().includes(needle))) return false;
    return true;
  });
  // เรียงตามวันที่ในใบ ใหม่ก่อน (ลำดับเดิมในวันเดียวกันคงไว้) เพื่อจัดกลุ่มรายวัน
  return monthly ? list.map((r, i) => ({ r, i })).sort((a, b) => b.r.workDate.localeCompare(a.r.workDate) || a.i - b.i).map((x) => x.r) : list;
}

export function summarize(shown: ListRow[]): ListSummary {
  const out: ListSummary = { total: shown.length, sum: 0, hidden: 0, days: {}, people: new Set(shown.map((r) => r.beneficiaryName.trim().toLowerCase())).size };
  for (const r of shown) {
    const day = (out.days[r.workDate] ??= { count: 0, total: 0 });
    day.count++;
    if (r.amountHidden) out.hidden++;
    else {
      out.sum += r.amount;
      day.total += r.amount;
    }
  }
  return out;
}

export function tabCounts(rows: ListRow[]): TabCounts {
  return {
    me: rows.filter((r) => r.waitingMe).length,
    pay: rows.filter((r) => r.toPay).length,
    mine: rows.filter((r) => r.mine).length,
    open: rows.filter((r) => r.open).length,
  };
}

export const defaultTab = (counts: TabCounts, showPayTab: boolean, showAllTab: boolean): ListTab =>
  counts.me > 0 ? "me" : counts.pay > 0 && showPayTab ? "pay" : showAllTab ? (counts.open > 0 ? "open" : "all") : "mine";

export const PAGE_SIZE = 40;
const TABS: ListTab[] = ["me", "pay", "mine", "open", "all"];

const MAX_Q = 100;
const validDay = (v: string | undefined) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? v! : undefined);

/** ตัวกรอง → ?tab=…&m=…&kinds=…&who=…&q=…&n=… · ตัดค่าแบบเดียวกับ fromQuery ไม่งั้นสองฝั่งไม่ตรงกัน รายการค้างเป็นสีจาง */
export function toQuery(f: ListFilter, limit: number): string {
  const p = new URLSearchParams({ tab: f.tab, m: f.viewMonth, n: String(limit) });
  if (f.kinds.length) p.set("kinds", f.kinds.join(","));
  if (f.who) p.set("who", f.who);
  if (f.q) p.set("q", f.q.slice(0, MAX_Q));
  const from = validDay(f.from);
  const to = validDay(f.to);
  if (from) p.set("from", from);
  if (to) p.set("to", to);
  return p.toString();
}

export function fromQuery(sp: Record<string, string | undefined>, fallback: { tab: ListTab; viewMonth: string }): { filter: ListFilter; limit: number } {
  const limit = Math.floor(Number(sp.n));
  const from = validDay(sp.from);
  const to = validDay(sp.to);
  return {
    filter: {
      tab: TABS.includes(sp.tab as ListTab) ? (sp.tab as ListTab) : fallback.tab,
      viewMonth: /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : fallback.viewMonth,
      kinds: (sp.kinds?.split(",").filter(Boolean) ?? []) as RequestKind[],
      who: (sp.who as BeneficiaryKind) || null,
      q: (sp.q ?? "").slice(0, MAX_Q),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    },
    limit: limit > 0 ? Math.min(limit, 1000) : PAGE_SIZE,
  };
}
