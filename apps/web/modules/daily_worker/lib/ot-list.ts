import "server-only";

import { loadRequests, withRequestsTenant } from "@/modules/requests/lib/db";
import { statusOf } from "@/modules/requests/lib/page";
import { baht, hoursText, multText, round2, thaiDateTime, type StatusInfo } from "@/modules/requests/lib/types";
import { ceoTitle } from "@/lib/ceo-title";
import { readOt } from "./data";
import { shiftMonth, type MonthData } from "./types";

/** OT หนึ่งรายการในหน้าตารางคนงาน — ใบ OT หรือที่ผู้ดูแลลงตรงจากตาราง */
export interface OtListRow {
  key: string;
  date: string;
  name: string;
  /** ชื่อที่พิมพ์ไว้ ยังไม่มีในระบบ */
  unlinked: boolean;
  start: string;
  end: string;
  minutes: number;
  work: string;
  detail: string;
  byName: string;
  /** null = ยังไม่มียอด */
  amount: number | null;
  status: StatusInfo;
  /** null = ลงตรงจากตาราง ไม่มีใบ */
  requestId: string | null;
  employmentId: string | null;
  /** ใบรออนุมัติ — ยังไม่เข้าค่าแรง */
  pending: boolean;
  code: string;
  /** เวลาเข้า–ออกของวันนั้น */
  clock: string;
  /** ที่มาของยอด เช่น "ค่าแรง ฿400 ÷ 8 ชม. …" */
  formula: string;
  filedAt: string;
  /** ใครตัดสิน เมื่อไร หมายเหตุอะไร — ว่าง = ยังไม่มีใครตัดสิน */
  decided: string;
  files: { url: string; name: string; mime: string }[];
}

/**
 * OT คนงานทั้งเดือน — เห็นได้ทุกคนที่เข้าหน้าคนงานได้ (ผู้ใช้ 23/12/2569) ผู้เรียกต้องตรวจสิทธิ์โมดูลเอง
 * ใบที่รออนุมัติอยู่ในนี้ด้วย แต่ไม่เข้าตาราง ยอดรวม หรือค่าแรง (พวกนั้นนับเฉพาะ OT ที่อนุมัติแล้ว)
 */
export async function loadOtList(orgId: string, data: MonthData): Promise<OtListRow[]> {
  const from = new Date(`${data.month}-01T00:00:00Z`);
  const to = new Date(`${shiftMonth(data.month, 1)}-01T00:00:00Z`);
  const [{ list }, slips, ceo] = await Promise.all([
    readOt(orgId),
    withRequestsTenant(orgId, (tx) =>
      loadRequests(tx, orgId, { kind: "ot", beneficiaryKind: "worker", status: { notIn: ["cancelled", "rejected"] }, workDate: { gte: from, lt: to } }, 1000),
    ),
    ceoTitle(orgId),
  ]);
  const entries = list.filter((o) => o.date.startsWith(data.month));
  const workerOf = (employmentId: string) => data.workers.find((w) => w.employmentId === employmentId);
  /** ยอดที่บัญชีค่าแรงคิดจริงของรายการนั้น */
  const ledger = (id: string, employmentId: string, date: string) => {
    const cell = workerOf(employmentId)?.cells[Number(date.slice(8, 10))];
    return cell?.ot?.id === id ? (cell.pay?.ot ?? null) : null;
  };
  const clockOf = (employmentId: string | null | undefined, date: string) => {
    const cell = employmentId ? workerOf(employmentId)?.cells[Number(date.slice(8, 10))] : undefined;
    return cell?.inAt ? `เข้า ${cell.inAt}${cell.outAt ? ` · ออก ${cell.outAt}` : ""}` : "";
  };
  const inSlip = new Set(slips.map((r) => r.dwOtEntryId).filter(Boolean));

  const fromSlips: OtListRow[] = slips.map((r) => {
    const entry = entries.find((e) => e.id === r.dwOtEntryId);
    return {
      key: r.id,
      date: r.workDate,
      name: r.beneficiaryName,
      unlinked: !r.beneficiaryUserId,
      start: r.otStart ?? "",
      end: r.otEnd ?? "",
      minutes: r.otMinutes ?? 0,
      work: r.title,
      detail: r.detail,
      byName: r.createdByName,
      amount: (entry && ledger(entry.id, entry.employmentId, entry.date)) ?? (r.netAmount > 0 ? r.netAmount : null),
      status: statusOf(r, ceo),
      requestId: r.id,
      employmentId: r.employmentId,
      pending: r.status === "pending",
      code: r.code,
      clock: clockOf(r.employmentId, r.workDate),
      formula: [
        r.otBaseKind === "daily" && r.otBase
          ? `ค่าแรง ${baht(r.otBase)} ÷ ${r.otDayHours ?? 8} ชม. = ${baht(round2(r.otBase / (r.otDayHours ?? 8)))}/ชม. × ${multText(r.otPercent ?? 150).slice(1)} เท่า × ${hoursText(r.otMinutes ?? 0)}`
          : r.netAmount > 0 ? "กรอกยอดเอง" : "ยังไม่คิดเงิน",
        r.otRateLabel ?? "",
      ].filter(Boolean).join("\n"),
      filedAt: thaiDateTime(r.createdAt),
      decided: [
        r.firstDecidedByName && r.firstDecidedByName !== r.decidedByName ? `ผ่านขั้นแรก ${r.firstDecidedByName}` : "",
        r.decidedByName ? `${r.decidedByName}${r.decidedAt ? ` · ${thaiDateTime(r.decidedAt)}` : ""}${r.decisionNote ? ` · ${r.decisionNote}` : ""}` : "",
      ].filter(Boolean).join(" → "),
      files: r.attachments.map((a) => ({ url: a.url, name: a.name, mime: a.mime })),
    };
  });
  const direct: OtListRow[] = entries
    .filter((e) => !inSlip.has(e.id))
    .map((e) => ({
      key: e.id,
      date: e.date,
      name: workerOf(e.employmentId)?.name ?? "ไม่พบชื่อ",
      unlinked: false,
      start: e.start,
      end: e.end,
      minutes: e.minutes,
      work: e.note,
      detail: "",
      byName: e.byName,
      amount: ledger(e.id, e.employmentId, e.date),
      status: { label: "ลงจากตาราง", tone: "ok", next: "" },
      requestId: null,
      employmentId: e.employmentId,
      pending: false,
      code: "",
      clock: clockOf(e.employmentId, e.date),
      formula: e.amountNote ?? "",
      filedAt: thaiDateTime(e.at),
      decided: "",
      files: [],
    }));
  return [...fromSlips, ...direct].sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, "th"));
}
