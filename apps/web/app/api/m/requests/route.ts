import { NextResponse } from "next/server";
import { getSession, type OrgSession } from "@smartboss/auth";
import { ceoTitle } from "@/lib/ceo-title";
import { logErrorRef } from "@/lib/error-ref";
import { isWorkerUser } from "@/lib/worker-role";
import { listVisibleRequests } from "@/modules/requests/lib/data";
import { requestsGate, statusOf } from "@/modules/requests/lib/page";
import { maskRequest, payPrivacy } from "@/modules/requests/lib/pay-privacy";
import { kindMeta } from "@/modules/requests/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX = 30;

/** คำขอเบิกจ่าย/OT ของฉันพร้อมสถานะ — เฉพาะใบที่ฉันยื่นหรือเป็นของฉัน แม้คนดูจะเป็นผู้อนุมัติ */
export async function GET() {
  const session = await getSession();
  if (!session?.orgId) return NextResponse.json({ error: "ไม่ได้เข้าสู่ระบบ" }, { status: 401 });
  const org = session as OrgSession;
  try {
    const [canLeave, gate] = await Promise.all([isWorkerUser(org.userId).then((worker) => !worker), requestsGate(org)]);
    if ("redirect" in gate) return NextResponse.json({ canLeave, canMoney: false, items: [] });

    const onlyMine = { ...gate.viewer, canApprove: false, canApproveCeo: false, canPay: false, isPettyHolder: false, canViewAll: false };
    const [rows, privacy, ceo] = await Promise.all([listVisibleRequests(org.orgId, onlyMine), payPrivacy(org), ceoTitle(org.orgId)]);
    const items = [...rows]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, MAX)
      .map((row) => {
        const r = maskRequest(privacy, row);
        const status = statusOf(r, ceo);
        return {
          id: r.id,
          code: r.code,
          kind: kindMeta(r.kind).short,
          title: r.title,
          date: r.workDate,
          amount: r.payHidden ? null : r.netAmount,
          status: status.label,
          tone: status.tone,
          link: `/requests/${encodeURIComponent(r.id)}`,
        };
      });
    return NextResponse.json({ canLeave, canMoney: true, items });
  } catch (error) {
    return NextResponse.json({ error: `โหลดคำขอไม่สำเร็จ (รหัส ${logErrorRef("m/requests GET", error)})` }, { status: 500 });
  }
}
