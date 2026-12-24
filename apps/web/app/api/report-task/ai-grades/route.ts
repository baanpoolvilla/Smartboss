import { getSession } from "@smartboss/auth";

import { aiGradesFor } from "@/modules/report_task/lib/boss-brief/instant-grades";

export const dynamic = "force-dynamic";

/** เกรดที่ AI เสนอของรายงาน (?id=…&id=… ครั้งละไม่เกิน 50) — เฉพาะคนที่ให้คะแนนรายงานได้ ไม่กระทบคะแนนจริง */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session?.orgId) return Response.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  return Response.json(await aiGradesFor(session.orgId, session.userId, new URL(request.url).searchParams.getAll("id")));
}
