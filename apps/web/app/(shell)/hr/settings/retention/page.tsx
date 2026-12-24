import Link from "next/link";
import { HrPage } from "@/modules/hr/components/hr-page";
import { SettingsSubnav } from "@/modules/hr/components/design-kit";
import { HR_PERMS } from "@/modules/hr/permissions";
import { DataTable, EmptyState, SectionCard, StatCard, Td } from "@/modules/hr/components/ui";
import { callData } from "@/lib/data-api/call";
import { bangkokDay } from "@/lib/offboarding";
import { getAreaTx } from "@/lib/area-tx/server";
import type { AreaTx } from "@/lib/area-tx/core";

/**
 * ข้อมูลครบกำหนดเก็บ (PDPA) — 12/11/2569
 *
 * ระยะเวลาที่ตกลงไว้ (11/11): แฟ้มพนักงาน + เงินเดือน 10 ปีหลังออก · ลงเวลา/วันลา 2 ปี ·
 * ลายนิ้วมือลบตอนออก · ระบบไม่ลบเอง — HR ดูจากหน้านี้แล้วตัดสินใจ
 *
 * หน้านี้ "ดูอย่างเดียว" — ยังไม่มีปุ่มลบ เพราะตารางลงเวลา/เงินเดือนหลายตารางของ workforce
 * ล็อกห้ามแก้/ลบไว้ด้วย trigger (raw_time_events, leave_balance_ledger, payroll_*…)
 * วิธีลบ (ลบทิ้งทั้งแถว หรือปิดชื่อให้เหลือแต่ตัวเลข) ยังรอตัดสินใจ
 */

const RULES = [
  { what: "แฟ้มพนักงาน + เงินเดือน + สลิป", keep: "10 ปี นับจากวันที่ออก", note: "ตามอายุความภาษีและแรงงาน" },
  { what: "ลงเวลา และ วันลา", keep: "2 ปี นับจากวันที่ของรายการ", note: "คนที่ยังทำงานอยู่ก็นับ" },
  { what: "ลายนิ้วมือ", keep: "ลบทันทีเมื่อออก", note: "ระบบลบให้ตอนกดแจ้งพ้นสภาพ — หน้านี้จับรายการที่หลุด" },
];

const addYears = (ymd: string, years: number) => `${Number(ymd.slice(0, 4)) + years}${ymd.slice(4)}`;
const thaiDate = (tx: AreaTx, ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString(tx.en ? "en-GB" : "th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

interface LeaverRow {
  id: string;
  name: string;
  code: string | null;
  terminated_on: string;
  fingers: number;
}

export default async function HrRetentionPage() {
  const tx = await getAreaTx("hr-page");
  return (
    <HrPage
      title={tx.raw("k227")}
      backHref="/hr/settings"
      permission={HR_PERMS.settingManage}
      load={async () => {
        const today = bangkokDay();

        const data = await callData("retentionData");

        const leftFingers = data.leavers.filter((l) => l.fingers > 0 && l.terminated_on < today);
        const fileDue = data.leavers.filter((l) => addYears(l.terminated_on, 10) <= today);
        const timeDue = data.att.due + data.leave.due;
        const oldestTime = [data.att.oldest, data.leave.oldest].filter((d): d is string => !!d).sort()[0] ?? null;

        return (
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <SettingsSubnav active="/hr/settings/retention" />
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              <p className="text-sm text-(--ink-soft)">{tx.raw("k228")}<b>{tx.raw("k229")}</b>{tx.raw("k230")}</p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <StatCard
                  label={tx.raw("k231")}
                  value={leftFingers.length}
                  hint={leftFingers.length ? tx.raw("k232") : tx.raw("k233")}
                  tone={leftFingers.length ? "var(--danger, #c0392b)" : "var(--ink)"}
                />
                <StatCard
                  label={tx.raw("k234")}
                  value={timeDue.toLocaleString("th-TH")}
                  hint={
                    timeDue
                      ? tx.raw("k235")
                      : oldestTime
                        ? tx("k236", { p0: String(thaiDate(tx, addYears(oldestTime, 2))) })
                        : tx.raw("k237")
                  }
                />
                <StatCard
                  label={tx.raw("k238")}
                  value={fileDue.length}
                  hint={
                    fileDue.length
                      ? tx.raw("k239")
                      : data.leavers[0]
                        ? tx("k236", { p0: String(thaiDate(tx, addYears(data.leavers[0].terminated_on, 10))) })
                        : tx.raw("k240")
                  }
                />
              </div>

              <SectionCard title={tx.raw("k241")}>
                <div className="flex flex-col gap-2">
                  {RULES.map((r) => (
                    <div key={r.what} className="flex flex-col gap-0.5 border-b border-(--line) pb-2 last:border-0 last:pb-0 xl:flex-row xl:gap-3">
                      <span className="text-sm font-medium text-(--ink) xl:w-56 xl:shrink-0">{tx.label(r.what)}</span>
                      <span className="text-sm text-(--ink) xl:w-48 xl:shrink-0">{tx.label(r.keep)}</span>
                      <span className="min-w-0 text-xs text-(--ink-soft)">{tx.label(r.note)}</span>
                    </div>
                  ))}
                </div>
              </SectionCard>

              {leftFingers.length > 0 && (
                <SectionCard
                  title={tx.raw("k242")}
                  description={tx.raw("k243")}
                >
                  <DataTable head={[tx.raw("k3"), tx.raw("k244"), tx.raw("k245")]}>
                    {leftFingers.map((l) => (
                      <tr key={l.id}>
                        <Td>
                          <Link prefetch={false} href={`/hr/employees/${l.id}`} className="underline">
                            {l.name || l.code || "—"}
                          </Link>
                        </Td>
                        <Td>{thaiDate(tx, l.terminated_on)}</Td>
                        <Td numeric>{l.fingers}</Td>
                      </tr>
                    ))}
                  </DataTable>
                </SectionCard>
              )}

              <SectionCard
                title={tx.raw("k246")}
                description={tx.raw("k247")}
              >
                {data.leavers.length === 0 ? (
                  <EmptyState>{tx.raw("k248")}</EmptyState>
                ) : (
                  <DataTable head={[tx.raw("k3"), tx.raw("k244"), tx.raw("k249"), tx.raw("k104")]}>
                    {data.leavers.map((l) => {
                      const due = addYears(l.terminated_on, 10);
                      return (
                        <tr key={l.id}>
                          <Td>{l.name || l.code || "—"}</Td>
                          <Td>{thaiDate(tx, l.terminated_on)}</Td>
                          <Td>{thaiDate(tx, due)}</Td>
                          <Td>{due <= today ? <b>{tx.raw("k250")}</b> : <span className="text-(--ink-soft)">{tx.raw("k251")}</span>}</Td>
                        </tr>
                      );
                    })}
                  </DataTable>
                )}
              </SectionCard>
            </div>
          </div>
        );
      }}
    />
  );
}
