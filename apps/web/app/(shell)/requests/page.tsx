import { prisma } from "@smartboss/database";

import { AppScaffold } from "@/components/module/app-scaffold";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { usersWithPermission } from "@/modules/maintenance/data/notify";
import { pettyBalances, withRequestsTenant } from "@/modules/requests/lib/db";
import { listPettyHolders } from "@/modules/requests/lib/holders";
import { canDecide, canSetOtAmount, listVisibleRequests, loadSettings, needsOtAmount } from "@/modules/requests/lib/data";
import { PayQueue, type QueueItem } from "@/modules/requests/components/pay-queue";
import { beneficiaryLabel, isOpen, payableByHolder, pettyAccess, requestsPage, statusOf } from "@/modules/requests/lib/page";
import { RequestsHome, type ListRow } from "@/modules/requests/components/request-list";
import { canSeePay, maskRequest, payPrivacy } from "@/modules/requests/lib/pay-privacy";
import { Notice } from "@/modules/requests/components/ui";
import { bangkokToday, baht, costOf, hoursText, monthTitle, round2, type RequestKind } from "@/modules/requests/lib/types";
import { ceoTitle } from "@/lib/ceo-title";
import { defaultTab, filterRows, fromQuery, summarize, tabCounts, toQuery } from "@/modules/requests/lib/list-page";

export const dynamic = "force-dynamic";

/**
 * เบิกจ่าย & OT — หน้ารวม: ตัวเลขเดือนนี้ + รายการ (รอฉันอนุมัติ / รอจ่าย / ของฉัน / ทั้งหมด)
 * ใบที่ต้องทำอะไรอยู่ขึ้นพื้นแดงอ่อน (แบบเดียวกับการ์ดบนบอร์ดงาน)
 */
export default async function RequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const createdCount = Math.floor(Number(sp.created));
  const { session, viewer } = await requestsPage();
  const today = bangkokToday();
  const month = today.slice(0, 7);
  // ยอด OT พนักงานประจำตัดทิ้งก่อนส่งหน้าเว็บ สำหรับคนที่ไม่ใช่เจ้าตัว/CEO/ผู้ดูแลเงินเดือน (lib/pay-privacy.ts)
  const privacy = await payPrivacy(session);
  // OT ที่ยื่นแบบไม่มียอด — ดูจากข้อมูลจริงก่อนตัดยอด: null = ไม่ได้รอยอด · true = ฉันใส่ยอดได้ (ขึ้น "รอฉัน")
  const awaitingAmount = new Map<string, boolean>();
  const all = await listVisibleRequests(session.orgId, viewer)
    .then((list) => {
      for (const r of list) if (needsOtAmount(r)) awaitingAmount.set(r.id, canSetOtAmount(r, viewer) && (!r.beneficiaryUserId || canSeePay(privacy, r)));
      return list.map((r) => maskRequest(privacy, r));
    })
    .catch((error: unknown) => {
      console.error("[requests] list failed", error);
      return null;
    });
  // เงินสดย่อยคงเหลือของคนถือเงินแต่ละคน — เห็นเฉพาะคนถือเงิน/HR/ผู้ดูทั้งหมด (คนถือเห็นแค่ของตัวเอง)
  const pettyAll = pettyAccess(session).view;
  const seesPetty = pettyAll || viewer.isPettyHolder;
  const petty = seesPetty
    ? await (async () => {
        const holders = await listPettyHolders(session.orgId);
        const bal = await withRequestsTenant(session.orgId, (tx) => pettyBalances(tx, session.orgId)).catch(() => new Map<string, number>());
        return holders
          .filter((h) => pettyAll || h.id === viewer.userId)
          .map((h) => ({ id: h.id, name: h.name, balance: bal.get(h.id) ?? 0 }));
      })()
    : [];
  const ceoIds = new Set(await usersWithPermission(session.orgId, REQ_PERMS.approveCeo));
  const pureHr = (await usersWithPermission(session.orgId, REQ_PERMS.approve)).filter((id) => !ceoIds.has(id));
  const cashConfirm = (await loadSettings(session.orgId)).cashConfirmMode;
  return <Body all={all} viewer={viewer} today={today} month={month} petty={petty} pureHr={pureHr} createdCount={createdCount} awaitingAmount={awaitingAmount} cashConfirm={cashConfirm} sp={sp} />;
}

