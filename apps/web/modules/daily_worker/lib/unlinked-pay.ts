import "server-only";

import type { requireOrg } from "@smartboss/auth";

import { canSee } from "@/modules/requests/lib/data";
import { loadRequests, withRequestsTenant, type RequestView } from "@/modules/requests/lib/db";
import { requestsPage } from "@/modules/requests/lib/page";
import { canSeePay, payPrivacy } from "@/modules/requests/lib/pay-privacy";
import { personKeyOf } from "@/modules/requests/lib/people-summary";
import { round2 } from "@/modules/requests/lib/types";
import { canSeeWorkerOt } from "./ot-access";

export interface UnlinkedWorker {
  key: string;
  name: string;
  items: RequestView[];
  /** ยอดใบที่อนุมัติแล้ว */
  earned: number;
  paid: number;
  owed: number;
  pending: number;
}

/**
 * OT คนงานที่พิมพ์ชื่อไว้ (ยังไม่มีในระบบ) ของเดือน — นับตามวันที่ทำ (ผู้ใช้ 2/12/2569 ให้ขึ้นในหน้า "ทั้งเดือน")
 * จ่ายนอกบัญชีค่าแรง จึงไม่รวมกับยอดคนงานในระบบ · null = ไม่มีสิทธิ์เห็น OT คนงาน
 */
export async function loadUnlinkedWorkers(session: Awaited<ReturnType<typeof requireOrg>>, month: string): Promise<UnlinkedWorker[] | null> {
  if (!canSeeWorkerOt(session)) return null;
  const { viewer } = await requestsPage();
  const privacy = await payPrivacy(session);
  const seesAll = viewer.canViewAll || viewer.canApprove || viewer.canApproveCeo || viewer.canPay || viewer.isPettyHolder;
  const from = new Date(`${month}-01T00:00:00Z`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const rows = (
    await withRequestsTenant(session.orgId, (tx) =>
      loadRequests(tx, session.orgId, {
        kind: "ot",
        beneficiaryKind: "worker",
        beneficiaryUserId: null,
        status: { notIn: ["cancelled", "rejected"] },
        workDate: { gte: from, lt: to },
        ...(seesAll ? {} : { createdBy: viewer.userId }),
      }, 1000),
    )
  ).filter((r) => canSee(r, viewer) && canSeePay(privacy, r));

  const map = new Map<string, UnlinkedWorker>();
  for (const r of rows.sort((a, b) => a.workDate.localeCompare(b.workDate))) {
    const key = personKeyOf(r);
    const p = map.get(key) ?? { key, name: r.beneficiaryName, items: [], earned: 0, paid: 0, owed: 0, pending: 0 };
    map.set(key, p);
    p.items.push(r);
    if (r.status === "pending") {
      p.pending++;
      continue;
    }
    p.earned = round2(p.earned + r.netAmount);
    p.paid = round2(p.paid + r.paidTotal);
    p.owed = round2(p.owed + Math.max(0, r.netAmount - r.paidTotal));
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "th"));
}
