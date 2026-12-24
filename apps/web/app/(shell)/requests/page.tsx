import { ceoTitle } from "@/lib/data-api/remote";
import { redirect } from "next/navigation";
import { readData } from "@/lib/data-api/read";

import { AppScaffold } from "@/components/module/app-scaffold";
import { PayQueue } from "@/modules/requests/components/pay-queue";
import { RequestsHome } from "@/modules/requests/components/request-list";
import { Notice } from "@/modules/requests/components/ui";
import { monthNumbers, openNumbers, payQueueItems, seesAllRequests, toListRow } from "@/modules/requests/lib/home-rows";
import { baht, hoursText, monthTitle } from "@/modules/requests/lib/types";
import { getTx } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

/**
 * เบิกจ่าย & OT — หน้ารวม: ตัวเลขเดือนนี้ + รายการ (รอฉันอนุมัติ / รอจ่าย / ของฉัน / ทั้งหมด)
 * ใบที่ต้องทำอะไรอยู่ขึ้นพื้นแดงอ่อน (แบบเดียวกับการ์ดบนบอร์ดงาน)
 */
export default async function RequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const tx = await getTx("req");
  const en = tx.raw("lang") === "en";
  const home = await loadHome(sp, en);
  if (!home) {
    return (
      <AppScaffold title={tx.raw("k66")} width="max-w-none">
        <Notice tone="danger">{tx.raw("k67")}</Notice>
      </AppScaffold>
    );
  }
  const { viewer, month, petty, rows, server, numbers, open, queue } = home;
  const createdCount = Math.floor(Number(sp.created));
  const seesAll = seesAllRequests(viewer);

  const stats = numbers && [
    {
      label: "OT",
      value: numbers.ot,
      // "N รายการ · N วัน · N คน · N ชม." (ผู้ใช้ 21/12/2569) — วัน = วันที่ทำงานไม่ซ้ำ · คน = ชื่อผู้ทำ OT ไม่ซ้ำ
      sub: tx("k69", {
        p0: numbers.otCount,
        p1: `${numbers.otDays}${en ? " days" : " วัน"} · ${numbers.otPeople}${en ? " people" : " คน"} · ${hoursText(numbers.otMinutes, en)}`,
        p2: numbers.otHidden > 0 ? tx("k68", { p0: numbers.otHidden }) : "",
      }),
    },
    { label: tx.raw("k70"), value: numbers.expense, sub: tx.raw("k71") },
    { label: tx.raw("k72"), value: numbers.advance, sub: open.advanceOutstanding > 0 ? tx("k73", { p0: baht(open.advanceOutstanding) }) : tx.raw("k74") },
    { label: tx.raw("k75"), value: numbers.contractor, sub: tx("k76", { p0: numbers.contractorCount }) },
  ];

  return (
    <RequestsHome
      server={server}
      rows={rows}
      month={month}
      stats={stats}
      statsTitle={monthTitle(month, en)}
      petty={petty}
      createdNote={Number.isFinite(createdCount) && createdCount > 1 ? tx("k77", { p0: createdCount }) : null}
      overdueNote={
        open.overdue.length > 0 && seesAll
          ? tx("k78", { p0: open.overdue.length, p1: open.overdue.map((r) => `${r.code} ${r.beneficiaryName}`).join(", ") })
          : null
      }
      showPayTab={viewer.canPay || viewer.isPettyHolder}
      showAllTab={seesAll}
      showApproveTab={viewer.canApprove || viewer.canApproveCeo}
      queue={queue.length > 0 ? <PayQueue items={queue} holders={petty} canPayCash={viewer.canPay} myUserId={viewer.userId} /> : null}
    />
  );
}

/** null = อ่านรายการไม่สำเร็จ */
async function loadHome(sp: Record<string, string | undefined>, en: boolean) {
  // TOR แถว 153: REQUESTS_SERVER_PAGE=1 อ่านจากฐานและส่งให้เบราว์เซอร์เฉพาะชุดที่กำลังดู (ปิดอยู่ = ส่งทั้งรายการแบบเดิม)
  if (process.env.REQUESTS_SERVER_PAGE === "1") {
    const { tab, m, n, kinds, who, q, from, to } = sp;
    const data = await readData("requests.homePage", { tab, m, n, kinds, who, q, from, to, en: en ? "1" : undefined });
    if ("redirect" in data) redirect(data.redirect);
    if (!data.page) return null;
    const { rows, numbers, open, queue, ...server } = data.page;
    return { viewer: data.viewer, month: data.month, petty: data.petty, rows, server, numbers, open, queue };
  }
  const [data, ceo] = await Promise.all([readData("requests.home"), ceoTitle()]);
  if ("redirect" in data) redirect(data.redirect);
  const { viewer, today, month, all, awaitingAmount, petty, pureHr, cashConfirm } = data;
  if (!all) return null;
  const ctx = { viewer, pureHr, awaitingAmount, en, ceo };
  return {
    viewer,
    month,
    petty,
    rows: all.map((r) => toListRow(r, ctx)),
    server: null,
    numbers: seesAllRequests(viewer) ? monthNumbers(all, month) : null,
    open: openNumbers(all, today),
    queue: payQueueItems(all, viewer, cashConfirm),
  };
}
