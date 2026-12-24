import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireOrg, hasPermission } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { WorkerTabs } from "@/modules/daily_worker/components/worker-tabs";
import { DW_PERMS } from "@/modules/daily_worker/permissions";
import { bangkokToday } from "@/modules/daily_worker/lib/data";
import { shiftMonth } from "@/modules/daily_worker/lib/types";
import { AUDIT_LABEL, AuditList } from "@/modules/daily_worker/components/audit-list";
import { PayTabs } from "@/modules/daily_worker/components/pay-tabs";
import { canSeeWorkerOt } from "@/modules/daily_worker/lib/ot-access";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

/**
 * ประวัติการแก้ไขของโมดูลคนงาน (ผู้ใช้ขอ 19/10/2569) — อ่านจาก daily_worker.audit_events
 * (เพิ่มได้อย่างเดียว ลบ/แก้ไม่ได้ · แยกตามบริษัทด้วย RLS) · กรองตามเดือน คน และประเภท
 */
export default async function PayLogPage({ searchParams }: { searchParams: Promise<{ month?: string; employment?: string; action?: string }> }) {
  const tx = await getAreaTx("pay-page");
  const session = await requireOrg();

  const sp = await searchParams;
  const today = bangkokToday();
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const from = new Date(`${month}-01T00:00:00+07:00`);
  const to = new Date(`${shiftMonth(month, 1)}-01T00:00:00+07:00`);
  const qs = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { month, employment: sp.employment, action: sp.action, ...o };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `?${p.toString()}`;
  };
  const [y, m] = month.split("-").map(Number) as [number, number];  const _data = await readData("dw.payLog", { ...sp });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { events, data } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const names: Record<string, string> = Object.fromEntries((data?.workers ?? []).filter((w) => w.employmentId).map((w) => [w.employmentId!, w.name]));
  const shown = sp.action ? events.filter((e) => e.action === sp.action) : events;

  return (
    <AppScaffold title={tx.raw("k92")} width="max-w-none">
      <WorkerTabs active="pay" />
      <div className="flex flex-col gap-4">
        <PayTabs active="log" month={month} canSetPay={hasPermission(session, DW_PERMS.pay)} canSeeOt={canSeeWorkerOt(session)} />

        <div className="flex flex-wrap items-center gap-2">
          <Link href={qs({ month: shiftMonth(month, -1) })} className="rounded-full border border-(--line) bg-(--bg) p-2 hover:bg-(--bg-soft)" aria-label={tx.raw("k106")}>
            <ChevronLeft className="h-4 w-4" />
          </Link>
          <b className="min-w-32 text-center">
            {tx.label(MONTHS[m - 1])} {tx.en ? y : y + 543}
          </b>
          <Link href={qs({ month: shiftMonth(month, 1) })} className="rounded-full border border-(--line) bg-(--bg) p-2 hover:bg-(--bg-soft)" aria-label={tx.raw("k107")}>
            <ChevronRight className="h-4 w-4" />
          </Link>
          <span className="text-xs text-(--ink-soft)">{shown.length}{tx.raw("k108")}</span>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          <Link href={qs({ employment: undefined })} className={`rounded-full px-2.5 py-1 ${!sp.employment ? "bg-(--ink) text-(--bg)" : "border border-(--line)"}`}>{tx.raw("k109")}</Link>
          {Object.entries(names).map(([id, name]) => (
            <Link key={id} href={qs({ employment: id })} className={`rounded-full px-2.5 py-1 ${sp.employment === id ? "bg-(--ink) text-(--bg)" : "border border-(--line)"}`}>
              {name}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs">
          <Link href={qs({ action: undefined })} className={`rounded-full px-2.5 py-1 ${!sp.action ? "bg-(--ink) text-(--bg)" : "border border-(--line)"}`}>{tx.raw("k110")}</Link>
          {Object.entries(AUDIT_LABEL).map(([k, v]) => (
            <Link key={k} href={qs({ action: k })} className={`rounded-full px-2.5 py-1 ${sp.action === k ? "bg-(--ink) text-(--bg)" : "border border-(--line)"}`}>
              {tx.label(v.text)}
            </Link>
          ))}
        </div>

        <AuditList events={shown} names={names} />
        <p className="text-xs text-(--ink-soft)">{tx.raw("k111")}</p>
      </div>
    </AppScaffold>
  );
}
