"use client";

import { toast } from "sonner";
import { labelNow } from "@/lib/area-tx/core";

interface Found {
  id: string;
  code: string;
  title: string;
}

/**
 * ก่อนเปิดใบแจ้งซ่อมจากข้อความรีพอต/แชท: มีใบจากข้อความนี้แล้วไหม (ผู้ใช้ 21/12/2569 — เปิดซ้ำกันเป็น 2 ใบ)
 *  - ไม่มี/เช็กไม่ได้ (เน็ตหลุด ไม่มีสิทธิ์) → เดินต่อตามเดิมทันที ไม่ขวางการเปิดใบ
 *  - มีแล้ว → ขึ้นแถบถาม: "เปิดใบนั้น" หรือ "เปิดใบใหม่อยู่ดี" (ไม่บล็อก — บางข้อความมีหลายเรื่องจริง)
 */
export async function guardDuplicateWorkOrder(link: string, proceed: () => void, openExisting: (id: string) => void): Promise<void> {
  let found: Found[] = [];
  try {
    const res = await fetch(`/api/maintenance/work-orders/by-source?link=${encodeURIComponent(link)}`, { cache: "no-store" });
    if (res.ok) found = ((await res.json()) as { items?: Found[] }).items ?? [];
  } catch {
    found = [];
  }
  const first = found[0];
  if (!first) {
    proceed();
    return;
  }
  const more = found.length > 1 ? ` (และอีก ${found.length - 1} ใบ)` : "";
  const en = typeof document !== "undefined" && document.documentElement.lang === "en";
  toast(en ? `There is already a work order from this message: ${first.code}${found.length > 1 ? ` (and ${found.length - 1} more)` : ""}` : `มีใบแจ้งซ่อมจากข้อความนี้แล้ว: ${first.code}${more}`, {
    description: first.title,
    duration: 20_000,
    action: { label: labelNow("เปิดใบนั้น"), onClick: () => openExisting(first.id) },
    cancel: { label: labelNow("เปิดใบใหม่อยู่ดี"), onClick: proceed },
  });
}
