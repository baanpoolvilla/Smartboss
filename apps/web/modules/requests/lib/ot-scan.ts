import "server-only";

import { readTimeEdits } from "@/modules/daily_worker/lib/data";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import type { RequestView } from "./db";
import { minutesBetween } from "./types";

const START_GRACE_MIN = 15;

/** สแกนเข้า–ออกครอบช่วง OT ทั้งช่วงไหม — รองรับข้ามเที่ยงคืน · เข้าช้ากว่าเวลาเริ่ม OT ได้ไม่เกิน 15 นาที */
export function scanCovers(inHm: string, outHm: string, otStart: string, otEnd: string): boolean {
  const at = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  const from = at(inHm);
  const to = from + minutesBetween(inHm, outHm);
  const len = minutesBetween(otStart, otEnd);
  return [0, 1440].some((shift) => {
    const s = at(otStart) + shift;
    return s >= from - START_GRACE_MIN && s < to && s + len <= to;
  });
}

async function scansOn(orgId: string, employmentId: string, date: string) {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRawUnsafe<{ in_hm: string | null; out_hm: string | null }[]>(
      `SELECT to_char(actual_in_at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS in_hm,
              to_char(actual_out_at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS out_hm
         FROM workforce.attendance_results
        WHERE employment_id = $1::uuid AND work_date = $2::date AND is_current
        LIMIT 1`,
      employmentId,
      date,
    ),
  ).catch(() => []);
  return rows[0] ?? null;
}

/** เวลาสแกน/แก้เวลาของวันที่ทำ OT ครอบช่วง OT ไหม — ใช้ในหน้าใบและแท็บ OT คนงาน */
export async function otScanNote(orgId: string, r: RequestView): Promise<{ tone: "ok" | "warn"; text: string } | null> {
  const scans = r.kind === "ot" && r.employmentId ? await scansOn(orgId, r.employmentId, r.workDate) : null;
  // คนงานลืมสแกน แต่ผู้ดูแล "แก้เวลา" ให้แล้ว (นับเป็นหลักฐานว่ามาทำงานตอนยื่นอยู่แล้ว — workerCameOn)
  // เดิมหน้าใบยังขึ้น "ไม่มีสแกนเข้า-ออก" ทั้งที่มีเวลาที่ผู้ดูแลยืนยันไว้ (ตรวจ 2/12/2569)
  const noScan = !scans || (!scans.in_hm && !scans.out_hm);
  const timeEdit =
    r.kind === "ot" && r.employmentId && noScan
      ? (await readTimeEdits(orgId).catch(() => [])).find((t) => t.employmentId === r.employmentId && t.date === r.workDate && !!t.inAt)
      : undefined;
    if (r.kind !== "ot" || !r.otStart || !r.otEnd || !r.employmentId) return null;
    const noEvidence = r.attachments.length === 0 ? " · ไม่ได้แนบหลักฐาน — ถามผู้ลงหรือคนสั่งงานก่อนอนุมัติ" : "";
    if (noScan && timeEdit) {
      const covered = !!timeEdit.outAt && scanCovers(timeEdit.inAt!, timeEdit.outAt, r.otStart, r.otEnd);
      const who = `ผู้ดูแลแก้เวลาวันนั้น (${timeEdit.byName}) เข้า ${timeEdit.inAt} · ออก ${timeEdit.outAt ?? "—"}`;
      return covered
        ? { tone: "ok" as const, text: `${who} — ครอบช่วง OT · เหตุผล: ${timeEdit.reason}` }
        : { tone: "warn" as const, text: `${who} — ไม่ครอบช่วง OT ${r.otStart}–${r.otEnd}${noEvidence}` };
    }
    if (noScan) return { tone: "warn" as const, text: `ไม่มีสแกนเข้า-ออกวันนั้นในระบบ${noEvidence || " — ตรวจจากหลักฐานแทน"}` };
    const covered = scans.in_hm && scans.out_hm && scanCovers(scans.in_hm, scans.out_hm, r.otStart, r.otEnd);
    return covered
      ? { tone: "ok" as const, text: `สแกนวันนั้น เข้า ${scans.in_hm} · ออก ${scans.out_hm} — ครอบช่วง OT` }
      : { tone: "warn" as const, text: `สแกนวันนั้น เข้า ${scans.in_hm ?? "—"} · ออก ${scans.out_hm ?? "—"} — ไม่มีสแกนครอบช่วง OT ${r.otStart}–${r.otEnd}${noEvidence}` };
}