async function Body({
  all,
  viewer,
  today,
  month,
  petty,
  pureHr,
  createdCount,
  awaitingAmount,
  cashConfirm,
  sp,
}: {
  sp: Record<string, string | undefined>;
  all: ReturnType<typeof maskRequest>[] | null;
  viewer: Awaited<ReturnType<typeof requestsPage>>["viewer"];
  today: string;
  month: string;
  petty: { id: string; name: string; balance: number }[];
  pureHr: string[];
  createdCount: number;
  awaitingAmount: Map<string, boolean>;
  cashConfirm: boolean;
}) {
  const ceo = await ceoTitle();
  if (!all) {
    return (
      <AppScaffold title="เบิกจ่าย & OT" width="max-w-none">
        <Notice tone="danger">โหลดรายการไม่สำเร็จ — ระบบอาจยังไม่ได้อัปเดตฐานข้อมูล (migration) แจ้งไอที</Notice>
      </AppScaffold>
    );
  }
  const live = all.filter((r) => r.status !== "rejected" && r.status !== "cancelled");
  const thisMonth = live.filter((r) => r.workDate.startsWith(month));
  const sumKind = (kinds: RequestKind[]) => round2(thisMonth.filter((r) => kinds.includes(r.kind) && !r.payHidden).reduce((s, r) => s + costOf(r), 0));
  const hiddenOt = thisMonth.filter((r) => r.kind === "ot" && r.payHidden).length;
  const otMinutes = thisMonth.filter((r) => r.kind === "ot").reduce((s, r) => s + (r.otMinutes ?? 0), 0);
  const advanceOutstanding = round2(
    live.filter((r) => r.kind === "advance" && r.beneficiaryKind === "staff" && r.deductAmount > 0 && !r.deductedAt).reduce((s, r) => s + r.deductAmount, 0),
  );
  const unclear = live.filter((r) => r.kind === "cash_advance" && r.status === "paid" && r.clearStatus !== "cleared");
  const overdueClear = unclear.filter((r) => r.clearDueDate && r.clearDueDate < today);

  // ใบระดับ HR มี HR (ที่ไม่ใช่ CEO) อนุมัติได้ไหม — มี = ไม่ขึ้นเป็น "รอฉันอนุมัติ" ของ CEO
  const hasPureHr = (r: (typeof all)[number]) => pureHr.some((id) => id !== r.createdBy && id !== r.beneficiaryUserId);
  const rows: ListRow[] = all.map((r) => {
    const meta = [
      r.kind === "ot" && r.otMinutes ? `${r.otStart}–${r.otEnd} (${hoursText(r.otMinutes)})` : null,
      r.propertyName,
      r.workOrderCode,
    ]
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
      beneficiaryLabel: beneficiaryLabel(r),
      createdByName: r.createdByName,
      workDate: r.workDate,
      amount: r.netAmount,
      amountHidden: r.payHidden,
      status: statusOf(r, ceo),
      waitingMe: awaitingAmount.has(r.id)
        ? awaitingAmount.get(r.id)! && (!viewer.canApproveCeo || !hasPureHr(r))
        : canDecide(r, viewer) && (r.approverLevel === "ceo" || !viewer.canApproveCeo || !hasPureHr(r)),
      toPay:
        (viewer.canPay && r.status === "approved" && r.beneficiaryUserId !== viewer.userId && !(r.kind === "ot" && r.beneficiaryKind === "worker")) ||
        (viewer.canPay && r.kind === "cash_advance" && r.clearStatus === "submitted" && r.beneficiaryUserId !== viewer.userId) ||
        // คนถือเงินสดย่อยจ่ายจากเงินในมือได้ (ผู้ใช้ 31/10/2569 "คนจ่ายเลือกเลยไม่ได้หรอว่าจ่ายบิลไหน")
        (!viewer.canPay && viewer.isPettyHolder && payableByHolder(r, viewer.userId)),
      mine: r.createdBy === viewer.userId || r.beneficiaryUserId === viewer.userId,
      open: isOpen(r),
    };
  });
  const seesAll = viewer.canViewAll || viewer.canApprove || viewer.canApproveCeo || viewer.canPay;
  // คิวจ่ายรวดเดียว (ผู้ใช้ 22/11/2569) — บริษัทเปิด "จ่ายเงินสดไม่ต้องถ่ายรูป" · พนักงานที่มีบัญชี · ใบที่อนุมัติแล้ว หรือที่ฉันอนุมัติพร้อมจ่ายได้
  const queueItems: QueueItem[] =
    cashConfirm && (viewer.canPay || viewer.isPettyHolder)
      ? live
          .filter(
            (r) =>
              (r.kind === "expense" || r.kind === "cash_advance" || r.kind === "advance") && r.beneficiaryKind === "staff" && !!r.beneficiaryUserId && r.beneficiaryUserId !== viewer.userId && !r.payHidden &&
              ((r.status === "approved" && round2(r.netAmount - r.paidTotal) > 0.005) || (r.status === "pending" && r.approverLevel === "hr" && !r.needCeo && canDecide(r, viewer))),
          )
          .map((r) => ({ id: r.id, code: r.code, title: r.title, beneficiaryName: r.beneficiaryName, meta: [r.propertyName, r.category].filter(Boolean).join(" · "), amount: round2(r.netAmount - r.paidTotal), pending: r.status === "pending", autoApproved: !!r.limitRuleId }))
      : [];

  const stats = [
    {
      label: "OT",
      value: sumKind(["ot"]),
      sub: `${thisMonth.filter((r) => r.kind === "ot").length} รายการ · ${hoursText(otMinutes)}${hiddenOt > 0 ? ` · ยอดไม่รวม OT พนักงาน ${hiddenOt} ใบ (ซ่อนยอด)` : ""}`,
    },
    { label: "เบิกค่าใช้จ่าย", value: sumKind(["expense", "cash_advance"]), sub: "ทางด่วน น้ำมัน ซื้อของ" },
    { label: "เบิกล่วงหน้า", value: sumKind(["advance"]), sub: advanceOutstanding > 0 ? `พนักงานยังรอหักคืน ${baht(advanceOutstanding)}` : "คนงานหักคืนจากค่าแรงอัตโนมัติ" },
    { label: "ช่าง/ร้านภายนอก", value: sumKind(["contractor"]), sub: `${thisMonth.filter((r) => r.kind === "contractor").length} งาน` },
  ];

  // TOR แถว 153: REQUESTS_SERVER_PAGE=1 ส่งให้เบราว์เซอร์เฉพาะชุดที่กำลังดู (ปิดอยู่ = ส่งทั้งรายการแบบเดิม)
  let sent = rows;
  let server: React.ComponentProps<typeof RequestsHome>["server"] = null;
  if (process.env.REQUESTS_SERVER_PAGE === "1") {
    const counts = tabCounts(rows);
    const showPayTab = viewer.canPay || viewer.isPettyHolder;
    const { filter, limit } = fromQuery(sp, { tab: defaultTab(counts, showPayTab, seesAll), viewMonth: month });
    const shown = filterRows(rows, filter);
    sent = shown.slice(0, limit);
    server = { query: toQuery(filter, limit), filter, counts, summary: summarize(shown) };
  }

  return (
    <RequestsHome
      server={server}
      rows={sent}
      month={month}
      stats={seesAll ? stats : null}
      statsTitle={monthTitle(month)}
      petty={petty}
      createdNote={Number.isFinite(createdCount) && createdCount > 1 ? `ส่ง OT ให้ HR ตรวจแล้ว ${createdCount} ใบ (ใบละคน) — ดูได้ในแท็บของฉัน` : null}
      overdueNote={
        overdueClear.length > 0 && seesAll
          ? `เบิกเงินไปซื้อของแล้วเลยกำหนดส่งใบเสร็จ ${overdueClear.length} ใบ (${overdueClear.map((r) => `${r.code} ${r.beneficiaryName}`).join(", ")})`
          : null
      }
      showPayTab={viewer.canPay || viewer.isPettyHolder}
      showAllTab={seesAll}
      showApproveTab={viewer.canApprove || viewer.canApproveCeo}
      queue={queueItems.length > 0 ? <PayQueue items={queueItems} holders={petty} canPayCash={viewer.canPay} myUserId={viewer.userId} /> : null}
    />
  );
}
