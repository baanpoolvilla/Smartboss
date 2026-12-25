"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { fmtDays } from "@/modules/hr/lib/leave-type-choice";
import { setYearlyEntitlementsAction } from "../../actions";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import { errorText } from "@/lib/error-text";
export interface YearlyRow {
  employmentId: string;
  name: string;
  code: string;
  entitled: number;
  used: number;
  pending: number;
  available: number;
}

/**
 * ตารางสิทธิ์ลารายปีของแต่ละคน — HR กรอกจำนวนวันเอง ปีปฏิทิน ม.ค.–ธ.ค. หมดปีแล้วทิ้ง
 * ส่วนนี้แสดงเฉพาะฝ่ายบุคคลและ CEO (yearly-entitlement-access.ts) คนอื่นไม่รู้ว่าใครได้กี่วัน
 * แก้หลายคนแล้วกด "บันทึกทั้งหมด" ทีเดียว (ผู้ใช้ 19/11/2569) — เดิมต้องกดบันทึกทีละคน
 */
export function YearlyEntitlements({
  leaveTypeId,
  leaveTypeName,
  year,
  rows,
}: {
  leaveTypeId: string;
  leaveTypeName: string;
  year: number;
  rows: YearlyRow[];
}) {
  const tx = useHrUiTx();
  const ceo = useCeoTitle();
  const router = useRouter();
  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name, "th"));
  const unset = rows.filter((r) => r.entitled <= 0).length;
  const yearLink = (y: number) => `/hr/settings/leave-types?year=${y}#yearly-${leaveTypeId}`;
  const saved = (r: YearlyRow) => (r.entitled > 0 ? fmtDays(r.entitled) : "");
  // เก็บเฉพาะช่องที่แก้ · ข้อผิดพลาดแยกรายคน
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const isDirty = (r: YearlyRow) => drafts[r.employmentId] !== undefined && drafts[r.employmentId]!.trim() !== saved(r);
  const dirtyRows = sorted.filter(isDirty);
  const blank = dirtyRows.filter((r) => drafts[r.employmentId]!.trim() === "").length;
  // สิทธิ์เป็นวันเต็มเท่านั้น (ผู้ใช้ 19/11/2569 "มันคือวันนะ") — เศษวันเตือนทันที ไม่ต้องรอกดบันทึก
  const fractional = dirtyRows.filter((r) => {
    const v = drafts[r.employmentId]!.trim();
    return v !== "" && !Number.isInteger(Number(v));
  }).length;
  const cannotSave = blank > 0 || fractional > 0;

  // ยังไม่ได้บันทึกแล้วจะปิด/ออกจากหน้า — เตือนก่อน
  useEffect(() => {
    if (dirtyRows.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirtyRows.length]);

  const saveAll = () => {
    if (dirtyRows.length === 0 || cannotSave) return;
    setNotice(null);
    const items = dirtyRows.map((r) => ({ employmentId: r.employmentId, days: drafts[r.employmentId]!.trim() }));
    startTransition(async () => {
      const res = await setYearlyEntitlementsAction({ leaveTypeId, year, items });
      if (res.error) {
        setNotice(res.error);
        return;
      }
      const failed = Object.fromEntries(res.results.filter((x) => x.error).map((x) => [x.employmentId, x.error!]));
      const ok = new Set(res.results.filter((x) => !x.error).map((x) => x.employmentId));
      setErrors(failed);
      // ที่บันทึกสำเร็จ ล้างช่องแก้ (ค่าใหม่มาจากเซิร์ฟเวอร์ตอน refresh) · ที่พลาดคงค่าที่พิมพ์ไว้ให้แก้ต่อ
      setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id]) => !ok.has(id))));
      const failCount = Object.keys(failed).length;
      setNotice(failCount > 0 ? tx("k201", { p0: String(ok.size), p1: String(failCount) }) : tx("k202", { p0: String(ok.size) }));
      router.refresh();
    });
  };

  return (
    <section id={`yearly-${leaveTypeId}`} data-testid="yearly-entitlements" className="rounded-(--radius) border border-(--line) bg-(--bg) p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-(--ink)">{tx.raw("k203")}{leaveTypeName}{tx.raw("k204")}{year + (tx.en ? 0 : 543)}</h2>
          <p className="text-xs text-(--ink-soft)">{tx.raw("k205")}{ceo}
            {unset > 0 ? tx("k206", { p0: String(unset) }) : ""}
          </p>
        </div>
        <div className="flex gap-1 text-xs">
          <Link href={yearLink(year - 1)} className="rounded-full border border-(--line) px-2.5 py-1 hover:bg-(--bg-soft)">‹ {year + 542}</Link>
          <Link href={yearLink(year + 1)} className="rounded-full border border-(--line) px-2.5 py-1 hover:bg-(--bg-soft)">{year + 544} ›</Link>
        </div>
      </div>
      {sorted.length === 0 ? (
        <p className="text-sm text-(--ink-soft)">{tx.raw("k207")}</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveAll();
          }}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-(--line) text-left text-xs text-(--ink-soft)">
                  <th className="py-2 pr-2 font-medium">{tx.raw("k208")}</th>
                  <th className="py-2 pr-2 font-medium">{tx.raw("k209")}</th>
                  <th className="hidden py-2 pr-2 text-right font-medium sm:table-cell">{tx.raw("k210")}</th>
                  <th className="hidden py-2 pr-2 text-right font-medium sm:table-cell">{tx.raw("k211")}</th>
                  <th className="hidden py-2 text-right font-medium sm:table-cell">{tx.raw("k212")}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <Row
                    key={`${r.employmentId}:${year}`}
                    row={r}
                    value={drafts[r.employmentId] ?? saved(r)}
                    dirty={isDirty(r)}
                    error={errors[r.employmentId]}
                    onChange={(v) => {
                      setDrafts((d) => ({ ...d, [r.employmentId]: v }));
                      setNotice(null);
                    }}
                  />
                ))}
              </tbody>
            </table>
          </div>
          {/* แถบบันทึก — ติดขอบล่างจอตอนมีช่องที่แก้ (รายชื่อยาวเลื่อนลงไปก็ยังเห็น) */}
          {(dirtyRows.length > 0 || notice) && (
            <div
              className="sticky bottom-0 z-10 mt-3 flex flex-wrap items-center justify-end gap-2 rounded-(--radius) border border-(--line) bg-(--bg) px-3 pt-2 shadow-[0_-2px_8px_rgba(16,24,40,0.06)]"
              style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom, 0px))" }}
              data-testid="yearly-save-bar"
            >
              <span className="mr-auto text-xs text-(--ink-soft)" aria-live="polite">
                {dirtyRows.length > 0
                  ? blank > 0
                    ? tx("k213", { p0: String(dirtyRows.length), p1: String(blank) })
                    : fractional > 0
                      ? tx("k214", { p0: String(fractional) })
                      : tx("k215", { p0: String(dirtyRows.length) })
                  : notice}
              </span>
              {dirtyRows.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      setDrafts({});
                      setErrors({});
                      setNotice(null);
                    }}
                    className="h-9 rounded-md border border-(--line) px-3 text-sm font-semibold text-(--ink) disabled:opacity-50"
                  >{tx.raw("k216")}</button>
                  <button type="submit" disabled={pending || cannotSave} className="h-9 rounded-md bg-(--brand-navy) px-3 text-sm font-semibold text-white disabled:opacity-50">
                    {pending ? tx.raw("k9") : tx("k217", { p0: String(dirtyRows.length) })}
                  </button>
                </>
              )}
            </div>
          )}
        </form>
      )}
    </section>
  );
}

