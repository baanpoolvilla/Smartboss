import type { ReactNode } from "react";
import Link from "next/link";

import { usePayUiTx } from "@/lib/area-tx/pay-ui";
import { inPlace, UNASSIGNED, type Places } from "../lib/places";

/**
 * ปุ่มเลือกดูทีละสถานที่ + ลิงก์จัดการ · rows = รายชื่อทั้งหมดของหน้านั้น (ก่อนกรอง) ไว้นับ
 * บริษัทที่ยังไม่ตั้งสถานที่เห็นแค่ลิงก์จัดการ (เฉพาะคนมีสิทธิ์)
 */
export function PlaceBar<T>({
  places,
  rows,
  empOf,
  selected,
  href,
  canManage,
  manageHref,
  panel,
}: {
  places: Places;
  rows: T[];
  empOf: (row: T) => string | null | undefined;
  selected: string;
  /** ลิงก์ของหน้านี้เมื่อเลือกสถานที่ ("" = ทั้งหมด) */
  href: (place: string) => string;
  canManage: boolean;
  /** ลิงก์เปิด/ปิดแผงจัดการในหน้าเดิม */
  manageHref?: string;
  /** แผงจัดการ (มี = เปิดอยู่) */
  panel?: ReactNode;
}) {
  const tx = usePayUiTx();
  if (places.places.length === 0 && !canManage) return null;
  const unassigned = inPlace(places, rows, empOf, UNASSIGNED).length;
  const chips =
    places.places.length === 0
      ? []
      : [
          { id: "", name: tx.raw("k500"), n: rows.length },
          ...places.places.map((p) => ({ id: p.id, name: p.name, n: inPlace(places, rows, empOf, p.id).length })),
          ...(unassigned || selected === UNASSIGNED ? [{ id: UNASSIGNED, name: tx.raw("k501"), n: unassigned }] : []),
        ];
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="place-bar">
      {chips.map((c) => (
        <Link
          key={c.id}
          href={href(c.id)}
          scroll={false}
          prefetch={false}
          aria-current={selected === c.id ? "true" : undefined}
          className={`inline-flex min-h-9 items-center rounded-full border px-4 text-sm font-semibold ${selected === c.id ? "border-(--brand-navy) bg-(--brand-navy) text-white" : "border-(--line) bg-(--bg) text-(--ink) hover:bg-(--bg-soft)"}`}
        >
          {c.name} {c.n}
        </Link>
      ))}
      <span className="flex-1" />
      {canManage && (
        <Link
          href={manageHref ?? "/daily-workers/places"}
          scroll={false}
          prefetch={false}
          aria-expanded={!!panel}
          data-testid="place-manage"
          className={`inline-flex min-h-9 items-center rounded-full border px-4 text-sm font-semibold ${panel ? "border-(--brand-navy) bg-(--brand-navy) text-white" : "border-(--line) bg-(--bg) hover:bg-(--bg-soft)"}`}
        >
          {tx.raw("k502")}
          {panel ? " ✕" : ""}
        </Link>
      )}
      {panel && <div className="basis-full">{panel}</div>}
    </div>
  );
}

/** เส้นแบ่งกลุ่ม: ชื่อสถานที่ + สรุปของกลุ่ม · name null = ยังไม่ได้เลือกสถานที่ */
export function PlaceHeading({ name, count, note }: { name: string | null; count: number; note?: string }) {
  const tx = usePayUiTx();
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="place-heading">
      <h3 className="text-base font-bold">{name ?? tx.raw("k501")}</h3>
      <span className="text-xs text-(--ink-soft)">
        {tx("k504", { p0: String(count) })}
        {note ? ` · ${note}` : ""}
      </span>
      <span className="h-0.5 min-w-8 flex-1 rounded-full bg-(--ink) opacity-30" aria-hidden />
    </div>
  );
}

/** แถวเส้นแบ่งในตาราง — ชื่อติดซ้ายตอนเลื่อนตารางไปด้านข้าง */
export function PlaceRow({ name, count, colSpan }: { name: string | null; count: number; colSpan: number }) {
  const tx = usePayUiTx();
  return (
    <tr data-testid="place-row">
      <td colSpan={colSpan} className="border-y-2 border-(--line) bg-(--bg-soft) p-0 text-left">
        <span className="sticky left-0 inline-block whitespace-nowrap px-3 py-1.5 text-sm font-bold">
          {name ?? tx.raw("k501")}
          <span className="ml-2 text-xs font-normal text-(--ink-soft)">{tx("k504", { p0: String(count) })}</span>
        </span>
      </td>
    </tr>
  );
}
