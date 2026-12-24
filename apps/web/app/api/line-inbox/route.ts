import { requireOrg } from "@smartboss/auth";

import { inboxActor, inboxErrorResponse } from "@/modules/line_inbox/lib/actor";
import { assignees, listGroups, monthlyPushLimit, pushUsed, quickReplies } from "@/modules/line_inbox/lib/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const actor = await inboxActor(await requireOrg());
    const p = new URL(req.url).searchParams;
    const [list, staff, quick, used] = await Promise.all([
      listGroups(actor.orgId, { status: p.get("status") ?? undefined, q: p.get("q") ?? undefined, mine: p.get("mine") ? actor.userId : undefined }),
      assignees(actor.orgId),
      quickReplies(actor.orgId),
      pushUsed(actor.orgId),
    ]);
    return Response.json({ ...list, staff, quick, canManage: actor.canManage, usage: { used, limit: monthlyPushLimit() } });
  } catch (err) {
    return inboxErrorResponse(err);
  }
}