function Row({
  row,
  value,
  dirty,
  error,
  onChange,
}: {
  row: YearlyRow;
  value: string;
  dirty: boolean;
  error?: string;
  onChange: (v: string) => void;
}) {
  const tx = useHrUiTx();
  return (
    <tr className="border-b border-(--line) last:border-0" data-testid={`yearly-row-${row.employmentId}`}>
      <td className="py-2 pr-2 font-medium">
        {row.name}
        {row.code && <span className="ml-1 text-xs font-normal text-(--ink-soft)">{row.code}</span>}
        {/* มือถือไม่มีที่พอสำหรับ 3 ช่องตัวเลข — รวมไว้ใต้ชื่อ */}
        <span className={`block text-xs font-normal sm:hidden ${row.available < 0 ? "text-(--danger)" : "text-(--ink-soft)"}`} data-testid="yearly-row-summary">{tx.raw("k218")}{fmtDays(row.used)}{tx.raw("k219")}{fmtDays(row.pending)}{tx.raw("k220")}{fmtDays(row.available)}
        </span>
      </td>
      <td className="py-2 pr-2">
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min={0}
            max={366}
            step={1}
            inputMode="numeric"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-label={tx("k221", { p0: String(row.name) })}
            className={`h-8 w-20 rounded-md border bg-(--bg) px-2 text-sm ${dirty ? "border-(--brand-navy) ring-1 ring-(--brand-navy)" : "border-(--line)"}`}
          />
          {dirty && <span className="text-[11px] font-semibold text-(--brand-navy)">{tx.raw("k222")}</span>}
        </div>
        {error && <p className="mt-1 text-xs text-(--danger)">{errorText(error)}</p>}
      </td>
      <td className="hidden py-2 pr-2 text-right tabular-nums sm:table-cell">{fmtDays(row.used)}</td>
      <td className="hidden py-2 pr-2 text-right tabular-nums sm:table-cell">{fmtDays(row.pending)}</td>
      <td className={`hidden py-2 text-right font-semibold tabular-nums sm:table-cell ${row.available < 0 ? "text-(--danger)" : ""}`}>{fmtDays(row.available)}</td>
    </tr>
  );
}
