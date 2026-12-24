import { hasPermission, requireOrg } from "@smartboss/auth";
import { notFound } from "next/navigation";

import { LineInbox } from "@/modules/line_inbox/components/line-inbox";
import { LINE_INBOX_PERMS } from "@/modules/line_inbox/permissions";

export const dynamic = "force-dynamic";

/** แชทกลุ่ม LINE ของพาร์ทเนอร์ (TOR แถว 20, 44) — สวิตช์ของบริษัทตรวจที่ API ทุกตัว (lib/actor.ts) หน้าเองไม่อ่านข้อมูล */
export default async function LineInboxPage({ searchParams }: { searchParams: Promise<{ g?: string }> }) {
  const session = await requireOrg();
  if (!hasPermission(session, LINE_INBOX_PERMS.access)) notFound();
  return <LineInbox initialGroupId={(await searchParams).g ?? null} />;
}
