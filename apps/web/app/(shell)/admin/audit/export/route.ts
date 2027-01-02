import { NextResponse } from "next/server";
import { audit, requireOrg } from "@smartboss/auth";
import { logSections } from "@/modules/admin/data/log-access";
import { logExport, parseLogQuery } from "@/modules/admin/data/log-feed";
import { LOG_SECTIONS, csvCell, type LogSectionKey } from "@/modules/admin/lib/log-feed";

/** ประวัติตามตัวกรองบนจอ → CSV (ใส่ BOM ให้ Excel อ่านไทยไม่เพี้ยน) */
export async function GET(req: Request) {
  const session = await requireOrg();
  const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
  const section = sp.section as LogSectionKey;
  if (!(await logSections(session)).includes(section)) return NextResponse.json({ error: "ไม่มีสิทธิ์" }, { status: 403 });
  const { rows, total, truncated } = await logExport(session, sp);
  const { fromYmd, toYmd } = parseLogQuery(sp);

  const lines = [
    ["วันเวลา", "คนที่ทำ", "ประเภท", "ทำอะไร", "พนักงาน", "รายละเอียด", "เหตุผล", "จากเครื่อง"].map(csvCell).join(","),
    ...rows.map((r) =>
      [
        new Date(r.at).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" }),
        r.who,
        r.tag ?? LOG_SECTIONS[section].th,
        r.text,
        r.target,
        [r.detail, ...(r.changes ?? []).map((d) => `${d.label}: ${d.before ?? "—"} → ${d.after ?? "—"}`)].filter(Boolean).join(" | "),
        r.reason,
        r.device,
      ]
        .map(csvCell)
        .join(","),
    ),
  ];
  if (total > rows.length || truncated) lines.push(csvCell(`ไฟล์นี้ได้แค่ ${rows.length} รายการล่าสุด — เลือกช่วงวันที่ให้สั้นลงเพื่อเอาส่วนที่เหลือ`));
  // เหมือนปุ่มเดิมของระบบบุคคล — การดาวน์โหลดข้อมูลบุคคลต้องมีรอย
  if (section === "hr") await audit({ userId: session.userId, action: "HR_LOG_EXPORTED", detail: { orgId: session.orgId, from: fromYmd, to: toYmd, rows: rows.length } });
  return new NextResponse(`﻿${lines.join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${section}-log-${fromYmd}-${toYmd}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
