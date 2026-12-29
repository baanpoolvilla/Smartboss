import { requireOrg } from "@smartboss/auth";

import { attendanceVersion } from "@/modules/hr/lib/attendance-version";

export const dynamic = "force-dynamic";

/** หน้า "วันนี้" ของการลงเวลาถามทุก 10 วินาทีว่ามีอะไรเปลี่ยนไหม — ตอบแค่ลายเซ็น ไม่มีข้อมูลของใคร */
export async function GET() {
  const session = await requireOrg();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  return Response.json({ v: await attendanceVersion(session.orgId, today) }, { headers: { "Cache-Control": "no-store" } });
}
